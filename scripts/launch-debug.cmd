@echo off
rem Starts AviaClient pointed at our Stoat server, with the DevTools port open
rem so the export/apply scripts can read and write its localStorage.
setlocal EnableExtensions

set "URL=https://mystoat53382472.duckdns.org"
set "EXE=%AVIACLIENT_EXE%"

if defined EXE if exist "%EXE%" goto run

rem path saved by the desktop launcher or by a previous run
if exist "%~dp0..\avia-path.txt" set /p EXE=<"%~dp0..\avia-path.txt"
if defined EXE if exist "%EXE%" goto run
set "EXE="
if exist "%USERPROFILE%\Desktop\avia-path.txt" set /p EXE=<"%USERPROFILE%\Desktop\avia-path.txt"
if defined EXE if exist "%EXE%" goto run
set "EXE="

rem common extraction locations, including "AviaClient-win32-x64 (1)" on Desktop
for %%P in (
  "%LOCALAPPDATA%\AviaClient\aviaclient-desktop.exe"
  "%LOCALAPPDATA%\Programs\AviaClient\aviaclient-desktop.exe"
  "%LOCALAPPDATA%\Programs\aviaclient-desktop\aviaclient-desktop.exe"
  "%USERPROFILE%\Downloads\AviaClient-win32-x64\aviaclient-desktop.exe"
  "D:\AviaClient\AviaClient-win32-x64\aviaclient-desktop.exe"
  "D:\AviaClient\aviaclient-desktop.exe"
) do if not defined EXE if exist "%%~P" set "EXE=%%~P"
for /d %%D in ("%USERPROFILE%\Desktop\AviaClient-win32-x64*") do if not defined EXE if exist "%%~D\aviaclient-desktop.exe" set "EXE=%%~D\aviaclient-desktop.exe"
for /d %%D in ("%USERPROFILE%\Downloads\AviaClient-win32-x64*") do if not defined EXE if exist "%%~D\aviaclient-desktop.exe" set "EXE=%%~D\aviaclient-desktop.exe"

if defined EXE goto run

echo.
echo   AviaClient not found.
echo   Set AVIACLIENT_EXE to the full path of aviaclient-desktop.exe, for example:
echo     set AVIACLIENT_EXE=C:\Users\me\Desktop\AviaClient-win32-x64\aviaclient-desktop.exe
echo.
exit /b 1

:run
start "" "%EXE%" --force-server=%URL% --remote-debugging-port=9222
exit /b 0
