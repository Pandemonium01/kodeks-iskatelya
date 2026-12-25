@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Kodeks Iskatelya - server
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install it from https://nodejs.org/ and run start.bat again.
  pause
  exit /b 1
)
start "" "http://127.0.0.1:3000/"
node server.js
pause
