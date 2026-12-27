from __future__ import annotations

import asyncio
import json
import re
from typing import Callable, Optional

import httpx

from backend.glossary import translate_tags
from backend.models import AppSettings, CardSpec, CardTranslation
from backend.storage import Storage, now_iso, storage as default_storage

GOOGLE_TRANSLATE_URL = "https://translate.googleapis.com/translate_a/single"
BATCH_SEP = "\nZXQSEPQXZ\n"
BATCH_SEP_RE = re.compile(r"\s*ZXQSEPQXZ\s*", re.IGNORECASE)
MAX_BATCH_CHARS = 1200

_UNTRANSLATED_JP_RE = re.compile(
    r"(?:この|自分の|相手の|デッキ|ホロメン|ダメージを受け|枚引く|見る|送る|アーカイブ|ターンに|ことができる|シャッフル|公開し)"
)


def _looks_untranslated_jp(field_name: str, text: str) -> bool:
    """Detect effect/skill fields that accidentally still contain untranslated Japanese rules text."""
    if field_name not in ("effect_zh", "text_zh", "oshi_skill_zh", "oshi_sp_skill_zh"):
        return False
    val = (text or "").strip()
    if not val:
        return False
    lines = val.split("\n")
    body = (
        "\n".join(lines[1:])
        if len(lines) > 1 and field_name in ("effect_zh", "oshi_skill_zh", "oshi_sp_skill_zh")
        else val
    )
    return len(_UNTRANSLATED_JP_RE.findall(body)) >= 2

ProgressCallback = Optional[Callable[[int, int, str], None]]


def _build_sorted_terms(glossary: dict[str, dict[str, str]]) -> list[tuple[str, str]]:
    merged: dict[str, str] = {}
    for section in ("terms", "members"):
        sec = glossary.get(section, {})
        if isinstance(sec, dict):
            for k, v in sec.items():
                if k and v:
                    merged[k] = v
    return sorted(merged.items(), key=lambda x: -len(x[0]))


def protect_terms(text: str, sorted_terms: list[tuple[str, str]]) -> tuple[str, dict[str, str]]:
    """Replace matched Japanese HOCG terms & Hololive names with resilient tokens."""
    placeholders: dict[str, str] = {}
    if not text:
        return "", placeholders
    out = text
    idx = 0
    for jp, zh in sorted_terms:
        if jp in out:
            token = f"ZXG{idx}XZ"
            out = out.replace(jp, token)
            placeholders[token] = zh
            idx += 1
    return out, placeholders


def restore_terms(text: str, placeholders: dict[str, str]) -> str:
    if not text or not placeholders:
        return text
    out = text
    for token, zh in placeholders.items():
        # Tolerate minor whitespace/case changes introduced by MT
        pat = re.compile(re.escape(token), re.IGNORECASE)
        out = pat.sub(zh, out)
    # Clean residual spacing around CJK brackets introduced by MT
    out = re.sub(r"\s*【\s*", "【", out)
    out = re.sub(r"\s*】\s*", "】", out)
    out = out.replace("（ ", "（").replace(" ）", "）")
    out = out.replace("「 ", "「").replace(" 」", "」")
    out = out.replace("：", "：")
    # Common Simplified -> Traditional phrasing polish for TCG text
    tc_fixes = [
        ("抽取", "抽"),
        ("弃牌区", "棄牌區"),
        ("舍弃", "捨棄"),
        ("卡组", "牌組"),
        ("手牌中", "手牌中"),
        ("该成员", "該成員"),
        ("对手的", "對手的"),
        ("自己的", "自己的"),
        ("回合1次", "回合1次"),
        ("游戏1次", "場遊戲1次"),
        ("，", "，"),
    ]
    for src, dst in tc_fixes:
        if src != dst:
            out = out.replace(src, dst)
    return out.strip()


def _only_tokens_and_punct(text: str) -> bool:
    cleaned = re.sub(r"ZXG\d+XZ", "", text)
    cleaned = re.sub(r"[\s\d\+\-\*\/:：.,，。、・！!？?\(\)（）\[\]［］【】「」『』#\-_~〜]+", "", cleaned)
    return len(cleaned) == 0


