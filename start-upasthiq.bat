@echo off
title Upasthiq - Complete Attendance System Launcher
color 0B

echo ======================================================================
echo              UPASTHIQ ATTENDANCE SYSTEM LAUNCHER
echo     (Web Dashboard + API Server + Biometric Face & Fingerprint)
echo ======================================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    color 0C
    echo [ERROR] Node.js is not installed or not in PATH!
    echo Please install Node.js (v18+) from https://nodejs.org
    pause
    exit /b 1
)

echo [1] Start Upasthiq Web Dashboard & API Server (npm run dev)
echo [2] Start Biometric Hardware Bridge (Connect Face/Fingerprint Machine)
echo [3] Run Biometric Machine Simulator (Test Face & Fingerprint punches)
echo [4] Run Automated Face + Fingerprint Demo Test
echo [5] Build Android APK (For Google Drive distribution)
echo [6] Package Biometric Bridge (.zip for Office PCs)
echo [7] Exit
echo.

set /p choice="Enter your choice (1-7): "

if "%choice%"=="1" (
    cls
    echo Starting Upasthiq Web & API servers...
    echo Web app will open in your browser shortly...
    start http://localhost:5173
    npm run dev
) else if "%choice%"=="2" (
    cls
    cd tools\biometric-bridge
    node agent.js
    pause
) else if "%choice%"=="3" (
    cls
    cd tools\biometric-bridge
    node simulator.js
    pause
) else if "%choice%"=="4" (
    cls
    cd tools\biometric-bridge
    node simulator.js --auto
    pause
) else if "%choice%"=="5" (
    cls
    echo ======================================================
    echo           Building Android APK for Google Drive
    echo ======================================================
    cd apps\mobile
    npm run build:apk
    echo.
    echo If build completed successfully, find your APK file at:
    echo apps\mobile\android\app\build\outputs\apk\release\app-release.apk
    echo.
    echo Upload this app-release.apk file to Google Drive and share the link!
    pause
) else if "%choice%"=="6" (
    cls
    echo Packaging Biometric Bridge into zip...
    tar -a -c -f Upasthiq-Biometric-Bridge.zip tools\biometric-bridge
    echo.
    echo Created Upasthiq-Biometric-Bridge.zip in project root!
    echo You can upload this zip file to Google Drive for office PC setup.
    pause
) else (
    exit
)
