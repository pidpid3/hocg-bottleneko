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
            "C7": CardSpec(card_id="C7", name_jp="ラプラス・ダークネス"),
            "C8": CardSpec(card_id="C8", name_jp="フワワ・アビスガード"),
        }
    )
    st.save_translations(
        {
            "C1": CardTranslation(card_id="C1", name_zh="鐘形拼寫", source="auto"),
            "C2": CardTranslation(card_id="C2", name_zh="穆娜·霍希諾瓦", source="auto"),
            "C3": CardTranslation(card_id="C3", name_zh="艾拉妮·伊歐菲十五", source="auto"),
            "C4": CardTranslation(card_id="C4", name_zh="百燈響子", source="auto"),
            "C5": CardTranslation(card_id="C5", name_zh="熱千玫拉", source="auto"),
            "C6": CardTranslation(card_id="C6", name_zh="宙科索菲婭", effect_zh="與鐘形拼寫聯動", source="auto"),
            "C7": CardTranslation(card_id="C7", name_zh="拉普拉斯·達克妮絲", source="auto"),
            "C8": CardTranslation(card_id="C8", name_zh="芙瓦瓦·阿比斯加德", source="auto"),
        }
    )
    res = fix_member_translations(st, fetch_wiki=False)
    assert res["fixed_cards"] == 8
    saved = st.load_translations()
    assert saved["C1"].name_zh == "鈴鳴綴"
    assert saved["C2"].name_zh == "暮娜·惑星諾瓦"
    assert saved["C3"].name_zh == "艾拉妮·伊歐菲芙婷"
    assert saved["C4"].name_zh == "百燈京子"
    assert saved["C5"].name_zh == "熱千梅拉"
    assert saved["C6"].name_zh == "宙科索比亞"
    assert "鈴鳴綴" in saved["C6"].effect_zh
    assert saved["C7"].name_zh == "拉普拉斯·暗黑"
    assert saved["C8"].name_zh == "軟軟·阿比斯加德"


def test_parse_wiki_member_html():
    from backend.glossary import parse_wiki_member_html

    sample = """
    <table>
      <tr><td>暮娜·惑星諾瓦</td><td>ムーナ・ホシノヴァ ／Moona Hoshinova</td><td>2020年</td></tr>
      <tr><td>沙花叉克蘿伊</td><td>沙花叉クロヱ ／Sakamata Chloe &#91; 69 &#93;</td><td>2021年</td></tr>
      <tr><td>埃莉絲</td><td>アイリス ／IRyS</td><td>2021年</td></tr>
    </table>
    """
    m = parse_wiki_member_html(sample)
    assert m["ムーナ・ホシノヴァ"] == "暮娜·惑星諾瓦"
    assert m["沙花叉クロヱ"] == "沙花叉克蘿伊"
    assert "アイリス" not in m
