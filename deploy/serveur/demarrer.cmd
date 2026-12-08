@echo off
REM Lance GEMI dans cette fenetre (fermer la fenetre arrete l'application). Si GEMI tourne deja, ouvre le navigateur.
REM Tout ce qui s'affiche est aussi ecrit dans logs\demarrage.log.
cd /d "%~dp0"
if not exist logs mkdir logs
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-ChildItem -LiteralPath '%~dp0' -Recurse -File | Unblock-File" >nul 2>&1
set ASPNETCORE_ENVIRONMENT=Production
set DOTNET_EnableWriteXorExecute=0
REM Emplacement des donnees ecrit par l'installateur (C:\ProgramData\GEMI) ; absent pour une copie du zip (data\ a cote de GEMI.exe).
if exist "%~dp0gemi-installation.cmd" call "%~dp0gemi-installation.cmd"
if exist "%~dp0gemi-env.cmd" call "%~dp0gemi-env.cmd"
powershell -NoProfile -ExecutionPolicy Bypass -Command "& '%~dp0GEMI.exe' 2>&1 | Tee-Object -FilePath '%~dp0logs\demarrage.log'; exit $LASTEXITCODE"
if "%ERRORLEVEL%"=="-1073741819" if not exist "%~dp0gemi-env.cmd" (
    echo.
    echo Le moteur .NET s'est arrete au demarrage ^(0xc0000005^) : recherche des reglages compatibles avec ce poste...
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0diagnostic.ps1"
    if exist "%~dp0gemi-env.cmd" (
        call "%~dp0gemi-env.cmd"
        powershell -NoProfile -ExecutionPolicy Bypass -Command "& '%~dp0GEMI.exe' 2>&1 | Tee-Object -FilePath '%~dp0logs\demarrage.log'; exit $LASTEXITCODE"
    )
)
echo.
echo GEMI s'est arrete. En cas de probleme, envoyez logs\demarrage.log ou logs\diagnostic.txt.
pause
