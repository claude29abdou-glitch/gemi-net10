@echo off
REM Lanceur utilise par la tache planifiee "GEMI" (demarrage avec Windows) ; sortie dans logs\gemi.log.
cd /d "%~dp0"
set ASPNETCORE_ENVIRONMENT=Production
REM Compatibilite avec certains antivirus / pilotes de securite (sinon arret 0xc0000005 dans coreclr.dll)
set DOTNET_EnableWriteXorExecute=0
if exist "%~dp0gemi-env.cmd" call "%~dp0gemi-env.cmd"
GEMI.exe >> "%~dp0logs\gemi.log" 2>&1
