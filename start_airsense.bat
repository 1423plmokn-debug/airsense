@echo off
setlocal
title AirSense AI Launcher

set "ROOT_DIR=%~dp0"
set "BACKEND_VENV=%ROOT_DIR%backend\.venv\Scripts\uvicorn.exe"
set "FRONTEND_MODULES=%ROOT_DIR%frontend\node_modules"

if not exist "%BACKEND_VENV%" (
    echo [ERROR] Python virtual environment not found at:
    echo   "%BACKEND_VENV%"
    echo Please create it and install backend\requirements.txt first.
    pause
    exit /b 1
)

if not exist "%FRONTEND_MODULES%" (
    echo [ERROR] Frontend dependencies not found at:
    echo   "%FRONTEND_MODULES%"
    echo Please run "npm install" inside the frontend\ folder first.
    pause
    exit /b 1
)

echo Starting AirSense AI Backend (FastAPI on http://127.0.0.1:8000)...
start "AirSense AI Backend" cmd /k "cd /d "%ROOT_DIR%backend" && .\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000"

echo Starting AirSense AI Frontend (Vite on http://127.0.0.1:5173)...
start "AirSense AI Frontend" cmd /k "cd /d "%ROOT_DIR%frontend" && npm run dev"

timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:5173"

echo AirSense AI launched. Close the individual backend/frontend windows to stop.
endlocal
