@echo off
chcp 65001 > nul
title SIGMAT - Déploiement SQL Server
echo =====================================================================
echo    SIGMAT - Déploiement Base de Données Microsoft SQL Server
echo =====================================================================
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy_to_sqlserver.ps1"
echo.
pause
