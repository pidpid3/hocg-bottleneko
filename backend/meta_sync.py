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

COMMUNITY_EVENTS_URL = (
    "https://raw.githubusercontent.com/H2KFORGIVEN/hololive-cardgame-fanmade/main/web/data/bushinavi_events.json"
)
COMMUNITY_WGP_URL = (
    "https://raw.githubusercontent.com/H2KFORGIVEN/hololive-cardgame-fanmade/main/web/data/decklog_decks.json"
)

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
        "source": "bushinavi_live",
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


def _parse_placement_rank(placement: str) -> int:
    s = (placement or "").lower()
    if "1st" in s or "優勝" in s:
        return 1
    if "2nd" in s or "準優勝" in s:
        return 2
    if "3rd" in s:
        return 3
    if "4th" in s or "top 4" in s or "top4" in s:
        return 4
    m = re.search(r"(\d+)(?:st|nd|rd|th)", s)
    if m:
        return int(m.group(1))
    if "top 8" in s or "top8" in s:
        return 8
    return 16


def import_community_tournaments(
    store: Optional[Storage] = None,
) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]], dict[str, int]]:
    """Load community historical events (823) + WGP Championship decks (52)."""
    st = store or default_storage
    glossary = st.load_glossary()
    members_map = {**MEMBERS_ZH, **glossary.get("members", {})}

    events_out: dict[str, dict[str, Any]] = {}
    decks_out: dict[str, dict[str, Any]] = {}
    comm_count = 0
    wgp_count = 0
    wgp_decks = 0

    # 1. Historical BushiNavi archive (2024-10 ~ 2026-04)
    try:
        r = httpx.get(COMMUNITY_EVENTS_URL, headers={"User-Agent": "HoloPrism/1.0"}, timeout=30.0)
        if r.status_code == 200:
            raw_events = r.json()
            for ev in raw_events:
                eid = str(ev.get("event_id") or "").strip()
                rks_raw = ev.get("rankings") or []
                if not eid or not rks_raw:
                    continue
                rks = []
                for rk in rks_raw:
                    oshi_raw = str(rk.get("oshi") or "").strip()
                    code = str(rk.get("deck_code") or "").strip()
                    rks.append(
                        {
                            "rank": int(rk.get("rank") or 999),
                            "player_name": str(rk.get("player_name") or "").strip(),
                            "oshi": oshi_raw,
                            "oshi_zh": _oshi_jp_to_zh(oshi_raw, members_map),
                            "deck_code": code,
                            "decklog_url": str(rk.get("decklog_url") or (DECKLOG_PUBLIC_URL.format(code=code) if code else "")),
                        }
                    )
                rks.sort(key=lambda x: x["rank"])
                events_out[eid] = {
                    "event_id": int(eid) if eid.isdigit() else eid,
                    "source": "community_archive",
                    "series_title": str(ev.get("series_title") or "").strip(),
                    "event_title": str(ev.get("event_title") or "").strip(),
                    "event_date": str(ev.get("event_date") or "")[:10],
                    "place": str(ev.get("place") or "").strip(),
                    "game_format": str(ev.get("game_format") or "スタンダード").strip(),
                    "joined_player_count": int(ev.get("joined_player_count") or 0),
                    "max_join_count": int(ev.get("max_join_count") or 0),
                    "source_url": str(ev.get("source_url") or ""),
                    "rankings": rks,
                }
                comm_count += 1
    except Exception:
        pass

    # 2. WGP / Major International Championship Decks (Tokyo, Chiba, Taipei, Aichi, KL, Tour 2026)
    try:
        r2 = httpx.get(COMMUNITY_WGP_URL, headers={"User-Agent": "HoloPrism/1.0"}, timeout=30.0)
        if r2.status_code == 200:
            raw_wgp = r2.json()
            grouped: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
            for idx, dk in enumerate(raw_wgp):
                ev_name = str(dk.get("event") or "WGP Championship").strip()
                ev_date = str(dk.get("event_date") or "")[:10]
                code = str(dk.get("deck_code") or "").strip()
                oshi_raw = str(dk.get("oshi") or "").strip()
                placement = str(dk.get("placement") or "").strip()
                rank = _parse_placement_rank(placement)
                grouped[(ev_name, ev_date)].append(
                    {
                        "rank": rank,
                        "player_name": placement or f"Top {rank}",
                        "oshi": oshi_raw,
                        "oshi_zh": _oshi_jp_to_zh(oshi_raw, members_map),
                        "deck_code": code,
                        "decklog_url": str(dk.get("url") or (DECKLOG_PUBLIC_URL.format(code=code) if code else "")),
                    }
                )
                if code:
                    oshi_cards = dk.get("oshi_cards") or []
                    oshi_cid = oshi_cards[0].get("card_id") if oshi_cards else None
                    main_cards: dict[str, int] = {}
                    for m in dk.get("main_deck") or []:
                        cid = str(m.get("card_id") or "").strip()
                        cnt = int(m.get("count") or 0)
                        if cid and cnt > 0:
                            main_cards[cid] = main_cards.get(cid, 0) + cnt
                    yell_cards: dict[str, int] = {}
                    for y in dk.get("cheer_deck") or []:
                        cid = str(y.get("card_id") or "").strip()
                        cnt = int(y.get("count") or 0)
                        if cid and cnt > 0:
                            yell_cards[cid] = yell_cards.get(cid, 0) + cnt
                    if main_cards or oshi_cid:
                        decks_out[code] = {
                            "deck_code": code,
                            "title": str(dk.get("title") or "").strip(),
                            "deck_url": str(dk.get("url") or DECKLOG_PUBLIC_URL.format(code=code)),
                            "oshi_card_id": oshi_cid,
                            "main_cards": main_cards,
                            "yell_cards": yell_cards,
                        }
                        wgp_decks += 1

            for idx, ((ev_name, ev_date), rks) in enumerate(grouped.items(), 1):
                rks.sort(key=lambda x: x["rank"])
                key = f"wgp-{idx}-{ev_date}"
                events_out[key] = {
                    "event_id": key,
                    "source": "wgp_championship",
                    "series_title": f"🏆 {ev_name}",
                    "event_title": "國際錦標賽 / 大型公式賽",
                    "event_date": ev_date,
                    "place": ev_name,
                    "game_format": "スタンダード",
                    "joined_player_count": 128,
                    "max_join_count": 128,
                    "source_url": rks[0]["decklog_url"] if rks else "",
                    "rankings": rks,
                }
                wgp_count += 1
    except Exception:
        pass

    return events_out, decks_out, {
        "community_events": comm_count,
        "wgp_events": wgp_count,
        "wgp_decks": wgp_decks,
    }


