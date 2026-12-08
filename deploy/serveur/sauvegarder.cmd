@echo off
REM Sauvegarde coherente de la base (possible meme si GEMI est ouvert), controlee, dans le dossier des sauvegardes
REM (celui choisi dans Administration, sinon backups\ a cote de la base). Code de sortie : 0 si la sauvegarde est faite.
cd /d "%~dp0"
set ASPNETCORE_ENVIRONMENT=Production
set DOTNET_EnableWriteXorExecute=0
if exist "%~dp0gemi-installation.cmd" call "%~dp0gemi-installation.cmd"
if exist "%~dp0gemi-env.cmd" call "%~dp0gemi-env.cmd"
GEMI.exe --backup
set "RESULT=%ERRORLEVEL%"
if /i not "%~1"=="/silencieux" pause
exit /b %RESULT%
