@echo off
title Criar atalho da Frota Municipal DRP
set "PASTA=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$p=$env:PASTA.TrimEnd('\'); $d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'Frota Municipal.lnk')); $s.TargetPath=(Join-Path $p 'INICIAR_SISTEMA.bat'); $s.WorkingDirectory=$p; $s.Description='Frota Municipal DRP - controle de km, viagens e combustivel'; $s.Save()"
if errorlevel 1 (
  echo Nao foi possivel criar o atalho.
) else (
  echo Pronto! O atalho "Frota Municipal" foi criado na Area de Trabalho.
)
echo.
pause
