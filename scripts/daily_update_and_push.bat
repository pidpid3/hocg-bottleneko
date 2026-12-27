@echo off
chcp 65001 >nul
cd /d "%~dp0\.."

echo [%date% %time%] 開始執行 HoloPrism 虹光牌譜 每日更新…

echo [1/5] 檢查官方卡表新彈、維基百科譯名與繁體中文翻譯…
backend\.venv\Scripts\python.exe -m backend.cli sync-official --translate
backend\.venv\Scripts\python.exe -m backend.cli fix-names

echo [2/5] 更新官方限卡表、大賽上位卡組、環境 T 表與餅圖…
backend\.venv\Scripts\python.exe -m backend.cli sync-meta

echo [3/5] 更新遊々亭全 43 彈即時價格…
backend\.venv\Scripts\python.exe -m backend.cli refresh-prices

echo [4/5] 備份最新資料至 Google Drive 私人資料夾…
backend\.venv\Scripts\python.exe -m backend.cli drive-push

echo [5/5] 推送更新至 GitHub（觸發公開網站自動部署）…
git add data/manifest.json data/sets/ data/card_specs.json data/translations.json data/glossary.json data/price_history.json data/banlist.json data/meta_events.json data/meta_decks.json data/meta_summary.json
git diff --staged --quiet
if %errorlevel% neq 0 (
    git commit -m "chore: daily HoloPrism price, meta & banlist update"
    git push origin main
    echo [%date% %time%] 已推送至 GitHub，公開網站將於約 30 秒後完成更新！
) else (
    echo [%date% %time%] 資料無變動，略過推送。
)
