from __future__ import annotations

import json

from backend.main import validate_deck
from backend.meta_sync import flatten_bushinavi_detail, parse_banlist_html
from backend.models import Deck
from backend.storage import Storage


def test_parse_banlist_html_fixture(tmp_path):
    st = Storage(tmp_path)
    html = """
    <div class="lazyblock-rule-box">
      <h2>制限カード</h2>
      <p>2026/6/19(金)より適用</p>
      <p>hBP01-030 IRyS</p>
      <p>hBP07-101 ASMRマイク</p>
    </div>
    """
    bl = parse_banlist_html(html, st)
    assert bl["effective_date"] == "2026-06-19"
    ids = [x["card_id"] for x in bl["limited"]]
    assert ids == ["hBP01-030", "hBP07-101"]
    assert bl["forbidden"] == []


def test_flatten_bushinavi_detail():
    sample = {
        "joined_player_count": 32,
        "event_detail": {
            "series_title": "ブルームカップ",
            "event_title": "in 東京",
            "start_datetime": "2026-12-20T03:00:00+00:00",
            "place": "秋葉原",
            "game_format_name": "スタンダード",
            "max_join_count": 32,
        },
        "primary_result": {
            "0": {
                "t1": {
                    "rank": 1,
                    "team_member": [
                        {"player_name": "Alice", "deck_param1": "大空スバル", "deck_recipe_id": "1A6M5"}
                    ],
                },
                "t2": {
                    "rank": 2,
                    "team_member": [
                        {"player_name": "Bob", "deck_param1": "獅白ぼたん", "deck_recipe_id": ""}
                    ],
                },
            }
        },
    }
    ev = flatten_bushinavi_detail(999, sample, {"大空スバル": "大空昴", "獅白ぼたん": "獅白牡丹"})
    assert ev["event_date"] == "2026-12-20"
    assert len(ev["rankings"]) == 2
    assert ev["rankings"][0]["oshi_zh"] == "大空昴"
    assert ev["rankings"][0]["deck_code"] == "1A6M5"


def test_validate_deck_enforces_banlist(tmp_path):
    st = Storage(tmp_path)
    (st.data_dir / "banlist.json").write_text(
        json.dumps(
            {
                "forbidden": [{"card_id": "BAD-001", "name_zh": "禁卡測試"}],
                "limited": [{"card_id": "hBP07-101", "name_zh": "ASMR 麥克風"}],
            }
        ),
        encoding="utf-8",
    )
    dk = Deck(
        id="d1",
        name="違規測試",
        oshi_card_id="hBP01-001",
        main_cards={"hBP07-101": 2, "BAD-001": 1},
        yell_cards={},
    )
    val = validate_deck(dk, st)
    assert val.valid is False
    assert any("禁止卡" in e for e in val.errors)
    assert any("限制卡" in e for e in val.errors)
