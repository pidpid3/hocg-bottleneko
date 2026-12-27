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


def test_search_meta_decks_and_batch_cards(tmp_path):
    from fastapi.testclient import TestClient

    from backend.main import create_app
    from backend.models import CardSpec, CardTranslation

    st = Storage(tmp_path)
    st.save_card_specs(
        {
            "hBP01-001": CardSpec(
                card_id="hBP01-001", name_jp="大空スバル", card_type="推しホロメン", color="黄", life=5
            ),
            "hBP01-104": CardSpec(
                card_id="hBP01-104", name_jp="春先のどか", card_type="サポート", support_type="スタッフ"
            ),
            "hY06-001": CardSpec(
                card_id="hY06-001", name_jp="黄エール", card_type="エール", color="黄"
            ),
        }
    )
    st.save_translations(
        {
            "hBP01-001": CardTranslation(card_id="hBP01-001", name_zh="大空昴"),
            "hBP01-104": CardTranslation(card_id="hBP01-104", name_zh="春先和香"),
        }
    )
    (st.data_dir / "meta_decks.json").write_text(
        json.dumps(
            {
                "DK1": {
                    "deck_code": "DK1",
                    "title": "大空昴優勝",
                    "deck_url": "https://decklog.bushiroad.com/view/DK1",
                    "oshi_card_id": "hBP01-001",
                    "main_cards": {"hBP01-104": 4},
                    "yell_cards": {"hY06-001": 20},
                }
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    (st.data_dir / "meta_events.json").write_text(
        json.dumps(
            [
                {
                    "event_id": 1,
                    "event_title": "測試盃",
                    "event_date": "2026-12-20",
                    "source": "wgp_championship",
                    "joined_player_count": 64,
                    "rankings": [
                        {
                            "rank": 1,
                            "player_name": "Tester",
                            "oshi": "大空スバル",
                            "oshi_zh": "大空昴",
                            "deck_code": "DK1",
                        }
                    ],
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    client = TestClient(create_app(st))
    r = client.get("/api/meta/decks/search", params={"q": "春先和香", "color": "黄", "placement": "wgp"})
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1
    assert body["decks"][0]["deck_code"] == "DK1"
    assert body["decks"][0]["oshi_zh"] == "大空昴"
    assert body["decks"][0]["colors"] == ["黄"]

    r2 = client.get("/api/meta/decks/search", params={"q": "不存在卡片"})
    assert r2.status_code == 200
    assert r2.json()["total"] == 0

    rb = client.post("/api/cards/batch", json={"card_ids": ["hBP01-001", "hBP01-104"]})
    assert rb.status_code == 200
    cards = rb.json()["cards"]
    assert set(cards.keys()) == {"hBP01-001", "hBP01-104"}
    assert cards["hBP01-104"]["translation"]["name_zh"] == "春先和香"
