@echo off
chcp 65001 >nul
title Frota Municipal DRP - NAO FECHE ESTA JANELA
cd /d "%~dp0"
if not exist "%~dp0node\node.exe" (
  echo.
  echo   Arquivo node\node.exe nao encontrado.
  echo   Coloque o node.exe ^(Node.js 22^) dentro da pasta "node" e tente de novo.
  echo.
  pause
  exit /b 1
)
echo Iniciando a Frota Municipal DRP...
"%~dp0node\node.exe" --disable-warning=ExperimentalWarning "%~dp0app\servidor.js"
echo.
echo O sistema foi encerrado. Se apareceu algum erro acima, anote a mensagem.
pause
