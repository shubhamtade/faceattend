# 04. Setup, Build and Demo

## 1. Prerequisites

| Need | Version / note |
|---|---|
| Windows 10/11 | Packaged build is Windows only |
| Python | 3.11 or newer (the repo was run with 3.12) |
| Node.js | 18 or newer |
| MongoDB Community Server | 6+, running on `127.0.0.1:27017` (Windows service "MongoDB") |
| Webcam | Any USB or built-in camera |
| NVIDIA API key | Optional, only for the AI assistant (or use Ollama locally) |

## 2. Run in development

Easiest: from the project root run `.\start-dev.ps1`. It opens two PowerShell windows:
- backend on http://127.0.0.1:8000 (Swagger docs at `/docs`)
- frontend (Vite) on http://localhost:5173

Manual way:

```powershell
cd backend
pip install -r requirements.txt
copy .env.example .env      # optional: put NVIDIA_API_KEY here
python run.py --reload

cd frontend
npm install
npm run dev
```

Single-port mode: run `npm run build` once in `frontend`. FastAPI then serves the UI at http://127.0.0.1:8000.

Quick checks (from `CLAUDE.md`): `cd backend; python -c "import app.main"` and `cd frontend; npm run build`.

Useful environment variables: `FA_MONGO_URI`, `FA_DB_NAME`, `FA_PORT`, `FA_HOST`, `FA_DATA_DIR`, `FA_JWT_HOURS`, `NVIDIA_API_KEY`.

## 3. Build the Windows installer

From the project root:

```powershell
.\build.ps1
```

It does three things in order:
1. `frontend`: `npm install` and `npm run build`
2. `backend`: install requirements and `python -m PyInstaller faceattend_backend.spec --noconfirm`
3. `desktop`: `npm install` and `electron-builder --win nsis portable`

Result in `desktop\release\`: `FaceAttend Setup 1.0.0.exe` (installer) and `FaceAttend-Portable-1.0.0.exe`. The first build takes several minutes and the backend folder is about 300 MB.

To test the Electron shell against your Python code: `cd desktop; npm install; npm start`.

## 4. First run

1. Make sure MongoDB is running.
2. Open the app. The **Setup wizard** appears: organisation, timezone, admin name, username, password, consent text, first group (class or shift).
3. Log in with the admin account.
4. Optional: Settings, AI Models, choose a provider, paste the key, click Test connection.

## 5. The 2-minute demo script

| Time | Action | What to say |
|---|---|---|
| 0:00 | Show the Dashboard | "Everything runs locally. This is today's summary and engine status: templates loaded, liveness mode." |
| 0:15 | People, Add person, open their page, record **consent** | "Consent is required before any face data is collected. This follows the DPDP Act." |
| 0:30 | Start enrollment, turn head until **8/8**, click Finish | "Each sample passes a quality gate, liveness and outlier check. Only encrypted 128-number embeddings are stored, no photos." |
| 1:00 | Open **Attendance**, look at the camera | "The browser sends frames to the backend. Three of five frames must agree. Result: **Marked**." |
| 1:15 | Look again | "**Already marked**. The database has a unique index per person, date and session." |
| 1:20 | Let a different person look (or show a phone photo) | "**Not recognised**, or **Spoof suspected**. Liveness is a heuristic, so I would add an anti-spoof model for production." |
| 1:30 | Reports, Monthly, Export Excel or PDF | "Percentage = (present + late + half of half-days) divided by marked days minus leave." |
| 1:45 | AI Assistant: "Why might recognition fail in a dark classroom and what settings should I change?" | "Arjun consults specialists, merges answers and stores new facts in memory." |
| 2:00 | Done | Mention backup and audit log if time remains. |

Demo data: `cd backend; python tools/seed_demo.py` fills the database with demo groups, people (codes starting `DEMO-`, no face data) and 30 days of attendance so the dashboard and reports look alive. `python tools/seed_demo.py --clear` removes it. Run it only after the setup wizard.

Tips: do a full dry run beforehand. Enroll yourself in good, even light. Keep the laptop plugged in. Have a screenshot ready of the AI answer in case the internet is slow (cloud model may take 10 to 60 seconds).

## 6. Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| Warning "MongoDB not running"; `/api/health` shows `db` not ok; app errors | MongoDB service is stopped | Start the **MongoDB** service (Services app, or `net start MongoDB`), then restart FaceAttend. Check the URI in `FA_MONGO_URI`. |
| Camera black or "permission denied" | Browser or Windows blocked the camera | Allow camera in the browser address bar. Windows Settings, Privacy, Camera, allow desktop apps. Close other apps (Zoom, Teams) using the camera. In Electron only the local origin is allowed. |
| Camera works only on `localhost` | `getUserMedia` needs a secure origin (localhost or https) | Use `http://localhost` or `127.0.0.1`, not a LAN IP. |
| "Not recognised" for an enrolled person | Poor light, face too small, only frontal samples, strict threshold | Check hints on screen. Re-enroll with all 8 poses in good light. Use the **Test** button on the person page to see the score. Try Settings preset **lenient** (0.363) and recalibrate. |
| Wrong person matched | Threshold too low or similar faces | Use **strict** (0.45), keep gap 0.05, check "possible duplicate" flag after enrollment, re-enroll. |
| "Spoof suspected" for a real face | Dim light, flat image, very still | Improve light, move naturally, or lower liveness threshold in Settings (or temporarily disable liveness for the demo). |
| "No class or shift is open" | Group is in **strict** mode and no session is open | Turn strict off, or add the schedule for the current weekday and time. |
| "Face engine not ready" | Model files missing | Check `backend/models/` has the YuNet and SFace `.onnx` files. |
| AI error "NVIDIA API key is not set" | No key | Settings, AI Models, paste key, Test. Or `NVIDIA_API_KEY` in `backend/.env`. Or switch to Ollama (`ollama pull llama3.1:8b`). |
| AI error "Cannot reach ..." | No internet or Ollama not running | Check connection; start `ollama serve`. |
| Windows **SmartScreen** blocks the installer | The exe is not code-signed | Click **More info**, then **Run anyway**. |
| Antivirus quarantines the backend exe | Unsigned PyInstaller exe | Add an exclusion, or sign the build. |
| Engine failed to start (splash message) | Port or crash | Open Help, File, Open logs (`desktop.log`, `backend.log` in `%APPDATA%\FaceAttend`). |
| Restore says "Wrong passphrase or corrupted file" | Wrong passphrase | Use the exact passphrase used for the backup. There is no recovery. |
| Face data unreadable after reinstall | `device.key` was lost | Restore from a `.fab` backup (it contains the key). |
| Login says too many attempts | 5 wrong passwords | Wait 5 minutes. |
| Build fails at PyInstaller | Missing hidden import | Add it to `hidden` in `faceattend_backend.spec` and rebuild. |
