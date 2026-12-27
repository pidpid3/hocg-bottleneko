@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在啟動 HOCG 貓罐子（僅限本機 127.0.0.1:8787，不會對外公開）...
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:8787"
backend\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8787
pause
