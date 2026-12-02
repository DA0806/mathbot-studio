@echo off
cd /d "%~dp0"
where npm >nul 2>nul || (echo Instala Node.js LTS y vuelve a ejecutar. & pause & exit /b 1)
call npm ci
if errorlevel 1 (echo La instalacion fallo. & pause & exit /b 1)
echo Instalacion completada.
pause
