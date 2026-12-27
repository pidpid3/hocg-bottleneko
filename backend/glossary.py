from __future__ import annotations

import re

SET_TITLES_ZH: dict[str, str] = {
    "ブルーミングレディアンス": "綻放光輝",
    "クインテットスペクトラム": "五重光譜",
    "エリートスパーク": "菁英火花",
    "キュリアスユニバース": "奇異宇宙",
    "エンチャントレガリア": "魔力王權",
    "アヤカシヴァーミリオン": "妖異朱紅",
    "ディーヴァフィーバー": "歌姬狂熱",
    "バウンサーバウンド": "彈跳界線",
    "ボリュームヴォルテックス": "音量漩渦",
    "グローリー・エコー": "榮耀回響",
    "サマー・ホログラム": "夏日全息",
    "エールセット": "應援套組",
    "エール": "應援卡",
    "オフィシャルホロカコレクション-2nd Anniversary-": "官方 HoloCa 收藏組 -2週年-",
    "オフィシャルホロカコレクション-エクストリーマーカップ Final 25-26 A・B-": "官方 HoloCa 收藏組 -Extreamer Cup Final 25-26 A・B-",
    "オフィシャルホロカコレクション-2025ライブセット-": "官方 HoloCa 收藏組 -2025 Live 套組-",
    "オフィシャルホロカコレクション-PCセット-": "官方 HoloCa 收藏組 -PC 套組-",
    "ときのそら＆AZKi": "時乃空 & AZKi",
}

