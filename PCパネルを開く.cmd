@echo off
powershell.exe -NoLogo -NoProfile -File "%~dp0scripts\start-panel.ps1" -NoBrowser
if errorlevel 1 pause
