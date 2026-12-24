@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Кодекс Искателя — сервер
where node >nul 2>nul
if errorlevel 1 (
  echo Не найден Node.js. Установите его с https://nodejs.org/ и запустите start.bat снова.
  pause
  exit /b 1
)
start "" "http://127.0.0.1:3000/"
node server.js
pause
