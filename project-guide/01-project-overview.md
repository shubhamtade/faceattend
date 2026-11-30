# 01. Project Overview

## 1. What is FaceAttend?

FaceAttend is an **offline, face-recognition based attendance system** for schools, coaching centres, small offices and factories. A person stands in front of a webcam. Within about a second the system recognises the face, applies the attendance rules (on time, late, half day, check-out) and stores the record. No cloud is needed for the core features.

## 2. The problem it solves

| Problem with old methods | How FaceAttend helps |
|---|---|
| Paper registers are slow and easy to fake | Automatic marking from the face |
| "Proxy attendance" (a friend marks for you) | Face match + liveness check + audit trail |
| Fingerprint or RFID devices are costly and need touch or cards | Uses an ordinary webcam on an existing PC |
| Cloud attendance apps send face data to a vendor | All data stays on the local PC, encrypted |
| Month-end reports take hours | Daily and monthly registers with percentages, exported to Excel, CSV, PDF |
| Privacy law (DPDP Act 2023) | Consent capture, delete-on-withdrawal, encrypted storage, audit log |

## 3. Goals

- Recognise a face in under a second on a normal laptop CPU (no GPU).
- Work fully offline.
- Make wrong marks very unlikely (strict matching rules).
- Respect privacy (consent, encryption, no raw face photos stored).
- Be installable by a non-technical user (one Windows installer).
- Include an AI assistant that explains the system and helps troubleshoot.

## 4. Users and roles

| Role | Can do |
|---|---|
| **admin** | Everything: users, settings, thresholds, backup/restore, audit log, AI model settings |
| **operator** | People, consent, enrollment, live attendance, manual corrections, reports and exports |
| **viewer** | Dashboard and reports only (export buttons hidden) |
| **Attendee** (the person) | Not a login user. They only look at the camera. |

## 5. Main features

- **First-run wizard:** organisation, timezone, admin account, consent text, first group.
- **People:** add, edit, CSV/XLSX import, consent capture (self or guardian), guided enrollment with 8 face samples, test recognition, delete face data.
- **Live attendance:** webcam preview, face boxes, result card (Marked, Late, Already marked, Checked out, Spoof suspected, Not recognised), sounds, hints ("Come closer", "Too dark"), kiosk mode.
- **Groups and rules:** class, shift or event mode; weekly schedule; grace period; half day; cooldown; check-out gap; night shifts; strict or relaxed.
- **Records:** manual marks and corrections. A reason is mandatory and old/new values are kept.
- **Reports:** daily register, monthly grid with %, late list, absent list, corrections. Export to Excel, CSV, PDF.
- **Dashboard:** today's totals, per-group table, 7-day chart, hourly check-ins, outcomes, attendance rate.
- **Settings:** recognition presets (strict/balanced/lenient), liveness, cooldown, users, encrypted backup/restore, audit log, AI model settings, English/Hindi.
- **AI assistant:** a lead "Senior Developer" agent (Arjun) plus six specialists, each with long-term memory.

## 6. Tech stack and why each was chosen

| Layer | Technology | Why this choice |
|---|---|---|
| Backend framework | **FastAPI** + Uvicorn | Async, fast, built-in WebSocket support, automatic Swagger docs at `/docs`, Pydantic validation |
| Database | **MongoDB** via **Motor** (async driver) | Flexible documents (group rules and schedules are nested objects), async driver fits FastAPI, easy backup as JSON |
| Face detection | **YuNet** (OpenCV Zoo ONNX) | Tiny, fast on CPU, gives 5 landmarks for alignment, permissive licence |
| Face recognition | **SFace** (OpenCV Zoo ONNX) | 128-number embedding, good accuracy for its size, runs on CPU, licence allows commercial use |
| Vision library | **OpenCV** + NumPy | Loads both models directly (`FaceDetectorYN`, `FaceRecognizerSF`), no heavy deep-learning framework |
| Auth | **JWT** (PyJWT) + **bcrypt** | Stateless tokens; bcrypt is slow on purpose and safe for passwords |
| Encryption | **AES-256-GCM** (cryptography lib) | Authenticated encryption: protects secrecy and detects tampering |
| Reports | openpyxl (Excel), csv, ReportLab (PDF) | Pure Python, no Office needed |
| Frontend | **React 18** + Vite + **Tailwind CSS 3** (JSX) | Component model, fast dev server, quick consistent styling |
| Extra UI libs | React Router (HashRouter), Recharts, lucide-react | Routing that works from a file or static server, charts, icons |
| Desktop | **Electron 33** + electron-builder | Wraps the web UI as a Windows app with installer and portable exe |
| Packaging | **PyInstaller** | Turns Python backend into a standalone `faceattend-backend.exe` (no Python needed on the user PC) |
| AI | OpenAI-compatible chat API: **NVIDIA NIM** (default), **Ollama**, **vLLM** | One code path for cloud and local models |

## 7. High-level architecture

