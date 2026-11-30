@echo off
cd /d "%~dp0.."
"%~dp0..\node\node.exe" --disable-warning=ExperimentalWarning --test "testes/*.test.js"
pause
