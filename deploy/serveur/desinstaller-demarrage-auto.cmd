@echo off
REM A lancer en ADMINISTRATEUR : supprime le demarrage automatique et la regle du pare-feu (les donnees restent).
net session >nul 2>&1 || (echo Clic droit ^> "Executer en tant qu'administrateur". & pause & exit /b 1)
schtasks /End /TN "GEMI" >nul 2>&1
taskkill /IM GEMI.exe /F >nul 2>&1
schtasks /Delete /TN "GEMI" /F
netsh advfirewall firewall delete rule name="GEMI"
pause