async def _gtx_translate_single(client: httpx.AsyncClient, text: str) -> str:
    if not text.strip():
        return ""
    params = {"client": "gtx", "sl": "ja", "tl": "zh-TW", "dt": "t"}
    for attempt in range(3):
        try:
            r = await client.post(
                GOOGLE_TRANSLATE_URL,
                params=params,
                data={"q": text},
                timeout=20.0,
            )
            if r.status_code in (429, 500, 502, 503, 504):
                await asyncio.sleep(1.5 * (2**attempt))
                continue
            r.raise_for_status()
            data = r.json()
            if isinstance(data, list) and data and isinstance(data[0], list):
                return "".join(chunk[0] for chunk in data[0] if chunk and chunk[0])
            return text
        except Exception:
            if attempt < 2:
                await asyncio.sleep(1.2 * (2**attempt))
    return text


async def _gtx_translate_batch(client: httpx.AsyncClient, texts: list[str]) -> list[str]:
    if not texts:
        return []
    if len(texts) == 1:
        return [await _gtx_translate_single(client, texts[0])]
    joined = BATCH_SEP.join(texts)
    translated = await _gtx_translate_single(client, joined)
    parts = BATCH_SEP_RE.split(translated)
    if len(parts) == len(texts):
        return [p.strip() for p in parts]
    # Fallback to individual calls on separator mismatch
    out: list[str] = []
    for t in texts:
        out.append(await _gtx_translate_single(client, t))
        await asyncio.sleep(0.05)
    return out


async def _llm_translate_card(
    spec: CardSpec,
    glossary: dict[str, dict[str, str]],
    settings: AppSettings,
) -> Optional[CardTranslation]:
    system_prompt = (
        "你是 hololive OFFICIAL CARD GAME (HOCG) 的專業繁體中文翻譯。"
        "請將以下卡片的日文欄位翻譯為自然、準確的臺灣繁體中文。"
        "遊戲術語：推しホロメン=主推成員、ホロメン=成員、コラボ=聯動、ブルーム=Bloom、"
        "アーカイブ=棄牌區、バトンタッチ=接力、ホロパワー=Holo Power、エール=應援、ダウン=擊倒、"
        "アーツ=藝能技。請嚴格只回傳合法 JSON 物件，鍵為："
        "name_zh, effect_zh, arts_zh, oshi_skill_zh, oshi_sp_skill_zh, text_zh, extra_zh。"
    )
    payload = {
        "name_jp": spec.name_jp,
        "effect_jp": spec.effect_jp,
        "arts_jp": spec.arts_jp,
        "oshi_skill_jp": spec.oshi_skill_jp,
        "oshi_sp_skill_jp": spec.oshi_sp_skill_jp,
        "text_jp": spec.text_jp,
        "extra_jp": spec.extra_jp,
    }
    user_msg = json.dumps(payload, ensure_ascii=False)
    raw_json_str = ""

    if settings.translation_provider == "gemini" and settings.gemini_api_key:
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"gemini-2.5-flash:generateContent?key={settings.gemini_api_key}"
        )
        body = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"parts": [{"text": user_msg}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.1},
        }
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(url, json=body)
            resp.raise_for_status()
            data = resp.json()
            raw_json_str = (
                data.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "")
            )
    elif settings.translation_provider == "openai" and settings.openai_api_key:
        from openai import AsyncOpenAI

        oai = AsyncOpenAI(api_key=settings.openai_api_key)
        res = await oai.chat.completions.create(
            model="gpt-4o-mini",
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_msg},
            ],
            response_format={"type": "json_object"},
            temperature=0.1,
        )
        raw_json_str = res.choices[0].message.content or ""
    else:
        return None

    parsed = json.loads(raw_json_str)
    return CardTranslation(
        card_id=spec.card_id,
        name_zh=str(parsed.get("name_zh", "") or ""),
        effect_zh=str(parsed.get("effect_zh", "") or ""),
        arts_zh=str(parsed.get("arts_zh", "") or ""),
        oshi_skill_zh=str(parsed.get("oshi_skill_zh", "") or ""),
        oshi_sp_skill_zh=str(parsed.get("oshi_sp_skill_zh", "") or ""),
        text_zh=str(parsed.get("text_zh", "") or ""),
        extra_zh=str(parsed.get("extra_zh", "") or ""),
        tags_zh=translate_tags(spec.tags, glossary),
        source="llm",
        updated_at=now_iso(),
    )


