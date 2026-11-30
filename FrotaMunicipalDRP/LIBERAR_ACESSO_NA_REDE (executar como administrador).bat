@echo off
echo Liberando a porta 8090 no Firewall do Windows (somente rede local)...
netsh advfirewall firewall delete rule name="Frota Municipal DRP" >nul 2>&1
netsh advfirewall firewall add rule name="Frota Municipal DRP" dir=in action=allow protocol=TCP localport=8090 profile=domain,private remoteip=localsubnet
echo.
echo Pronto. Se apareceu "Ok.", os outros computadores da rede ja podem acessar.
pause
