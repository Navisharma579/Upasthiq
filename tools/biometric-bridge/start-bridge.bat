@echo off
title Upasthiq Biometric Bridge & Simulator
color 0A

echo ============================================================
echo           UPASTHIQ BIOMETRIC ATTENDANCE SYSTEM
echo          (Face Recognition + Fingerprint Bridge)
echo ============================================================
echo.

:: Check Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    color 0C
    echo [ERROR] Node.js is not installed or not in PATH!
    echo Please install Node.js from https://nodejs.org
    pause
    exit /b 1
)

echo [1] Start Biometric Hardware Bridge Agent (Connect Machine to Upasthiq)
echo [2] Run Biometric Machine Simulator (Test Face & Fingerprint punches)
echo [3] Run Automated Test Sequence (Punch-in Face, Anti-bounce, Punch-out Fingerprint)
echo [4] Exit
echo.

set /p choice="Select an option (1-4): "

if "%choice%"=="1" (
    cls
    echo Starting Upasthiq Biometric Hardware Bridge Agent...
    node agent.js
    pause
) else if "%choice%"=="2" (
    cls
    node simulator.js
    pause
) else if "%choice%"=="3" (
    cls
    node simulator.js --auto
    pause
) else (
    exit
)
