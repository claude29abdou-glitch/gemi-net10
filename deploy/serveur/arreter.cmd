@echo off
REM Arrete GEMI (avant une mise a jour ou une copie de la base).
schtasks /End /TN "GEMI" >nul 2>&1
taskkill /IM GEMI.exe /F >nul 2>&1
echo GEMI est arrete.
pause
