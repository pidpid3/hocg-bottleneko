from __future__ import annotations

import asyncio
import re
from typing import Callable, Optional

import httpx
from bs4 import BeautifulSoup, Tag

from backend.glossary import translate_set_title, translate_tags
from backend.models import (
    CardSpec,
    CardTranslation,
    CardVariant,
    SetCategory,
    SetData,
    SetSummary,
)
from backend.storage import Storage, now_iso, storage as default_storage

OFFICIAL_BASE = "https://hololive-official-cardgame.com"
OFFICIAL_CARDLIST_URL = f"{OFFICIAL_BASE}/cardlist/"
OFFICIAL_SEARCH_EX_URL = f"{OFFICIAL_BASE}/cardlist/cardsearch_ex"
COMMUNITY_CARDS_URL = (
    "https://raw.githubusercontent.com/H2KFORGIVEN/hololive-cardgame-fanmade/main/web/data/cards.json"
)

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

ProgressCallback = Optional[Callable[[str, int, int, str], None]]


def _exp_to_slug_and_cat(exp: str) -> tuple[str, SetCategory]:
    el = exp.lower()
    if el == "hpr":
        return "promo-100", "promo"
    if el.startswith("hbp"):
        return el, "booster"
    if el.startswith("hsd"):
        return el, "starter"
    if el.startswith(("heb", "hys")):
        return el, "extra"
    if el.startswith("hbd"):
        return "promo-hbd20", "promo"
    if el.startswith("hy"):
        return "yell01", "yell"
    return el, "extra"


def _clean_elem_text(el: Tag) -> str:
    clone = BeautifulSoup(str(el), "lxml")
    for br in clone.find_all("br"):
        br.replace_with("\n")
    for img in clone.find_all("img"):
        alt = str(img.get("alt", "")).strip()
        if alt:
            img.replace_with(f"[{alt}]")
        else:
            img.replace_with("")
    raw = clone.get_text()
    lines = [re.sub(r"[ \t\r\f\v]+", " ", ln).strip() for ln in raw.split("\n")]
    return "\n".join(ln for ln in lines if ln).strip()


def _parse_int(val: str) -> Optional[int]:
    m = re.search(r"\d+", val or "")
    return int(m.group(0)) if m else None


def parse_official_expansions(html: str) -> list[tuple[str, str]]:
    soup = BeautifulSoup(html, "lxml")
    seen: set[str] = set()
    out: list[tuple[str, str]] = []
    for opt in soup.find_all("option"):
        val = str(opt.get("value", "")).strip()
        if not val or val in seen:
            continue
        if not val.startswith(("hBP", "hSD", "hEB", "hYS", "hPR", "hBD")):
            continue
        if val == "hSD2025summer":
            continue
        label = re.sub(r"\s+", " ", opt.get_text(" ", strip=True))
        seen.add(val)
        out.append((val, label))
    return out


