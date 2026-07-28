@echo off
echo ============================================
echo   GEBO Smart Text Suite - Starting...
echo ============================================
echo.

echo [1/2] Starting SearXNG search proxy (port 8080)...
start "SearXNG Proxy" python "%~dp0searxng_proxy.py"
timeout /t 3 /nobreak >nul

echo [2/2] Starting backend server (port 8000)...
start "GEBO Backend" python "%~dp0backend\server.py"
timeout /t 4 /nobreak >nul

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
