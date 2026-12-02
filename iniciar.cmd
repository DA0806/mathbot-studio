@echo off
cd /d "%~dp0"
if not exist node_modules (echo Ejecuta instalar.cmd primero. & pause & exit /b 1)
echo Abre http://127.0.0.1:5173/ en Chrome o Edge.
call npm run dev
pause
