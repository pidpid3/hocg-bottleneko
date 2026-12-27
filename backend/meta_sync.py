from __future__ import annotations

import asyncio
import json
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Optional

import httpx
from bs4 import BeautifulSoup

from backend.glossary import MEMBERS_ZH
from backend.storage import Storage, now_iso, storage as default_storage

BANLIST_URL = "https://hololive-official-cardgame.com/rules/deck-building-rule/"
BUSHINAVI_BASE = "https://api-user.bushi-navi.com"
BUSHINAVI_LIST_URL = f"{BUSHINAVI_BASE}/api/user/event/result/list"
BUSHINAVI_DETAIL_URL = f"{BUSHINAVI_BASE}/api/user/event/result/detail/{{event_id}}"
DECKLOG_API_URL = "https://decklog.bushiroad.com/system/app/api/view/{code}"
DECKLOG_PUBLIC_URL = "https://decklog.bushiroad.com/view/{code}"

BUSHINAVI_HEADERS = {
    "Accept": "application/json",
    "X-Accept-Version": "v1",
    "Origin": "https://www.bushi-navi.com",
    "Referer": "https://www.bushi-navi.com/",
    "User-Agent": "Mozilla/5.0 (compatible; HoloPrism/1.0)",
}

CARD_ID_RE = re.compile(r"h(?:BP|SD|EB|PR|BD|YS|Y)\d*-\d+")

BANLIST_HISTORY = [
    {
        "date": "2026-06-19",
        "title": "環境平衡調整（最新施行）",
        "added_limited": [
            {"card_id": "hBP07-101", "name_zh": "ASMR 麥克風", "note": "限制 1 張"}
        ],
        "removed": [
            {"card_id": "hBP02-094", "name_zh": "Tatang", "note": "解除限制"}
        ],
    },
    {
        "date": "2025-12-08",
        "title": "限制解除調整",
        "added_limited": [],
        "removed": [
            {"card_id": "hBP01-010", "name_zh": "天音彼方（Debut）", "note": "解除限制"},
            {"card_id": "hBP01-014", "name_zh": "天音彼方（2nd）", "note": "解除限制"},
            {"card_id": "hBP01-019", "name_zh": "七詩無名（1st）", "note": "解除限制"},
        ],
    },
    {
        "date": "2025-04-21",
        "title": "第二波制限改訂",
        "added_limited": [
            {"card_id": "hBP01-030", "name_zh": "IRyS（1st）", "note": "限制 1 張"},
            {"card_id": "hBP01-019", "name_zh": "七詩無名（1st）", "note": "限制 1 張"},
            {"card_id": "hBP02-094", "name_zh": "Tatang", "note": "限制 1 張"},
        ],
        "removed": [],
    },
    {
        "date": "2024-12-20",
        "title": "首次制限改訂",
        "added_limited": [
            {"card_id": "hBP01-010", "name_zh": "天音彼方（Debut）", "note": "限制 1 張"},
            {"card_id": "hBP01-014", "name_zh": "天音彼方（2nd）", "note": "限制 1 張"},
        ],
        "removed": [],
    },
]

ProgressCallback = Optional[Callable[[str, int, int, str], None]]


def _read_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def _write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def _oshi_jp_to_zh(name_jp: str, members_map: dict[str, str]) -> str:
    s = (name_jp or "").strip()
    if not s:
        return ""
    if s in members_map:
        return members_map[s]
    # Handle deck_param1 formats like "大空スバル(白)" or "ときのそら＆AZKi"
    clean = re.sub(r"[（(][^()（）]+[）)]$", "", s).strip()
    if clean in members_map:
        return members_map[clean]
    res = clean
    for jp, zh in sorted(members_map.items(), key=lambda x: -len(x[0])):
        if len(jp) >= 2 and jp in res:
            res = res.replace(jp, zh)
    return res


