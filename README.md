# HoloPrism 虹光牌譜｜hololive OFFICIAL CARD GAME

專為 **hololive OFFICIAL CARD GAME（HOCG）** 玩家打造的繁體中文圖鑑、環境 T 表、上位餅圖、大賽卡組、規則與限卡表，以及遊々亭每日查價工具。

- **🌐 公開網站（24/7 HTTPS）**：https://pidpid3.github.io/hocg-bottleneko/
- **📦 GitHub 儲存庫**：https://github.com/pidpid3/hocg-bottleneko

## 主要功能

- **系列卡表 & 全卡搜尋**：涵蓋全部 **43 個 HOCG 系列（3,274 個稀有度版本）**、**1,498 張唯一卡片**與 **100% 繁體中文翻譯**，支援三種檢視模式（卡片資訊 / 純卡圖 / 緊湊表格）與關鍵字 AND/OR 進階篩選。
- **單卡詳情彈窗**：鍵盤左右切換、日／繁即時切換、語法高亮、手動翻譯微調、異圖版本價格切換、價格走勢圖與遊々亭原頁面連結。
- **環境與大賽（T 表・上位餅圖・大賽卡組）**：每日自動同步 **BushiNavi 官方大賽成績**與 **DeckLog 完整上位卡表**，提供互動式 SVG 上位佔比餅圖、依上位率自動分級 T 表、完整卡組預估日圓總價與一鍵「複製到我的牌組」。
- **官方限卡表 & 規則介紹**：每日自動檢查 HOCG 官方限卡公告（並直接連動組牌器檢核）、歷次改訂時間軸、互動式舞台場地配置圖與回合 5 步驟流程圖。
- **我的牌組**：依 HOCG 規則檢核（主推 1 + 主牌組 50 + 應援 20 + 同名上限 + 官方限卡表），公開版獨立保存在訪客瀏覽器 `localStorage`，支援匯出／匯入 JSON 備份。

## 每日自動更新

- **GitHub Actions（`.github/workflows/daily-update-deploy.yml`）**：每天 **台灣／香港時間 10:00**（UTC 02:00）自動更新官方新彈、繁中翻譯、官方限卡表、BushiNavi 大賽上位卡組、T 表／餅圖並重新部署網站。
- **遊々亭價格每日自動更新（本機排程）**：因遊々亭會封鎖雲端機房 IP（HTTP 403），可雙擊一次 `scripts/install_daily_task.bat` 註冊 Windows 每日 10:00 排程（使用 `scripts/daily_update_and_push.bat` 從本機更新遊々亭全 43 彈價格、備份至 Google Drive 並自動推送至公開網站）。

## 本機開發／私人版啟動

雙擊 **`start.bat`** 即可於 `http://127.0.0.1:8787` 啟動本機伺服器（含 Google Drive 雲端同步與選配 AI 翻譯 API Key）。
