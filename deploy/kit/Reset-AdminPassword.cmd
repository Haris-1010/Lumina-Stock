@echo off
rem Give the Lumina Stock store owner a new temporary password.
cd /d "%~dp0"
net session >nul 2>&1
if errorlevel 1 (
    echo Asking for administrator rights...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)
title Lumina Stock - Reset password
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-LuminaKit.ps1" -ResetAdminPasswordOnly
echo.
pause
