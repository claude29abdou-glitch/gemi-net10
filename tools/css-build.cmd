@echo off
REM Recompile uniquement la feuille CSS Tailwind (site.css) ; resultat dans tools\css-build.log.
cd /d "%~dp0.."
set "NODE=node"
where node >nul 2>nul || set "NODE=C:\Program Files\nodejs\node.exe"
"%NODE%" tools\css\build-css.mjs "%~dp0..\..\code\node_modules" > tools\css-build.log 2>&1
