from __future__ import annotations

from fastapi.testclient import TestClient

from backend.main import create_app
from backend.models import CardSpec, CardTranslation, CardVariant, SetData, SetSummary
from backend.storage import Storage


def _seed_store(tmp_path) -> Storage:
    st = Storage(tmp_path)
    st.save_manifest(
        [
            SetSummary(
                slug="hbp10",
                code="hBP10",
                title_jp="グローリー・エコー",
                title_zh="榮耀回響",
                category="booster",
                card_count=3,
                unique_card_count=3,
                synced=True,
            )
        ]
    )
    st.save_set(
        SetData(
            slug="hbp10",
            code="hBP10",
            title_jp="グローリー・エコー",
            title_zh="榮耀回響",
            category="booster",
            variants=[
                CardVariant(
                    item_id="1",
                    set_slug="hbp10",
                    card_id="hBP10-001",
                    name_jp="獅白ぼたん",
                    rarity="OSR",
                    price_jpy=500,
                    in_stock=True,
                    thumb_url="https://example.com/1t.jpg",
                    image_url="https://example.com/1.jpg",
                    yuyutei_url="https://yuyu-tei.jp/sell/hocg/card/hbp10/1",
                ),
                CardVariant(
                    item_id="2",
                    set_slug="hbp10",
                    card_id="hBP10-010",
                    name_jp="水宮枢",
                    rarity="C",
                    price_jpy=50,
                    in_stock=True,
                    thumb_url="https://example.com/2t.jpg",
                    image_url="https://example.com/2.jpg",
                    yuyutei_url="https://yuyu-tei.jp/sell/hocg/card/hbp10/2",
                ),
                CardVariant(
                    item_id="3",
                    set_slug="hbp10",
                    card_id="hY01-001",
                    name_jp="白エール",
                    rarity="C",
                    price_jpy=30,
                    in_stock=True,
                    thumb_url="https://example.com/3t.jpg",
                    image_url="https://example.com/3.jpg",
                    yuyutei_url="https://yuyu-tei.jp/sell/hocg/card/hbp10/3",
                ),
            ],
        )
    )
    st.save_card_specs(
        {
            "hBP10-001": CardSpec(
                card_id="hBP10-001", name_jp="獅白ぼたん", card_type="推しホロメン", color="白", life=5
            ),
            "hBP10-010": CardSpec(
                card_id="hBP10-010",
                name_jp="水宮枢",
                card_type="ホロメン",
                color="青",
                bloom_stage="Debut",
                hp=100,
                tags=["#DEV_IS"],
                unlimited_copies=True,
            ),
            "hY01-001": CardSpec(
                card_id="hY01-001", name_jp="白エール", card_type="エール", color="白"
            ),
        }
    )
    st.save_translations(
        {
            "hBP10-010": CardTranslation(
                card_id="hBP10-010", name_zh="水宮樞", tags_zh=["#DEV_IS"], source="auto"
            )
        }
    )
    return st


def test_api_search_translate_and_deck_rules(tmp_path):
    st = _seed_store(tmp_path)
    app = create_app(st)
    client = TestClient(app)

    # Search
    r = client.get("/api/cards/search", params={"q": "水宮樞", "color": "青"})
    assert r.status_code == 200
    assert r.json()["total"] == 1
    assert r.json()["cards"][0]["card_id"] == "hBP10-010"

    # Manual translation edit
    r2 = client.put(
        "/api/translations/hBP10-010",
        json={"name_zh": "水宮樞（校對）", "effect_zh": "測試效果"},
    )
    assert r2.status_code == 200
    assert r2.json()["translation"]["source"] == "manual"

    # Deck CRUD + HOCG 1+50+20 validation (with unlimited_copies Debut allowed > 4)
    r3 = client.post(
        "/api/decks",
        json={
            "name": "測試牌組",
            "oshi_card_id": "hBP10-001",
            "main_cards": {"hBP10-010": 50},
            "yell_cards": {"hY01-001": 20},
        },
    )
    assert r3.status_code == 200
    val = r3.json()["validation"]
    assert val["valid"] is True
    assert val["oshi_count"] == 1
    assert val["main_count"] == 50
    assert val["yell_count"] == 20
    # Total price = 500 + 50*50 + 30*20 = 3600
    assert val["total_price_jpy"] == 3600
    deck_id = r3.json()["deck"]["id"]

    # Invalid deck (missing cards)
    r4 = client.put(
        f"/api/decks/{deck_id}",
        json={"name": "缺卡牌組", "oshi_card_id": None, "main_cards": {"hBP10-010": 10}, "yell_cards": {}},
    )
    assert r4.status_code == 200
    assert r4.json()["validation"]["valid"] is False
    assert len(r4.json()["validation"]["errors"]) == 3

    # Settings mask check
    rs = client.put("/api/settings", json={"gemini_api_key": "AIzaSySecretKey12345"})
    assert rs.status_code == 200
    assert rs.json()["has_gemini_key"] is True
    assert "Secret" not in rs.json()["gemini_api_key_masked"]
