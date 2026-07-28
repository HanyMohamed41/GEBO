@echo off
echo Stopping GEBO Smart Text Suite...
taskkill /FI "WindowTitle eq SearXNG Proxy" /T /F 2>nul
taskkill /FI "WindowTitle eq GEBO Backend" /T /F 2>nul
taskkill /FI "WINDOWTITLE eq SearXNG Proxy" /T /F 2>nul
taskkill /FI "WINDOWTITLE eq GEBO Backend" /T /F 2>nul
echo Done.
timeout /t 2 /nobreak >nul
