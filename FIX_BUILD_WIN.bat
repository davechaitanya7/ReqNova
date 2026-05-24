@echo off
title ReqNova — Windows Build (Portable .exe)
color 0B
echo.
echo  ================================================
echo   🌊  ReqNova v1.0.0 — Windows Build Script
echo   Free ^& Open-Source API Client (MIT License)
echo  ================================================
echo.

echo [Step 1/3] Clearing broken electron-builder cache...
rd /s /q "%LOCALAPPDATA%\electron-builder\Cache\winCodeSign" 2>nul
rd /s /q "%LOCALAPPDATA%\electron-builder\Cache\nsis"        2>nul
echo             Done.
echo.

echo [Step 2/3] Installing dependencies...
call npm install
if %errorLevel% neq 0 (
    echo  ERROR: npm install failed. Make sure Node.js is installed.
    echo  Download from: https://nodejs.org
    pause & exit /b 1
)
echo.

echo [Step 3/3] Building Portable .exe (no admin required)...
echo             Downloading Electron ~110MB (one-time only)...
echo.
call npx electron-builder --win portable --x64 --publish never

echo.
echo  ================================================
for /f "tokens=*" %%g in ('powershell -Command "(Get-Content package.json | ConvertFrom-Json).version"') do (set APP_VERSION=%%g)
if exist "dist\ReqNova-Portable-%APP_VERSION%.exe" (
    echo   SUCCESS!
    echo.
    echo   Your portable .exe is ready at:
    echo   dist\ReqNova-Portable-%APP_VERSION%.exe
    echo.
    echo   Double-click it to launch ReqNova instantly!
    echo   No installation. No admin rights. Just run it.
) else if exist "dist\ReqNova-Portable-*.exe" (
    echo   SUCCESS!
    echo.
    echo   Your portable .exe is ready in the dist\ folder.
    echo.
) else (
    echo   Build complete. Check the dist\ folder.
)
echo  ================================================
echo.
pause
