@echo off
REM Construit publish\SIGMAT-IIS-Setup-<version>.exe (voir deploy\construire-installateur-iis.ps1).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0construire-installateur-iis.ps1" %*
pause
