@echo off
set "LOGDIR=%LOCALAPPDATA%\EnglishTutor"
if not exist "%LOGDIR%" mkdir "%LOGDIR%"
cd /d "C:\Users\YX\Desktop\English Tutor"
call npm.cmd start >> "%LOGDIR%\start.log" 2>&1
