@echo off
rem Lumina Stock offline installer - double-click this file.
cd /d "%~dp0"
net session >nul 2>&1
if errorlevel 1 (
    echo Asking for administrator rights...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)
title Lumina Stock - Install
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-LuminaKit.ps1"
echo.
pause
