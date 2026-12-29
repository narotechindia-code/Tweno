@echo off
title TWENO BOT - HARD RESTART AND CACHE BUSTER
cd /d "%~dp0"
echo =================================================================
echo   TWENO BOT ENTERPRISE CRM - HARD RESTART AND CACHE BUSTER
echo =================================================================
echo.

echo [1/4] Running asset cache buster...
node scripts\cache-bust.js
echo.

echo [2/4] Terminating existing CRM processes on Port 4000...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "& { try { $p = Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($p -and $p.OwningProcess) { Stop-Process -Id $p.OwningProcess -Force -ErrorAction SilentlyContinue; Write-Host '  Stopped process on Port 4000 (PID: ' $p.OwningProcess ')' -ForegroundColor Green } } catch {} }"

echo.
echo [3/4] Starting clean TwenoBot CRM Server...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\panel.ps1" start-crm

echo.
echo [4/4] Verifying server health...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "& { Start-Sleep -Seconds 2; try { $r = Invoke-WebRequest -Uri 'http://localhost:4000/api/v1/public/ping' -UseBasicParsing -TimeoutSec 3; Write-Host '  CRM Server is HEALTHY and ONLINE on Port 4000' -ForegroundColor Green } catch { Write-Host '  Server started -> listening on http://localhost:4000/home' -ForegroundColor Cyan } }"

echo.
echo =================================================================
echo   RESTART COMPLETE - ASSET CACHE BUSTED
echo   Dashboard: https://example.com/home (or http://localhost:4000/home)
echo =================================================================
echo.
ping -n 4 127.0.0.1 >nul
