# 02. Build Journey

How FaceAttend was built, in order. Use this as your "story" in the viva.

## Timeline at a glance

```mermaid
flowchart TD
  A[Design document] --> B[Choose stack]
  B --> C[API contract docs/API.md]
  C --> D1[Frontend, built in parallel by a sub-agent]
  C --> D2[Backend core: config, security, DB]
  D2 --> E[Vision engine]
  E --> F[Attendance rules]
  F --> G[Routers: people, live, groups, reports]
  G --> H[Reports, export, backup]
  H --> I[AI agent team + memory]
  D1 --> J[End-to-end smoke test]
  I --> J
  J --> K[PyInstaller exe]
  K --> L[Electron installer + portable]
  L --> M[Claude Code dev agents with memory]
  M --> N[Dashboard upgrade]
```

## Step 1. Started from the design document

The project began with `FaceAttend - Complete Project Document.md` (12 sections: overview, features, architecture, stack and models, face pipeline, enrollment and attendance logic, Electron and engine, database and encryption, screens, repo and build, privacy and testing, roadmap). It set the plan: YuNet + SFace, quality gate, liveness, voting, consent, encrypted storage, reports, Electron installer.

The same document is copied to `backend/app/ai/knowledge/project.md` so the in-app AI agents can read it.

## Step 2. Chose the stack

The design document suggested SQLite, TypeScript and an Electron-spawned Python engine that opens the camera. The developer chose a stack they already know:

| Design document | What was built | Reason |
|---|---|---|
| SQLite | **MongoDB** (Motor) | Nested group rules, async driver, familiar |
| TypeScript | **JavaScript (JSX)** | Faster to write for a one-day-to-deadline project |
| Python opens the camera | **Browser opens the camera** (getUserMedia) and sends frames over WebSocket | Works the same in Chrome, Vite dev and Electron; no camera driver code in Python |
| Optional trained anti-spoof model | **Heuristic liveness** + optional `antispoof.onnx` auto-loaded if present | No licence-free model was bundled |

Final stack: **FastAPI + MongoDB + React/Tailwind + Electron**.

## Step 3. Wrote the API contract first

`docs/API.md` lists every route, request body, response shape, roles and the WebSocket messages. Benefits:

- Frontend and backend could be built **at the same time** without waiting.
- Both sides had one source of truth (rule in `CLAUDE.md`: any route change must update `docs/API.md` and the frontend together).
- Rules fixed early: relative `/api` URLs only, errors as `{detail: "..."}`, 401 sends the user to login, all ids are strings.

## Step 4. Built the frontend in parallel with a sub-agent

While the backend was being written, a frontend sub-agent built the React app from the contract: Setup wizard, Login, Dashboard, Attendance (kiosk), People and enrollment, Groups, Records, Reports, Settings, AI Assistant. Details worth knowing:

- `api.js` wraps `fetch`, adds the JWT header, and handles 401.
- `Camera.jsx` uses `getUserMedia` and captures frames to a canvas as JPEG (640 px wide, quality 0.7, not mirrored).
- The video is mirrored with CSS, so the face boxes are mirrored in code too.
- HashRouter and Vite `base: './'` so the build works from FastAPI static files and inside Electron.
- English and Hindi strings in `i18n.js`.

## Step 5. Backend, layer by layer

1. **Config, security, database**
   - `config.py`: paths, env overrides (`FA_MONGO_URI`, `FA_PORT`), auto-creates `device.key` and `jwt.key`.
   - `security.py`: bcrypt, JWT, AES-GCM encrypt/decrypt, role guards (`any_user`, `operator`, `admin`).
   - `db.py` + `ensure_indexes()`: indexes including the unique compound index on attendance.
   - `settings_store.py`: recognition settings with presets, cached in memory.
2. **Vision engine** (`vision/engine.py`): detection, quality gate, alignment and embedding, liveness, in-memory matcher.
3. **Attendance rules** (`services/attendance.py`): sessions from schedules, modes, late, half day, cooldown, check-out, night shift, close-day.
4. **Routers**: `system` (setup, auth, users, org, settings, audit, dashboard), `groups`, `people` (consent, import, enrollment), `attendance` (manual/corrections), `live` (WebSocket), `reports`, `backup`, `ai`.
5. **Reports and export**: daily, monthly, late, absent, corrections; Excel, CSV and PDF.
6. **Backup**: `.fab` file with passphrase encryption; restore re-keys data.

## Step 6. The AI agent team with memory

In `backend/app/ai/`: a lead agent (Arjun, Senior Developer) and six specialists (Meera vision, Ravi attendance, Sara data and security, Kabir reports, Neha frontend, Vikram DevOps). For each question: route, consult specialists in parallel, merge, then store new facts in each agent's memory. Chats are saved with rolling summaries. Providers are OpenAI-compatible, so NVIDIA NIM, Ollama and vLLM all work with one code path.

## Step 7. End-to-end smoke testing

The full flow was tested through the real API (no mock for the main path):

```
setup wizard -> login -> create group + person -> consent -> enroll (8 samples)
 -> live WebSocket mark (marked, then already) -> reports (daily/monthly)
 -> export xlsx / csv / pdf -> backup -> restore -> AI chat with a MOCK LLM
```

