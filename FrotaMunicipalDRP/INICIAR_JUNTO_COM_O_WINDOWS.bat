@echo off
title Iniciar a Frota Municipal DRP junto com o Windows
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\Frota Municipal DRP.lnk'); $s.TargetPath='%~dp0INICIAR_SISTEMA.bat'; $s.WorkingDirectory='%~dp0'; $s.WindowStyle=7; $s.Save()"
echo.
echo   Pronto! A Frota Municipal vai iniciar sozinha (minimizada) sempre que este computador for ligado.
echo   Para desfazer: tecla Windows + R, digite shell:startup, e apague o atalho "Frota Municipal DRP".
echo.
pause
