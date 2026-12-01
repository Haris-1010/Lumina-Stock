@echo off
rem Double-click to build a NEW Lumina Stock offline installation kit (D:\LuminaKit_<date>_<time> + .zip).
rem Options are passed on, e.g.:  deploy\Make-Kit.cmd -KitRoot E:\ -NoZip
title Lumina Stock - Make Kit
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Make-Kit.ps1" %*
if errorlevel 1 (
    echo.
    echo Kit was NOT made. See the error above.
)
echo.
pause
