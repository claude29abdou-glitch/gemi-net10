@echo off
chcp 65001 > nul
title LOGECI / GEMI - Déploiement SQL Server
echo =====================================================================
echo    LOGECI / GEMI - Déploiement Base de Données Microsoft SQL Server
echo =====================================================================
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy_to_sqlserver.ps1"
echo.
pause
