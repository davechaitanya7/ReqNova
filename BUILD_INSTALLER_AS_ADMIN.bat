@echo off
title ReqNova — NSIS Installer Build (Administrator)
color 0A
echo.
echo  ================================================
echo   🌊  ReqNova — NSIS Installer Build
echo   IMPORTANT: Must run as Administrator
echo  ================================================
echo.
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo  ERROR: Please right-click this file and
    echo  choose "Run as administrator"
    echo.
    pause & exit /b 1
)
echo  Admin rights confirmed.
echo.
call npm install
call npx electron-builder --win nsis --x64 --publish never
for /f "tokens=*" %%g in ('powershell -Command "(Get-Content package.json | ConvertFrom-Json).version"') do (set APP_VERSION=%%g)
echo  Done! Check dist\ for ReqNova Setup %APP_VERSION%.exe
pause
