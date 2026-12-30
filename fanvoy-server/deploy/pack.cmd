@echo off
rem Packs the server and the admin website for release.sh. Double-click it. Without secrets, photos and installed packages.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0pack.ps1"
pause
