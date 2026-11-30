<p align="center"><img src="docs/media/banner.png" alt="FaceAttend: offline face recognition attendance" width="100%"></p>

<p align="center"><b>Look at the camera. Attendance marked in under a second. No internet needed.</b></p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.11+-3776AB?logo=python&logoColor=white" alt="Python">
  <img src="https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white" alt="FastAPI">
  <img src="https://img.shields.io/badge/OpenCV-YuNet%20%2B%20SFace-5C3EE8?logo=opencv&logoColor=white" alt="OpenCV">
  <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" alt="React">
  <img src="https://img.shields.io/badge/Vite-5-646CFF?logo=vite&logoColor=white" alt="Vite">
  <img src="https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?logo=tailwindcss&logoColor=white" alt="Tailwind CSS">
  <img src="https://img.shields.io/badge/MongoDB-6+-47A248?logo=mongodb&logoColor=white" alt="MongoDB">
  <img src="https://img.shields.io/badge/Electron-33-47848F?logo=electron&logoColor=white" alt="Electron">
  <img src="https://img.shields.io/badge/Platform-Windows-0078D6?logo=windows&logoColor=white" alt="Windows">
</p>

---

## Demo

<p align="center"><img src="docs/media/demo-preview.gif" alt="FaceAttend 9-second preview" width="100%"></p>

[![Watch the full demo](docs/media/demo-thumbnail.png)](docs/media/demo.mp4)

▶ **[Full 2-minute walkthrough (1080p MP4)](docs/media/demo.mp4)**

<sub>The person in the demo is an AI-generated, fictional person used as test footage.</sub>

---

## Overview

FaceAttend is a desktop app that marks attendance with face recognition. A person looks at a webcam and the app marks them present, late or checked out. Everything runs on the local machine. Face detection and recognition use OpenCV with ONNX models. Data stays in a local MongoDB database, and face data is encrypted with AES-256-GCM.

It also ships with a built-in **AI assistant team**: a Senior Developer agent ("Arjun") plus 6 specialists, each with long-term memory. It works with NVIDIA NIM, Ollama or vLLM.

### The problem

- Paper registers and roll calls waste 5–10 minutes per class or shift. They are easy to fake (proxy attendance).
- Fingerprint machines need touch, wear out, and fail with dirty or worn fingers.
- Cloud face-attendance apps need constant internet. Many coaching centres, small factories, rural schools and construction sites don't have it.
- Small institutions can't afford expensive biometric systems or monthly SaaS fees.

### The solution

- **Offline first.** Enrollment, recognition, reports and backups all work without internet.
- **Fast.** Designed to recognise a person in about a second on a normal laptop CPU. No GPU needed.
- **Hard to fake.** Liveness checks, multi-frame voting and a "gap to second best" rule reduce photo spoofs and wrong matches.
- **Consent and privacy built in.** No enrollment without a recorded consent. Face data is encrypted and can be deleted at any time.
- **One-click reports.** Daily and monthly registers, exported to Excel, CSV or PDF.
- **Runs on an existing PC.** Packaged as a Windows installer and a portable `.exe`.

---

## Key features

### Setup and access
- **First-run wizard**: organisation, admin account, consent text and the first group.
- **Login with roles**: admin, operator and viewer.
- **Lockout** after 5 wrong passwords.
- **Audit log**: every admin/operator change is recorded.
- **English and Hindi** UI strings.

