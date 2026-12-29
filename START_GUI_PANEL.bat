@echo off
title TWENO BOT ENTERPRISE CRM — GUI CONTROL PANEL
cd /d "%~dp0"
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0scripts\gui-panel.ps1"
exit
