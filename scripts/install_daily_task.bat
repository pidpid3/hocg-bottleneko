@echo off
chcp 65001 >nul
set "SCRIPT_PATH=%~dp0daily_update_and_push.bat"
echo 正在註冊 Windows 每日自動更新排程（每天 10:00；若當時關機，下次開機後會自動補跑）…
powershell -NoProfile -ExecutionPolicy Bypass -Command "$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument '/c \"\"%SCRIPT_PATH%\"\"'; $trigger = New-ScheduledTaskTrigger -Daily -At 10:00; $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries; Register-ScheduledTask -TaskName 'HOCG-BottleNeko-DailyPriceUpdate' -Action $action -Trigger $trigger -Settings $settings -Description '每日更新 HOCG 遊々亭價格並自動推送至 GitHub Pages 與 Google Drive' -Force"
if %errorlevel% equ 0 (
    echo.
    echo ✅ 排程已安裝完成！工作名稱：HOCG-BottleNeko-DailyPriceUpdate
    echo    若要移除，請在 PowerShell 執行：Unregister-ScheduledTask -TaskName 'HOCG-BottleNeko-DailyPriceUpdate' -Confirm:$false
) else (
    echo ❌ 安裝失敗，請確認權限。
)
pause
