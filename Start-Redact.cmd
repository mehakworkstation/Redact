@echo off
setlocal
title Redact - local video editor
cd /d "%~dp0"
where wsl.exe >nul 2>nul
if errorlevel 1 goto :missing
wsl.exe -d Ubuntu --exec /bin/true
if errorlevel 1 goto :missing
wsl.exe -d Ubuntu --cd "%CD%" --exec bash ./start.sh --check
if not errorlevel 1 goto :start
echo.
echo First run only. Redact can install the missing packages in WSL Ubuntu.
echo This uses the Ubuntu package repositories. No video is uploaded.
choice /C YN /M "Install dependencies now"
if errorlevel 2 goto :end
wsl.exe -d Ubuntu -u root --exec apt-get update
if errorlevel 1 goto :failed
wsl.exe -d Ubuntu -u root --exec apt-get install -y --no-install-recommends python3 python3-numpy python3-pil ffmpeg tesseract-ocr tesseract-ocr-eng
if errorlevel 1 goto :failed
:start
echo.
echo Leave this window open. Press Ctrl+C to stop.
echo Open http://127.0.0.1:8765 if the browser does not start automatically.
wsl.exe -d Ubuntu --cd "%CD%" --exec bash ./start.sh
goto :end
:missing
echo WSL Ubuntu was not found. See README.md for other options.
goto :end
:failed
echo Ubuntu setup did not finish. Check your connection and available disk space.
:end
pause
