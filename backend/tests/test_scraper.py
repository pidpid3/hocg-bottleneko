from __future__ import annotations

import httpx

from backend.official_sync import (
    OFFICIAL_CARDLIST_URL,
    OFFICIAL_SEARCH_EX_URL,
    USER_AGENT,
    parse_official_expansions,
    parse_official_page,
)
from backend.scraper import parse_card_detail, parse_set_listing, parse_top_sets


def test_parse_top_sets_fixture():
    html = """
    <html><body>
      <input type="checkbox" name="vers[]" value="hbp10" id="hbp10V">
      <label for="hbp10V">[hBP10]グローリー・エコー</label>
      <input type="checkbox" name="vers[]" value="hsd01" id="hsd01V">
      <label for="hsd01V">[hSD01]ときのそら＆AZKi</label>
      <input type="checkbox" name="vers[]" value="yell01" id="yell01V">
      <label for="yell01V">エール</label>
    </body></html>
    """
    sets = parse_top_sets(html)
    assert len(sets) == 3
    assert sets[0].code == "hBP10"
    assert sets[0].category == "booster"
    assert sets[1].category == "starter"
    assert sets[2].category == "yell"


def test_parse_set_listing_fixture():
    html = """
    <h3>SEC Card List</h3>
    <div class="row" id="card-lits">
      <div class="card-product">
        <a href="https://yuyu-tei.jp/sell/hocg/card/hbp10/10005">
          <img src="https://card.yuyu-tei.jp/hocg/100_140/hbp10/10005.jpg" alt="hBP10-002 SEC" class="card"/>
        </a>
        <span class="border-dark">hBP10-002</span>
        <h4>アユンダ・リス(パラレル/サイン)</h4>
        <strong>49,800 円</strong>
        <label class="cart_sell_zaiko">在庫 : 1 点</label>
      </div>
    </div>
    """
    variants, cover = parse_set_listing(html, "hbp10")
    assert len(variants) == 1
    assert variants[0].card_id == "hBP10-002"
    assert variants[0].rarity == "SEC"
    assert variants[0].price_jpy == 49800
    assert variants[0].variant_label == "パラレル/サイン"
    assert variants[0].in_stock is True
    assert cover == "https://card.yuyu-tei.jp/hocg/front/hbp10/10005.jpg"


def test_parse_card_detail_malformed_th_fixture():
    html = """
    <table><tbody>
      <tr><th>カード種類</th><td>推しホロメン</td><th>属性</th><td>白</td></tr>
      <tr><th>ライフ</td></th><td>5</td><td></td><td></td></tr>
      <tr><th colspan="4">推しスキル</th></tr>
      <tr><td colspan="4">推しステージスキル テスト<br>効果本文</td></tr>
      <tr><th colspan="4">エクストラ</th></tr>
      <tr><td colspan="4">このホロメンはデッキに何枚でも入れられる</td></tr>
    </tbody></table>
    """
    spec = parse_card_detail(html, card_id="hBP10-002", name_jp="獅白ぼたん")
    assert spec.card_type == "推しホロメン"
    assert spec.life == 5
    assert "テスト" in spec.oshi_skill_jp
    assert spec.unlimited_copies is True


def test_official_cardlist_live():
    with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=20.0, follow_redirects=True) as client:
        top_html = client.get(OFFICIAL_CARDLIST_URL).text
        exps = parse_official_expansions(top_html)
        assert len(exps) >= 30
        p_html = client.get(
            OFFICIAL_SEARCH_EX_URL,
            params={"expansion": "hBP08", "view": "text", "page": 1},
        ).text
        items = parse_official_page(p_html, set_slug="hbp08")
        assert len(items) == 15
        sp, var = items[0]
        assert sp.card_id != ""
        assert sp.card_type != ""
        assert var.image_url.startswith("https://hololive-official-cardgame.com/")
