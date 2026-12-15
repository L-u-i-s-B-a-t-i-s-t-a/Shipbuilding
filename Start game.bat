@echo off
title Shipbuilding
cd /d "%~dp0"
set "NODE=node"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
"%NODE%" --version >nul 2>nul
if errorlevel 1 (
  echo.
  echo   This game needs Node.js, which is free.
  echo   Install the LTS version from https://nodejs.org and then start this file again.
  echo.
  pause
  exit /b
)
start "" /min cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3000"
"%NODE%" server.js
pause