def _refresh_event_oshi_names(events: list[dict[str, Any]], members_map: dict[str, str]) -> None:
    for ev in events:
        for rk in ev.get("rankings") or []:
            rk["oshi_zh"] = _oshi_jp_to_zh(str(rk.get("oshi") or ""), members_map)


def compute_meta_summary(store: Optional[Storage] = None) -> dict[str, Any]:
    st = store or default_storage
    archive_path = st.data_dir / "meta_events_archive.json"
    events_path = st.data_dir / "meta_events.json"
    events: list[dict[str, Any]] = _read_json(
        archive_path if archive_path.exists() else events_path, []
    )
    decks: dict[str, Any] = _read_json(st.data_dir / "meta_decks.json", {})
    glossary = st.load_glossary()
    members_map = {**MEMBERS_ZH, **glossary.get("members", {})}
    specs = st.load_card_specs()
    all_sets = st.load_all_sets_data()

    _refresh_event_oshi_names(events, members_map)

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

    valid_dates = [e.get("event_date", "") for e in events if e.get("event_date")]
    ref_date_str = max(valid_dates) if valid_dates else datetime.now(timezone.utc).strftime("%Y-%m-%d")
    try:
        ref_dt = datetime.strptime(ref_date_str, "%Y-%m-%d")
    except ValueError:
        ref_dt = datetime.now(timezone.utc).replace(tzinfo=None)

    def _build_window(days: Optional[int], scope: str) -> dict[str, Any]:
        cutoff = (ref_dt - timedelta(days=days)).strftime("%Y-%m-%d") if days else ""
        filtered = []
        for e in events:
            if not e.get("rankings"):
                continue
            if cutoff and (e.get("event_date") or "") < cutoff:
                continue
            players = e.get("joined_player_count") or 0
            src = e.get("source") or ""
            if scope == "major" and players < 32 and src != "wgp_championship":
                continue
            if scope == "championship" and players < 64 and src != "wgp_championship":
                continue
            filtered.append(e)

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
        total_wins = sum(x["wins"] for x in stats.values()) or 1
        for s in stats.values():
            share = round((s["top_cuts"] / total_entries) * 100, 1) if total_entries else 0.0
            win_share = round((s["wins"] / total_wins) * 100, 1)
            weighted = round(s["wins"] * 3.0 + s["top4"] * 1.5 + s["top_cuts"] * 0.5, 1)
            cid, img, color = _find_oshi_media(s["oshi_jp"])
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
        if archetypes and archetypes[0]["share_pct"] >= 6.0 and not any(a["tier"] == "T1" for a in archetypes):
            for a in archetypes[:3]:
                if a["share_pct"] >= 6.0:
                    a["tier"] = "T1"

        return {
            "events_count": len(filtered),
            "total_entries": total_entries,
            "archetypes": archetypes,
        }

    sources_count: dict[str, int] = defaultdict(int)
    for ev in events:
        sources_count[str(ev.get("source") or "bushinavi_live")] += 1

    total_entries_all = sum(len(e.get("rankings") or []) for e in events)
    summary = {
        "updated_at": now_iso(),
        "reference_date": ref_date_str,
        "total_events": len(events),
        "total_entries": total_entries_all,
        "total_decks": len(decks),
        "sources": dict(sources_count),
        "windows": {
            "14d": {sc: _build_window(14, sc) for sc in ("all", "major", "championship")},
            "30d": {sc: _build_window(30, sc) for sc in ("all", "major", "championship")},
            "90d": {sc: _build_window(90, sc) for sc in ("all", "major", "championship")},
            "180d": {sc: _build_window(180, sc) for sc in ("all", "major", "championship")},
            "all": {sc: _build_window(None, sc) for sc in ("all", "major", "championship")},
        },
    }
    _write_json(st.data_dir / "meta_summary.json", summary)
    return summary