def parse_official_page(
    html: str,
    set_slug: str,
    updated_at: Optional[str] = None,
) -> list[tuple[CardSpec, CardVariant]]:
    ts = updated_at or now_iso()
    soup = BeautifulSoup(html, "lxml")
    results: list[tuple[CardSpec, CardVariant]] = []

    for idx, li in enumerate(soup.select("li.ex-item")):
        num_el = li.select_one("p.number")
        card_id = num_el.get_text(strip=True) if num_el else ""
        if not card_id:
            continue
        name_el = li.select_one("p.name")
        name_jp = re.sub(r"\s+", " ", name_el.get_text(" ", strip=True)) if name_el else card_id

        img = li.select_one("div.img img")
        img_src = str(img.get("src", "")).strip() if img else ""
        if img_src.startswith("/"):
            img_url = OFFICIAL_BASE + img_src
        else:
            img_url = img_src

        link = li.select_one("a[href]")
        href = str(link.get("href", "")).strip() if link else ""
        m_id = re.search(r"id=(\d+)", href)
        item_id = m_id.group(1) if m_id else f"off-{card_id}-{idx}"
        source_url = (OFFICIAL_BASE + href) if href.startswith("/") else href

        fields: dict[str, str] = {}
        baton_pass = ""
        color = ""
        text_parts: list[str] = []
        for dl in li.select("dl"):
            dts = dl.find_all("dt", recursive=False)
            dds = dl.find_all("dd", recursive=False)
            for dt, dd in zip(dts, dds):
                k = re.sub(r"\s+", " ", dt.get_text(" ", strip=True))
                if k == "色":
                    alts = [str(im.get("alt", "")).strip() for im in dd.find_all("img")]
                    alts = [a for a in alts if a]
                    color = "".join(alts) if alts else dd.get_text(" ", strip=True)
                elif k == "バトンタッチ":
                    imgs = dd.find_all("img")
                    baton_pass = str(len(imgs)) if imgs else dd.get_text(" ", strip=True)
                elif k == "能力テキスト":
                    cleaned_txt = _clean_elem_text(dd)
                    if cleaned_txt:
                        text_parts.append(cleaned_txt)
                else:
                    fields[k] = re.sub(r"\s+", " ", dd.get_text(" ", strip=True))

        raw_type = fields.get("カードタイプ", "")
        card_type = raw_type
        support_type = ""
        if "・" in raw_type and raw_type.startswith("サポート"):
            card_type, support_type = raw_type.split("・", 1)
        elif raw_type.startswith("サポート"):
            card_type = "サポート"
            support_type = fields.get("サポートの種類", "")

        tags_raw = fields.get("タグ", "")
        tags = [f"#{p.strip()}" for p in tags_raw.split("#") if p.strip()]
        rarity = fields.get("レアリティ", "")

        effect_parts: list[str] = []
        arts_parts: list[str] = []
        oshi_parts: list[str] = []
        oshi_sp_parts: list[str] = []

        txt_container = li.select_one("div.txt") or li
        for block_div in txt_container.find_all("div", recursive=False):
            classes = set(block_div.get("class") or [])
            if "info" in classes or "txtarea-Btn" in classes or "extra" in classes:
                continue
            if not (classes & {"sp", "oshi", "stage", "keyword", "arts", "skill"}):
                continue

            ps = block_div.find_all("p", recursive=False)
            if not ps:
                continue
            head = re.sub(r"\s+", " ", ps[0].get_text(" ", strip=True))
            body = "\n".join(_clean_elem_text(p) for p in ps[1:]).strip()
            if not body:
                continue

            if "arts" in classes or head == "アーツ":
                arts_parts.append(body)
            elif ("sp" in classes and "skill" in classes) or "SP" in head or "推しスキルSP" in head:
                oshi_sp_parts.append(body)
            elif "stage" in classes or "推しステージスキル" in head:
                oshi_parts.append(
                    body if body.startswith("推しステージスキル") else f"推しステージスキル {body}"
                )
            elif "oshi" in classes or "推し" in head:
                oshi_parts.append(body)
            elif "keyword" in classes:
                effect_parts.append(body)
            elif any(kw in head for kw in ("コラボエフェクト", "ブルームエフェクト", "ギフト")):
                effect_parts.append(f"【{head}】\n{body}")
            elif any(kw in head for kw in ("テキスト", "能力", "効果")):
                if card_type == "ホロメン":
                    effect_parts.append(body)
                else:
                    text_parts.append(body)
            else:
                text_parts.append(f"{head}\n{body}" if head else body)

        extra_el = li.select_one("div.extra")
        extra_jp = ""
        if extra_el:
            eps = extra_el.find_all("p", recursive=False)
            extra_jp = "\n".join(_clean_elem_text(p) for p in eps[1:]).strip() if len(eps) > 1 else ""
        unlimited = "何枚でも入れられる" in extra_jp

        spec = CardSpec(
            card_id=card_id,
            name_jp=name_jp,
            card_type=card_type,
            color=color,
            bloom_stage=fields.get("Bloomレベル", ""),
            hp=_parse_int(fields.get("HP", "")),
            life=_parse_int(fields.get("LIFE", "") or fields.get("ライフ", "")),
            effect_jp="\n".join(effect_parts),
            arts_jp="\n".join(arts_parts),
            oshi_skill_jp="\n".join(oshi_parts),
            oshi_sp_skill_jp="\n".join(oshi_sp_parts),
            support_type=support_type,
            text_jp="\n".join(text_parts),
            tags=tags,
            baton_pass=baton_pass,
            extra_jp=extra_jp,
            unlimited_copies=unlimited,
            source_url=source_url,
            updated_at=ts,
        )

        variant = CardVariant(
            item_id=item_id,
            set_slug=set_slug,
            card_id=card_id,
            name_jp=name_jp,
            rarity=rarity,
            variant_label="",
            price_jpy=0,
            stock_text="待更新遊々亭價格",
            in_stock=False,
            thumb_url=img_url,
            image_url=img_url,
            yuyutei_url=f"https://yuyu-tei.jp/sell/hocg/s/{set_slug}",
            updated_at=ts,
        )
        results.append((spec, variant))

    return results


