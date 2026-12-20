@echo off
setlocal
set "PYTHONUTF8=1"
set "PATH=%PATH%;%USERPROFILE%\.local\bin"
uv run --project "%~dp0." --locked --no-dev --inexact python -m agentic_os.cli %*
exit /b %ERRORLEVEL%
