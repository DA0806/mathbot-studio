@echo off
setlocal
cd /d "%~dp0"
set PYTHONUTF8=1
if not exist .work\venv\Scripts\python.exe (echo Ejecuta setup.cmd primero. & exit /b 1)
.work\venv\Scripts\python upload.py %*
exit /b %errorlevel%
