@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title 共享新闻池

echo.
echo ========================================
echo    共享新闻池 - 一键启动
echo ========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   [X] 没有检测到 Node.js。
  echo       请先到 https://nodejs.org/ 下载并安装 Node.js 18 或更高版本，
  echo       安装完成后重新双击本文件即可。
  echo.
  pause
  exit /b 1
)

if not exist node_modules (
  echo   首次运行：正在安装依赖（只需一次，请稍候）...
  call npm install
  if errorlevel 1 (
    echo.
    echo   [X] 依赖安装失败。请检查网络后重试；若反复失败，
    echo       可尝试先运行：npm config set registry https://registry.npmmirror.com
    echo.
    pause
    exit /b 1
  )
)

if "%PORT%"=="" set PORT=3210
echo.
echo   正在启动... 浏览器会自动打开 http://localhost:%PORT%
echo   （关掉这个黑窗口即可停止服务）
echo.
start "" http://localhost:%PORT%
node src\server.js
echo.
echo   服务已停止。
pause
