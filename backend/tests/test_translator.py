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
