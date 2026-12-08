@echo off
REM Construit publish\GEMI-Setup-<version>.exe (voir deploy\construire-installateur.ps1).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0construire-installateur.ps1" %*
pause