```mermaid
flowchart LR
  subgraph Desktop["Electron window (desktop/main.js)"]
    UI["React UI<br/>(webcam via getUserMedia)"]
  end
  subgraph Backend["FastAPI backend (Python .exe)"]
    REST["REST routers /api/*"]
    WS["WebSocket /api/ws/live"]
    ENG["Vision engine<br/>YuNet + SFace + liveness"]
    RULES["Attendance rules"]
    AI["AI orchestrator"]
  end
  DB[("MongoDB<br/>127.0.0.1:27017")]
  KEY["device.key / jwt.key<br/>%APPDATA%/FaceAttend"]
  LLM["LLM: NVIDIA NIM / Ollama / vLLM"]
  UI -- "HTTP JSON + JWT" --> REST
  UI -- "JPEG frames" --> WS
  WS --> ENG --> RULES --> DB
  REST --> DB
  REST --> AI --> LLM
  ENG -. "decrypt templates" .- KEY
```

Simple ASCII version (easy to redraw on paper):

```
 [Webcam] -> [React UI in Electron] --frames--> [FastAPI WebSocket]
                    |                                  |
                 REST/JSON                    [YuNet -> SFace -> match]
                    |                                  |
              [FastAPI routers] <---------------- [Attendance rules]
                    |                                  |
                    +---------> [MongoDB (local)] <----+
```

Key idea: **Electron only shows the UI.** The Electron main process starts the backend exe on a free port and opens `http://127.0.0.1:<port>/`. FastAPI serves both the API and the built React files, so there is a single port.

## 8. Data flow: one attendance mark

```mermaid
sequenceDiagram
  participant B as Browser (Attendance page)
  participant W as WebSocket live.py
  participant V as Vision engine
  participant A as services/attendance.py
  participant M as MongoDB
  B->>W: frame (640px JPEG, every 200 ms)
  W->>V: decode, detect face, quality check
  V-->>W: embedding + liveness score
  W->>W: cosine match vs in-memory index, gap check
  W->>W: vote: same person in 3 of last 5 frames?
  W->>A: mark(person, score, liveness)
  A->>M: find open session, check existing record
  A->>M: insert attendance (or already / check-out)
  A-->>W: status + message
  W-->>B: "faces" (boxes) and "result" (card)
```

Step by step in words:

1. The browser captures a frame from the webcam (not mirrored) and sends it as a JPEG over the WebSocket (up to about 5 frames per second).
2. The server decodes it and runs YuNet to find faces. If two similar-sized faces appear it asks for "One person at a time".
3. The **quality gate** checks size, brightness, blur and head turn. A bad frame gives a hint such as "Come closer".
4. SFace creates a 128-number embedding from the aligned face.
5. Liveness is scored. If it is below the threshold the frame counts as a spoof vote.
6. The embedding is compared (cosine similarity) with all stored templates held in memory. The best match must pass the threshold **and** beat the second-best person by a gap.
7. The result goes into a **voting window**: the same person must win 3 of the last 5 frames.
8. `mark()` finds the open session, applies rules (on time, late, half day, already marked, check-out) and writes to the `attendance` collection.
9. The server sends the result card back to the browser, which shows it for 3 seconds.

## 9. Folder structure

```
Face Attend/
  FaceAttend - Complete Project Document.md   original design
  README.md, CLAUDE.md, build.ps1, start-dev.ps1
  docs/API.md                    REST + WebSocket contract
  backend/
    run.py                       entry point (also PyInstaller entry)
    faceattend_backend.spec      PyInstaller build recipe
    models/                      YuNet + SFace .onnx (optional antispoof.onnx)
    app/
      main.py                    app, lifespan, static serving
      config.py  security.py  db.py  settings_store.py  utils.py
      vision/engine.py           detection, quality, liveness, matcher
      services/attendance.py     rules; services/faces.py (encrypted templates)
      routers/                   system, groups, people, attendance, live, reports, backup, ai
      ai/                        agents.py, orchestrator.py, providers.py, knowledge/project.md
  frontend/src/                  pages/, Camera.jsx, api.js, auth.jsx, i18n.js, ui.jsx
  desktop/                       main.js (Electron), package.json (electron-builder)
  .claude/agents/                Claude Code dev agents; agent-memory/ holds their notes
```

Pages in `frontend/src/pages`: Setup, Login, Dashboard, Attendance, People, PersonDetail, Groups, Records, Reports, Settings, AIAssistant.

## 10. Where data lives on the PC

| What | Location |
|---|---|
| App data root | `%APPDATA%\FaceAttend` (Windows) |
| Device key (AES key) | `%APPDATA%\FaceAttend\device.key` (32 random bytes) |
| JWT secret | `%APPDATA%\FaceAttend\jwt.key` |
| Logs | `%APPDATA%\FaceAttend\logs\engine.log` plus Electron `desktop.log`, `backend.log` |
| Backups | `%APPDATA%\FaceAttend\backups\*.fab` |
| Database | MongoDB database `faceattend` on `127.0.0.1:27017` |
