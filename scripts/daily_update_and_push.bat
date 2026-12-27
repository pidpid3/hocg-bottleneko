@echo off
chcp 65001 >nul
cd /d "%~dp0\.."

echo [%date% %time%] 開始執行 HOCG 每日更新…

echo [1/4] 檢查官方卡表新彈與繁體中文翻譯…
backend\.venv\Scripts\python.exe -m backend.cli sync-official --translate

echo [2/4] 更新遊々亭全 43 彈即時價格…
backend\.venv\Scripts\python.exe -m backend.cli refresh-prices

echo [3/4] 備份最新資料至 Google Drive 私人資料夾…
backend\.venv\Scripts\python.exe -m backend.cli drive-push

echo [4/4] 推送更新至 GitHub（觸發公開網站自動部署）…
git add data/manifest.json data/sets/ data/card_specs.json data/translations.json data/glossary.json data/price_history.json
git diff --staged --quiet
if %errorlevel% neq 0 (
    git commit -m "chore: daily local Yuyu-tei price update"
    git push origin main
    echo [%date% %time%] 已推送至 GitHub，公開網站將於約 30 秒後完成更新！
) else (
    echo [%date% %time%] 資料無變動，略過推送。
)