MEMBERS_ZH: dict[str, str] = {
    # JP 0期生
    "ときのそら": "時乃空",
    "ロボ子さん": "蘿蔔子",
    "さくらみこ": "櫻巫女",
    "星街すいせい": "星街彗星",
    "AZKi": "AZKi",
    # JP 1期生
    "夜空メル": "夜空梅露",
    "アキ・ローゼンタール": "亞綺·羅森塔爾",
    "赤井はあと": "赤井心",
    "白上フブキ": "白上吹雪",
    "夏色まつり": "夏色祭",
    # JP 2期生
    "湊あくあ": "湊阿庫婭",
    "紫咲シオン": "紫咲詩音",
    "百鬼あやめ": "百鬼綾目",
    "癒月ちょこ": "癒月巧可",
    "大空スバル": "大空昴",
    # GAMERS
    "大神ミオ": "大神澪",
    "猫又おかゆ": "貓又小粥",
    "戌神ころね": "戌神沁音",
    # JP 3期生
    "兎田ぺこら": "兔田佩克拉",
    "不知火フレア": "不知火芙蕾雅",
    "白銀ノエル": "白銀諾艾爾",
    "宝鐘マリン": "寶鐘瑪琳",
    # JP 4期生
    "天音かなた": "天音彼方",
    "角巻わため": "角卷綿芽",
    "常闇トワ": "常闇永遠",
    "姫森ルーナ": "姬森璐娜",
    "桐生ココ": "桐生可可",
    # JP 5期生
    "雪花ラミィ": "雪花菈米",
    "桃鈴ねね": "桃鈴音音",
    "獅白ぼたん": "獅白牡丹",
    "尾丸ポルカ": "尾丸波爾卡",
    # JP 6期生 / holoX
    "ラプラス・ダークネス": "拉普拉斯·暗黑",
    "鷹嶺ルイ": "鷹嶺琉依",
    "博衣こより": "博衣小夜璃",
    "沙花叉クロヱ": "沙花叉克蘿伊",
    "風真いろは": "風真伊呂波",
    # DEV_IS ReGLOSS
    "火威青": "火威青",
    "音乃瀬奏": "音乃瀨奏",
    "一条莉々華": "一條莉莉華",
    "儒烏風亭らでん": "儒烏風亭螺鈿",
    "轟はじめ": "轟一",
    # DEV_IS FLOW GLOW
    "響咲リオナ": "響咲莉歐娜",
    "虎金妃笑虎": "虎金妃笑虎",
    "水宮枢": "水宮樞",
    "輪堂千速": "輪堂千速",
    "綺々羅々ヴィヴィ": "綺綺羅羅薇薇",
    # アソビ★まわり隊！ (zh.wikipedia.org/zh-tw/Hololive_production)
    "百灯キョーコ": "百燈京子",
    "熱千めら": "熱千梅拉",
    "鈴鳴つづり": "鈴鳴綴",
    "宙科そぴあ": "宙科索比亞",
    # Special / Unit / Alt cards
    "魔法少女かなた": "魔法少女彼方",
    "魔法少女みこ": "魔法少女巫女",
    "魔法少女クロヱ": "魔法少女克蘿伊",
    "魔法少女シオン": "魔法少女詩音",
    "魔法少女マリン": "魔法少女瑪琳",
    "魔法少女ルーナ": "魔法少女璐娜",
    "AIこより": "AI 小夜璃",
    "ラムダック": "ラムダック",
    "FUWAMOCO": "FUWAMOCO",
    "SorAZ": "SorAZ",
    "miComet": "miComet",
    # EN Myth (zh.wikipedia.org/zh-tw/Hololive_production)
    "森カリオペ": "森美聲",
    "小鳥遊キアラ": "小鳥遊琪亞拉",
    "一伊那尓栖": "一伊那爾栖",
    "一伊那爾栖": "一伊那爾栖",
    "がうる・ぐら": "噶嗚·古拉",
    "ワトソン・アメリア": "華生·阿米莉亞",
    # EN Promise / Council (zh.wikipedia.org/zh-tw/Hololive_production)
    "IRyS": "IRyS",
    "オーロ・クロニー": "奧羅·克洛尼",
    "ハコス・ベールズ": "哈珂斯·貝爾絲",
    "七詩ムメイ": "七詩無銘",
    "セレス・ファウナ": "塞萊希·法娜",
    "九十九佐命": "九十九佐命",
    # EN Advent (zh.wikipedia.org/zh-tw/Hololive_production)
    "シオリ・ノヴェラ": "詩織·諾薇拉",
    "古石ビジュー": "古石碧珠",
    "ネリッサ・レイヴンクロフト": "納瑞莎·雷文克羅夫特",
    "フワワ・アビスガード": "軟軟·阿比斯加德",
    "モココ・アビスガード": "茸茸·阿比斯加德",
    # EN Justice (zh.wikipedia.org/zh-tw/Hololive_production)
    "エリザベス・ローズ・ブラッドフレイム": "伊麗莎白·露絲·布拉德弗雷姆",
    "ジジ・ムリン": "琪琪·沐林",
    "セシリア・イマーグリーン": "塞西莉亞·伊默格林",
    "ラオーラ・パンテーラ": "拉歐拉·潘特拉",
    # ID Gen 1-3 (zh.wikipedia.org/zh-tw/Hololive_production)
    "アユンダ・リス": "阿芸達·栗絲",
    "ムーナ・ホシノヴァ": "暮娜·惑星諾瓦",
    "アイラニ・イオフィフティーン": "艾拉妮·伊歐菲芙婷",
    "クレイジー・オリー": "克蕾西·奧莉",
    "アーニャ・メルフィッサ": "阿妮婭·梅爾菲莎",
    "パヴォリア・レイネ": "帕沃莉亞·蕾內",
    "ベスティア・ゼータ": "維斯提亞·澤塔",
    "カエラ・コヴァルスキア": "卡埃拉·科瓦爾斯基亞",
    "こぼ・かなえる": "可波·卡娜埃露",
    # Staff
    "春先のどか": "春先和香",
    "友人A": "友人A",
    "マネちゃん": "經紀人醬",
}

CARD_TYPES_ZH: dict[str, str] = {
    "推しホロメン": "主推成員",
    "ホロメン": "成員",
    "サポート": "支援卡",
    "エール": "應援卡",
}

COLORS_ZH: dict[str, str] = {
    "白": "白",
    "緑": "綠",
    "赤": "紅",
    "青": "藍",
    "紫": "紫",
    "黄": "黃",
    "無": "無",
}

SUPPORT_TYPES_ZH: dict[str, str] = {
    "スタッフ": "工作人員",
    "アイテム": "道具",
    "イベント": "事件",
    "ツール": "裝備",
    "マスコット": "吉祥物",
    "ファン": "粉絲",
}