def parse_banlist_html(html: str, store: Optional[Storage] = None) -> dict[str, Any]:
    st = store or default_storage
    soup = BeautifulSoup(html, "lxml")
    specs = st.load_card_specs()
    translations = st.load_translations()

    # Locate main rule box containing 制限カード
    box = None
    for div in soup.find_all("div"):
        cls = " ".join(div.get("class") or [])
        if "rule-box" in cls and "制限カード" in div.get_text(" ", strip=True):
            box = div
            break
    root = box or soup

    raw_text = root.get_text("\n", strip=True)
    dates = re.findall(r"(20\d{2})/(\d{1,2})/(\d{1,2})", raw_text)
    effective_date = ""
    if dates:
        y, m, d = dates[0]
        effective_date = f"{int(y):04d}-{int(m):02d}-{int(d):02d}"

    # Split into forbidden / limited sections if 禁止カード appears
    limited_ids: list[str] = []
    forbidden_ids: list[str] = []

    if "禁止カード" in raw_text:
        idx_f = raw_text.find("禁止カード")
        idx_l = raw_text.find("制限カード")
        if idx_l > idx_f:
            forbidden_chunk = raw_text[idx_f:idx_l]
            limited_chunk = raw_text[idx_l:]
        else:
            limited_chunk = raw_text[idx_l:idx_f]
            forbidden_chunk = raw_text[idx_f:]
        forbidden_ids = list(dict.fromkeys(CARD_ID_RE.findall(forbidden_chunk)))
        limited_ids = list(dict.fromkeys(CARD_ID_RE.findall(limited_chunk)))
    else:
        limited_ids = list(dict.fromkeys(CARD_ID_RE.findall(raw_text)))

    def _enrich(cid: str, max_copies: int) -> dict[str, Any]:
        sp = specs.get(cid)
        tr = translations.get(cid)
        reason = (
            "依官方標準賽制規則，此卡禁止放入牌組。"
            if max_copies == 0
            else "依官方標準賽制規則，為維持對戰環境平衡，此卡在牌組中最多僅可放入 1 張。"
        )
        return {
            "card_id": cid,
            "name_jp": sp.name_jp if sp else cid,
            "name_zh": (tr.name_zh if tr and tr.name_zh else (sp.name_jp if sp else cid)),
            "max_copies": max_copies,
            "card_type": sp.card_type if sp else "",
            "reason_zh": reason,
        }

    return {
        "source_url": BANLIST_URL,
        "effective_date": effective_date or "2026-06-19",
        "updated_at": now_iso(),
        "forbidden": [_enrich(cid, 0) for cid in forbidden_ids],
        "limited": [_enrich(cid, 1) for cid in limited_ids],
        "history": BANLIST_HISTORY,
    }


def sync_banlist(store: Optional[Storage] = None) -> dict[str, Any]:
    st = store or default_storage
    r = httpx.get(
        BANLIST_URL,
        headers={"User-Agent": "Mozilla/5.0 (compatible; HoloPrism/1.0)"},
        timeout=25.0,
        follow_redirects=True,
    )
    r.raise_for_status()
    data = parse_banlist_html(r.text, st)
    _write_json(st.data_dir / "banlist.json", data)
    return data


def flatten_bushinavi_detail(
    event_id: int,
    success: dict[str, Any],
    members_map: dict[str, str],
) -> dict[str, Any]:
    rankings: list[dict[str, Any]] = []
    seen_teams: set[str] = set()

    for source_key in ("primary_result", "grouped_rankings"):
        src = success.get(source_key)
        if not isinstance(src, dict):
            continue
        for _group_key, teams in src.items():
            if not isinstance(teams, dict):
                continue
            for team_id, team in teams.items():
                if not isinstance(team, dict):
                    continue
                tid = str(team_id)
                if tid in seen_teams:
                    continue
                seen_teams.add(tid)
                rank = team.get("rank")
                for m in team.get("team_member") or []:
                    code = str(m.get("deck_recipe_id") or "").strip()
                    oshi_raw = str(m.get("deck_param1") or "").strip()
                    rankings.append(
                        {
                            "rank": int(rank) if isinstance(rank, (int, str)) and str(rank).isdigit() else 999,
                            "player_name": str(m.get("player_name") or "").strip(),
                            "oshi": oshi_raw,
                            "oshi_zh": _oshi_jp_to_zh(oshi_raw, members_map),
                            "deck_code": code,
                            "decklog_url": DECKLOG_PUBLIC_URL.format(code=code) if code else "",
                        }
                    )

    rankings.sort(key=lambda x: x.get("rank", 999))
    ed = success.get("event_detail") or {}
    return {
        "event_id": event_id,
        "series_title": str(ed.get("series_title") or "").strip(),
        "event_title": str(ed.get("event_title") or "").strip(),
        "event_date": str(ed.get("start_datetime") or "")[:10],
        "place": str(ed.get("place") or "").strip(),
        "game_format": str(ed.get("game_format_name") or "").strip(),
        "joined_player_count": int(success.get("joined_player_count") or 0),
        "max_join_count": int(ed.get("max_join_count") or 0),
        "source_url": f"https://www.bushi-navi.com/event/result/detail/{event_id}",
        "rankings": rankings,
    }


