@echo off
chcp 65001 >nul
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
netsh advfirewall firewall add rule name="Kodeks Iskatelya TCP 3000" dir=in action=allow protocol=TCP localport=3000 profile=any >nul
echo Готово: входящие подключения к порту 3000 разрешены.
echo Теперь друзья в вашей сети / Radmin VPN / Hamachi смогут открыть ссылку вида http://ВАШ-IP:3000/game.html
pause