The AI path used a **mock LLM server** (a small fake OpenAI-compatible endpoint) so the routing, specialist calls, memory extraction and chat summary could be tested without an API key or internet. The mock worked because providers all speak the same `/chat/completions` format.

## Step 8. PyInstaller backend exe

`backend/faceattend_backend.spec` builds a one-folder app `dist/faceattend-backend/faceattend-backend.exe` (about 306 MB). It bundles the ONNX models, the AI knowledge file and the built frontend (`frontend_dist`). Hidden imports (uvicorn, motor, openpyxl, reportlab and so on) are listed because PyInstaller cannot see them automatically. Big unused libraries (torch, tensorflow, pandas, scipy) are excluded to keep size down. UPX is off to reduce antivirus false alarms.

## Step 9. Electron installer and portable exe

`desktop/main.js` picks a free port, spawns the backend with `FA_PORT`, waits for `/api/health`, then opens the window. `electron-builder` (config in `desktop/package.json`) produces:

- `FaceAttend Setup 1.0.0.exe` (NSIS installer, user can choose folder, desktop shortcut)
- `FaceAttend-Portable-1.0.0.exe`

`build.ps1` runs the whole chain: frontend build, PyInstaller, electron-builder. The installers are not code-signed.

## Step 10. Claude Code dev agents with memory

For development (not part of the shipped app) there are agents in `.claude/agents/`: `senior-developer` plus specialists for vision, attendance, data-security, reports, frontend, devops and ai-agents. All use the Sonnet model. Each keeps notes in `.claude/agent-memory/<agent>/MEMORY.md` (for example the vision agent remembers "presets strict 0.45, balanced 0.40, lenient 0.363"), and must update them after every task. Do not confuse these with the in-app AI agents, which live in MongoDB.

## Step 11. Dashboard upgrade

The `/api/dashboard` endpoint was extended and the page redesigned: totals, per-group table, last 7 days, check-ins per hour (06:00 to 21:00), recognition outcomes (marked, already, unknown, spoof), attendance rate, last backup time and engine status (ready, template count, liveness mode). Charts use Recharts.

## Challenges faced and how they were solved

| Challenge | Solution in the code |
|---|---|
| Camera access differs between browser and Electron | Browser captures the camera; Electron only allows the `media` permission for its own local origin |
| Backend slower than camera frames (queue builds up, laggy UI) | `live.py` keeps only the **latest frame** and drops older ones; client waits for a reply (max 2 s) before sending another |
| Heavy CPU work blocks async server | Vision work runs in a **thread pool** (`run_in_threadpool`); engine uses a lock around OpenCV models |
| One wrong frame could mark the wrong person | **Voting** (3 of 5 frames) plus second-best gap 0.05 |
| Two people marked at the same time or double scan | Unique index (person, date, session) and duplicate-key handling returns "already" |
| Face boxes drawn in the wrong place | Video is mirrored by CSS, so box x-position is mirrored and scaled for `object-cover` |
| Fake photo attendance | Texture + moire + saturation + micro-motion heuristic; honest about limits |
| Enrollment with similar images or bad captures | Quality gate, outlier rejection, same-pose rejection, duplicate-person check at finish |
| Losing the encryption key makes face data unreadable | Backup includes the device key (file encrypted by passphrase); restore re-keys |
| Python not installed on the target PC | PyInstaller bundles Python and all libs |
| Backend start timing in Electron | Free-port search, health polling up to 60 s, auto-restart up to 3 times |
| MongoDB must run separately | App shows a clear warning dialog and `/api/health` reports `db` status |
| LLM replies are free text | Router and memory steps ask for JSON and use `extract_json`; keyword routing is the fallback |
| Reasoning models print `<think>` blocks | `providers.chat` strips them |
| OpenCV prints harmless warnings on model load | Documented as harmless in agent memory |

## Known limitations

- Passive liveness can be fooled by a good photo or video; no active challenge (blink, head turn) yet.
- MongoDB must be installed and running separately (not bundled).
- Matching is a linear scan over all templates in memory (fine for hundreds or a few thousand templates; no FAISS).
- Single device only. No sync between several PCs.
- The installer is unsigned, so SmartScreen warns.
- Windows only for the packaged build.
- Thresholds are not calibrated on a real dataset yet (no FAR/FRR measurement tool).
- Passwords need only 4 characters at setup (a demo-friendly choice, weak for production).
- An early draft of `docs/API.md` listed older default numbers (0.42, 0.5, 60). It was corrected to match the code: threshold 0.40, liveness 0.35, blur 40.
- No automated unit tests; verification was manual and scripted smoke tests.

## Future roadmap

| Phase | Items |
|---|---|
| Near term | Trained anti-spoof model (MiniFASNet style), blink or head-turn challenge, calibration tool that plots FAR/FRR/ROC, unit tests, code signing |
| Medium | Vector index (FAISS or similar) for thousands of people, leave and holiday calendar, SMS/WhatsApp absent alerts, scheduled backups, mask mode |
| Long | Multi-camera and multi-branch sync to a server, mobile app for managers, door-relay control, IR camera for stronger liveness, Raspberry Pi kiosk |
