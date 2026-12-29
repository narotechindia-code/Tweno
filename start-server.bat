@echo off
title START TWENO BOT SERVER
cd /d "%~dp0"
echo ======================================================
echo   STARTING TWENO BOT ENTERPRISE CRM
echo ======================================================
echo.
echo [1/2] Updating asset cache tags...
node scripts\cache-bust.js
echo.
echo [2/2] Launching CRM Server ^& Gateways...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\panel.ps1" start
echo.
echo ======================================================
echo   Server online at http://localhost:4000/home
echo ======================================================
timeout /t 3
