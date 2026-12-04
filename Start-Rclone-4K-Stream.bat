@echo off
title CloudStreamX - Rclone 4K Stream Engine
cd /d "%~dp0"

set RCLONE_EXE=%~dp0rclone\rclone.exe
if not exist "%RCLONE_EXE%" (
    where rclone >nul 2>&1
    if %ERRORLEVEL% EQU 0 (
        set RCLONE_EXE=rclone
    ) else (
        echo [ERROR] Rclone is not installed yet.
        echo Please double-click "Setup-Rclone-GoogleDrive.bat" first!
        pause
        exit /b 1
    )
)

echo ========================================================
echo   CloudStreamX - High-Speed 4K Rclone WebDAV Streamer
echo   Speed Profile: Unthrottled Gigabit | Zero Buffering
echo ========================================================
echo.
echo   WebDAV URL: http://127.0.0.1:8080
echo.
echo   How to stream in CloudStreamX:
echo     1. Open CloudStreamX
echo     2. Click "Connect Cloud" - select "WebDAV / NAS"
echo     3. Host: http://127.0.0.1:8080 (Leave username/password empty)
echo     4. Click "Connect" and enjoy 4K buffer-free streaming!
echo.
echo   [NOTE] Keep this window open while watching movies.
echo ========================================================
echo.

"%RCLONE_EXE%" serve webdav gdrive: --addr 127.0.0.1:8080 --vfs-cache-mode full --vfs-read-chunk-size 4M --vfs-read-chunk-size-limit 2G --vfs-read-ahead 128M --buffer-size 64M --drive-chunk-size 64M --transfers 4 --fast-list --no-modtime