def _normalize_decklog(code: str, payload: dict[str, Any]) -> Optional[dict[str, Any]]:
    main_cards: dict[str, int] = {}
    yell_cards: dict[str, int] = {}
    oshi_card_id: Optional[str] = None

    for item in payload.get("p_list") or []:
        cid = str(item.get("card_number") or "").strip()
        if cid:
            oshi_card_id = cid
            break

    for item in payload.get("list") or []:
        cid = str(item.get("card_number") or "").strip()
        num = int(item.get("num") or 0)
        if cid and num > 0:
            main_cards[cid] = main_cards.get(cid, 0) + num

    for item in payload.get("sub_list") or []:
        cid = str(item.get("card_number") or "").strip()
        num = int(item.get("num") or 0)
        if cid and num > 0:
            yell_cards[cid] = yell_cards.get(cid, 0) + num

    if not main_cards and not oshi_card_id:
        return None

    return {
        "deck_code": code,
        "title": str(payload.get("title") or "").strip(),
        "deck_url": DECKLOG_PUBLIC_URL.format(code=code),
        "oshi_card_id": oshi_card_id,
        "main_cards": main_cards,
        "yell_cards": yell_cards,
    }


def compute_meta_summary(store: Optional[Storage] = None) -> dict[str, Any]:
    st = store or default_storage
    events: list[dict[str, Any]] = _read_json(st.data_dir / "meta_events.json", [])
    decks: dict[str, Any] = _read_json(st.data_dir / "meta_decks.json", {})
    glossary = st.load_glossary()
    members_map = {**MEMBERS_ZH, **glossary.get("members", {})}
    specs = st.load_card_specs()
    all_sets = st.load_all_sets_data()

    # Build quick lookup for Oshi portrait image & color
    image_by_card_id: dict[str, str] = {}
    for sd in all_sets.values():
        for v in sd.variants:
            if v.image_url and "noimage" not in v.image_url:
                if v.card_id not in image_by_card_id or not v.variant_label:
                    image_by_card_id[v.card_id] = v.image_url

    oshi_avatar_cache: dict[str, tuple[str, str, str]] = {}

    def _find_oshi_media(oshi_jp: str) -> tuple[str, str, str]:
        if oshi_jp in oshi_avatar_cache:
            return oshi_avatar_cache[oshi_jp]
        clean = re.sub(r"[（(][^()（）]+[）)]$", "", oshi_jp).strip()
        # Prefer Oshi card matching name
        match_cid = ""
        match_img = ""
        match_color = ""
        for cid, sp in specs.items():
            if sp.card_type == "推しホロメン" and (sp.name_jp == clean or clean in sp.name_jp):
                img = image_by_card_id.get(cid, "")
                if img:
                    match_cid, match_img, match_color = cid, img, sp.color
                    break
        if not match_img:
            for cid, sp in specs.items():
                if sp.card_type == "ホロメン" and (sp.name_jp == clean or clean in sp.name_jp):
                    img = image_by_card_id.get(cid, "")
                    if img:
                        match_cid, match_img, match_color = cid, img, sp.color
                        break
        res = (match_cid, match_img, match_color)
        oshi_avatar_cache[oshi_jp] = res
        return res

    # Reference date = newest event date or today
    valid_dates = [e.get("event_date", "") for e in events if e.get("event_date")]
    ref_date_str = max(valid_dates) if valid_dates else datetime.now(timezone.utc).strftime("%Y-%m-%d")
    try:
        ref_dt = datetime.strptime(ref_date_str, "%Y-%m-%d")
    except ValueError:
        ref_dt = datetime.now(timezone.utc).replace(tzinfo=None)

    def _build_window(days: Optional[int], min_players: int) -> dict[str, Any]:
        cutoff = (ref_dt - timedelta(days=days)).strftime("%Y-%m-%d") if days else ""
        filtered = [
            e
            for e in events
            if (not cutoff or (e.get("event_date") or "") >= cutoff)
            and (e.get("joined_player_count") or 0) >= min_players
            and e.get("rankings")
        ]

        stats: dict[str, dict[str, Any]] = defaultdict(
            lambda: {
                "oshi_jp": "",
                "oshi_zh": "",
                "top_cuts": 0,
                "wins": 0,
                "top4": 0,
                "sample_deck_codes": [],
            }
        )
        total_entries = 0

        for ev in filtered:
            for rk in ev.get("rankings") or []:
                oshi = str(rk.get("oshi") or "").strip()
                if not oshi:
                    continue
                oshi_key = re.sub(r"[（(][^()（）]+[）)]$", "", oshi).strip() or oshi
                st_entry = stats[oshi_key]
                st_entry["oshi_jp"] = oshi_key
                st_entry["oshi_zh"] = _oshi_jp_to_zh(oshi_key, members_map)
                st_entry["top_cuts"] += 1
                rank = rk.get("rank") or 999
                if rank == 1:
                    st_entry["wins"] += 1
                if rank <= 4:
                    st_entry["top4"] += 1
                code = str(rk.get("deck_code") or "").strip()
                if code and code in decks and code not in st_entry["sample_deck_codes"]:
                    if len(st_entry["sample_deck_codes"]) < 3:
                        st_entry["sample_deck_codes"].append(code)
                total_entries += 1

        archetypes: list[dict[str, Any]] = []
        for s in stats.values():
            share = round((s["top_cuts"] / total_entries) * 100, 1) if total_entries else 0.0
            total_wins = sum(x["wins"] for x in stats.values()) or 1
            win_share = round((s["wins"] / total_wins) * 100, 1)
            weighted = round(s["wins"] * 3.0 + s["top4"] * 1.5 + s["top_cuts"] * 0.5, 1)
            cid, img, color = _find_oshi_media(s["oshi_jp"])
            # Fallback to oshi_card_id from first sample deck
            if not img and s["sample_deck_codes"]:
                dk = decks.get(s["sample_deck_codes"][0])
                if dk and dk.get("oshi_card_id"):
                    cid = dk["oshi_card_id"]
                    img = image_by_card_id.get(cid, "")
                    sp = specs.get(cid)
                    color = sp.color if sp else ""

            if share >= 9.0:
                tier = "T1"
            elif share >= 4.0:
                tier = "T2"
            elif share >= 1.5:
                tier = "T3"
            else:
                tier = "Rogue"

            archetypes.append(
                {
                    **s,
                    "share_pct": share,
                    "win_share_pct": win_share,
                    "weighted_score": weighted,
                    "tier": tier,
                    "oshi_card_id": cid,
                    "oshi_image": img,
                    "color": color,
                }
            )

        archetypes.sort(key=lambda x: (-x["top_cuts"], -x["wins"], -x["weighted_score"]))
        # Ensure at least top 3 are marked T1 when data exists and highest >= 6%
        if archetypes and archetypes[0]["share_pct"] >= 6.0 and not any(a["tier"] == "T1" for a in archetypes):
            for a in archetypes[:3]:
                if a["share_pct"] >= 6.0:
                    a["tier"] = "T1"

        return {
            "events_count": len(filtered),
            "total_entries": total_entries,
            "archetypes": archetypes,
        }

    summary = {
        "updated_at": now_iso(),
        "reference_date": ref_date_str,
        "total_events": len(events),
        "total_decks": len(decks),
        "windows": {
            "30d": {"all": _build_window(30, 0), "major": _build_window(30, 32)},
            "90d": {"all": _build_window(90, 0), "major": _build_window(90, 32)},
            "180d": {"all": _build_window(180, 0), "major": _build_window(180, 32)},
            "all": {"all": _build_window(None, 0), "major": _build_window(None, 32)},
        },
    }
    _write_json(st.data_dir / "meta_summary.json", summary)
    return summary


