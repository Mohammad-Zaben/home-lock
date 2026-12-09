@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist node_modules (
  echo Installing packages...
  call npm install || goto :err
)
echo Building...
call npm run build || goto :err
echo.
echo Your IP address on the home network:
ipconfig | findstr /R /C:"IPv4"
echo.
echo Open on your phone:  http://YOUR-IP:3000
echo.
call npm start
goto :eof
:err
echo Something went wrong.
pause
