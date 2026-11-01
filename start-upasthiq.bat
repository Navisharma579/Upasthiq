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
echo [5] Exit
echo.

set /p choice="Enter your choice (1-5): "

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
) else (
    exit
)
