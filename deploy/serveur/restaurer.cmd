@echo off
REM Restaure une sauvegarde .db : glisser le fichier sur ce script, ou  restaurer.cmd chemin\sauvegarde.db
REM GEMI doit etre arrete (arreter.cmd). Une copie de securite de la base actuelle et un fichier de retour arriere
REM (gemi.db.before-restore-...) sont gardes.
cd /d "%~dp0"
if "%~1"=="" (echo Usage : restaurer.cmd chemin\sauvegarde.db & pause & exit /b 1)
set ASPNETCORE_ENVIRONMENT=Production
set DOTNET_EnableWriteXorExecute=0
if exist "%~dp0gemi-installation.cmd" call "%~dp0gemi-installation.cmd"
if exist "%~dp0gemi-env.cmd" call "%~dp0gemi-env.cmd"
GEMI.exe --restore "%~1"
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
