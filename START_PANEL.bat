@echo off
title TWENO BOT ENTERPRISE CRM — CONTROL PANEL
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\panel.ps1"
pause