TERMS_ZH: dict[str, str] = {
    # Exact common sentences first (longest-first matching)
    "このホロメンはデッキに何枚でも入れられる。": "這張成員卡在牌組中可以放入任意張數。",
    "このホロメンはデッキに何枚でも入れられる": "這張成員卡在牌組中可以放入任意張數",
    "ツールは、自分のホロメン1人につき1枚だけ付けられる。": "每位我方成員最多只能裝備1張裝備卡。",
    "マスコットは、自分のホロメン1人につき1枚だけ付けられる。": "每位我方成員最多只能附加1張吉祥物卡。",
    "ファンは、自分のホロメン1人につき1枚だけ付けられる。": "每位我方成員最多只能附加1張粉絲卡。",
    # Labels & headers
    "【コラボエフェクト】": "【聯動效果】",
    "【ブルームエフェクト】": "【Bloom 效果】",
    "【ギフト】": "【天賦】",
    "推しステージスキル": "主推舞台技能",
    "SP推しスキル": "SP 主推技能",
    "推しスキルSP": "SP 主推技能",
    "推しスキル": "主推技能",
    "[ターンに1回]": "[每回合1次]",
    "[ゲームに1回]": "[每場遊戲1次]",
    "［ターンに1回］": "[每回合1次]",
    "［ゲームに1回］": "[每場遊戲1次]",
    "ダウンボーナス": "擊倒獎勵",
    # Mechanics & zones
    "センターポジション": "中央位置",
    "コラボポジション": "聯動位置",
    "バックポジション": "後台位置",
    "センターホロメン": "中央成員",
    "コラボホロメン": "聯動成員",
    "バックホロメン": "後台成員",
    "推しホロメン": "主推成員",
    "エールデッキ": "應援牌組",
    "メインデッキ": "主牌組",
    "ホロパワー": "Holo Power",
    "バトンタッチ": "接力",
    "アーカイブ": "棄牌區",
    "ブルーム": "Bloom",
    "コラボ": "聯動",
    "ホロメン": "成員",
    "サポート": "支援卡",
    "エール": "應援",
    "アーツ": "藝能技",
    "ダメージ": "傷害",
    "ステージ": "舞台",
    "ライフ": "生命值",
    "ダウン": "擊倒",
    "Limited": "Limited",
}

TAGS_ZH: dict[str, str] = {
    "#JP": "#JP",
    "#EN": "#EN",
    "#ID": "#ID",
    "#DEV_IS": "#DEV_IS",
    "#0期生": "#0期生",
    "#1期生": "#1期生",
    "#2期生": "#2期生",
    "#3期生": "#3期生",
    "#4期生": "#4期生",
    "#5期生": "#5期生",
    "#6期生": "#6期生",
    "#ゲーマーズ": "#GAMERS",
    "#秘密結社holoX": "#秘密結社holoX",
    "#ReGLOSS": "#ReGLOSS",
    "#FLOW GLOW": "#FLOW GLOW",
    "#Myth": "#Myth",
    "#Promise": "#Promise",
    "#Council": "#Council",
    "#Advent": "#Advent",
    "#Justice": "#Justice",
    "#ケモミミ": "#獸耳",
    "#歌": "#歌唱",
    "#絵": "#繪畫",
    "#料理": "#料理",
    "#鳥": "#鳥類",
    "#海": "#海洋",
    "#シューター": "#射擊",
    "#酒": "#酒類",
    "#魔界": "#魔界",
    "#魔法": "#魔法",
    "#音楽": "#音樂",
    "#ハーフエルフ": "#半精靈",
    "#バニー": "#兔女郎",
    "#魔法少女": "#魔法少女",
    "#ゲーマー": "#遊戲玩家",
    "#メカ": "#機甲",
    "#アイドル": "#偶像",
    "#ダンサー": "#舞者",
    "#ホラー": "#恐怖",
    "#クリエイター": "#創作者",
    "#言語": "#語言",
    "#スポーツ": "#運動",
    "#メイド": "#女僕",
    "#鬼": "#鬼",
    "#竜": "#龍",
    "#狼": "#狼",
    "#猫": "#貓",
    "#犬": "#犬",
    "#羊": "#羊",
    "#狐": "#狐",
    "#兎": "#兔",
    "#熊": "#熊",
    "#獅": "#獅",
}


def default_glossary() -> dict[str, dict[str, str]]:
    return {
        "terms": dict(TERMS_ZH),
        "members": dict(MEMBERS_ZH),
        "tags": dict(TAGS_ZH),
        "sets": dict(SET_TITLES_ZH),
        "card_types": dict(CARD_TYPES_ZH),
        "colors": dict(COLORS_ZH),
        "support_types": dict(SUPPORT_TYPES_ZH),
    }


