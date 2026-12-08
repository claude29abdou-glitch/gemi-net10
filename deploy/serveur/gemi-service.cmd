@echo off
REM Lanceur utilise par la tache planifiee "GEMI" (demarrage avec Windows) ; sortie dans logs\gemi.log.
cd /d "%~dp0"
set ASPNETCORE_ENVIRONMENT=Production
REM Compatibilite avec certains antivirus / pilotes de securite (sinon arret 0xc0000005 dans coreclr.dll)
set DOTNET_EnableWriteXorExecute=0
REM Emplacement des donnees ecrit par l'installateur (C:\ProgramData\GEMI) ; absent pour une copie du zip (data\ a cote de GEMI.exe).
if exist "%~dp0gemi-installation.cmd" call "%~dp0gemi-installation.cmd"
if exist "%~dp0gemi-env.cmd" call "%~dp0gemi-env.cmd"
GEMI.exe >> "%~dp0logs\gemi.log" 2>&1
