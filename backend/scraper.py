from __future__ import annotations

import asyncio
import re
from typing import Callable, Optional

import httpx
from bs4 import BeautifulSoup, Tag

from backend.glossary import strip_variant_suffix, translate_set_title
from backend.models import CardSpec, SetCategory, SetData, SetSummary, CardVariant
from backend.storage import Storage, now_iso, storage as default_storage

BASE_URL = "https://yuyu-tei.jp"
HOCG_TOP_URL = f"{BASE_URL}/top/hocg"
CARD_CDN_BASE = "https://card.yuyu-tei.jp/hocg"

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

COVER_RARITY_PRIORITY = ["OSR", "OUR", "RR", "SEC", "SR", "UR", "HR", "R", "S", "U", "C"]

ProgressCallback = Optional[Callable[[str, int, int, str], None]]


def classify_set(slug: str, label: str) -> tuple[str, str, SetCategory]:
    """Return (code, title_jp, category)."""
    clean_label = re.sub(r"\s+", " ", label).strip()
    m = re.match(r"^\[([^\]]+)\]\s*(.*)$", clean_label)
    if m:
        code = m.group(1).strip()
        title_jp = m.group(2).strip()
    else:
        code = slug.upper()
        title_jp = clean_label

    if slug.startswith("hbp"):
        cat: SetCategory = "booster"
    elif slug.startswith("hsd"):
        cat = "starter"
    elif slug.startswith(("heb", "ohc", "hys")):
        cat = "extra"
    elif slug.startswith("yell"):
        cat = "yell"
    elif slug.startswith("promo"):
        cat = "promo"
    else:
        cat = "extra"
    return code, title_jp, cat


def parse_top_sets(html: str, glossary: dict[str, dict[str, str]] | None = None) -> list[SetSummary]:
    soup = BeautifulSoup(html, "lxml")
    seen: set[str] = set()
    sets: list[SetSummary] = []

    for inp in soup.select('input[name="vers[]"]'):
        slug = str(inp.get("value", "")).strip()
        if not slug or slug in seen:
            continue
        inp_id = inp.get("id")
        label_el = soup.find("label", attrs={"for": inp_id}) if inp_id else None
        if label_el is None and inp.parent:
            label_el = inp.parent.find("label")
        label = label_el.get_text(" ", strip=True) if label_el else slug
        seen.add(slug)
        code, title_jp, category = classify_set(slug, label)
        title_zh = translate_set_title(title_jp, glossary)
        sets.append(
            SetSummary(
                slug=slug,
                code=code,
                title_jp=title_jp,
                title_zh=title_zh,
                category=category,
                synced=False,
            )
        )
    return sets


def _parse_price(text: str) -> int:
    digits = re.sub(r"[^\d]", "", text or "")
    return int(digits) if digits else 0


