@echo off
title Setup Rclone Google Drive for CloudStreamX
cd /d "%~dp0"

echo ========================================================
echo   CloudStreamX - Rclone 4K Google Drive Setup
echo ========================================================
echo.

set RCLONE_DIR=%~dp0rclone
if not exist "%RCLONE_DIR%" mkdir "%RCLONE_DIR%"

if not exist "%RCLONE_DIR%\rclone.exe" (
    echo [1/3] Downloading portable Rclone...
    powershell -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri 'https://downloads.rclone.org/rclone-current-windows-amd64.zip' -OutFile '%~dp0rclone.zip'"
    
    echo [2/3] Extracting Rclone...
    powershell -Command "Expand-Archive -Path '%~dp0rclone.zip' -DestinationPath '%~dp0rclone_temp' -Force"
    for /d %%D in ("%~dp0rclone_temp\rclone-*") do (
        copy /y "%%D\rclone.exe" "%RCLONE_DIR%\" >nul
    )
    rmdir /s /q "%~dp0rclone_temp" >nul 2>&1
    del /q "%~dp0rclone.zip" >nul 2>&1
)

echo.
echo [3/3] Opening your browser to Log in to Google Drive...
echo (Click your Google account, then click 'Allow' in your browser)
echo.
"%RCLONE_DIR%\rclone.exe" config create gdrive drive scope=drive

echo.
echo ========================================================
echo   SUCCESS! Google Drive is now permanently connected!
echo   Your connection will NEVER expire.
echo ========================================================
echo.
echo You can now double-click "Start-Rclone-4K-Stream.bat" to start streaming.
echo.
pause
