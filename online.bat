@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Kodeks Iskatelya - online link
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install it from https://nodejs.org/ and run online.bat again.
  pause
  exit /b 1
)
node tools\share-online.cjs %*
echo.
pause