class CardTranslator:
    def __init__(self, store: Optional[Storage] = None):
        self.store = store or default_storage

    async def translate_specs(
        self,
        specs: list[CardSpec],
        force: bool = False,
        progress: ProgressCallback = None,
    ) -> dict:
        glossary = self.store.load_glossary()
        settings = self.store.load_settings()
        existing = self.store.load_translations()
        sorted_terms = _build_sorted_terms(glossary)

        fields = [
            ("name_jp", "name_zh"),
            ("effect_jp", "effect_zh"),
            ("arts_jp", "arts_zh"),
            ("oshi_skill_jp", "oshi_skill_zh"),
            ("oshi_sp_skill_jp", "oshi_sp_skill_zh"),
            ("text_jp", "text_zh"),
            ("extra_jp", "extra_zh"),
        ]

        pending: list[CardSpec] = []
        skipped_manual = 0
        skipped_existing = 0
        for sp in specs:
            cur = existing.get(sp.card_id)
            if cur and cur.source == "manual":
                skipped_manual += 1
                continue
            if cur and not force:
                has_missing = any(
                    bool((getattr(sp, src_f, "") or "").strip())
                    and (
                        not bool((getattr(cur, dst_f, "") or "").strip())
                        or _looks_untranslated_jp(dst_f, getattr(cur, dst_f, "") or "")
                    )
                    for src_f, dst_f in fields
                )
                if not has_missing and (cur.name_zh or not sp.name_jp):
                    skipped_existing += 1
                    continue
            pending.append(sp)

        if not pending:
            if progress:
                progress(1, 1, "所有卡片皆已翻譯完成")
            return {
                "translated": 0,
                "skipped_manual": skipped_manual,
                "skipped_existing": skipped_existing,
                "failed": 0,
            }

        translated_count = 0
        failed_count = 0
        total = len(pending)

        # Optional LLM mode when user explicitly configured a key
        if settings.translation_provider in ("gemini", "openai") and (
            (settings.translation_provider == "gemini" and settings.gemini_api_key)
            or (settings.translation_provider == "openai" and settings.openai_api_key)
        ):
            for idx, sp in enumerate(pending, 1):
                try:
                    tr = await _llm_translate_card(sp, glossary, settings)
                    if tr:
                        existing[sp.card_id] = tr
                        translated_count += 1
                except Exception:
                    failed_count += 1
                if progress and (idx % 5 == 0 or idx == total):
                    progress(idx, total, f"AI 翻譯進度 {idx}/{total} ({sp.card_id})")
                if idx % 20 == 0:
                    self.store.save_translations(existing)
            self.store.save_translations(existing)
            return {
                "translated": translated_count,
                "skipped_manual": skipped_manual,
                "skipped_existing": skipped_existing,
                "failed": failed_count,
            }

        # Free glossary-protected batched translation pipeline
        # Prepare items and offline-resolvable hits (keep already-translated fields when not force)
        results_map: dict[str, dict[str, str]] = {}
        # queue items: (card_id, target_field, protected_text, placeholders)
        queue: list[tuple[str, str, str, dict[str, str]]] = []

        for sp in pending:
            cur = existing.get(sp.card_id)
            results_map[sp.card_id] = {}
            for src_f, dst_f in fields:
                raw_val = getattr(sp, src_f, "") or ""
                if not raw_val.strip():
                    results_map[sp.card_id][dst_f] = (
                        getattr(cur, dst_f, "") or "" if cur and not force else ""
                    )
                    continue
                cur_val = (getattr(cur, dst_f, "") or "").strip() if cur and not force else ""
                if cur_val and not _looks_untranslated_jp(dst_f, cur_val):
                    results_map[sp.card_id][dst_f] = cur_val
                    continue
                protected, ph = protect_terms(raw_val, sorted_terms)
                # Fast offline path: exact match or only glossary tokens/punctuation
                if _only_tokens_and_punct(protected):
                    results_map[sp.card_id][dst_f] = restore_terms(protected, ph)
                else:
                    queue.append((sp.card_id, dst_f, protected, ph))

        # Group queue into batches <= MAX_BATCH_CHARS
        batches: list[list[tuple[str, str, str, dict[str, str]]]] = []
        cur_batch: list[tuple[str, str, str, dict[str, str]]] = []
        cur_len = 0
        for item in queue:
            add_len = len(item[2]) + len(BATCH_SEP)
            if cur_batch and cur_len + add_len > MAX_BATCH_CHARS:
                batches.append(cur_batch)
                cur_batch = []
                cur_len = 0
            cur_batch.append(item)
            cur_len += add_len
        if cur_batch:
            batches.append(cur_batch)

        total_batches = len(batches)
        if total_batches > 0:
            async with httpx.AsyncClient(
                headers={"User-Agent": "Mozilla/5.0"}, timeout=25.0
            ) as client:
                for b_idx, batch in enumerate(batches, 1):
                    texts = [it[2] for it in batch]
                    try:
                        translated_texts = await _gtx_translate_batch(client, texts)
                        for (cid, dst_f, prot, ph), tr_text in zip(batch, translated_texts):
                            restored = restore_terms(tr_text, ph)
                            if _looks_untranslated_jp(dst_f, restored):
                                retry_tr = await _gtx_translate_single(client, prot)
                                restored = restore_terms(retry_tr, ph)
                                await asyncio.sleep(0.1)
                            results_map[cid][dst_f] = restored
                    except Exception:
                        # Fallback to individual calls so one bad batch never leaves raw JP
                        for cid, dst_f, prot, ph in batch:
                            try:
                                single = await _gtx_translate_single(client, prot)
                                results_map[cid][dst_f] = restore_terms(single, ph)
                            except Exception:
                                results_map[cid][dst_f] = restore_terms(prot, ph)
                                failed_count += 1
                            await asyncio.sleep(0.15)
                    if progress:
                        progress(b_idx, total_batches, f"翻譯批次 {b_idx}/{total_batches}…")
                    # Save periodically so progress is never lost
                    if b_idx % 10 == 0:
                        self._commit_translations(pending, results_map, existing, glossary)
                    await asyncio.sleep(0.18)

        translated_count = self._commit_translations(pending, results_map, existing, glossary)
        if progress:
            progress(total, total, f"翻譯完成：共 {translated_count} 張卡片")

        return {
            "translated": translated_count,
            "skipped_manual": skipped_manual,
            "skipped_existing": skipped_existing,
            "failed": failed_count,
        }

    def _commit_translations(
        self,
        pending: list[CardSpec],
        results_map: dict[str, dict[str, str]],
        existing: dict[str, CardTranslation],
        glossary: dict[str, dict[str, str]],
    ) -> int:
        ts = now_iso()
        count = 0
        for sp in pending:
            # Skip any card that hasn't finished all fields yet during mid-save
            mapped = results_map.get(sp.card_id, {})
            if sp.card_id in existing and existing[sp.card_id].source == "manual":
                continue
            # Check if every non-empty field is ready
            if sp.name_jp and "name_zh" not in mapped:
                continue
            tr = CardTranslation(
                card_id=sp.card_id,
                name_zh=mapped.get("name_zh", sp.name_jp),
                effect_zh=mapped.get("effect_zh", ""),
                arts_zh=mapped.get("arts_zh", ""),
                oshi_skill_zh=mapped.get("oshi_skill_zh", ""),
                oshi_sp_skill_zh=mapped.get("oshi_sp_skill_zh", ""),
                text_zh=mapped.get("text_zh", ""),
                extra_zh=mapped.get("extra_zh", ""),
                tags_zh=translate_tags(sp.tags, glossary),
                source="auto",
                updated_at=ts,
            )
            existing[sp.card_id] = tr
            count += 1
        self.store.save_translations(existing)
        return count


