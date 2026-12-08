@echo off
REM A lancer en ADMINISTRATEUR : sauvegarde quotidienne (tache planifiee "GEMI-Sauvegarde", 18:00 par defaut),
REM en plus de la sauvegarde automatique integree a GEMI. Heure : installer-sauvegarde-quotidienne.cmd 20:30
net session >nul 2>&1 || (echo Clic droit ^> "Executer en tant qu'administrateur". & pause & exit /b 1)
set "HEURE=18:00"
if not "%~1"=="" set "HEURE=%~1"
schtasks /Create /TN "GEMI-Sauvegarde" /TR "\"%~dp0sauvegarder.cmd\" /silencieux" /SC DAILY /ST %HEURE% /RU SYSTEM /RL HIGHEST /F
echo.
echo Sauvegarde quotidienne programmee a %HEURE%. Pour la retirer : schtasks /Delete /TN "GEMI-Sauvegarde" /F
pause
