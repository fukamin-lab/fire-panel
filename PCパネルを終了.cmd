@echo off
powershell.exe -NoLogo -NoProfile -File "%~dp0scripts\stop-panel.ps1"
if errorlevel 1 pause