async def sync_tournaments(
    store: Optional[Storage] = None,
    max_pages: int = 5,
    max_new_details: int = 120,
    max_new_decks: int = 80,
    progress: ProgressCallback = None,
) -> dict[str, Any]:
    st = store or default_storage
    glossary = st.load_glossary()
    members_map = {**MEMBERS_ZH, **glossary.get("members", {})}

    events_path = st.data_dir / "meta_events.json"
    decks_path = st.data_dir / "meta_decks.json"
    existing_events_list: list[dict[str, Any]] = _read_json(events_path, [])
    events_by_id: dict[int, dict[str, Any]] = {
        int(e["event_id"]): e for e in existing_events_list if e.get("event_id")
    }
    decks_by_code: dict[str, dict[str, Any]] = _read_json(decks_path, {})

    fetched_details = 0
    fetched_decks = 0

    async with httpx.AsyncClient(headers=BUSHINAVI_HEADERS, timeout=20.0, follow_redirects=True) as client:
        # 1. Fetch recent event summaries (newest first)
        summaries: list[dict[str, Any]] = []
        seen_ids: set[int] = set()
        for page in range(max_pages):
            if progress:
                progress("events_list", page, max_pages, f"讀取 BushiNavi 大賽列表第 {page + 1}/{max_pages} 頁…")
            try:
                r = await client.get(
                    BUSHINAVI_LIST_URL,
                    params={"game_title_id[]": 10, "limit": 50, "offset": page * 50},
                )
                if r.status_code != 200:
                    break
                evts = r.json().get("success", {}).get("events") or []
                if not evts:
                    break
                for ev in evts:
                    eid = int(ev.get("event_id") or 0)
                    if eid and eid not in seen_ids:
                        seen_ids.add(eid)
                        summaries.append(ev)
            except Exception:
                break
            await asyncio.sleep(0.25)

        # 2. Fetch details incrementally for unseen events
        pending_ids = [
            int(s["event_id"])
            for s in summaries
            if int(s["event_id"]) not in events_by_id
            or not events_by_id[int(s["event_id"])].get("rankings")
        ][:max_new_details]

        sem = asyncio.Semaphore(3)

        async def _fetch_detail(eid: int) -> None:
            nonlocal fetched_details
            async with sem:
                await asyncio.sleep(0.18)
                try:
                    r = await client.get(BUSHINAVI_DETAIL_URL.format(event_id=eid))
                    if r.status_code == 200:
                        body = r.json().get("success") or {}
                        detail = flatten_bushinavi_detail(eid, body, members_map)
                        if detail["rankings"]:
                            events_by_id[eid] = detail
                            fetched_details += 1
                except Exception:
                    pass

        if pending_ids:
            if progress:
                progress("event_details", 0, len(pending_ids), f"正在抓取 {len(pending_ids)} 場賽事上位成績…")
            await asyncio.gather(*(_fetch_detail(eid) for eid in pending_ids))

        # Keep latest 260 completed events sorted newest first
        completed = [e for e in events_by_id.values() if e.get("rankings")]
        completed.sort(key=lambda e: (e.get("event_date", ""), e.get("event_id", 0)), reverse=True)
        completed = completed[:260]
        _write_json(events_path, completed)

        # 3. Fetch DeckLog recipes for top-4 finishers not yet cached
        candidate_codes: list[str] = []
        seen_codes: set[str] = set()
        for ev in completed:
            for rk in ev.get("rankings") or []:
                if (rk.get("rank") or 999) > 4:
                    continue
                code = str(rk.get("deck_code") or "").strip()
                if code and code not in decks_by_code and code not in seen_codes:
                    seen_codes.add(code)
                    candidate_codes.append(code)
                if len(candidate_codes) >= max_new_decks:
                    break
            if len(candidate_codes) >= max_new_decks:
                break

        async def _fetch_deck(code: str) -> None:
            nonlocal fetched_decks
            async with sem:
                await asyncio.sleep(0.2)
                try:
                    r = await client.post(
                        DECKLOG_API_URL.format(code=code),
                        headers={
                            "Referer": DECKLOG_PUBLIC_URL.format(code=code),
                            "Origin": "https://decklog.bushiroad.com",
                            "User-Agent": "Mozilla/5.0 (compatible; HoloPrism/1.0)",
                        },
                    )
                    if r.status_code == 200:
                        norm = _normalize_decklog(code, r.json())
                        if norm:
                            decks_by_code[code] = norm
                            fetched_decks += 1
                except Exception:
                    pass

        if candidate_codes:
            if progress:
                progress("decklogs", 0, len(candidate_codes), f"正在抓取 {len(candidate_codes)} 份上位完整卡表…")
            await asyncio.gather(*(_fetch_deck(c) for c in candidate_codes))

        _write_json(decks_path, decks_by_code)

    summary = compute_meta_summary(st)
    return {
        "events_total": len(completed),
        "fetched_details": fetched_details,
        "decks_total": len(decks_by_code),
        "fetched_decks": fetched_decks,
        "reference_date": summary.get("reference_date"),
    }
