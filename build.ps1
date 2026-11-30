# Full build: frontend -> backend exe (PyInstaller) -> Electron installer + portable exe
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location "$root\frontend"; npm install; npm run build
Set-Location "$root\backend"; python -m pip install -r requirements.txt; python -m PyInstaller faceattend_backend.spec --noconfirm
Set-Location "$root\desktop"; npm install; $env:CSC_IDENTITY_AUTO_DISCOVERY = "false"; npx electron-builder --win nsis portable
Write-Host "Done. Installers in desktop\release\"