### People and enrollment
- Add and edit people, or import them from **CSV/XLSX**.
- **Consent capture** (given by self or by a guardian).
- **Guided face enrollment** with 8 samples. Each sample passes:
  - a quality gate (face size, light, blur and pose),
  - a liveness check,
  - outlier rejection (samples far from the person's average are dropped),
  - duplicate detection against people already enrolled.
- **Test recognition** for one person.
- **Delete face data** or **withdraw consent** (which deletes face data immediately).

### Live attendance
- Camera preview with face boxes.
- A result card: **Marked**, **Late**, **Already marked**, **Checked out**, **Spoof suspected** or **Not recognised**.
- Sounds and on-screen hints ("Come closer", "Too dark").
- List of the last 10 entries.
- **Kiosk / fullscreen mode**.

### Rules per group
- **Class**, **shift** or **event** mode.
- Weekly schedule, grace period, late, half day, cooldown and check-out gap.
- Night shifts (sessions that cross midnight).
- Strict or relaxed mode, and **close-day** to mark absentees.

### Records and reports
- **Manual marks and corrections**. A reason is required, and the old and new values are kept.
- **Reports**: daily register, monthly grid with %, late list, absent list and corrections.
- **Export** to **Excel, CSV and PDF**.
- **Dashboard**: today's totals, a per-group table, a 7-day chart and recent entries.

### Settings
- Recognition thresholds with presets (**strict**, **balanced**, **lenient**), liveness and cooldown.
- Organisation and consent text, and user management.
- Encrypted **backup / restore** (`.fab` files) and the audit log.
- **AI model settings** (provider, model, API key, connection test).

### AI assistant team
You talk to **Arjun, the Senior Developer**. He knows the full project document, the code layout and a live system snapshot. For each question he asks the right specialists in parallel and merges their answers:

| Agent | Area |
|---|---|
| Meera | Computer Vision |
| Ravi | Attendance Rules |
| Sara | Database & Security |
| Kabir | Reports |
| Neha | Frontend / UX |
| Vikram | DevOps |

After every answer, each agent that took part **adds the new facts it learned to its long-term memory** (deduplicated). Chats are stored in MongoDB, and older messages are rolled up into a summary. You can view, add and delete memories in the **Agent Team** panel.

---

## How it works

```mermaid
flowchart LR
    A[Webcam frame] --> B[YuNet<br/>face detection]
    B --> C[Quality gate<br/>size, light, blur, pose]
    C --> D[Liveness check]
    D --> E[Align face<br/>112x112]
    E --> F[SFace<br/>128-d embedding]
    F --> G[Cosine match vs<br/>enrolled faces]
    G --> H[Vote over<br/>last 5 frames]
    H --> I[Attendance rules<br/>per group]
    I --> J[(MongoDB<br/>record + audit)]
    I --> K[Result card in UI]
```

1. **Capture.** The browser UI sends about 5 camera frames per second (640 px JPEG) to the backend over a WebSocket.
2. **Detect.** OpenCV's **YuNet** model finds faces. Small faces (too far away) are ignored.
3. **Quality gate.** The face is checked for size, brightness, blur and pose. If it fails, the UI shows a hint like "Move closer" or "Too dark".
4. **Liveness.** A passive check looks at texture, moiré, saturation and micro-motion. If a `backend/models/antispoof.onnx` model is present, it is used instead. A failed check shows **Spoof suspected**.
5. **Embed.** The face is aligned and turned into a 128-number vector (an *embedding*) by OpenCV's **SFace** model.
6. **Match.** The embedding is compared with every enrolled sample by cosine similarity. The best person must pass the threshold **and** beat the second-best person by a gap (default 0.05).
7. **Vote.** The same person must win in 3 of the last 5 frames before a decision is made.
8. **Rules.** The group's rules decide the outcome: check-in, late, check-out, already marked, or outside session. The record is saved to MongoDB and the result card is shown.

**Enrollment** uses the same pipeline. The UI captures a frame about every 700 ms until 8 good samples are collected. The backend then checks for duplicates and saves the encrypted embeddings.

---

## Tech stack

| Layer | Tech |
|---|---|
| Backend | Python 3.11+ · FastAPI · Uvicorn · Motor (MongoDB) · OpenCV · ONNX Runtime · NumPy · openpyxl · ReportLab |
| Frontend | React 18 · Vite 5 · Tailwind CSS 3 · React Router · Recharts · lucide-react |
| Database | MongoDB 6+ (local) |
| Vision models | YuNet (face detection) + SFace (128-d face embeddings) from the OpenCV Model Zoo |
| Security | bcrypt passwords · JWT auth · AES-256-GCM field encryption · scrypt-derived backup keys |
| Desktop | Electron 33 + electron-builder (NSIS installer + portable `.exe`), backend bundled with PyInstaller |
| AI | Any OpenAI-compatible API: NVIDIA NIM (default), Ollama, vLLM |

---

## Use cases

- **Schools and coaching centres**: class mode, one mark per session, late after a grace period, absentees filled at day close.
- **Colleges**: per-group schedules, monthly attendance % for each student, Excel/PDF exports.
- **Offices and factories**: shift mode with check-in, check-out, half days and night shifts. No touch, no fingerprint wear.
- **Events, workshops and exams**: event mode with a single mark per person.

---

## Getting started

### Prerequisites
- Windows 10/11
- Python 3.11+
- Node.js 18+
- MongoDB Community Server running on `127.0.0.1:27017`
- A webcam

### 1. Run in development

```powershell
# Backend
cd backend
pip install -r requirements.txt
copy .env.example .env        # optional: add your NVIDIA_API_KEY (or set it later in Settings → AI Models)
python run.py --reload        # http://127.0.0.1:8000  (Swagger UI at /docs)

# Frontend (new terminal)
cd frontend
npm install
npm run dev                   # http://localhost:5173
```

Or start both at once from the project root:

```powershell
.\start-dev.ps1
```

**Single-port mode:** run `npm run build` in `frontend/` once. FastAPI then serves the UI at http://127.0.0.1:8000.

### 2. First-run wizard
On first launch the app opens a setup wizard. You enter:
1. Organisation name and timezone
2. Admin name, username and password
3. Consent text shown before enrollment
4. The first group (name and mode)

Then log in with the admin account.

### 3. Enroll a person and mark attendance
1. **People → Add**, then open the person.
2. **Record consent**, then **Start enrollment**. Turn your head as prompted until 8/8, then click **Finish**.
3. Open **Attendance** and look at the camera. You see **Marked**. Look again and you see **Already marked**. An unknown person gets **Not recognised**.
4. Go to **Reports** and export to Excel, CSV or PDF.
5. Open the **AI Assistant** and ask, for example: *"Why might recognition fail in a dark classroom and what settings should I change?"* You can see which specialists were consulted and what memories were added.

### Demo data (optional)
To fill the dashboard and reports for a presentation, run this after the setup wizard:

```powershell
cd backend
python tools/seed_demo.py           # 36 demo people, 3 groups, 30 days of attendance
python tools/seed_demo.py --clear   # remove it again
```

### 4. Build the Windows installer

The installer is not committed to this repo. Build it yourself from the project root:

```powershell
.\build.ps1
```

The script:
1. Builds the frontend (`npm run build`).
2. Bundles the backend into `faceattend-backend.exe` with PyInstaller.
3. Packages everything with electron-builder.

Output in `desktop\release\`:
- `FaceAttend Setup 1.0.0.exe` (installer)
- `FaceAttend-Portable-1.0.0.exe` (portable)

How the desktop app behaves:
- It starts the bundled backend on a free local port and opens the UI.
- If MongoDB isn't running, it shows a warning.
- **Ctrl+Shift+K** toggles kiosk mode.
- Logs and data live under `%APPDATA%\FaceAttend`.
- To run Electron in dev against your local Python: `cd desktop; npm install; npm start`.
- The installer is **not code-signed**, so Windows SmartScreen warns on first launch. Click *More info → Run anyway*.

### Environment variables

Copy `backend/.env.example` to `backend/.env` (or place `.env` next to `faceattend-backend.exe`). All values are optional.

| Variable | Default | Purpose |
|---|---|---|
| `NVIDIA_API_KEY` | empty | API key for NVIDIA NIM (can also be set in the app) |
| `FA_MONGO_URI` | `mongodb://127.0.0.1:27017` | MongoDB connection string |
| `FA_DB_NAME` | `faceattend` | Database name |
| `FA_HOST` | `127.0.0.1` | Backend host |
| `FA_PORT` | `8000` | Backend port |
| `FA_DATA_DIR` | `%APPDATA%\FaceAttend` | Keys, logs and backups |

Never commit your `.env` file or real API keys.

### AI model configuration
Go to **Settings → AI Models** (admin only) and pick a provider:

| Provider | Base URL | Example model |
|---|---|---|
| NVIDIA NIM | `https://integrate.api.nvidia.com/v1` | `meta/llama-3.3-70b-instruct` |
| Ollama | `http://localhost:11434/v1` | `llama3.1:8b` (`ollama pull llama3.1:8b`) |
| vLLM | `http://localhost:8001/v1` | whatever `vllm serve <model> --port 8001` serves |

Use **Fetch models** to list available models and **Test connection** to check the setup. API keys are stored encrypted.

---

## Project structure

```
backend/
  app/
    vision/     face detection, quality, liveness, embeddings, matching
    services/   attendance rules, face templates
    routers/    REST + WebSocket endpoints
    ai/         AI assistant: providers, agents, orchestrator
  models/       YuNet + SFace ONNX models (optional antispoof.onnx)
  tools/        seed_demo.py
  run.py        entry point (also the PyInstaller entry)
frontend/
  src/          React app (pages/, Camera.jsx, api.js, i18n.js ...)
desktop/
  main.js       Electron shell
  package.json  electron-builder config
docs/
  API.md        full REST + WebSocket contract
  media/        banner, demo GIF and video
build.ps1       full build: frontend → backend exe → installer
start-dev.ps1   starts backend + frontend dev servers
```

---

## Privacy and security

- **Consent first.** Enrollment is blocked until consent is recorded. Withdrawing consent deletes the face data immediately.
- **Encryption.** Face templates, thumbnails and AI API keys are encrypted with AES-256-GCM using a device key stored at `%APPDATA%\FaceAttend\device.key`.
- **Embeddings, not photos.** The app stores face embeddings and a small encrypted thumbnail, not raw face images.
- **Backups.** In-app backups (`.fab`) are encrypted with a key derived from your passphrase. Use them to keep a copy of the device data.
- **Accounts.** Passwords are hashed with bcrypt. Sessions use JWT. Accounts lock after 5 wrong passwords. Every change is audit-logged.
- **Local only.** The backend listens on `127.0.0.1`. Recognition does not need internet. Only the optional AI assistant calls an external model, and only if you use a remote provider.
- **Liveness limits.** The default passive liveness is a heuristic (texture, moiré, saturation and micro-motion). A good photo or video can fool it. Put a MiniFASNet-style ONNX model at `backend/models/antispoof.onnx` and it is used automatically. For high-stakes use, keep an operator nearby.
- **Thresholds.** Presets are strict 0.45, balanced 0.40 and lenient 0.363 (OpenCV's SFace benchmark value). Treat them as starting points and calibrate on your own people.

---

## API overview

The backend is a FastAPI app. Interactive docs are at `http://127.0.0.1:8000/docs`. The full contract is in [`docs/API.md`](docs/API.md).

| Area | Examples |
|---|---|
| System / auth | `GET /api/health`, `POST /api/setup`, `POST /api/auth/login`, `/api/users`, `/api/org` |
| Groups | `GET/POST/PATCH/DELETE /api/groups` |
| People | `/api/people`, `POST /api/people/import`, `/consent`, `/enroll/sample`, `/enroll/finish`, `/test`, `DELETE /face` |
| Live attendance | WebSocket `/api/ws/live?token=...&group_id=...` |
| Attendance | `GET /api/attendance`, `POST /api/attendance/manual`, `PATCH /api/attendance/{id}`, `POST /api/attendance/close-day` |
| Reports | `/api/reports/daily`, `/monthly`, `/late`, `/absent`, `/corrections`, `GET /api/export` (xlsx, csv, pdf) |
| Settings | `GET/PUT /api/settings` |
| Audit / backup | `GET /api/audit`, `POST /api/backup`, `POST /api/restore` |
| AI assistant | `/api/ai/config`, `/api/ai/test`, `/api/ai/models`, `/api/ai/agents`, `/api/ai/chats` |

---

## Known issues

- **Reports → Monthly tab crashes the frontend** with `Cannot read properties of undefined (reading 'map')`.- The Windows installer is **not code-signed**, so SmartScreen shows a warning on first launch.
- MongoDB must be installed and running separately. It is not bundled with the installer.

---

## Roadmap

From the project plan:

- **Phase 2**: optional server sync, multiple cameras, SMS/WhatsApp absent alerts, leave and holidays, mask-aware mode, Raspberry Pi / mini-PC kiosk, IR or depth camera liveness, crowd recognition at gates.
- **Phase 3**: door relay / turnstile control, a manager mobile app and a multi-branch web dashboard.

---

## Models and licences

YuNet and SFace come from the [OpenCV Model Zoo](https://github.com/opencv/opencv_zoo) (Apache-2.0 / MIT). Check the licence of any anti-spoof model before using it commercially.

---

## Author

**Shubham Tade**

- Portfolio: [www.shubhamtade.in](https://www.shubhamtade.in)
- LinkedIn: [linkedin.com/in/shubham-tade](https://www.linkedin.com/in/shubham-tade/)
