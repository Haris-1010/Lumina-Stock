@echo off
rem Double-click to build a NEW Lumina Stock offline installation kit for LINUX PCs
rem (D:\LuminaKit-Linux_<date>_<time> + .tar.gz). Options are passed on, e.g.:
rem   deploy\Make-Kit-Linux.cmd --out E:\ --no-tar
title Lumina Stock - Make Linux Kit
node "%~dp0make-linux-kit.mjs" %*
if errorlevel 1 (
    echo.
    echo Kit was NOT made. See the error above.
)
echo.
pause
