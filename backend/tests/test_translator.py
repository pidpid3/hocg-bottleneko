from __future__ import annotations

import asyncio

from backend.models import CardSpec, CardTranslation
from backend.storage import Storage
from backend.translator import CardTranslator, _build_sorted_terms, protect_terms, restore_terms


def test_glossary_protect_and_restore(tmp_path):
    store = Storage(tmp_path)
    glossary = store.load_glossary()
    sorted_terms = _build_sorted_terms(glossary)

    src = "【コラボエフェクト】自分の「獅白ぼたん」がアーツを使った時、デッキを1枚引く。"
    prot, ph = protect_terms(src, sorted_terms)
    assert "獅白ぼたん" not in prot
    assert "【コラボエフェクト】" not in prot
    restored = restore_terms(prot, ph)
    assert "【聯動效果】" in restored
    assert "獅白牡丹" in restored


def test_live_gtx_preserves_placeholders_and_manual_protection(tmp_path):
    store = Storage(tmp_path)
    tr = CardTranslator(store)

    # Seed a manual translation that MUST NOT be overwritten
    store.upsert_translation(
        CardTranslation(
            card_id="MANUAL-001",
            name_zh="我的手動譯名",
            effect_zh="手動效果文字",
            source="manual",
        )
    )

    specs = [
        CardSpec(
            card_id="MANUAL-001",
            name_jp="獅白ぼたん",
            effect_jp="【コラボエフェクト】自分のデッキを1枚引く。",
        ),
        CardSpec(
            card_id="TEST-001",
            name_jp="獅白ぼたん",
            effect_jp="【コラボエフェクト】自分の「水宮枢」がダウンした時、アーカイブから1枚戻す。",
            tags=["#DEV_IS", "#FLOW GLOW", "#ケモミミ"],
        ),
    ]

    res = asyncio.run(tr.translate_specs(specs))
    assert res["skipped_manual"] == 1
    assert res["translated"] == 1

    saved = store.load_translations()
    assert saved["MANUAL-001"].name_zh == "我的手動譯名"
    assert saved["MANUAL-001"].source == "manual"
    assert saved["TEST-001"].name_zh == "獅白牡丹"
    assert "【聯動效果】" in saved["TEST-001"].effect_zh
    assert "水宮樞" in saved["TEST-001"].effect_zh
    assert "#獸耳" in saved["TEST-001"].tags_zh


def test_fix_member_translations(tmp_path):
    from backend.translator import fix_member_translations

    st = Storage(tmp_path)
    st.save_card_specs(
        {
            "C1": CardSpec(card_id="C1", name_jp="鈴鳴つづり"),
            "C2": CardSpec(card_id="C2", name_jp="ムーナ・ホシノヴァ"),
            "C3": CardSpec(card_id="C3", name_jp="アイラニ・イオフィフティーン"),
            "C4": CardSpec(card_id="C4", name_jp="百灯キョーコ"),
            "C5": CardSpec(card_id="C5", name_jp="熱千めら"),
            "C6": CardSpec(card_id="C6", name_jp="宙科そぴあ"),
        }
    )
    st.save_translations(
        {
            "C1": CardTranslation(card_id="C1", name_zh="鐘形拼寫", source="auto"),
            "C2": CardTranslation(card_id="C2", name_zh="暮娜·星之瓦", source="auto"),
            "C3": CardTranslation(card_id="C3", name_zh="艾拉妮·伊歐菲十五", source="auto"),
            "C4": CardTranslation(card_id="C4", name_zh="百燈京子", source="auto"),
            "C5": CardTranslation(card_id="C5", name_zh="熱千梅拉", source="auto"),
            "C6": CardTranslation(card_id="C6", name_zh="索拉西娜·索皮亞", effect_zh="與鐘形拼寫聯動", source="auto"),
        }
    )
    res = fix_member_translations(st)
    assert res["fixed_cards"] == 6
    saved = st.load_translations()
    assert saved["C1"].name_zh == "鈴鳴綴"
    assert saved["C2"].name_zh == "穆娜·霍希諾瓦"
    assert saved["C3"].name_zh == "艾拉妮·伊歐菲芙婷"
    assert saved["C4"].name_zh == "百燈響子"
    assert saved["C5"].name_zh == "熱千玫拉"
    assert saved["C6"].name_zh == "宙科索菲婭"
    assert "鈴鳴綴" in saved["C6"].effect_zh
