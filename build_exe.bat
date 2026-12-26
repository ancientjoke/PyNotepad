@echo off
rem Builds Notepad+++.exe from the code in this folder. Double-click to run.
rem Options: --folder (starts faster)  --clean (start over)
title Building Notepad+++
cd /d "%~dp0"

set PYTHON=
where py >nul 2>nul && set PYTHON=py -3
if not defined PYTHON where python >nul 2>nul && set PYTHON=python
if not defined PYTHON (
    echo Python was not found.
    echo Install it from https://www.python.org/downloads/ and tick "Add python.exe to PATH".
    goto end
)

%PYTHON% build_exe.py %*
if not errorlevel 1 if exist "dist\Notepad+++.exe" explorer /select,"dist\Notepad+++.exe"

:end
echo.
pause
