@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Falta instalar Node.js. Se abrira la pagina de descarga: baja la version LTS, instala con Siguiente-Siguiente y vuelve a abrir este archivo.
  start https://nodejs.org
  pause
  exit /b
)
start "" cmd /c "timeout /t 2 >nul & start http://localhost:3000"
node server.js
pause