def parse_set_listing(html: str, slug: str, updated_at: Optional[str] = None) -> tuple[list[CardVariant], str]:
    """Parse a Yuyu-tei HOCG set listing page. Returns (variants, cover_image)."""
    ts = updated_at or now_iso()
    soup = BeautifulSoup(html, "lxml")
    variants: list[CardVariant] = []
    seen_items: set[str] = set()

    for h3 in soup.find_all("h3"):
        heading = re.sub(r"\s+", " ", h3.get_text(" ", strip=True))
        if "Card List" not in heading:
            continue
        rarity = heading.replace("Card List", "").strip()
        # The card grid div immediately follows h3 (Yuyu-tei uses id="card-lits" typo)
        row = h3.find_next_sibling("div")
        if not isinstance(row, Tag):
            continue
        for card_el in row.select(".card-product"):
            link = card_el.select_one('a[href*="/sell/hocg/card/"]')
            href = str(link.get("href", "")).strip() if link else ""
            if href.startswith("/"):
                href = BASE_URL + href
            m_item = re.search(r"/sell/hocg/card/([^/]+)/(\d+)", href)
            if not m_item:
                continue
            item_set_slug, item_id = m_item.group(1), m_item.group(2)
            dedup_key = f"{item_set_slug}/{item_id}"
            if dedup_key in seen_items:
                continue
            seen_items.add(dedup_key)

            id_span = card_el.select_one("span.border-dark")
            card_id = id_span.get_text(strip=True) if id_span else ""
            img = card_el.select_one("img.card") or card_el.select_one("div.product-img img")
            if not card_id and img and img.get("alt"):
                card_id = str(img["alt"]).split()[0].strip()

            name_el = card_el.select_one("h4")
            raw_name = re.sub(r"\s+", " ", name_el.get_text(" ", strip=True)) if name_el else ""
            name_jp, variant_label = strip_variant_suffix(raw_name)

            price_el = card_el.select_one("strong")
            price_jpy = _parse_price(price_el.get_text(strip=True) if price_el else "")

            stock_el = card_el.select_one(".cart_sell_zaiko")
            stock_text = re.sub(r"\s+", " ", stock_el.get_text(" ", strip=True)) if stock_el else ""
            classes = card_el.get("class") or []
            in_stock = ("sold-out" not in classes) and ("×" not in stock_text) and ("品切" not in stock_text)

            src = str(img.get("src", "")).strip() if img else ""
            if "noimage" in src or not src:
                thumb_url = src or "https://card.yuyu-tei.jp/noimage_100_140.jpg"
                image_url = src or "https://card.yuyu-tei.jp/noimage_100_140.jpg"
            else:
                thumb_url = f"{CARD_CDN_BASE}/100_140/{item_set_slug}/{item_id}.jpg"
                image_url = f"{CARD_CDN_BASE}/front/{item_set_slug}/{item_id}.jpg"

            if not card_id:
                card_id = f"{item_set_slug.upper()}-{item_id}"

            variants.append(
                CardVariant(
                    item_id=item_id,
                    set_slug=item_set_slug,
                    card_id=card_id,
                    name_jp=name_jp or raw_name,
                    rarity=rarity,
                    variant_label=variant_label,
                    price_jpy=price_jpy,
                    stock_text=stock_text,
                    in_stock=in_stock,
                    thumb_url=thumb_url,
                    image_url=image_url,
                    yuyutei_url=href,
                    updated_at=ts,
                )
            )

    cover_image = ""
    valid_variants = [v for v in variants if "noimage" not in v.image_url and v.image_url]
    for r in COVER_RARITY_PRIORITY:
        match = next((v for v in valid_variants if v.rarity == r), None)
        if match:
            cover_image = match.image_url
            break
    if not cover_image and valid_variants:
        cover_image = valid_variants[0].image_url

    return variants, cover_image


def _cell_to_text(el: Tag) -> str:
    clone = BeautifulSoup(str(el), "lxml")
    for br in clone.find_all("br"):
        br.replace_with("\n")
    for img in clone.find_all("img"):
        alt = str(img.get("alt", "")).strip()
        img.replace_with(f"[{alt}]" if alt else "")
    raw = clone.get_text()
    lines = [re.sub(r"[ \t\r\f\v]+", " ", ln).strip() for ln in raw.split("\n")]
    return "\n".join(ln for ln in lines if ln).strip()


def _parse_int(val: str) -> Optional[int]:
    m = re.search(r"\d+", val or "")
    return int(m.group(0)) if m else None


