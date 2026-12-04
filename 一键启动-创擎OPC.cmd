@echo off
chcp 65001 >nul
title 创擎 OPC OS - 一键启动
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-OPC-OneClick.ps1" %*
if errorlevel 1 (
  echo.
  echo 启动失败，请查看上方红色提示。
  pause
)
