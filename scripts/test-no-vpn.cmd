@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo ========================================================
echo   WEB Zero-VPN Diagnostic (Pure Local Mode, No Relay)
echo ========================================================
echo.
node scripts\test-no-vpn.js
echo.
echo ========================================================
echo   DONE! Mozhno vklyuchat VPN obratno i napisat VANTA.
echo   Otchet sohranen v: cache\no-vpn-report.txt
echo ========================================================
pause
