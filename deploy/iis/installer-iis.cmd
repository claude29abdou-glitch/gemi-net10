@echo off
rem Installation ou mise a jour de SIGMAT sous IIS (clic droit > Executer en tant qu administrateur).
rem Options : voir installer-iis.ps1 (ex. installer-iis.cmd -Port 37700 -Base D:\ancien\data\gemi.db)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0installer-iis.ps1" %*
pause
