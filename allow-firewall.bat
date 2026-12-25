@echo off
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
netsh advfirewall firewall add rule name="Kodeks Iskatelya TCP 3000" dir=in action=allow protocol=TCP localport=3000 profile=any >nul
echo Done: inbound TCP 3000 is allowed for Kodeks Iskatelya.
echo Friends on the same network / Radmin VPN / Hamachi can now open http://YOUR-IP:3000/game.html
pause
