@echo off
REM Lance tools\build-check.ps1 (compilation + CSS) ; le resultat est dans tools\build-check.log.
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File tools\build-check.ps1
