@echo off
cd /d "%~dp0"
echo ============================================
echo   GEBO Smart Text Suite - Starting...
echo ============================================
echo.

echo [1/4] Stopping stale server instances...
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | Where-Object { $_.CommandLine -like '*server.py*' -and $_.CommandLine -notlike '*searxng*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
timeout /t 2 /nobreak >nul

echo [2/4] Starting SearXNG search proxy (port 8080)...
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }" >nul 2>&1
if errorlevel 1 (
  start "GEBO SearXNG" python "%~dp0searxng_proxy.py"
  timeout /t 3 /nobreak >nul
)

echo [3/4] Starting backend server (port 8000)...
start "GEBO Backend" python "%~dp0backend\server.py"

echo [4/4] Waiting for server to be ready...
powershell -NoProfile -Command "$ProgressPreference='SilentlyContinue'; for($i=0;$i -lt 60;$i++){ try{ $r=Invoke-WebRequest -Uri 'http://localhost:8000/api/health' -TimeoutSec 3 -UseBasicParsing; if($r.StatusCode -eq 200){ Write-Host ('ready after ~' + ($i*3) + 's'); exit 0 } }catch{}; Start-Sleep -Seconds 3 }; exit 1"
if errorlevel 1 (
  echo.
  echo Server did not become ready in time. Check the "GEBO Backend" window for errors.
  pause
  exit /b 1
)

echo.
echo Opening app in browser...
start http://localhost:8000

echo.
echo ============================================
echo   App is running at http://localhost:8000
echo   To stop: close the two Python windows
echo            or run stop.bat
echo ============================================
pause