async def sync_tournaments(
    store: Optional[Storage] = None,
    max_pages: int = 4,
    max_new_details: int = 80,
    max_new_decks: int = 40,
    include_community: bool = False,
    progress: ProgressCallback = None,
) -> dict[str, Any]:
    st = store or default_storage
    glossary = st.load_glossary()
    members_map = {**MEMBERS_ZH, **glossary.get("members", {})}

    archive_path = st.data_dir / "meta_events_archive.json"
    events_path = st.data_dir / "meta_events.json"
    decks_path = st.data_dir / "meta_decks.json"

    existing_list: list[dict[str, Any]] = _read_json(
        archive_path if archive_path.exists() else events_path, []
    )
    events_by_id: dict[str, dict[str, Any]] = {
        str(e["event_id"]): e for e in existing_list if e.get("event_id")
    }
    decks_by_code: dict[str, dict[str, Any]] = _read_json(decks_path, {})

    comm_stats = {}
    if include_community:
        if progress:
            progress("community", 0, 1, "正在匯入社群歷史賽事（823 場）與 WGP 國際錦標賽卡表…")
        c_events, c_decks, comm_stats = import_community_tournaments(st)
        for k, ev in c_events.items():
            if k not in events_by_id or not events_by_id[k].get("rankings"):
                events_by_id[k] = ev
        for code, dk in c_decks.items():
            if code not in decks_by_code:
                decks_by_code[code] = dk

    fetched_details = 0
    fetched_decks = 0

    async with httpx.AsyncClient(headers=BUSHINAVI_HEADERS, timeout=20.0, follow_redirects=True) as client:
        # 1. Fetch recent event summaries (newest first)
        summaries: list[dict[str, Any]] = []
        seen_ids: set[str] = set()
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
                    eid = str(ev.get("event_id") or "").strip()
                    if eid and eid not in seen_ids:
                        seen_ids.add(eid)
                        summaries.append(ev)
            except Exception:
                break
            await asyncio.sleep(0.18)

        # 2. Fetch details incrementally for unseen events
        pending_ids = [
            int(s["event_id"])
            for s in summaries
            if str(s["event_id"]) not in events_by_id
            or not events_by_id[str(s["event_id"])].get("rankings")
        ][:max_new_details]

        sem = asyncio.Semaphore(5)

        async def _fetch_detail(eid: int) -> None:
            nonlocal fetched_details
            async with sem:
                await asyncio.sleep(0.1)
                try:
                    r = await client.get(BUSHINAVI_DETAIL_URL.format(event_id=eid))
                    if r.status_code == 200:
                        body = r.json().get("success") or {}
                        detail = flatten_bushinavi_detail(eid, body, members_map)
                        if detail["rankings"]:
                            events_by_id[str(eid)] = detail
                            fetched_details += 1
                except Exception:
                    pass

        if pending_ids:
            if progress:
                progress("event_details", 0, len(pending_ids), f"正在抓取 {len(pending_ids)} 場賽事上位成績…")
            await asyncio.gather(*(_fetch_detail(eid) for eid in pending_ids))

        # Full archive (sorted newest first)
        all_completed = [e for e in events_by_id.values() if e.get("rankings")]
        _refresh_event_oshi_names(all_completed, members_map)
        all_completed.sort(
            key=lambda e: (e.get("event_date", ""), str(e.get("event_id", ""))), reverse=True
        )
        _write_json(archive_path, all_completed)

        # Curated public list (all WGP + all 64+ major + latest 320 completed)
        curated: list[dict[str, Any]] = []
        seen_c: set[str] = set()
        for e in all_completed[:320]:
            k = str(e["event_id"])
            curated.append(e)
            seen_c.add(k)
        for e in all_completed:
            k = str(e["event_id"])
            if k in seen_c:
                continue
            if e.get("source") == "wgp_championship" or (e.get("joined_player_count") or 0) >= 64:
                curated.append(e)
                seen_c.add(k)
        curated.sort(
            key=lambda e: (e.get("event_date", ""), str(e.get("event_id", ""))), reverse=True
        )
        _write_json(events_path, curated)

        # 3. Fetch DeckLog recipes for top-4 finishers not yet cached
        candidate_codes: list[str] = []
        seen_codes: set[str] = set()
        for ev in curated:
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
                await asyncio.sleep(0.12)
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
        "events_archive_total": len(all_completed),
        "events_public_total": len(curated),
        "total_entries": summary.get("total_entries"),
        "fetched_details": fetched_details,
        "decks_total": len(decks_by_code),
        "fetched_decks": fetched_decks,
        "community": comm_stats,
        "sources": summary.get("sources"),
        "reference_date": summary.get("reference_date"),
    }
