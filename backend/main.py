from __future__ import annotations

import asyncio
import json
import uuid
from pathlib import Path
from typing import Any, Literal, Optional

from fastapi import BackgroundTasks, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.drive_sync import DriveSync
from backend.meta_sync import compute_meta_summary, sync_banlist, sync_tournaments
from backend.official_sync import import_community_translations, sync_official_all
from backend.models import (
    AppSettings,
    CardRecord,
    CardSpec,
    CardTranslation,
    CardVariant,
    Deck,
    DeckValidation,
    SetData,
    SyncTaskStatus,
)
from backend.scraper import YuyuTeiScraper
from backend.storage import ROOT_DIR, Storage, now_iso, storage as default_storage
from backend.translator import CardTranslator

FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"


class SyncRequest(BaseModel):
    mode: Literal["full", "prices_only"] = "full"
    translate: bool = True
    slugs: Optional[list[str]] = None


class TranslationUpdate(BaseModel):
    name_zh: str = ""
    effect_zh: str = ""
    arts_zh: str = ""
    oshi_skill_zh: str = ""
    oshi_sp_skill_zh: str = ""
    text_zh: str = ""
    extra_zh: str = ""
    tags_zh: list[str] = Field(default_factory=list)


class DeckCreateOrUpdate(BaseModel):
    name: str
    oshi_card_id: Optional[str] = None
    main_cards: dict[str, int] = Field(default_factory=dict)
    yell_cards: dict[str, int] = Field(default_factory=dict)
    preferred_variants: dict[str, str] = Field(default_factory=dict)
    notes: str = ""


class CardBatchRequest(BaseModel):
    card_ids: list[str] = Field(default_factory=list)


class SettingsUpdate(BaseModel):
    translation_provider: Optional[Literal["free", "gemini", "openai"]] = None
    gemini_api_key: Optional[str] = None
    openai_api_key: Optional[str] = None
    currency_enabled: Optional[bool] = None
    currency_code: Optional[str] = None
    currency_rate: Optional[float] = None
    auto_sync_drive: Optional[bool] = None


def _mask_key(key: str) -> str:
    if not key:
        return ""
    if len(key) <= 8:
        return "••••••••"
    return f"{key[:4]}••••{key[-4:]}"


def _build_card_records_index(
    store: Storage,
) -> tuple[dict[str, list[CardVariant]], dict[str, CardSpec], dict[str, CardTranslation]]:
    all_sets = store.load_all_sets_data()
    all_variants_by_card: dict[str, list[CardVariant]] = {}
    for sd in all_sets.values():
        for v in sd.variants:
            all_variants_by_card.setdefault(v.card_id, []).append(v)
    # Sort each card's variants by price asc (nonzero first)
    for cid, vlist in all_variants_by_card.items():
        vlist.sort(key=lambda x: (x.price_jpy == 0, x.price_jpy, x.rarity))
    specs = store.load_card_specs()
    translations = store.load_translations()
    return all_variants_by_card, specs, translations


def _assemble_card_record(
    card_id: str,
    set_slug: str,
    variants: list[CardVariant],
    all_variants: list[CardVariant],
    spec: Optional[CardSpec],
    translation: Optional[CardTranslation],
) -> CardRecord:
    sorted_v = sorted(variants, key=lambda x: (x.price_jpy == 0, x.price_jpy, x.rarity))
    # Prefer a non-parallel variant image for primary thumbnail if available
    primary_v = next((v for v in sorted_v if not v.variant_label and "noimage" not in v.image_url), None)
    if not primary_v:
        primary_v = next((v for v in sorted_v if "noimage" not in v.image_url), sorted_v[0] if sorted_v else None)

    priced = [v.price_jpy for v in all_variants if v.price_jpy > 0]
    if not priced:
        priced = [v.price_jpy for v in sorted_v if v.price_jpy > 0]
    rarities = list(dict.fromkeys(v.rarity for v in sorted_v if v.rarity))
    in_stock = any(v.in_stock for v in sorted_v)
    name_jp = (spec.name_jp if spec and spec.name_jp else "") or (
        primary_v.name_jp if primary_v else card_id
    )

    return CardRecord(
        card_id=card_id,
        set_slug=set_slug,
        name_jp=name_jp,
        card_type=spec.card_type if spec else "",
        color=spec.color if spec else "",
        bloom_stage=spec.bloom_stage if spec else "",
        hp=spec.hp if spec else None,
        life=spec.life if spec else None,
        effect_jp=spec.effect_jp if spec else "",
        arts_jp=spec.arts_jp if spec else "",
        oshi_skill_jp=spec.oshi_skill_jp if spec else "",
        oshi_sp_skill_jp=spec.oshi_sp_skill_jp if spec else "",
        support_type=spec.support_type if spec else "",
        text_jp=spec.text_jp if spec else "",
        tags=spec.tags if spec else [],
        baton_pass=spec.baton_pass if spec else "",
        extra_jp=spec.extra_jp if spec else "",
        unlimited_copies=spec.unlimited_copies if spec else False,
        translation=translation,
        variants=sorted_v,
        all_variants=all_variants,
        min_price_jpy=min(priced) if priced else 0,
        max_price_jpy=max(priced) if priced else 0,
        rarities=rarities,
        primary_image_url=primary_v.image_url if primary_v else "",
        primary_thumb_url=primary_v.thumb_url if primary_v else "",
        in_stock=in_stock,
    )