WRONG_NAME_REPLACEMENTS: dict[str, str] = {
    # Exact corrections to match zh.wikipedia.org/zh-tw/Hololive_production verbatim
    "鐘形拼寫": "鈴鳴綴",
    "索拉西娜·索皮亞": "宙科索比亞",
    "宙科索菲婭": "宙科索比亞",
    "百燈響子": "百燈京子",
    "熱千玫拉": "熱千梅拉",
    "穆娜·霍希諾瓦": "暮娜·惑星諾瓦",
    "暮娜·星之瓦": "暮娜·惑星諾瓦",
    "艾拉妮·伊歐菲十五": "艾拉妮·伊歐菲芙婷",
    "阿芸達·麗絲": "阿芸達·栗絲",
    "可波·卡娜埃魯": "可波·卡娜埃露",
    "貝絲蒂亞·澤塔": "維斯提亞·澤塔",
    "拉普拉斯·達克妮絲": "拉普拉斯·暗黑",
    "沙花叉克蘿耶": "沙花叉克蘿伊",
    "一伊那爾棲": "一伊那爾栖",
    "華生·艾米莉亞": "華生·阿米莉亞",
    "塞萊絲·法娜": "塞萊希·法娜",
    "哈科斯·貝爾絲": "哈珂斯·貝爾絲",
    "奧羅·克洛妮": "奧羅·克洛尼",
    "七詩無名": "七詩無銘",
    "芙瓦瓦·阿比斯加德": "軟軟·阿比斯加德",
    "莫可可·阿比斯加德": "茸茸·阿比斯加德",
    "伊莉莎白·蘿絲·布拉德弗雷姆": "伊麗莎白·露絲·布拉德弗雷姆",
    "琪琪·穆林": "琪琪·沐林",
}


