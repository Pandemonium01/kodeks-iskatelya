@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Кодекс Искателя — игра через интернет
where node >nul 2>nul
if errorlevel 1 (
  echo Не найден Node.js. Установите его с https://nodejs.org/ и запустите online.bat снова.
  pause
  exit /b 1
)
node tools\share-online.cjs
echo.
pause
