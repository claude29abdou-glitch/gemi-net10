@echo off
REM Cree le compte administrateur de test (admin_test / 12345678) dans GEMI_MVC\data\gemi.db.
cd /d "%~dp0.."
set "NODE=node"
where node >nul 2>nul || set "NODE=C:\Program Files\nodejs\node.exe"
"%NODE%" tools\create-test-admin.mjs %* > tools\create-test-admin.log 2>&1
type tools\create-test-admin.log
timeout /t 5 >nul