def fix_member_translations(
    store: Optional[Storage] = None,
    fetch_wiki: bool = True,
) -> dict[str, int]:
    """Sync authoritative zh-TW names from Chinese Wikipedia and apply across all data."""
    from backend.glossary import (
        MEMBERS_ZH,
        SET_TITLES_ZH,
        default_glossary,
        fetch_wiki_member_names,
        translate_set_title,
    )

    st = store or default_storage
    glossary = st.load_glossary()
    base = default_glossary()

    wiki_names: dict[str, str] = {}
    if fetch_wiki:
        try:
            wiki_names = fetch_wiki_member_names()
        except Exception:
            wiki_names = {}

    merged_members = {**glossary.get("members", {}), **wiki_names, **MEMBERS_ZH}
    glossary["members"] = merged_members
    glossary["sets"] = {**glossary.get("sets", {}), **SET_TITLES_ZH}
    for sec, vals in base.items():
        if sec not in glossary:
            glossary[sec] = vals
    st.save_glossary(glossary)

    replacements = {**WRONG_NAME_REPLACEMENTS, **glossary["members"]}
    ordered_repl = sorted(replacements.items(), key=lambda x: -len(x[0]))

    def _apply_repl(text: str) -> str:
        if not text:
            return text
        out = text
        for src, dst in ordered_repl:
            if src != dst and src in out:
                out = out.replace(src, dst)
        return out

    specs = st.load_card_specs()
    translations = st.load_translations()
    fixed_cards = 0
    skipped_manual = 0

    for cid, tr in translations.items():
        if tr.source == "manual":
            skipped_manual += 1
            continue
        sp = specs.get(cid)
        changed = False
        new_name = tr.name_zh
        if sp and sp.name_jp in glossary["members"]:
            target = glossary["members"][sp.name_jp]
            if new_name != target:
                new_name = target
                changed = True
        else:
            rep = _apply_repl(new_name)
            if rep != new_name:
                new_name = rep
                changed = True

        updates: dict[str, str] = {}
        for f in ("effect_zh", "arts_zh", "oshi_skill_zh", "oshi_sp_skill_zh", "text_zh", "extra_zh"):
            cur_val = getattr(tr, f, "") or ""
            rep_val = _apply_repl(cur_val)
            if rep_val != cur_val:
                updates[f] = rep_val
                changed = True

        if changed:
            translations[cid] = tr.model_copy(
                update={"name_zh": new_name, **updates, "updated_at": now_iso()}
            )
            fixed_cards += 1

    st.save_translations(translations)

    # Update manifest & set JSONs' title_zh
    manifest = st.load_manifest()
    fixed_sets = 0
    updated_manifest = []
    for s in manifest:
        new_zh = translate_set_title(s.title_jp, glossary)
        if new_zh != s.title_zh:
            fixed_sets += 1
            updated_manifest.append(s.model_copy(update={"title_zh": new_zh}))
            sd = st.load_set(s.slug)
            if sd:
                st.save_set(sd.model_copy(update={"title_zh": new_zh}))
        else:
            updated_manifest.append(s)
    st.save_manifest(updated_manifest)

    # Refresh meta events & meta summary with authoritative Wikipedia names
    for meta_file in ("meta_events.json", "meta_events_archive.json"):
        mp = st.data_dir / meta_file
        if mp.exists():
            try:
                evts = json.loads(mp.read_text(encoding="utf-8"))
                for ev in evts:
                    for rk in ev.get("rankings") or []:
                        jp = str(rk.get("oshi") or "").strip()
                        if jp in merged_members:
                            rk["oshi_zh"] = merged_members[jp]
                        else:
                            clean = re.sub(r"[（(][^()（）]+[）)]$", "", jp).strip()
                            rk["oshi_zh"] = merged_members.get(clean, _apply_repl(str(rk.get("oshi_zh") or jp)))
                mp.write_text(json.dumps(evts, ensure_ascii=False, indent=2), encoding="utf-8")
            except Exception:
                pass

    if (st.data_dir / "meta_events_archive.json").exists() or (st.data_dir / "meta_events.json").exists():
        try:
            from backend.meta_sync import compute_meta_summary

            compute_meta_summary(st)
        except Exception:
            pass

    return {
        "wiki_fetched": len(wiki_names),
        "fixed_cards": fixed_cards,
        "fixed_sets": fixed_sets,
        "skipped_manual": skipped_manual,
    }
