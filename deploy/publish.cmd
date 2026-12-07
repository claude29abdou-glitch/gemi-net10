@echo off
REM Publication autonome de GEMI (dossier publish\GEMI-win-x64 + archive zip). Journal : deploy\publish.log
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\publish.ps1 %*
echo.
pause
