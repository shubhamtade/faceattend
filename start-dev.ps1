# Starts backend (http://127.0.0.1:8000) and frontend dev server (http://localhost:5173)
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\backend'; python run.py --reload"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\frontend'; npm run dev"
Write-Host "Backend: http://127.0.0.1:8000  (API docs /docs)   Frontend: http://localhost:5173"
