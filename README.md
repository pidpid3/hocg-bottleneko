# HOCG 貓罐子（個人專用翻譯與遊々亭查價）

參考 [BottleNeko](https://bottleneko.app/ws/series) 介面設計，以 [遊々亭 HOCG 專區 (`yuyu-tei.jp/top/hocg`)](https://yuyu-tei.jp/top/hocg) 作為卡表與價格來源的個人本地版網站，並可將資料庫、繁中翻譯與牌組同步備份至您的私人 **Google Drive** 資料夾（`HOCG-BottleNeko/`）。

> **隱私安全**：伺服器僅監聽本機 `127.0.0.1:8787`，絕不對外公開；Google Drive 資料夾維持私人權限不分享；選配的 Gemini/OpenAI API Key 僅存於本機 `data/settings.json`，**絕不會上傳到雲端硬碟**。

## 啟動方式

直接雙擊專案根目錄的 **`start.bat`**，系統會啟動本機伺服器並自動開啟瀏覽器前往 `http://127.0.0.1:8787`。

## 主要功能

- **系列卡表（`/series`）**：涵蓋全部 43 個 HOCG 系列（補充包 `hBP`、起始牌組 `hSD`、特別包、應援、特典），支援分類篩選、搜尋與自動偵測新彈。
- **三種檢視模式**：卡片資訊、純卡圖網格、緊湊表格。
- **全卡搜尋與 HOCG 篩選（`/search`）**：跨全系列搜尋卡名／卡號／日中效果，支援關鍵字 AND/OR、卡片種類、屬性顏色、Bloom 階段、支援卡子類、稀有度、特徵標籤 `#`、庫存篩選與排序。
- **單卡詳情彈窗**：鍵盤左右切換卡片、單卡「日文原文／繁中翻譯」切換、關鍵字語法高亮、**手動編輯翻譯（鎖定不被覆蓋）**、同卡號全稀有度「版本價格」切換、價格走勢圖與遊々亭原頁面連結。
- **個人組牌器（`/decks`）**：依 HOCG 規則檢核（1 主推 + 50 主牌組 + 20 應援牌組、同卡號 4 張上限與無限張數 Debut 例外判斷），即時估算遊々亭最低總價並支援匯出文字清單。
- **同步與 Google Drive 雲端（`/sync`）**：
  - 快速更新全彈價格（只抓列表頁，數十秒內完成）
  - 完整同步全部系列（自動去重抓取詳情規格與繁中翻譯）
  - 一鍵上傳備份至 Google Drive / 從 Google Drive 還原

## 常用 CLI 指令

```powershell
# 僅更新全彈遊々亭最新價格
backend\.venv\Scripts\python.exe -m backend.cli refresh-prices

# 完整同步全部系列並補翻未翻譯卡片
backend\.venv\Scripts\python.exe -m backend.cli sync-all --translate

# 上傳至私人 Google Drive / 從雲端還原
backend\.venv\Scripts\python.exe -m backend.cli drive-push
backend\.venv\Scripts\python.exe -m backend.cli drive-pull
```
