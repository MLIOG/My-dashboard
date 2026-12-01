@echo off
cd /d "%~dp0"
title Dashboard
node server.js --open
if errorlevel 1 pause
