@echo off
setlocal
cd /d "%~dp0"
set PYTHONUTF8=1
py -3 -m venv .work\venv || exit /b 1
call .work\venv\Scripts\python -m pip install platformio==6.1.18 || exit /b 1
call .work\venv\Scripts\python -m platformio pkg install -g -t platformio/tool-avrdude@1.60300.200527 || exit /b 1
echo Entorno instalado. Ejecuta build.cmd para diagnostico provisional.