async def sync_official_all(
    store: Optional[Storage] = None,
    progress: ProgressCallback = None,
) -> dict:
    st = store or default_storage
    glossary = st.load_glossary()
    ts = now_iso()

    async with httpx.AsyncClient(
        headers={"User-Agent": USER_AGENT},
        timeout=25.0,
        follow_redirects=True,
    ) as client:
        top_html = (await client.get(OFFICIAL_CARDLIST_URL)).text
        exps = parse_official_expansions(top_html)
        if not exps:
            raise RuntimeError("無法從官方卡表取得系列清單")

        existing_specs = st.load_card_specs()
        existing_manifest = {s.slug: s for s in st.load_manifest()}
        new_specs: dict[str, CardSpec] = {}
        sets_variants: dict[str, list[CardVariant]] = {}
        sets_meta: dict[str, tuple[str, str, SetCategory]] = {}

        total = len(exps)
        for idx, (exp_code, exp_label) in enumerate(exps, 1):
            slug, cat = _exp_to_slug_and_cat(exp_code)
            title_jp = re.sub(r"^(ブースターパック|エクストラブースター|ライブスタートデッキ|スタートデッキ)\s*", "", exp_label).strip("「」 ")
            if not title_jp:
                title_jp = exp_label
            sets_meta.setdefault(slug, (exp_code, title_jp, cat))
            if progress:
                progress("official", idx - 1, total, f"[{idx}/{total}] 抓取官方卡表 {exp_code}…")

            seen_page_sigs: set[str] = set()
            for page in range(1, 30):
                await asyncio.sleep(0.08)
                r = await client.get(
                    OFFICIAL_SEARCH_EX_URL,
                    params={"expansion": exp_code, "view": "text", "page": page},
                )
                if r.status_code != 200 or not r.text.strip():
                    break
                items = parse_official_page(r.text, set_slug=slug, updated_at=ts)
                if not items:
                    break
                sig = ",".join(v.item_id for _, v in items)
                if sig in seen_page_sigs:
                    break
                seen_page_sigs.add(sig)
                for sp, var in items:
                    # Merge: prefer richer/newly fetched non-empty official fields
                    prev = new_specs.get(sp.card_id) or existing_specs.get(sp.card_id)
                    if prev is None:
                        new_specs[sp.card_id] = sp
                    else:
                        merged = prev.model_copy(
                            update={
                                "card_type": sp.card_type or prev.card_type,
                                "color": sp.color or prev.color,
                                "bloom_stage": sp.bloom_stage or prev.bloom_stage,
                                "hp": sp.hp if sp.hp is not None else prev.hp,
                                "life": sp.life if sp.life is not None else prev.life,
                                "effect_jp": sp.effect_jp or prev.effect_jp,
                                "arts_jp": sp.arts_jp or prev.arts_jp,
                                "oshi_skill_jp": sp.oshi_skill_jp or prev.oshi_skill_jp,
                                "oshi_sp_skill_jp": sp.oshi_sp_skill_jp or prev.oshi_sp_skill_jp,
                                "support_type": sp.support_type or prev.support_type,
                                "text_jp": sp.text_jp or prev.text_jp,
                                "tags": sp.tags or prev.tags,
                                "baton_pass": sp.baton_pass or prev.baton_pass,
                                "extra_jp": sp.extra_jp or prev.extra_jp,
                                "unlimited_copies": prev.unlimited_copies or sp.unlimited_copies,
                            }
                        )
                        new_specs[sp.card_id] = merged
                    sets_variants.setdefault(slug, []).append(var)

        st.upsert_card_specs(new_specs)

        # Save official variants for sets that do NOT yet have Yuyu-tei priced variants
        manifest_out: list[SetSummary] = list(existing_manifest.values())
        m_index = {s.slug: i for i, s in enumerate(manifest_out)}
        sets_filled = 0

        for slug, variants in sets_variants.items():
            # Deduplicate by (card_id, rarity, item_id)
            seen_v: set[str] = set()
            dedup_v: list[CardVariant] = []
            for v in variants:
                key = f"{v.card_id}|{v.rarity}|{v.item_id}"
                if key not in seen_v:
                    seen_v.add(key)
                    dedup_v.append(v)

            existing_sd = st.load_set(slug)
            has_yuyutei_prices = bool(
                existing_sd and any(v.price_jpy > 0 for v in existing_sd.variants)
            )
            exp_code, title_jp, cat = sets_meta[slug]
            title_zh = translate_set_title(title_jp, glossary)
            cover = next((v.image_url for v in dedup_v if v.rarity in ("OSR", "OUR", "RR", "SEC") and v.image_url), "")
            if not cover and dedup_v:
                cover = dedup_v[0].image_url

            if not has_yuyutei_prices:
                sd = SetData(
                    slug=slug,
                    code=exp_code,
                    title_jp=existing_sd.title_jp if existing_sd and existing_sd.title_jp else title_jp,
                    title_zh=existing_sd.title_zh if existing_sd and existing_sd.title_zh else title_zh,
                    category=existing_sd.category if existing_sd else cat,
                    cover_image=cover,
                    variants=dedup_v,
                    synced_at=ts,
                    price_updated_at=existing_sd.price_updated_at if existing_sd else None,
                )
                st.save_set(sd)
                sets_filled += 1
                unique_cnt = len({v.card_id for v in dedup_v})
                summary = SetSummary(
                    slug=slug,
                    code=sd.code,
                    title_jp=sd.title_jp,
                    title_zh=sd.title_zh,
                    category=sd.category,
                    cover_image=cover,
                    card_count=len(dedup_v),
                    unique_card_count=unique_cnt,
                    synced_at=ts,
                    price_updated_at=sd.price_updated_at,
                    synced=True,
                )
                if slug in m_index:
                    manifest_out[m_index[slug]] = summary
                else:
                    m_index[slug] = len(manifest_out)
                    manifest_out.append(summary)

        st.save_manifest(manifest_out)

    if progress:
        progress("official_done", total, total, f"官方卡表同步完成：{len(new_specs)} 張唯一卡片")

    return {
        "expansions": len(exps),
        "unique_specs_updated": len(new_specs),
        "sets_filled_with_official": sets_filled,
    }


