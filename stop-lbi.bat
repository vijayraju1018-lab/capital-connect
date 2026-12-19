@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0"

echo ============================================================
echo   LBI - Local Business Investor (Safe Localhost Shutdown)
echo ============================================================
echo.

set STOPPED=0

if exist ".lbi-runtime\backend.pid" (
  set /p BACKEND_PID=<".lbi-runtime\backend.pid"
  if not "!BACKEND_PID!"=="" (
    echo [INFO] Stopping LBI Backend process tree (PID !BACKEND_PID!)...
    taskkill /PID !BACKEND_PID! /T /F >nul 2>&1
    set STOPPED=1
  )
  del /q ".lbi-runtime\backend.pid" >nul 2>&1
) else (
  echo [INFO] No recorded LBI Backend PID found.
)

if exist ".lbi-runtime\frontend.pid" (
  set /p FRONTEND_PID=<".lbi-runtime\frontend.pid"
  if not "!FRONTEND_PID!"=="" (
    echo [INFO] Stopping LBI Frontend process tree (PID !FRONTEND_PID!)...
    taskkill /PID !FRONTEND_PID! /T /F >nul 2>&1
    set STOPPED=1
  )
  del /q ".lbi-runtime\frontend.pid" >nul 2>&1
) else (
  echo [INFO] No recorded LBI Frontend PID found.
)

if "!STOPPED!"=="1" (
  echo [OK] LBI processes started by start-lbi.bat have been stopped.
) else (
  echo [INFO] No active LBI processes recorded in .lbi-runtime\.
)
echo.
endlocal