def parse_card_detail(
    html: str,
    card_id: str,
    name_jp: str = "",
    source_url: str = "",
    updated_at: Optional[str] = None,
) -> CardSpec:
    # Fix malformed Yuyu-tei closing tag typo: `バトンタッチ</td></th>` or `ライフ</td></th>`
    cleaned_html = re.sub(r"</td>\s*</th>", "</th>", html, flags=re.IGNORECASE)
    soup = BeautifulSoup(cleaned_html, "lxml")
    fields: dict[str, str] = {}

    target_table: Optional[Tag] = None
    for tbl in soup.find_all("table"):
        txt = tbl.get_text(" ", strip=True)
        if "カード種類" in txt:
            target_table = tbl
            break

    if target_table:
        pending_key: Optional[str] = None
        for cell in target_table.find_all(["th", "td"]):
            if cell.name == "th":
                key = re.sub(r"\s+", " ", cell.get_text(" ", strip=True))
                if key:
                    pending_key = key
                    fields.setdefault(key, "")
            elif cell.name == "td" and pending_key is not None:
                val = _cell_to_text(cell)
                if fields.get(pending_key) and val:
                    fields[pending_key] = (fields[pending_key] + "\n" + val).strip()
                elif val:
                    fields[pending_key] = val
                pending_key = None

    # Fallback name from card detail heading (`h3` inside main area, not sidebar `収録弾`)
    if not name_jp:
        for h3 in soup.find_all("h3"):
            raw_h = re.sub(r"\s+", " ", h3.get_text(" ", strip=True))
            if not raw_h or raw_h in ("収録弾", "カテゴリ", "キーワード", "レアリティ"):
                continue
            parts = raw_h.split(" ", 1)
            candidate = parts[1] if len(parts) == 2 and parts[0].isupper() else raw_h
            name_jp, _ = strip_variant_suffix(candidate)
            break

    tags_raw = fields.get("特徴", "")
    tags: list[str] = []
    if tags_raw:
        # Split on '#' keeping non-empty tokens prefixed with '#'
        for part in tags_raw.split("#"):
            p = re.sub(r"\s+", " ", part).strip()
            if p:
                tags.append(f"#{p}")

    extra_jp = fields.get("エクストラ", "")
    unlimited = "何枚でも入れられる" in extra_jp

    return CardSpec(
        card_id=card_id,
        name_jp=name_jp,
        card_type=fields.get("カード種類", ""),
        color=fields.get("属性", ""),
        bloom_stage=fields.get("Bloomステージ", ""),
        hp=_parse_int(fields.get("HP", "")),
        life=_parse_int(fields.get("ライフ", "")),
        effect_jp=fields.get("効果", ""),
        arts_jp=fields.get("アーツ", ""),
        oshi_skill_jp=fields.get("推しスキル", ""),
        oshi_sp_skill_jp=fields.get("推しスキルSP", ""),
        support_type=fields.get("サポートの種類", ""),
        text_jp=fields.get("テキスト", ""),
        tags=tags,
        baton_pass=fields.get("バトンタッチ", ""),
        extra_jp=extra_jp,
        unlimited_copies=unlimited,
        source_url=source_url,
        updated_at=updated_at or now_iso(),
    )


class RateLimitError(RuntimeError):
    """Raised when Yuyu-tei returns HTTP 429 and cooldown has not cleared."""