def _fmt_skill_zh(obj: dict | None, prefix: str = "") -> str:
    if not isinstance(obj, dict):
        return ""
    hp = obj.get("holoPower")
    name = str(obj.get("name") or "").strip()
    eff = obj.get("effect")
    eff_zh = eff.get("zh-TW", "") if isinstance(eff, dict) else ""
    parts: list[str] = []
    head = ""
    if hp is not None:
        head += f"Holo Power:{hp} "
    if prefix:
        head += f"{prefix} "
    if name:
        head += name
    if head.strip():
        parts.append(head.strip())
    if eff_zh:
        parts.append(eff_zh.strip())
    return "\n".join(parts).strip()


def _fmt_art_zh(obj: dict | None) -> str:
    if not isinstance(obj, dict):
        return ""
    name = str(obj.get("name") or "").strip()
    dmg = obj.get("damage")
    eff = obj.get("effect")
    eff_zh = eff.get("zh-TW", "") if isinstance(eff, dict) else ""
    header = " ".join(x for x in [name, str(dmg) if dmg is not None else ""] if x).strip()
    lines = []
    if header:
        lines.append(header)
    if eff_zh:
        lines.append(eff_zh.strip())
    return "\n".join(lines).strip()


def import_community_translations(store: Optional[Storage] = None) -> dict:
    """Import curated zh-TW translations from H2KFORGIVEN/hololive-cardgame-fanmade."""
    st = store or default_storage
    glossary = st.load_glossary()
    members_map = glossary.get("members", {})
    terms_map = glossary.get("terms", {})

    r = httpx.get(COMMUNITY_CARDS_URL, headers={"User-Agent": USER_AGENT}, timeout=30.0)
    r.raise_for_status()
    items = r.json()
    if not isinstance(items, list):
        return {"imported": 0, "skipped_manual": 0}

    specs = st.load_card_specs()
    existing = st.load_translations()
    ts = now_iso()
    imported = 0
    skipped_manual = 0

    for c in items:
        cid = str(c.get("id") or "").strip()
        if not cid or cid not in specs:
            continue
        cur = existing.get(cid)
        if cur and cur.source == "manual":
            skipped_manual += 1
            continue
        sp = specs[cid]

        # Official Traditional Chinese talent name via glossary first
        name_jp = sp.name_jp or str(c.get("name") or "")
        name_zh = members_map.get(name_jp, name_jp)

        oshi_skill_zh = _fmt_skill_zh(c.get("oshiSkill"))
        oshi_sp_skill_zh = _fmt_skill_zh(c.get("spSkill"), prefix="SP")

        eff_parts: list[str] = []
        for key, tag in [
            ("effectC", "【聯動效果】"),
            ("effectB", "【Bloom 效果】"),
            ("effectG", "【天賦】"),
        ]:
            blk = c.get(key)
            if isinstance(blk, dict):
                eff = blk.get("effect")
                ez = eff.get("zh-TW", "") if isinstance(eff, dict) else ""
                nm = str(blk.get("name") or "").strip()
                if ez or nm:
                    eff_parts.append(f"{tag}{nm}\n{ez}".strip())

        arts_parts = [p for p in [_fmt_art_zh(c.get("art1")), _fmt_art_zh(c.get("art2"))] if p]

        text_zh = ""
        for tkey in ("supportEffect", "yellEffect"):
            tval = c.get(tkey)
            if isinstance(tval, dict) and tval.get("zh-TW"):
                text_zh = str(tval["zh-TW"]).strip()
                break

        extra_zh = ""
        if sp.unlimited_copies:
            extra_zh = terms_map.get(
                "このホロメンはデッキに何枚でも入れられる。",
                "這張成員卡在牌組中可以放入任意張數。",
            )

        existing[cid] = CardTranslation(
            card_id=cid,
            name_zh=name_zh,
            effect_zh="\n".join(eff_parts),
            arts_zh="\n".join(arts_parts),
            oshi_skill_zh=oshi_skill_zh,
            oshi_sp_skill_zh=oshi_sp_skill_zh,
            text_zh=text_zh,
            extra_zh=extra_zh,
            tags_zh=translate_tags(sp.tags, glossary),
            source="auto",
            updated_at=ts,
        )
        imported += 1

    st.save_translations(existing)
    return {"imported": imported, "skipped_manual": skipped_manual}
