@echo off
setlocal enabledelayedexpansion

title LBI - Local Business Investor Launcher
cd /d "%~dp0"

echo ============================================================
echo   LBI - Local Business Investor (Unified Localhost Startup)
echo   Backend:  http://localhost:5000/api/v1
echo   Frontend: http://localhost:3000
echo ============================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not on PATH. Install Node.js 20+ LTS first.
  pause
  exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
  echo [ERROR] npm is not available on PATH.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [INFO] Installing root backend dependencies...
  call npm install
  if errorlevel 1 (
    echo [ERROR] Failed to install backend dependencies.
    pause
    exit /b 1
  )
)

if not exist "frontend\node_modules" (
  echo [INFO] Installing frontend dependencies...
  pushd frontend
  call npm install
  set FE_ERR=!errorlevel!
  popd
  if not "!FE_ERR!"=="0" (
    echo [ERROR] Failed to install frontend dependencies.
    pause
    exit /b 1
  )
)

if not exist ".env" (
  echo [WARNING] Root .env file not found!
  echo           Copy .env.example to .env and configure MONGODB_URI for lbi_dev
  echo           before running against MongoDB Atlas.
  echo           See LBI-ATLAS-SETUP-GUIDE.md and LBI-WINDOWS-STARTUP-GUIDE.md.
  echo.
)

if not exist ".lbi-runtime" mkdir ".lbi-runtime"

echo [1/3] Starting authoritative LBI Backend on http://localhost:5000 ...
powershell -NoProfile -Command "$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','npm.cmd run dev > .lbi-runtime\backend.log 2>&1' -WorkingDirectory '%CD%' -WindowStyle Minimized -PassThru; Set-Content -Path '.lbi-runtime\backend.pid' -Value $p.Id"
if errorlevel 1 (
  echo [ERROR] Unable to launch LBI Backend process.
  pause
  exit /b 1
)

echo [2/3] Starting LBI Vite Frontend on http://localhost:3000 ...
powershell -NoProfile -Command "$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','npm.cmd run dev > ..\.lbi-runtime\frontend.log 2>&1' -WorkingDirectory '%CD%\frontend' -WindowStyle Minimized -PassThru; Set-Content -Path '.lbi-runtime\frontend.pid' -Value $p.Id"
if errorlevel 1 (
  echo [ERROR] Unable to launch LBI Frontend process.
  pause
  exit /b 1
)

echo [3/3] Waiting for services to come online...
powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 30;$i++){ try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3000' -TimeoutSec 2; if($r.StatusCode -eq 200){ $ok=$true; break } } catch {}; Start-Sleep -Seconds 1 }; if(-not $ok){ Write-Host '[WARNING] Frontend did not respond within 30s. Check .lbi-runtime\frontend.log and .lbi-runtime\backend.log.' }"

echo.
echo [INFO] Opening LBI in default browser: http://localhost:3000
start "" "http://localhost:3000"

echo.
echo LBI startup script completed.
echo - Logs: .lbi-runtime\backend.log and .lbi-runtime\frontend.log
echo - To stop ONLY the LBI processes started by this script, run: stop-lbi.bat
echo.
endlocal
