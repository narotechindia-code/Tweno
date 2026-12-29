@echo off
title STOP TWENO BOT SERVER
cd /d "%~dp0"
echo ======================================================
echo   STOPPING TWENO BOT ENTERPRISE CRM
echo ======================================================
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\panel.ps1" stop
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "& { try { $p = Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($p -and $p.OwningProcess) { Stop-Process -Id $p.OwningProcess -Force -ErrorAction SilentlyContinue; Write-Host 'Forced kill on Port 4000 PID: ' $p.OwningProcess } } catch {} }"
echo.
echo ======================================================
echo   All TwenoBot services stopped cleanly.
echo ======================================================
timeout /t 3