def _card_search_text(rec: CardRecord) -> str:
    tr = rec.translation
    parts = [
        rec.card_id,
        rec.name_jp,
        rec.card_type,
        rec.color,
        rec.bloom_stage,
        rec.support_type,
        rec.effect_jp,
        rec.arts_jp,
        rec.oshi_skill_jp,
        rec.oshi_sp_skill_jp,
        rec.text_jp,
        rec.extra_jp,
        " ".join(rec.tags),
    ]
    if tr:
        parts.extend(
            [
                tr.name_zh,
                tr.effect_zh,
                tr.arts_zh,
                tr.oshi_skill_zh,
                tr.oshi_sp_skill_zh,
                tr.text_zh,
                tr.extra_zh,
                " ".join(tr.tags_zh),
            ]
        )
    return " ".join(p for p in parts if p).lower()


def validate_deck(deck: Deck, store: Storage) -> DeckValidation:
    all_variants_by_card, specs, _ = _build_card_records_index(store)
    errors: list[str] = []
    warnings: list[str] = []

    oshi_count = 1 if deck.oshi_card_id else 0
    main_count = sum(v for v in deck.main_cards.values() if v > 0)
    yell_count = sum(v for v in deck.yell_cards.values() if v > 0)

    if oshi_count != 1:
        errors.append(f"主推成員需剛好 1 張（目前 {oshi_count} 張）")
    if main_count != 50:
        errors.append(f"主牌組需剛好 50 張（目前 {main_count} 張）")
    if yell_count != 20:
        errors.append(f"應援牌組需剛好 20 張（目前 {yell_count} 張）")

    def _pick_price(card_id: str) -> int:
        vlist = all_variants_by_card.get(card_id, [])
        if not vlist:
            return 0
        pref = deck.preferred_variants.get(card_id)
        if pref:
            for v in vlist:
                if f"{v.set_slug}/{v.item_id}" == pref or v.rarity == pref:
                    return v.price_jpy
        priced = [v.price_jpy for v in vlist if v.price_jpy > 0]
        return min(priced) if priced else 0

    total_price = 0
    color_dist: dict[str, int] = {}
    bloom_dist: dict[str, int] = {}
    type_dist: dict[str, int] = {}

    if deck.oshi_card_id:
        total_price += _pick_price(deck.oshi_card_id)
        sp = specs.get(deck.oshi_card_id)
        if sp and sp.card_type and sp.card_type != "推しホロメン":
            errors.append(f"主推欄位中的 {deck.oshi_card_id} 不是推しホロメン（目前為 {sp.card_type}）")

    for cid, qty in deck.main_cards.items():
        if qty <= 0:
            continue
        sp = specs.get(cid)
        total_price += _pick_price(cid) * qty
        if sp:
            if sp.card_type == "推しホロメン":
                errors.append(f"{cid} 為推しホロメン，不能放入主牌組")
            if sp.card_type == "エール":
                errors.append(f"{cid} 為エール，請放入應援牌組")
            if qty > 4 and not sp.unlimited_copies:
                errors.append(f"{sp.name_jp or cid} ({cid}) 超過 4 張上限（目前 {qty} 張）")
            if sp.color:
                color_dist[sp.color] = color_dist.get(sp.color, 0) + qty
            if sp.bloom_stage:
                bloom_dist[sp.bloom_stage] = bloom_dist.get(sp.bloom_stage, 0) + qty
            if sp.card_type:
                type_dist[sp.card_type] = type_dist.get(sp.card_type, 0) + qty
        else:
            if qty > 4:
                warnings.append(f"{cid} 尚未取得規格資料，請確認是否允許超過 4 張（目前 {qty} 張）")

    for cid, qty in deck.yell_cards.items():
        if qty <= 0:
            continue
        total_price += _pick_price(cid) * qty
        sp = specs.get(cid)
        if sp and sp.card_type and sp.card_type != "エール":
            errors.append(f"{cid} 不是應援卡（目前為 {sp.card_type}），不能放入應援牌組")
        if sp and sp.color:
            color_dist[sp.color] = color_dist.get(sp.color, 0) + qty

    # Official banlist check
    banlist_path = store.data_dir / "banlist.json"
    if banlist_path.exists():
        try:
            bl = json.loads(banlist_path.read_text(encoding="utf-8"))
            counts: dict[str, int] = {}
            if deck.oshi_card_id:
                counts[deck.oshi_card_id] = counts.get(deck.oshi_card_id, 0) + 1
            for cid, qty in deck.main_cards.items():
                if qty > 0:
                    counts[cid] = counts.get(cid, 0) + qty
            for cid, qty in deck.yell_cards.items():
                if qty > 0:
                    counts[cid] = counts.get(cid, 0) + qty
            for item in bl.get("forbidden") or []:
                cid = item.get("card_id", "")
                if counts.get(cid, 0) > 0:
                    errors.append(f"{item.get('name_zh') or cid} ({cid}) 為官方禁止卡，不可放入牌組")
            for item in bl.get("limited") or []:
                cid = item.get("card_id", "")
                qty = counts.get(cid, 0)
                if qty > 1:
                    errors.append(
                        f"{item.get('name_zh') or cid} ({cid}) 為官方限制卡，最多僅可放入 1 張（目前 {qty} 張）"
                    )
        except Exception:
            pass

    return DeckValidation(
        deck_id=deck.id,
        valid=len(errors) == 0,
        oshi_count=oshi_count,
        main_count=main_count,
        yell_count=yell_count,
        errors=errors,
        warnings=warnings,
        total_price_jpy=total_price,
        color_distribution=color_dist,
        bloom_distribution=bloom_dist,
        type_distribution=type_dist,
    )


