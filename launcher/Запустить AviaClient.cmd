@echo off
rem Launches Avia Client pointed at our self-hosted Stoat server.
rem The app remembers the server only through the --force-server flag,
rem exactly like the official Stoat Desktop launcher.
rem
rem Before starting, update.ps1 checks the latest GitHub release and updates
rem the unpacked client in place when a newer one exists. It never blocks the
rem launch: offline or on any error the installed build starts anyway.

setlocal EnableExtensions

set "URL=https://mystoat53382472.duckdns.org"
set "CFG=%~dp0avia-path.txt"
set "EXE="

rem 0) the exe sits next to this launcher (robust even if the saved path is
rem    mangled by the console codepage)
if exist "%~dp0aviaclient-desktop.exe" set "EXE=%~dp0aviaclient-desktop.exe"
if defined EXE goto run

rem 1) path saved on a previous run
if exist "%CFG%" set /p EXE=<"%CFG%"
if defined EXE if exist "%EXE%" goto run
set "EXE="

rem 2) common extraction locations
for %%P in (
  "%LOCALAPPDATA%\AviaClient\aviaclient-desktop.exe"
  "%LOCALAPPDATA%\Programs\AviaClient\aviaclient-desktop.exe"
  "%LOCALAPPDATA%\Programs\aviaclient-desktop\aviaclient-desktop.exe"
  "%USERPROFILE%\Desktop\AviaClient-win32-x64\aviaclient-desktop.exe"
  "%USERPROFILE%\Downloads\AviaClient-win32-x64\aviaclient-desktop.exe"
  "D:\AviaClient\AviaClient-win32-x64\aviaclient-desktop.exe"
  "D:\AviaClient\aviaclient-desktop.exe"
) do if not defined EXE if exist "%%~P" set "EXE=%%~P"

if defined EXE goto save

echo.
echo   Avia Client was not found on this computer.
echo.
echo   1. Download the Windows zip:
echo      https://github.com/AvaLilac/for-desktop/releases
echo   2. Extract it anywhere, for example D:\AviaClient
echo   3. Run this file again.
echo.
echo   If it is already extracted, paste the full path to
echo   aviaclient-desktop.exe below (drag and drop works):
echo.
set /p "EXE=Path: "
set "EXE=%EXE:"=%"
if not exist "%EXE%" goto bad

:save
>"%CFG%" echo %EXE%

:run
rem Pull a newer client release first (checks GitHub, verifies SHA-256 and
rem overlays the files). Skipped when AVIACLIENT_NO_UPDATE=1 or the client is
rem already running.
if exist "%~dp0update.ps1" powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1" -ExePath "%EXE%"
start "" "%EXE%" --force-server=%URL%
exit /b 0

:bad
echo.
echo   File not found: %EXE%
pause
exit /b 1
