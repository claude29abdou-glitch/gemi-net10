@echo off
REM Verifie ce poste (Windows, port, droits d'ecriture) et essaie de lancer GEMI 25 s. Resultat : logs\diagnostic.txt
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0diagnostic.ps1"
pause