def create_app(store: Optional[Storage] = None) -> FastAPI:
    st = store or default_storage
    scraper = YuyuTeiScraper(st)
    translator = CardTranslator(st)
    gdrive = DriveSync(st)
    tasks: dict[str, SyncTaskStatus] = {}

    app = FastAPI(title="HOCG BottleNeko (Personal)", version="1.0.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def _new_task(kind: str, message: str) -> SyncTaskStatus:
        tid = uuid.uuid4().hex[:10]
        t = SyncTaskStatus(
            task_id=tid,
            kind=kind,
            status="running",
            phase="starting",
            message=message,
            started_at=now_iso(),
        )
        tasks[tid] = t
        return t

    def _log(task: SyncTaskStatus, phase: str, cur: int, tot: int, msg: str) -> None:
        task.phase = phase
        task.current = cur
        task.total = tot
        task.message = msg
        if not task.logs or task.logs[-1] != msg:
            task.logs.append(msg)
            if len(task.logs) > 200:
                task.logs = task.logs[-200:]

    def _maybe_auto_push(bg: BackgroundTasks) -> None:
        if st.load_settings().auto_sync_drive:
            def _push_safe() -> None:
                try:
                    gdrive.push_to_drive()
                except Exception:
                    pass
            bg.add_task(_push_safe)

    @app.get("/api/health")
    def health() -> dict[str, Any]:
        manifest = st.load_manifest()
        specs = st.load_card_specs()
        translations = st.load_translations()
        return {
            "ok": True,
            "sets_total": len(manifest),
            "sets_synced": sum(1 for s in manifest if s.synced),
            "unique_cards": len(specs),
            "translated_cards": len(translations),
            "manual_translations": sum(1 for t in translations.values() if t.source == "manual"),
        }

    @app.get("/api/sets")
    def list_sets(
        category: Optional[str] = None,
        q: Optional[str] = None,
    ) -> dict[str, Any]:
        manifest = st.load_manifest()
        if category and category != "all":
            manifest = [s for s in manifest if s.category == category]
        if q:
            ql = q.strip().lower()
            manifest = [
                s
                for s in manifest
                if ql in s.slug.lower()
                or ql in s.code.lower()
                or ql in s.title_jp.lower()
                or ql in (s.title_zh or "").lower()
            ]
        return {"sets": [s.model_dump() for s in manifest]}

    @app.get("/api/sets/{slug}")
    def get_set(slug: str) -> dict[str, Any]:
        sd: Optional[SetData] = st.load_set(slug)
        manifest = {s.slug: s for s in st.load_manifest()}
        summary = manifest.get(slug)
        if not sd:
            if not summary:
                raise HTTPException(status_code=404, detail="找不到此系列")
            return {"set": summary.model_dump(), "cards": []}

        all_variants_by_card, specs, translations = _build_card_records_index(st)
        grouped: dict[str, list[CardVariant]] = {}
        order: list[str] = []
        for v in sd.variants:
            if v.card_id not in grouped:
                grouped[v.card_id] = []
                order.append(v.card_id)
            grouped[v.card_id].append(v)

        cards = [
            _assemble_card_record(
                cid,
                slug,
                grouped[cid],
                all_variants_by_card.get(cid, grouped[cid]),
                specs.get(cid),
                translations.get(cid),
            )
            for cid in order
        ]
        summary_out = summary.model_dump() if summary else {
            "slug": sd.slug,
            "code": sd.code,
            "title_jp": sd.title_jp,
            "title_zh": sd.title_zh,
            "category": sd.category,
            "cover_image": sd.cover_image,
            "card_count": len(sd.variants),
            "unique_card_count": len(cards),
            "synced_at": sd.synced_at,
            "price_updated_at": sd.price_updated_at,
            "synced": True,
        }
        return {"set": summary_out, "cards": [c.model_dump() for c in cards]}

    @app.get("/api/cards/search")
    def search_cards(
        q: str = "",
        match: Literal["and", "or"] = "and",
        set_slug: Optional[str] = None,
        card_type: Optional[str] = None,
        color: Optional[str] = None,
        bloom_stage: Optional[str] = None,
        support_type: Optional[str] = None,
        rarity: Optional[str] = None,
        tag: Optional[str] = None,
        min_hp: Optional[int] = None,
        max_hp: Optional[int] = None,
        min_price: Optional[int] = None,
        max_price: Optional[int] = None,
        in_stock_only: bool = False,
        sort: str = "card_id",
        limit: int = Query(default=60, ge=1, le=500),
        offset: int = Query(default=0, ge=0),
    ) -> dict[str, Any]:
        all_variants_by_card, specs, translations = _build_card_records_index(st)
        tokens = [t.lower() for t in q.split() if t.strip()]

        records: list[CardRecord] = []
        for cid, all_v in all_variants_by_card.items():
            if set_slug:
                scoped_v = [v for v in all_v if v.set_slug == set_slug]
                if not scoped_v:
                    continue
                display_slug = set_slug
            else:
                scoped_v = all_v
                display_slug = all_v[0].set_slug if all_v else ""
            rec = _assemble_card_record(
                cid, display_slug, scoped_v, all_v, specs.get(cid), translations.get(cid)
            )
            if card_type and rec.card_type != card_type:
                continue
            if color and rec.color != color:
                continue
            if bloom_stage and rec.bloom_stage != bloom_stage:
                continue
            if support_type and rec.support_type != support_type:
                continue
            if rarity and rarity not in rec.rarities:
                continue
            if tag and not any(tag.lower() in t.lower() for t in rec.tags):
                continue
            if min_hp is not None and (rec.hp is None or rec.hp < min_hp):
                continue
            if max_hp is not None and (rec.hp is None or rec.hp > max_hp):
                continue
            if min_price is not None and rec.min_price_jpy < min_price:
                continue
            if max_price is not None and (rec.min_price_jpy == 0 or rec.min_price_jpy > max_price):
                continue
            if in_stock_only and not rec.in_stock:
                continue
            if tokens:
                hay = _card_search_text(rec)
                if match == "and":
                    if not all(tk in hay for tk in tokens):
                        continue
                else:
                    if not any(tk in hay for tk in tokens):
                        continue
            records.append(rec)

        if sort == "price_asc":
            records.sort(key=lambda r: (r.min_price_jpy == 0, r.min_price_jpy, r.card_id))
        elif sort == "price_desc":
            records.sort(key=lambda r: (-r.max_price_jpy, r.card_id))
        elif sort == "hp_desc":
            records.sort(key=lambda r: (-(r.hp or 0), r.card_id))
        else:
            records.sort(key=lambda r: r.card_id)

        total = len(records)
        sliced = records[offset : offset + limit]
        return {
            "total": total,
            "offset": offset,
            "limit": limit,
            "cards": [c.model_dump() for c in sliced],
        }

    @app.get("/api/cards/{card_id:path}")
    def get_card(card_id: str) -> dict[str, Any]:
        all_variants_by_card, specs, translations = _build_card_records_index(st)
        all_v = all_variants_by_card.get(card_id)
        spec = specs.get(card_id)
        if not all_v and not spec:
            raise HTTPException(status_code=404, detail="找不到此卡片")
        variants = all_v or []
        rec = _assemble_card_record(
            card_id,
            variants[0].set_slug if variants else "",
            variants,
            variants,
            spec,
            translations.get(card_id),
        )
        hist = st.load_price_history()
        price_history: dict[str, list[dict[str, Any]]] = {}
        prefix = f"{card_id}|"
        for k, pts in hist.items():
            if k.startswith(prefix):
                rarity = k[len(prefix) :]
                price_history[rarity] = pts
        return {"card": rec.model_dump(), "price_history": price_history}

    @app.put("/api/translations/{card_id:path}")
    def update_translation(
        card_id: str,
        payload: TranslationUpdate,
        bg: BackgroundTasks,
    ) -> dict[str, Any]:
        tr = CardTranslation(
            card_id=card_id,
            name_zh=payload.name_zh.strip(),
            effect_zh=payload.effect_zh.strip(),
            arts_zh=payload.arts_zh.strip(),
            oshi_skill_zh=payload.oshi_skill_zh.strip(),
            oshi_sp_skill_zh=payload.oshi_sp_skill_zh.strip(),
            text_zh=payload.text_zh.strip(),
            extra_zh=payload.extra_zh.strip(),
            tags_zh=[t.strip() for t in payload.tags_zh if t.strip()],
            source="manual",
            updated_at=now_iso(),
        )
        st.upsert_translation(tr, allow_overwrite_manual=True)
        _maybe_auto_push(bg)
        return {"translation": tr.model_dump()}

    @app.get("/api/banlist")
    def get_banlist() -> dict[str, Any]:
        p = st.data_dir / "banlist.json"
        if not p.exists():
            return {"source_url": "", "effective_date": "", "updated_at": None, "forbidden": [], "limited": [], "history": []}
        return json.loads(p.read_text(encoding="utf-8"))

    @app.get("/api/meta/summary")
    def get_meta_summary() -> dict[str, Any]:
        p = st.data_dir / "meta_summary.json"
        if not p.exists():
            return {"updated_at": None, "reference_date": "", "total_events": 0, "total_decks": 0, "windows": {}}
        return json.loads(p.read_text(encoding="utf-8"))

    @app.get("/api/meta/events")
    def get_meta_events(
        oshi: Optional[str] = None,
        q: Optional[str] = None,
        min_players: int = 0,
        limit: int = Query(default=100, ge=1, le=500),
    ) -> dict[str, Any]:
        p = st.data_dir / "meta_events.json"
        events: list[dict[str, Any]] = json.loads(p.read_text(encoding="utf-8")) if p.exists() else []
        decks_p = st.data_dir / "meta_decks.json"
        decks_map: dict[str, Any] = json.loads(decks_p.read_text(encoding="utf-8")) if decks_p.exists() else {}
        out: list[dict[str, Any]] = []
        for ev in events:
            if (ev.get("joined_player_count") or 0) < min_players:
                continue
            rks = ev.get("rankings") or []
            if oshi:
                ol = oshi.lower()
                if not any(ol in (r.get("oshi", "").lower() + " " + r.get("oshi_zh", "").lower()) for r in rks):
                    continue
            if q:
                ql = q.strip().lower()
                hay = " ".join(
                    [
                        ev.get("series_title", ""),
                        ev.get("event_title", ""),
                        ev.get("place", ""),
                        " ".join(f"{r.get('player_name','')} {r.get('oshi','')} {r.get('oshi_zh','')}" for r in rks),
                    ]
                ).lower()
                if ql not in hay:
                    continue
            enriched_rks = [{**r, "has_deck": bool(r.get("deck_code") in decks_map)} for r in rks]
            out.append({**ev, "rankings": enriched_rks})
            if len(out) >= limit:
                break
        return {"total": len(out), "events": out}

    def _infer_yell_color(cid: str, name_jp: str = "") -> str:
        if cid.startswith("hY01") or name_jp.startswith("白"):
            return "白"
        if cid.startswith("hY02") or name_jp.startswith("緑"):
            return "緑"
        if cid.startswith("hY03") or name_jp.startswith("赤"):
            return "赤"
        if cid.startswith("hY04") or name_jp.startswith("青"):
            return "青"
        if cid.startswith("hY05") or name_jp.startswith("紫"):
            return "紫"
        if cid.startswith("hY06") or name_jp.startswith("黄"):
            return "黄"
        return ""

    @app.post("/api/cards/batch")
    def get_cards_batch(payload: CardBatchRequest) -> dict[str, Any]:
        all_variants_by_card, specs, translations = _build_card_records_index(st)
        out: dict[str, Any] = {}
        for cid in dict.fromkeys(payload.card_ids):
            vlist = all_variants_by_card.get(cid, [])
            sp = specs.get(cid)
            if not vlist and not sp:
                continue
            out[cid] = _assemble_card_record(
                cid, vlist[0].set_slug if vlist else "", vlist, vlist, sp, translations.get(cid)
            ).model_dump()
        return {"cards": out}

    @app.get("/api/meta/decks/search")
    def search_meta_decks(
        q: str = "",
        oshi: str = "",
        color: str = "",
        placement: str = "all",
        max_price: int = 0,
        sort: str = "newest",
        limit: int = Query(60, ge=1, le=500),
        offset: int = Query(0, ge=0),
    ) -> dict[str, Any]:
        decks_path = st.data_dir / "meta_decks.json"
        events_path = st.data_dir / "meta_events.json"
        decks_map: dict[str, Any] = (
            json.loads(decks_path.read_text(encoding="utf-8")) if decks_path.exists() else {}
        )
        events_list: list[dict[str, Any]] = (
            json.loads(events_path.read_text(encoding="utf-8")) if events_path.exists() else []
        )
        all_variants_by_card, specs, translations = _build_card_records_index(st)

        # Map each deck_code to its newest / best-ranked event appearance
        ev_by_code: dict[str, dict[str, Any]] = {}
        for ev in events_list:
            ev_date = str(ev.get("event_date") or "")
            ev_title = str(ev.get("event_title") or ev.get("series_title") or "")
            ev_source = str(ev.get("source") or "")
            ev_players = int(ev.get("joined_player_count") or 0)
            for r in ev.get("rankings") or []:
                dc = str(r.get("deck_code") or "").strip()
                if not dc:
                    continue
                rk = int(r.get("rank") or 999)
                prev = ev_by_code.get(dc)
                if not prev or (ev_date, -rk) > (prev["event_date"], -(prev["rank"] or 999)):
                    ev_by_code[dc] = {
                        "event_date": ev_date,
                        "event_title": ev_title,
                        "source": ev_source,
                        "joined_player_count": ev_players,
                        "rank": rk if rk < 999 else None,
                        "player_name": str(r.get("player_name") or ""),
                        "oshi_jp": str(r.get("oshi") or ""),
                        "oshi_zh": str(r.get("oshi_zh") or ""),
                    }

        def _min_price(cid: str) -> int:
            vlist = all_variants_by_card.get(cid, [])
            priced = [v.price_jpy for v in vlist if v.price_jpy > 0]
            return min(priced) if priced else 0

        def _primary_img(cid: str) -> str:
            vlist = all_variants_by_card.get(cid, [])
            for v in vlist:
                if not v.variant_label and "noimage" not in v.image_url:
                    return v.image_url
            for v in vlist:
                if "noimage" not in v.image_url:
                    return v.image_url
            return vlist[0].image_url if vlist else ""

        items: list[dict[str, Any]] = []
        oshi_counts: dict[tuple[str, str], int] = {}
        all_colors: set[str] = set()
        color_order = ["白", "緑", "赤", "青", "紫", "黄"]

        for code, dk in decks_map.items():
            ev_info = ev_by_code.get(code, {})
            oshi_cid = dk.get("oshi_card_id") or None
            oshi_sp = specs.get(oshi_cid) if oshi_cid else None
            oshi_tr = translations.get(oshi_cid) if oshi_cid else None
            oshi_jp = (oshi_sp.name_jp if oshi_sp else "") or ev_info.get("oshi_jp") or ""
            oshi_zh = (oshi_tr.name_zh if oshi_tr else "") or ev_info.get("oshi_zh") or oshi_jp
            oshi_img = _primary_img(oshi_cid) if oshi_cid else ""

            if oshi_jp or oshi_zh:
                key = (oshi_zh or oshi_jp, oshi_jp)
                oshi_counts[key] = oshi_counts.get(key, 0) + 1

            total_price = _min_price(oshi_cid) if oshi_cid else 0
            main_cards: dict[str, int] = dk.get("main_cards") or {}
            yell_cards: dict[str, int] = dk.get("yell_cards") or {}
            colors_set: set[str] = set()
            card_ids: list[str] = []
            search_parts: list[str] = [
                code,
                str(dk.get("title") or ""),
                oshi_jp,
                oshi_zh,
                ev_info.get("event_title", ""),
                ev_info.get("player_name", ""),
            ]
            if oshi_cid:
                card_ids.append(oshi_cid)
                search_parts.append(oshi_cid)

            top_candidates: list[tuple[int, str, dict[str, Any]]] = []
            for cid, qty in main_cards.items():
                if qty <= 0:
                    continue
                total_price += _min_price(cid) * qty
                card_ids.append(cid)
                sp = specs.get(cid)
                tr = translations.get(cid)
                n_jp = sp.name_jp if sp else cid
                n_zh = tr.name_zh if tr and tr.name_zh else n_jp
                if sp and sp.color:
                    colors_set.add(sp.color)
                search_parts.extend([cid, n_jp, n_zh])
                top_candidates.append(
                    (
                        qty,
                        cid,
                        {
                            "card_id": cid,
                            "qty": qty,
                            "name_jp": n_jp,
                            "name_zh": n_zh,
                            "image_url": _primary_img(cid),
                            "card_type": sp.card_type if sp else "",
                        },
                    )
                )

            for cid, qty in yell_cards.items():
                if qty <= 0:
                    continue
                total_price += _min_price(cid) * qty
                card_ids.append(cid)
                sp = specs.get(cid)
                tr = translations.get(cid)
                vlist = all_variants_by_card.get(cid, [])
                n_jp = sp.name_jp if sp else (vlist[0].name_jp if vlist else cid)
                n_zh = tr.name_zh if tr and tr.name_zh else n_jp
                col = (sp.color if sp and sp.color else "") or _infer_yell_color(cid, n_jp)
                if col:
                    colors_set.add(col)
                search_parts.extend([cid, n_jp, n_zh])

            colors_sorted = sorted(
                colors_set, key=lambda c: color_order.index(c) if c in color_order else 99
            )
            all_colors.update(colors_sorted)

            # Top 5 non-support cards first, fallback to any main card
            holomen_tops = [x for x in top_candidates if x[2]["card_type"] != "サポート"]
            chosen_pool = holomen_tops if len(holomen_tops) >= 5 else top_candidates
            chosen_pool.sort(key=lambda x: (-x[0], x[1]))
            top_cards = [x[2] for x in chosen_pool[:5]]

            item = {
                "deck_code": code,
                "title": str(dk.get("title") or oshi_zh or code),
                "oshi_card_id": oshi_cid,
                "oshi_jp": oshi_jp,
                "oshi_zh": oshi_zh,
                "oshi_image": oshi_img,
                "colors": colors_sorted,
                "event_title": ev_info.get("event_title", ""),
                "event_date": ev_info.get("event_date", ""),
                "rank": ev_info.get("rank"),
                "player_name": ev_info.get("player_name", ""),
                "source": ev_info.get("source", ""),
                "joined_player_count": ev_info.get("joined_player_count", 0),
                "total_price_jpy": total_price,
                "main_count": sum(v for v in main_cards.values() if v > 0),
                "yell_count": sum(v for v in yell_cards.values() if v > 0),
                "card_ids": card_ids,
                "top_cards": top_cards,
                "deck_url": str(dk.get("deck_url") or ""),
                "_hay": " ".join(search_parts).lower(),
            }
            items.append(item)

        tokens = [t.strip().lower() for t in q.split() if t.strip()]
        oshi_q = oshi.strip().lower()
        color_q = color.strip()
        filtered: list[dict[str, Any]] = []
        for it in items:
            if oshi_q and oshi_q not in it["oshi_jp"].lower() and oshi_q not in it["oshi_zh"].lower():
                continue
            if color_q and color_q not in it["colors"]:
                continue
            if placement == "winner" and it["rank"] != 1:
                continue
            if placement == "top4" and (it["rank"] is None or it["rank"] > 4):
                continue
            if placement == "wgp" and it["source"] != "wgp_championship":
                continue
            if max_price > 0 and it["total_price_jpy"] > max_price:
                continue
            if tokens and not all(tok in it["_hay"] for tok in tokens):
                continue
            filtered.append(it)

        if sort == "price_asc":
            filtered.sort(key=lambda x: (x["total_price_jpy"] == 0, x["total_price_jpy"], x["deck_code"]))
        elif sort == "price_desc":
            filtered.sort(key=lambda x: (-x["total_price_jpy"], x["deck_code"]))
        elif sort == "rank":
            filtered.sort(key=lambda x: (x["rank"] or 999, x["event_date"] == "", x["deck_code"]))
        else:
            filtered.sort(key=lambda x: (x["event_date"], -(x["rank"] or 999)), reverse=True)

        total = len(filtered)
        page = []
        for it in filtered[offset : offset + limit]:
            cp = {k: v for k, v in it.items() if k != "_hay"}
            page.append(cp)

        facets_oshis = [
            {"oshi_zh": k[0], "oshi_jp": k[1], "count": cnt}
            for k, cnt in sorted(oshi_counts.items(), key=lambda x: (-x[1], x[0][0]))
        ]
        facets_colors = sorted(
            all_colors, key=lambda c: color_order.index(c) if c in color_order else 99
        )
        return {
            "total": total,
            "decks": page,
            "facets": {"oshis": facets_oshis, "colors": facets_colors},
        }

    @app.get("/api/meta/decks/{code}")
    def get_meta_deck(code: str) -> dict[str, Any]:
        p = st.data_dir / "meta_decks.json"
        decks_map: dict[str, Any] = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
        dk = decks_map.get(code)
        if not dk:
            raise HTTPException(status_code=404, detail="找不到此大賽卡表")
        all_variants_by_card, specs, translations = _build_card_records_index(st)

        def _resolve(cid: str) -> Optional[dict[str, Any]]:
            vlist = all_variants_by_card.get(cid, [])
            sp = specs.get(cid)
            if not vlist and not sp:
                return None
            return _assemble_card_record(
                cid, vlist[0].set_slug if vlist else "", vlist, vlist, sp, translations.get(cid)
            ).model_dump()

        total_price = 0
        oshi_card = _resolve(dk["oshi_card_id"]) if dk.get("oshi_card_id") else None
        if oshi_card:
            total_price += oshi_card.get("min_price_jpy", 0)
        main_list = []
        for cid, qty in (dk.get("main_cards") or {}).items():
            rec = _resolve(cid)
            if rec:
                total_price += rec.get("min_price_jpy", 0) * qty
            main_list.append({"card_id": cid, "qty": qty, "card": rec})
        yell_list = []
        for cid, qty in (dk.get("yell_cards") or {}).items():
            rec = _resolve(cid)
            if rec:
                total_price += rec.get("min_price_jpy", 0) * qty
            yell_list.append({"card_id": cid, "qty": qty, "card": rec})
        return {
            "deck": dk,
            "oshi_card": oshi_card,
            "main_cards": main_list,
            "yell_cards": yell_list,
            "total_price_jpy": total_price,
        }

    @app.post("/api/sync/meta")
    async def trigger_sync_meta() -> dict[str, Any]:
        task = _new_task("sync_meta", "正在更新官方限卡表、大賽成績與環境 T 表…")

        async def _runner() -> None:
            try:
                bl = sync_banlist(st)
                mt = await sync_tournaments(
                    st, progress=lambda ph, c, t, m: _log(task, ph, c, t, m)
                )
                task.result = {"banlist_date": bl.get("effective_date"), "meta": mt}
                task.status = "completed"
                task.finished_at = now_iso()
                _log(task, "done", 1, 1, f"更新完成：{mt['events_total']} 場賽事 / {mt['decks_total']} 份卡表")
            except Exception as exc:
                task.status = "failed"
                task.error = str(exc)
                task.finished_at = now_iso()
                _log(task, "failed", 0, 1, f"失敗：{exc}")

        asyncio.create_task(_runner())
        return {"task_id": task.task_id}

    @app.get("/api/glossary")
    def get_glossary() -> dict[str, dict[str, str]]:
        return st.load_glossary()

    @app.put("/api/glossary")
    def put_glossary(payload: dict[str, dict[str, str]], bg: BackgroundTasks) -> dict[str, Any]:
        st.save_glossary(payload)
        _maybe_auto_push(bg)
        return {"ok": True}

    # --- Decks ---
    @app.get("/api/decks")
    def list_decks() -> dict[str, Any]:
        decks = st.load_decks()
        result = []
        for d in decks:
            val = validate_deck(d, st)
            result.append({"deck": d.model_dump(), "validation": val.model_dump()})
        return {"decks": result}

    @app.post("/api/decks")
    def create_deck(payload: DeckCreateOrUpdate, bg: BackgroundTasks) -> dict[str, Any]:
        ts = now_iso()
        deck = Deck(
            id=uuid.uuid4().hex[:8],
            name=payload.name.strip() or "未命名牌組",
            oshi_card_id=payload.oshi_card_id,
            main_cards={k: v for k, v in payload.main_cards.items() if v > 0},
            yell_cards={k: v for k, v in payload.yell_cards.items() if v > 0},
            preferred_variants=payload.preferred_variants,
            notes=payload.notes,
            created_at=ts,
            updated_at=ts,
        )
        decks = st.load_decks()
        decks.append(deck)
        st.save_decks(decks)
        _maybe_auto_push(bg)
        return {"deck": deck.model_dump(), "validation": validate_deck(deck, st).model_dump()}

    @app.put("/api/decks/{deck_id}")
    def update_deck(deck_id: str, payload: DeckCreateOrUpdate, bg: BackgroundTasks) -> dict[str, Any]:
        decks = st.load_decks()
        idx = next((i for i, d in enumerate(decks) if d.id == deck_id), None)
        if idx is None:
            raise HTTPException(status_code=404, detail="找不到此牌組")
        old = decks[idx]
        updated = Deck(
            id=old.id,
            name=payload.name.strip() or old.name,
            oshi_card_id=payload.oshi_card_id,
            main_cards={k: v for k, v in payload.main_cards.items() if v > 0},
            yell_cards={k: v for k, v in payload.yell_cards.items() if v > 0},
            preferred_variants=payload.preferred_variants,
            notes=payload.notes,
            created_at=old.created_at,
            updated_at=now_iso(),
        )
        decks[idx] = updated
        st.save_decks(decks)
        _maybe_auto_push(bg)
        return {"deck": updated.model_dump(), "validation": validate_deck(updated, st).model_dump()}

    @app.delete("/api/decks/{deck_id}")
    def delete_deck(deck_id: str, bg: BackgroundTasks) -> dict[str, Any]:
        decks = st.load_decks()
        new_decks = [d for d in decks if d.id != deck_id]
        if len(new_decks) == len(decks):
            raise HTTPException(status_code=404, detail="找不到此牌組")
        st.save_decks(new_decks)
        _maybe_auto_push(bg)
        return {"ok": True}

    @app.get("/api/decks/{deck_id}/validate")
    def get_deck_validation(deck_id: str) -> dict[str, Any]:
        decks = st.load_decks()
        deck = next((d for d in decks if d.id == deck_id), None)
        if not deck:
            raise HTTPException(status_code=404, detail="找不到此牌組")
        return validate_deck(deck, st).model_dump()

    # --- Sync & Background Tasks ---
    @app.post("/api/sync/discover")
    async def discover_sets() -> dict[str, Any]:
        sets = await scraper.discover_sets()
        return {"total": len(sets), "sets": [s.model_dump() for s in sets]}

    @app.post("/api/sync/set/{slug}")
    async def trigger_sync_set(slug: str, req: SyncRequest) -> dict[str, Any]:
        task = _new_task(f"sync_set:{slug}", f"開始同步 {slug}…")

        async def _runner() -> None:
            try:
                res = await scraper.sync_set(
                    slug,
                    mode=req.mode,
                    progress=lambda ph, c, t, m: _log(task, ph, c, t, m),
                )
                tr_res = {}
                if req.translate and req.mode == "full":
                    sd = st.load_set(slug)
                    if sd:
                        specs_map = st.load_card_specs()
                        cids = list(dict.fromkeys(v.card_id for v in sd.variants))
                        target_specs = [specs_map[c] for c in cids if c in specs_map]
                        tr_res = await translator.translate_specs(
                            target_specs,
                            progress=lambda c, t, m: _log(task, "translate", c, t, m),
                        )
                task.result = {"scrape": res, "translate": tr_res}
                task.status = "completed"
                task.finished_at = now_iso()
                _log(task, "done", 1, 1, f"{slug} 同步完成")
                if st.load_settings().auto_sync_drive:
                    try:
                        gdrive.push_to_drive()
                    except Exception:
                        pass
            except Exception as exc:
                task.status = "failed"
                task.error = str(exc)
                task.finished_at = now_iso()
                _log(task, "failed", 0, 1, f"失敗：{exc}")

        asyncio.create_task(_runner())
        return {"task_id": task.task_id}

    @app.post("/api/sync/all")
    async def trigger_sync_all(req: SyncRequest) -> dict[str, Any]:
        label = "快速更新全彈價格" if req.mode == "prices_only" else "完整同步全部系列"
        task = _new_task("sync_all", f"開始{label}…")

        async def _runner() -> None:
            try:
                off_res = {}
                comm_res = {}
                tr_res = {}
                if req.mode == "full":
                    off_res = await sync_official_all(
                        st, progress=lambda ph, c, t, m: _log(task, ph, c, t, m)
                    )
                    comm_res = import_community_translations(st)
                    if req.translate:
                        specs = list(st.load_card_specs().values())
                        tr_res = await translator.translate_specs(
                            specs,
                            progress=lambda c, t, m: _log(task, "translate", c, t, m),
                        )
                res = await scraper.sync_all(
                    mode="prices_only",
                    slugs=req.slugs,
                    progress=lambda ph, c, t, m: _log(task, ph, c, t, m),
                )
                task.result = {
                    "official": off_res,
                    "community_translations": comm_res,
                    "translate": tr_res,
                    "scrape": res,
                }
                task.status = "completed"
                task.finished_at = now_iso()
                suffix = "（遊々亭暫時限速，價格請稍後再更新）" if res.get("rate_limited") else ""
                _log(task, "done", res["total_sets"], res["total_sets"], f"{label}完成{suffix}")
                if st.load_settings().auto_sync_drive:
                    try:
                        gdrive.push_to_drive()
                    except Exception:
                        pass
            except Exception as exc:
                task.status = "failed"
                task.error = str(exc)
                task.finished_at = now_iso()
                _log(task, "failed", 0, 1, f"失敗：{exc}")

        asyncio.create_task(_runner())
        return {"task_id": task.task_id}

    @app.post("/api/sync/translate")
    async def trigger_translate_missing(force: bool = False) -> dict[str, Any]:
        task = _new_task("translate", "開始翻譯未翻譯卡片…")

        async def _runner() -> None:
            try:
                specs = list(st.load_card_specs().values())
                res = await translator.translate_specs(
                    specs,
                    force=force,
                    progress=lambda c, t, m: _log(task, "translate", c, t, m),
                )
                task.result = res
                task.status = "completed"
                task.finished_at = now_iso()
            except Exception as exc:
                task.status = "failed"
                task.error = str(exc)
                task.finished_at = now_iso()
                _log(task, "failed", 0, 1, f"失敗：{exc}")

        asyncio.create_task(_runner())
        return {"task_id": task.task_id}

    @app.get("/api/tasks")
    def list_tasks() -> dict[str, Any]:
        items = sorted(tasks.values(), key=lambda t: t.started_at, reverse=True)[:20]
        return {"tasks": [t.model_dump() for t in items]}

    @app.get("/api/tasks/{task_id}")
    def get_task(task_id: str) -> dict[str, Any]:
        t = tasks.get(task_id)
        if not t:
            raise HTTPException(status_code=404, detail="找不到此任務")
        return t.model_dump()

    # --- Google Drive ---
    @app.get("/api/drive/status")
    def drive_status() -> dict[str, Any]:
        return gdrive.status()

    @app.post("/api/drive/push")
    def drive_push(force: bool = False) -> dict[str, Any]:
        try:
            return gdrive.push_to_drive(force=force)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=str(exc))

    @app.post("/api/drive/pull")
    def drive_pull() -> dict[str, Any]:
        try:
            return gdrive.pull_from_drive()
        except Exception as exc:
            raise HTTPException(status_code=500, detail=str(exc))

    # --- Settings ---
    @app.get("/api/settings")
    def get_settings() -> dict[str, Any]:
        s = st.load_settings()
        return {
            "translation_provider": s.translation_provider,
            "gemini_api_key_masked": _mask_key(s.gemini_api_key),
            "openai_api_key_masked": _mask_key(s.openai_api_key),
            "has_gemini_key": bool(s.gemini_api_key),
            "has_openai_key": bool(s.openai_api_key),
            "currency_enabled": s.currency_enabled,
            "currency_code": s.currency_code,
            "currency_rate": s.currency_rate,
            "auto_sync_drive": s.auto_sync_drive,
        }

    @app.put("/api/settings")
    def put_settings(payload: SettingsUpdate) -> dict[str, Any]:
        s = st.load_settings()
        if payload.translation_provider is not None:
            s.translation_provider = payload.translation_provider
        if payload.gemini_api_key is not None and "••••" not in payload.gemini_api_key:
            s.gemini_api_key = payload.gemini_api_key.strip()
        if payload.openai_api_key is not None and "••••" not in payload.openai_api_key:
            s.openai_api_key = payload.openai_api_key.strip()
        if payload.currency_enabled is not None:
            s.currency_enabled = payload.currency_enabled
        if payload.currency_code is not None:
            s.currency_code = payload.currency_code.strip().upper() or "TWD"
        if payload.currency_rate is not None and payload.currency_rate > 0:
            s.currency_rate = payload.currency_rate
        if payload.auto_sync_drive is not None:
            s.auto_sync_drive = payload.auto_sync_drive
        st.save_settings(s)
        return get_settings()

    # --- Frontend Static Hosting (SPA) ---
    if FRONTEND_DIST.exists():
        assets_dir = FRONTEND_DIST / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        @app.get("/{full_path:path}")
        def serve_spa(full_path: str):
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="API endpoint not found")
            candidate = FRONTEND_DIST / full_path
            if full_path and candidate.is_file():
                return FileResponse(candidate)
            return FileResponse(FRONTEND_DIST / "index.html")

    return app


app = create_app()
