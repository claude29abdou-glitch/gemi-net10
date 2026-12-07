@echo off
REM Compilation de controle (sortie dans tools\_compile-check) ; resultat dans tools\compile-check.log.
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File tools\compile-check.ps1
