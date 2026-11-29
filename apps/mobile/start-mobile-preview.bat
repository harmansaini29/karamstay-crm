@echo off
setlocal
cd /d "%~dp0"
if exist "apps\mobile" (
    cd apps\mobile
)
echo ========================================================
echo   Starting KaramStay Mobile Live Preview (Expo Web)...
echo   URL: http://127.0.0.1:8081
echo ========================================================
npx.cmd expo start --web