class YuyuTeiScraper:
    def __init__(
        self,
        store: Optional[Storage] = None,
        concurrency: int = 1,
        delay_seconds: float = 1.6,
    ):
        self.store = store or default_storage
        self.concurrency = concurrency
        self.delay_seconds = delay_seconds
        self.headers = {"User-Agent": USER_AGENT, "Accept-Language": "ja,zh-TW;q=0.8,en;q=0.6"}

    async def _fetch_text(self, client: httpx.AsyncClient, url: str, retries: int = 2) -> str:
        last_exc: Optional[Exception] = None
        for attempt in range(retries):
            try:
                resp = await client.get(url, headers=self.headers)
                if resp.status_code == 429:
                    retry_after = resp.headers.get("Retry-After")
                    wait_s = 12.0
                    if retry_after and retry_after.isdigit():
                        wait_s = min(15.0, max(3.0, float(retry_after)))
                    if attempt == 0:
                        await asyncio.sleep(wait_s)
                        last_exc = RateLimitError(
                            "遊々亭目前處於暫時速率限制 (HTTP 429)，請稍候幾分鐘後再點擊「快速更新全彈價格」"
                        )
                        continue
                    raise RateLimitError(
                        "遊々亭目前處於暫時速率限制 (HTTP 429)，請稍候幾分鐘後再點擊「快速更新全彈價格」"
                    )
                if resp.status_code in (500, 502, 503, 504):
                    await asyncio.sleep(1.5 * (2**attempt))
                    last_exc = RuntimeError(f"HTTP {resp.status_code} for {url}")
                    continue
                resp.raise_for_status()
                return resp.text
            except RateLimitError:
                raise
            except Exception as exc:
                last_exc = exc
                if attempt < retries - 1:
                    await asyncio.sleep(1.0 * (2**attempt))
        raise RuntimeError(f"Failed fetching {url}: {last_exc}")

    async def discover_sets(self) -> list[SetSummary]:
        async with httpx.AsyncClient(timeout=25.0, follow_redirects=True) as client:
            html = await self._fetch_text(client, HOCG_TOP_URL)
        glossary = self.store.load_glossary()
        discovered = parse_top_sets(html, glossary)

        existing = {s.slug: s for s in self.store.load_manifest()}
        merged: list[SetSummary] = []
        for s in discovered:
            if s.slug in existing:
                old = existing[s.slug]
                merged.append(
                    old.model_copy(
                        update={
                            "code": s.code,
                            "title_jp": s.title_jp,
                            "title_zh": s.title_zh or old.title_zh,
                            "category": s.category,
                        }
                    )
                )
            else:
                merged.append(s)
        self.store.save_manifest(merged)
        return merged

    async def sync_set(
        self,
        slug: str,
        mode: str = "full",
        progress: ProgressCallback = None,
        client: Optional[httpx.AsyncClient] = None,
    ) -> dict:
        owns_client = client is None
        if client is None:
            client = httpx.AsyncClient(timeout=25.0, follow_redirects=True)
        try:
            manifest = self.store.load_manifest()
            m_map = {s.slug: s for s in manifest}
            if slug not in m_map:
                # Try discovering first
                manifest = await self.discover_sets()
                m_map = {s.slug: s for s in manifest}
            summary = m_map.get(slug) or SetSummary(
                slug=slug, code=slug.upper(), title_jp=slug, category="extra"
            )

            if progress:
                progress("listing", 0, 1, f"正在抓取 {summary.code} 卡片列表與價格…")

            listing_url = f"{BASE_URL}/sell/hocg/s/{slug}"
            html = await self._fetch_text(client, listing_url)
            ts = now_iso()
            variants, cover_image = parse_set_listing(html, slug, updated_at=ts)

            existing_set = self.store.load_set(slug)
            if not cover_image and existing_set:
                cover_image = existing_set.cover_image

            set_data = SetData(
                slug=slug,
                code=summary.code,
                title_jp=summary.title_jp,
                title_zh=summary.title_zh,
                category=summary.category,
                cover_image=cover_image,
                variants=variants,
                synced_at=ts if mode == "full" else (existing_set.synced_at if existing_set else ts),
                price_updated_at=ts,
            )
            self.store.save_set(set_data)

            # Record daily price snapshot
            self.store.record_price_snapshots(
                [(v.card_id, v.rarity, v.price_jpy) for v in variants if v.price_jpy > 0]
            )

            unique_ids: dict[str, CardVariant] = {}
            for v in variants:
                # Prefer non-parallel base rarity variant for spec fetch
                if v.card_id not in unique_ids or (
                    unique_ids[v.card_id].variant_label and not v.variant_label
                ):
                    unique_ids[v.card_id] = v

            fetched_specs = 0
            failed_specs = 0
            if mode == "full":
                existing_specs = self.store.load_card_specs()
                to_fetch = [v for cid, v in unique_ids.items() if cid not in existing_specs]
                total = len(to_fetch)
                if total > 0:
                    sem = asyncio.Semaphore(self.concurrency)
                    new_specs: dict[str, CardSpec] = {}
                    done = 0

                    async def _fetch_one(variant: CardVariant) -> None:
                        nonlocal done, fetched_specs, failed_specs
                        async with sem:
                            if self.delay_seconds > 0:
                                await asyncio.sleep(self.delay_seconds)
                            try:
                                c_html = await self._fetch_text(client, variant.yuyutei_url)
                                spec = parse_card_detail(
                                    c_html,
                                    card_id=variant.card_id,
                                    name_jp=variant.name_jp,
                                    source_url=variant.yuyutei_url,
                                    updated_at=ts,
                                )
                                new_specs[variant.card_id] = spec
                                fetched_specs += 1
                            except Exception:
                                failed_specs += 1
                            finally:
                                done += 1
                                if progress and (done % 5 == 0 or done == total):
                                    progress(
                                        "details",
                                        done,
                                        total,
                                        f"{summary.code} 抓取規格 {done}/{total} ({variant.card_id})",
                                    )

                    await asyncio.gather(*(_fetch_one(v) for v in to_fetch))
                    self.store.upsert_card_specs(new_specs)

            # Update manifest
            manifest = self.store.load_manifest()
            updated_manifest: list[SetSummary] = []
            found = False
            for s in manifest:
                if s.slug == slug:
                    found = True
                    updated_manifest.append(
                        s.model_copy(
                            update={
                                "cover_image": cover_image or s.cover_image,
                                "card_count": len(variants),
                                "unique_card_count": len(unique_ids),
                                "synced_at": set_data.synced_at,
                                "price_updated_at": set_data.price_updated_at,
                                "synced": True,
                            }
                        )
                    )
                else:
                    updated_manifest.append(s)
            if not found:
                updated_manifest.append(
                    SetSummary(
                        slug=slug,
                        code=summary.code,
                        title_jp=summary.title_jp,
                        title_zh=summary.title_zh,
                        category=summary.category,
                        cover_image=cover_image,
                        card_count=len(variants),
                        unique_card_count=len(unique_ids),
                        synced_at=set_data.synced_at,
                        price_updated_at=set_data.price_updated_at,
                        synced=True,
                    )
                )
            self.store.save_manifest(updated_manifest)

            return {
                "slug": slug,
                "code": summary.code,
                "variants": len(variants),
                "unique_cards": len(unique_ids),
                "fetched_specs": fetched_specs,
                "failed_specs": failed_specs,
            }
        finally:
            if owns_client:
                await client.aclose()

    async def sync_all(
        self,
        mode: str = "full",
        slugs: Optional[list[str]] = None,
        progress: ProgressCallback = None,
    ) -> dict:
        manifest = await self.discover_sets()
        target_slugs = slugs or [s.slug for s in manifest]
        results: list[dict] = []
        errors: list[dict] = []
        rate_limited = False
        total = len(target_slugs)

        async with httpx.AsyncClient(timeout=25.0, follow_redirects=True) as client:
            for idx, slug in enumerate(target_slugs, 1):
                if progress:
                    progress("set", idx - 1, total, f"[{idx}/{total}] 開始同步 {slug}…")
                try:
                    res = await self.sync_set(
                        slug,
                        mode=mode,
                        progress=lambda ph, c, t, msg, i=idx: progress(
                            ph, i - 1, total, f"[{i}/{total}] {msg}"
                        )
                        if progress
                        else None,
                        client=client,
                    )
                    results.append(res)
                except RateLimitError as exc:
                    rate_limited = True
                    errors.append({"slug": slug, "error": str(exc)})
                    if progress:
                        progress("rate_limited", idx - 1, total, str(exc))
                    break
                except Exception as exc:
                    errors.append({"slug": slug, "error": str(exc)})
                    if progress:
                        progress("error", idx - 1, total, f"[{idx}/{total}] {slug} 失敗：{exc}")
                if self.delay_seconds > 0 and idx < total:
                    await asyncio.sleep(self.delay_seconds)

        if progress and not rate_limited:
            progress("done", total, total, f"同步完成：{len(results)}/{total} 系列")

        return {
            "total_sets": total,
            "synced_sets": len(results),
            "rate_limited": rate_limited,
            "errors": errors,
            "total_fetched_specs": sum(r.get("fetched_specs", 0) for r in results),
            "total_variants": sum(r.get("variants", 0) for r in results),
            "details": results,
        }