def translate_set_title(title_jp: str, glossary: dict[str, dict[str, str]] | None = None) -> str:
    sets_map = (glossary or {}).get("sets", SET_TITLES_ZH)
    members_map = (glossary or {}).get("members", MEMBERS_ZH)
    if title_jp in sets_map:
        return sets_map[title_jp]
    if title_jp in members_map:
        return members_map[title_jp]
    # Try partial replacement for promo / deck titles
    res = title_jp
    for k, v in sorted({**sets_map, **members_map}.items(), key=lambda x: -len(x[0])):
        if len(k) >= 2 and k in res:
            res = res.replace(k, v)
    return res


def translate_tags(tags: list[str], glossary: dict[str, dict[str, str]] | None = None) -> list[str]:
    tags_map = (glossary or {}).get("tags", TAGS_ZH)
    out: list[str] = []
    for t in tags:
        clean = t.strip()
        if not clean:
            continue
        out.append(tags_map.get(clean, clean))
    return out


def strip_variant_suffix(raw_name: str) -> tuple[str, str]:
    """Split 'アユンダ・リス(パラレル/サイン)' -> ('アユンダ・リス', 'パラレル/サイン')."""
    s = raw_name.strip()
    m = re.match(r"^(.*?)\s*[（(]([^()（）]+)[）)]\s*$", s)
    if m:
        base = m.group(1).strip()
        label = m.group(2).strip()
        # Only treat as parallel/variant label when it looks like a Yuyu-tei annotation
        if any(
            kw in label
            for kw in ("パラレル", "サイン", "箔押し", "絵違い", "プロモ", "イラスト", "hBP", "hSD", "hEB", "hPR", "hBD", "hYS", "SEC", "OUR", "OSR", "UR", "SR", "HR", "PR", "RE", "SEC", "ホロ")
        ):
            return base, label
    return s, ""


WIKI_API_URL = "https://zh.wikipedia.org/w/api.php"
WIKI_KEEP_ENGLISH = {"AZKi", "IRyS", "アイリス"}


def parse_wiki_member_html(html: str) -> dict[str, str]:
    """Parse zh-tw Wikipedia Hololive_production HTML table into {jp_name: zh_tw_name}."""
    out: dict[str, str] = {}
    rows = re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", html)
    for row in rows:
        raw_cells = re.findall(r"<t[hd][^>]*>([\s\S]*?)</t[hd]>", row)
        if len(raw_cells) < 2:
            continue
        c0 = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", raw_cells[0])).strip()
        c1 = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", raw_cells[1])).strip()
        if "／" not in c1 and "/" not in c1:
            continue
        # Clean footnote refs like &#91; 38 &#93; or [38] and （ 日語 ： ... ）
        zh = re.sub(r"&#91;.*?&#93;|\[.*?\]", "", c0)
        zh = re.sub(r"[（(]\s*日語\s*[：:].*?[）)]", "", zh).strip()
        if not zh or len(zh) > 30:
            continue
        jp_part = re.split(r"[／/]", c1, maxsplit=1)[0].strip()
        jp_part = re.sub(r"\s+", "", jp_part)
        if not jp_part or len(jp_part) > 30:
            continue
        if jp_part in WIKI_KEEP_ENGLISH:
            continue
        if zh in ("AZKi", "IRyS"):
            continue
        # Ignore rows that are headers/dates/non-names
        if re.search(r"期生|年|月|組|holo", jp_part, re.I) and "holo" in jp_part.lower():
            continue
        out[jp_part] = zh
    return out


def fetch_wiki_member_names() -> dict[str, str]:
    """Fetch verbatim zh-TW Hololive talent names directly from Chinese Wikipedia."""
    import httpx

    r = httpx.get(
        WIKI_API_URL,
        params={
            "action": "parse",
            "page": "Hololive_production",
            "prop": "text",
            "format": "json",
            "variant": "zh-tw",
            "redirects": 1,
        },
        headers={"User-Agent": "HoloPrism/1.0 (https://github.com/pidpid3/hocg-bottleneko)"},
        timeout=20.0,
        follow_redirects=True,
    )
    r.raise_for_status()
    html = r.json().get("parse", {}).get("text", {}).get("*", "")
    return parse_wiki_member_html(html)
