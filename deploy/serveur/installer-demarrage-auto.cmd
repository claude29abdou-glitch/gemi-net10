@echo off
REM A lancer en ADMINISTRATEUR : GEMI demarre avec Windows (tache planifiee SYSTEM, sans session ouverte)
REM et le port est ouvert dans le pare-feu pour les postes du reseau local.
net session >nul 2>&1 || (echo Clic droit ^> "Executer en tant qu'administrateur". & pause & exit /b 1)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-ChildItem -LiteralPath '%~dp0' -Recurse -File | Unblock-File" >nul 2>&1
set "PORT=37700"
if not "%~1"=="" set "PORT=%~1"

schtasks /Create /TN "GEMI" /TR "\"%~dp0gemi-service.cmd\"" /SC ONSTART /RU SYSTEM /RL HIGHEST /F
netsh advfirewall firewall delete rule name="GEMI" >nul 2>&1
netsh advfirewall firewall add rule name="GEMI" dir=in action=allow protocol=TCP localport=%PORT%
schtasks /Run /TN "GEMI"
echo.
echo GEMI demarre et demarrera automatiquement avec Windows. Adresse : http://%COMPUTERNAME%:%PORT%
pause
