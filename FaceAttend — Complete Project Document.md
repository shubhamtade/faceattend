# FaceAttend — Complete Project Document

Nov 29, 2026 · @shubham

## 1. Overview

FaceAttend is a Windows/macOS/Linux desktop app that marks attendance when a person looks at a webcam or USB/IP camera. It works fully offline: face detection and recognition run on the local machine with OpenCV and ONNX models, and data stays in an encrypted local database. The UI is an Electron + React app; the recognition engine is a Python process bundled with it. When internet is available, it can optionally sync records to a server or export to Excel.

### Problem

- Paper registers and roll calls waste 5–10 minutes per class or shift and are easy to fake (proxy attendance).
- Fingerprint machines need touch (hygiene concerns), wear out, and fail with dirty or worn fingers (common for labourers).
- Cloud face-attendance apps need constant internet, which coaching centres, small factories, rural schools and construction sites often don't have.
- Small institutions can't afford expensive biometric systems or monthly SaaS fees.

### Goals

1. Recognise an enrolled person and mark attendance in under 1 second on a normal laptop CPU.
2. Work 100% offline: enrollment, recognition, reports, backups.
3. Accuracy: ≥ 99% correct identification on enrolled people in good light; false accept rate ≤ 0.1%.
4. Block simple spoofing (photo or phone screen held up) with liveness checks.
5. Handle 2,000+ enrolled people per installation.
6. Produce daily/monthly reports and Excel/PDF exports in one click.
7. Get a clear consent record for every enrolled person and keep face data encrypted.
8. Ship as a one-click installer; portfolio piece showing CV + desktop + full-stack skills.

### Scope

| In scope (v1) | Out of scope (v1) |
| --- | --- |
| Windows 10/11 installer (macOS/Linux builds best-effort) | Mobile app (Phase 3) |
| USB webcam, laptop camera, RTSP IP camera | Door lock / turnstile hardware control (Phase 2) |
| Enrollment with 5–10 face samples | Cloud-first SaaS |
| Live recognition + attendance marking | Payroll calculation |
| Basic liveness (blink/head turn + texture model) | Mask-wearing recognition tuning (Phase 2) |
| People, groups (classes/departments), shifts | Crowd recognition at gates with many faces at once (Phase 2) |
| Reports, Excel/CSV/PDF export | Government ID verification |
| Local encrypted DB, backup/restore |  |
| Optional sync to a server when online | Phase 2 |

### Users

- **Admin (owner, principal, HR):** sets up the app, groups, shifts, users, consent text, backups.
- **Operator (teacher, supervisor):** enrolls people, runs the attendance screen, corrects mistakes.
- **Attendee (student, employee):** looks at the camera; sees their name and "Marked" on screen.
- **Viewer (manager):** sees reports only.

### Success metrics

| Metric | Target |
| --- | --- |
| Time from face in view to "Marked" | ≤ 1 s (CPU, 720p webcam) |
| Identification accuracy (enrolled, good light) | ≥ 99% |
| False accept rate (wrong person marked) | ≤ 0.1% |
| Unknown-person rejection | ≥ 99% |
| Photo/screen spoof rejection | ≥ 95% on test set |
| Enrollment time per person | ≤ 30 s |
| Max people per install | ≥ 2,000 with matching < 20 ms |
| Installer size | ≤ 400 MB |
| Runs on | Intel i3 / 8 GB RAM, no GPU |

## 2. Features

The MVP gives enrollment, live recognition with liveness, attendance rules, reports and exports, all offline. Phase 2 adds sync, multiple cameras, kiosk hardware and mask handling. Phase 3 adds a mobile companion and access control.

### Feature list

| # | Feature | Details | Phase |
| --- | --- | --- | --- |
| 1 | First-run setup | Organisation name, admin password, camera selection, consent text, data folder | MVP |
| 2 | People | Add/edit/deactivate: name, ID (roll no / employee code), group, phone/email (optional), photo | MVP |
| 3 | Groups | Classes, sections, departments; each with a schedule/shift | MVP |
| 4 | Bulk import | CSV/Excel of people; then enroll faces one by one or from a folder of photos | MVP |
| 5 | Enrollment | Guided capture: 5–10 samples (front, slight left/right/up/down), quality checks (blur, light, size, one face only) | MVP |
| 6 | Consent capture | Checkbox + signature/typed name + timestamp + consent text version stored per person | MVP |
| 7 | Live attendance screen | Camera preview, face box, name + photo + "Marked at 09:02" card, sound, last 10 entries list | MVP |
| 8 | Liveness | Passive anti-spoof model + optional active challenge (blink / turn head) | MVP |
| 9 | Attendance rules | Check-in/check-out, late after X min, half day, cooldown so repeated looks don't double-mark | MVP |
| 10 | Unknown faces | "Not recognised" message; optional save of unknown snapshots for admin review (off by default) | MVP |
| 11 | Manual correction | Operator marks present/absent with a reason; audit logged | MVP |
| 12 | Reports | Daily register, monthly summary per person/group, late list, absent list, percentage | MVP |
| 13 | Exports | Excel (.xlsx), CSV, PDF with organisation logo | MVP |
| 14 | Backup / restore | Encrypted backup file to USB/folder; scheduled daily backup | MVP |
| 15 | App users + roles | Admin, operator, viewer with PIN/password; auto-lock after idle | MVP |
| 16 | Kiosk mode | Full-screen attendance only; exit needs admin PIN | MVP |
| 17 | Multi-language UI | English + Hindi (Marathi later) | MVP |
| 18 | Sync (optional) | Push attendance to a FastAPI server when online; queue while offline | Phase 2 |
| 19 | Multiple cameras | Entry + exit cameras, or several classrooms on one PC | Phase 2 |
| 20 | SMS/WhatsApp to parents | Absent/late notification when online | Phase 2 |
| 21 | Mask and glasses robustness | Extra enrollment samples, periocular-focused threshold | Phase 2 |
| 22 | Leave + holidays | Holiday calendar, approved leave doesn't count as absent | Phase 2 |
| 23 | Hardware kiosk | Raspberry Pi 5 / mini PC with camera and screen | Phase 2 |
| 24 | Door relay | Unlock door via USB relay on recognition | Phase 3 |
| 25 | Mobile companion | Manager app to view reports | Phase 3 |
| 26 | Multi-branch dashboard | Web dashboard over synced data | Phase 3 |

### Attendance outcomes shown on screen

- **Marked (green):** recognised, live, within a session → "Priya Sharma — Check-in 09:02".
- **Already marked (blue):** recognised again within cooldown → shows the earlier time, no new record.
- **Late (amber):** marked after grace period.
- **Spoof suspected (red):** liveness failed → "Please look at the camera directly".
- **Not recognised (grey):** no match above threshold → "Face not recognised, contact operator".
- **No session (grey):** outside any shift/class time, if strict mode is on.

## 3. Architecture

FaceAttend is two programs in one installer: an Electron + React app for the screens, and a Python engine that owns the camera, the face models, the rules and the encrypted database. They talk only over `127.0.0.1`, so nothing leaves the PC.

&#91;embedded content: FaceAttend architecture · 6 components, all on one PC\]

Electron starts the engine and holds the database key; the React UI sends requests through Electron and receives live frames and results over a local WebSocket.

### Data flow for one attendance mark

1. Camera frames flow into the engine (about 10 processed per second).
2. Engine detects the face, checks quality and liveness, computes the embedding, and matches it against enrolled templates in memory.
3. When 3 of 5 frames agree, attendance rules decide check-in, check-out, late or already marked.
4. The record is written to the encrypted SQLite database at once.
5. The result goes over the WebSocket to the attendance screen: name, status, time, sound.
6. Reports and exports read the same database; backups write an encrypted file to a folder or USB drive.

### Design decisions

- **Python engine + Electron UI:** Python has the best CV tooling; Electron gives a modern UI and installers you already know.
- **Local HTTP + WebSocket instead of native bindings:** simple to debug, the same API can later serve a kiosk or sync service.
- **Embeddings, not photos:** smaller, faster, and less sensitive than storing face images.
- **In-memory matrix matching:** thousands of people match in milliseconds without a vector DB.
- **Offline first:** sync is an add-on, never a requirement.

## 4. Tech stack, models, hardware and packaging

Use Electron + React + TypeScript for the UI, a bundled Python 3.11 engine with OpenCV and ONNX Runtime for vision, SQLite (encrypted) for storage, and electron-builder + PyInstaller for one installer. For models, start with OpenCV's YuNet (detection) and SFace (recognition), which are small, fast on CPU, and permissively licensed; add a passive anti-spoof model for liveness.

### Software

| Layer | Choice | Notes / alternatives |
| --- | --- | --- |
| Desktop shell | Electron (with `contextIsolation`, no `nodeIntegration`) | Tauri is lighter but Electron matches your stack |
| UI | React 18 + Vite + TypeScript, Tailwind + shadcn/ui |  |
| State / data | TanStack Query (talks to local engine), Zustand |  |
| i18n | `react-i18next` | English, Hindi |
| Engine language | Python 3.11 |  |
| Engine API | FastAPI + Uvicorn bound to `127.0.0.1` on a random port, plus WebSocket for live frames/events | Alternative: stdin/stdout JSON-RPC |
| Camera | OpenCV `VideoCapture` (DirectShow/MSMF on Windows, AVFoundation on macOS, V4L2 on Linux), RTSP via FFmpeg |  |
| Face detection | YuNet (`cv2.FaceDetectorYN`, ONNX, \~0.3 MB) | SCRFD (InsightFace) is more accurate on small faces |
| Landmarks / alignment | YuNet's 5 landmarks + `FaceRecognizerSF.alignCrop` |  |
| Face recognition | SFace (`cv2.FaceRecognizerSF`, 128-d embedding) | ArcFace-class models (higher accuracy); check licences — many InsightFace pretrained weights are non-commercial only |
| Inference runtime | ONNX Runtime (CPU; DirectML on Windows GPUs optional) | OpenCV DNN also works |
| Liveness | Passive anti-spoof CNN (e.g. MiniFASNet-style ONNX) + blink detection from eye landmarks (MediaPipe Face Mesh) | Verify the model licence before commercial use |
| Matching | NumPy cosine similarity over all embeddings (2,000 × 128 is tiny) | FAISS only above \~50k people |
| Database | SQLite + SQLAlchemy; encryption via SQLCipher (`sqlcipher3`) or app-level AES-GCM for face embeddings |  |
| Key storage | Electron `safeStorage` (OS keychain / DPAPI) holds DB key; passed to engine at start |  |
| Reports | openpyxl (Excel), ReportLab (PDF) |  |
| Sync (Phase 2) | httpx → FastAPI server + PostgreSQL |  |
| Packaging | PyInstaller (engine as one-folder build) + electron-builder (NSIS for Windows, DMG, AppImage) | Nuitka for faster engine startup |
| Auto-update | electron-updater (when online) |  |
| Testing | pytest, Vitest, Playwright for Electron |  |

### Why these models

- YuNet + SFace ship with OpenCV's model zoo, run at real-time speed on CPUs, and are small enough for a light installer.
- SFace accuracy is good for cooperative 1:N attendance (people look at the camera at close range). For larger databases or harder conditions, upgrade to an ArcFace-class model with a licence that allows your use.
- Keep the model layer swappable: `Detector`, `Embedder`, `LivenessChecker` interfaces, with model name/version stored with each embedding.

### Hardware

| Item | Minimum | Recommended |
| --- | --- | --- |
| PC | Intel i3 (8th gen) / Ryzen 3, 8 GB RAM, Windows 10 | i5 / Ryzen 5, 16 GB RAM, SSD |
| Camera | 720p USB webcam | 1080p webcam with good low-light (or IP camera with RTSP) |
| Lighting | Even front lighting | Small LED panel facing the person; avoid backlight from windows/doors |
| Placement | Face height, 0.5–1.5 m distance | Fixed mount, one person at a time, marked spot on the floor |
| Kiosk (Phase 2) | — | Mini PC or Raspberry Pi 5 + 10" touchscreen + camera |

### Packaging approach

- Engine built with PyInstaller into `resources/engine/` inside the Electron app; models in `resources/models/`.
- On launch, Electron's main process starts the engine with a random port and a one-time auth token, waits for `/health`, then loads the UI.
- Installer: NSIS (Windows) with per-user install, Start menu shortcut, optional "start on boot" in kiosk mode.
- Code-sign the Windows installer to avoid SmartScreen warnings (needs a code-signing certificate).

## 5. Face recognition pipeline

For each frame: detect faces with YuNet, keep the largest good-quality face, align it with 5 landmarks, check liveness, compute a 128-d SFace embedding, and compare it with every enrolled embedding by cosine similarity. A person is marked only when the same identity wins on 3 of the last 5 frames above the threshold and liveness passes.

### Per-frame steps

1. **Capture:** reader thread grabs frames at 15–30 FPS; process every 2nd frame (about 10 FPS is enough).
2. **Resize:** to 640 px width for detection; keep the full frame for alignment.
3. **Detect:** `FaceDetectorYN` with score threshold 0.8, NMS 0.3. Ignore faces smaller than 80 px wide (too far).
4. **Select:** take the largest face near the centre (one person at a time). If 2+ large faces, show "One person at a time".
5. **Quality gate:** blur (variance of Laplacian > 60), brightness (mean 60–200), pose (eye-nose landmark geometry within ±25° yaw). Fail → hint on screen ("Move closer", "Too dark", "Look straight").
6. **Align:** `recognizer.alignCrop(frame, face)` → 112×112 face.
7. **Liveness:** passive anti-spoof score on the face crop (plus optional blink/turn challenge). Below threshold → "Spoof suspected" and no match attempt.
8. **Embed:** `recognizer.feature(aligned)` → 128-d vector, L2-normalised.
9. **Match:** `scores = E @ q` over the enrolled matrix `E` (N×128); per person take the max over their samples; best person + score + gap to second best.
10. **Decide:** score ≥ threshold and gap ≥ 0.05 → candidate; voting over the last 5 frames (≥ 3 agree) → confirmed.
11. **Emit:** event to UI with person, score, liveness score, snapshot thumbnail; attendance rules decide what to record (section 6).

```python
import cv2, numpy as np

det = cv2.FaceDetectorYN.create("models/face_detection_yunet.onnx", "", (640, 480), 0.8, 0.3, 5000)
rec = cv2.FaceRecognizerSF.create("models/face_recognition_sface.onnx", "")

def embed(frame, face):
    aligned = rec.alignCrop(frame, face)
    f = rec.feature(aligned).flatten().astype(np.float32)
    return f / np.linalg.norm(f)

def match(q, E, person_ids, threshold):
    sims = E @ q                                   # cosine similarity (E rows L2-normalised)
    best = {}
    for pid, s in zip(person_ids, sims):
        best[pid] = max(best.get(pid, -1.0), float(s))
    ranked = sorted(best.items(), key=lambda x: x[1], reverse=True)
    (pid1, s1), s2 = ranked[0], (ranked[1][1] if len(ranked) > 1 else -1.0)
    return (pid1, s1) if s1 >= threshold and s1 - s2 >= 0.05 else (None, s1)
```

Call `det.setInputSize((w, h))` whenever the frame size changes. Model file names follow OpenCV's model zoo; use the exact files you download.

### Thresholds and calibration

- OpenCV documents a cosine-similarity threshold of about 0.363 for SFace on its benchmark. Treat it as a starting point only.
- Calibrate on your own data: collect genuine pairs (same person, different days) and impostor pairs (different people) from 50+ volunteers, plot score distributions, and choose the threshold for your target false accept rate (e.g. 0.1%).
- Store the threshold in settings with a "strict / balanced / lenient" preset; log every match score so you can re-tune.
- Re-check calibration when you change the model.

### Liveness (anti-spoofing)

| Layer | Method | Catches |
| --- | --- | --- |
| Passive | Anti-spoof CNN on the face crop (texture, moiré, reflections) | Printed photos, phone/tablet screens |
| Active (optional, per setting) | Ask for a blink or head turn; check eye aspect ratio or yaw change from landmarks within 3 s | Static photos, many replay videos |
| Temporal | Natural micro-movement across frames; reject perfectly still faces | Photos on a stand |
| Hardware (Phase 2) | IR or depth camera (e.g. Windows Hello-style IR) | Most 2D attacks |

No liveness method is perfect: a determined attacker with a good video or mask can beat software-only checks. Document this limit for clients and recommend an operator nearby for high-stakes use.

### Enrollment quality

- Capture 5–10 samples: straight, slight left, slight right, slight up, slight down; with and without glasses if worn.
- Each sample must pass the quality gate and liveness.
- Reject a sample whose embedding is too far from the person's mean (cosine < 0.5): likely a bad capture.
- Reject enrollment if the new person's embeddings match an existing person above the threshold (duplicate enrollment or twins: flag for admin).
- Store embeddings, not just photos; keep one small encrypted thumbnail per person for the UI (optional setting).

## 6. Enrollment and attendance logic

Attendance is recorded against a **session** (a class period or a work shift) for the person's group. The first confirmed recognition in a session is the check-in; in shift mode, the last recognition after a minimum gap is the check-out. A cooldown stops repeat marks, and every manual change is audit-logged.

### Enrollment flow

1. Operator opens **People → Add** (or picks someone from a CSV import).
2. Fills name, ID, group; reads the consent text to the person; the person agrees (checkbox + typed name or signature pad).
3. Clicks **Start capture**; on-screen guide shows a face oval and arrows ("Look slightly left").
4. Engine captures samples automatically when quality + liveness pass; progress ring fills (5/8 samples).
5. Engine checks for duplicates against existing people.
6. Saves embeddings + consent record; shows a quick test ("Look at the camera" → recognised with score).

Re-enrollment: add samples later (new glasses, beard, haircut, child growing). Auto-update (optional): when a person is recognised with a very high score (≥ threshold + 0.15) and liveness passes, replace the oldest of their samples at most once a month, so templates age with the person.

### Modes

| Mode | For | Records |
| --- | --- | --- |
| Class mode | Schools, coaching | One mark per session per person (present / late); absent filled at session end |
| Shift mode | Offices, factories | Check-in and check-out per shift; work hours calculated |
| Event mode | Workshops, exams | Single mark per event; optional ID list restriction |

### Rules (configurable per group)

| Rule | Default |
| --- | --- |
| Session window | Class: start − 15 min to start + 30 min. Shift: start − 60 min to end + 4 h |
| Late after | Start + 10 min (grace) |
| Half day | Check-in after start + 2 h, or worked < 50% of shift |
| Cooldown | 2 min: repeated recognitions show "Already marked" |
| Minimum gap for check-out | 30 min after check-in |
| Auto check-out | If no check-out by end + 4 h → mark "missing check-out" (no fake time) |
| Absent | At session close, everyone in the group without a mark gets Absent (unless on leave/holiday in Phase 2) |
| Night shifts | Session dates belong to the shift start date (handles crossing midnight) |
| Outside session | Strict mode: reject; relaxed mode: record as "Unscheduled" for admin review |

### Edge cases

- **Identical twins / look-alikes:** gap-to-second-best rule; if two people stay ambiguous, require ID entry for them (flag on person).
- **Person not in this session's group:** record but flag ("Visitor from Class 10B") or reject, per setting.
- **Camera disconnected:** banner on screen, auto-reconnect every 3 s, event logged.
- **System clock changed:** record both local time and a monotonic counter; warn admin if the clock jumps more than 5 min (tampering check).
- **Power cut mid-session:** records are written immediately (SQLite WAL), so nothing is lost; session close runs on next start.
- **Masks / helmets:** recognition degrades; show "Please remove mask" when the lower face isn't visible (Phase 2: mask-aware mode).
- **Children:** faces change faster; schedule re-enrollment every 6–12 months and keep auto-update on.
- **Manual correction:** operator can mark Present/Absent/Late/Leave with a mandatory reason; original value and who changed it are kept.

## 7. Electron app and Python engine

Electron's main process starts the bundled Python engine as a child process, bound to `127.0.0.1` on a random free port with a one-time token. The React UI (renderer) never talks to the engine directly: it calls a small `window.api` exposed by the preload script, and the main process forwards requests. Live video and events stream over a local WebSocket.

### Processes

| Process | Role |
| --- | --- |
| Electron main | Window, tray, kiosk mode, auto-start, spawns/monitors engine, stores DB key with `safeStorage`, file dialogs (export, backup) |
| Preload | Exposes a typed, minimal `window.api` via `contextBridge` |
| Renderer (React) | All screens; no Node access; strict Content Security Policy |
| Python engine | Camera, detection, recognition, liveness, rules, DB, reports, sync |

### Startup sequence

1. Main process picks a free port and generates a random 32-byte token.
2. Unlocks the DB key from `safeStorage` (first run: generates and stores it).
3. Spawns `engine.exe --port P --token T --data-dir D` with the key passed via an environment variable or stdin, never on the command line (visible to other processes).
4. Polls `GET /health` until ready (timeout 20 s; show splash screen).
5. Loads the UI; renderer requests go through `ipcRenderer.invoke` → main → HTTP with `Authorization: Bearer T`.
6. On engine crash: restart up to 3 times with backoff, then show an error screen with log location.
7. On app quit: `POST /shutdown`, wait 3 s, then kill the process.

### Engine local API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Ready, versions, model info |
| GET | `/cameras` | List available cameras |
| POST | `/camera/start` · `/camera/stop` | Select camera index/URL, resolution |
| WS | `/ws/live` | JPEG frames (\~10 FPS, 640 px) + face boxes + events |
| GET / POST / PATCH / DELETE | `/people` | People CRUD, search, filter by group |
| POST | `/people/import` | CSV/XLSX import |
| POST | `/people/{id}/enroll/start` · `/stop` | Guided capture session; progress over WS |
| DELETE | `/people/{id}/face` | Delete face data only (consent withdrawn) |
| GET / POST / PATCH | `/groups`, `/sessions` | Groups, schedules, open/close sessions |
| POST | `/attendance/mode` | Start attendance for group/session/mode |
| GET | `/attendance?date=&group=` | Records |
| PATCH | `/attendance/{id}` | Manual correction with reason |
| GET | `/reports/daily` · `/monthly` · `/late` · `/absent` | Report data |
| POST | `/export` | Excel/CSV/PDF to a path chosen in main process |
| POST | `/backup` · `/restore` | Encrypted backup file |
| GET / PUT | `/settings` | Thresholds, rules, language, liveness options |
| GET | `/audit` | Audit log |
| POST | `/sync/run` | Phase 2: push pending records |

### Live WebSocket messages

```json
{ "type": "frame", "jpeg": "<base64>", "faces": [{"box": [212,140,180,180], "state": "matching"}] }
{ "type": "hint", "text": "Move closer" }
{ "type": "result", "status": "marked", "person": {"id": 42, "name": "Priya Sharma", "code": "10B-17"},
  "action": "check_in", "time": "2026-11-29T09:02:11+05:30", "late": false, "score": 0.61, "liveness": 0.97 }
{ "type": "result", "status": "spoof_suspected" }
{ "type": "camera", "status": "disconnected" }
```

Example values are illustrative. Sending binary WebSocket frames instead of base64 saves about 30% bandwidth; both are fine locally.

### Preload API (sketch)

```ts
// preload.ts
import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("api", {
  request: (method: string, path: string, body?: unknown) =>
    ipcRenderer.invoke("engine:request", { method, path, body }),
  liveUrl: () => ipcRenderer.invoke("engine:liveUrl"),     // ws://127.0.0.1:P/ws/live?token=...
  chooseSavePath: (name: string) => ipcRenderer.invoke("dialog:save", name),
});
```

The main process validates `path` against an allowlist of engine routes before forwarding.

## 8. Local database, encryption, backup and sync

All data lives in one SQLite file in the app's data folder, encrypted with SQLCipher (or, if that's hard to package, normal SQLite with face embeddings and thumbnails encrypted by AES-GCM). The key is protected by the operating system through Electron `safeStorage`. Backups are encrypted files; sync (Phase 2) pushes only attendance records by default, never face data.

### Tables

| Table | Key columns |
| --- | --- |
| `org` | id, name, logo, timezone, consent\_text\_version, created\_at |
| `app_users` | id, name, role (`admin`/`operator`/`viewer`), pin\_hash (argon2), active, last\_login |
| `groups` | id, name, type (`class`/`department`), mode (`class`/`shift`/`event`), rules (JSON) |
| `schedules` | id, group\_id, weekday, start\_time, end\_time, label ("Period 1", "Morning shift") |
| `people` | id, code (unique), name, group\_id, phone, email, active, enrolled\_at, thumbnail\_enc (BLOB, optional), notes |
| `consents` | id, person\_id, text\_version, given\_by (self/guardian), signer\_name, signature\_png\_enc, given\_at, withdrawn\_at, operator\_id |
| `face_templates` | id, person\_id, embedding\_enc (BLOB: 128 × float32 = 512 bytes before encryption), model\_name, model\_version, quality, pose\_label, created\_at |
| `sessions` | id, group\_id, schedule\_id, date, opens\_at, closes\_at, status (`open`/`closed`) |
| `attendance` | id, person\_id, session\_id, check\_in\_at, check\_out\_at, status (`present`/`late`/`half_day`/`absent`/`leave`/`unscheduled`), method (`face`/`manual`), score, liveness, camera\_id, synced\_at |
| `recognition_log` | id, ts, person\_id (nullable), outcome (`marked`/`already`/`unknown`/`spoof`), score, liveness, camera\_id |
| `corrections` | id, attendance\_id, old\_value, new\_value, reason, by\_user, at |
| `audit_log` | id, user\_id, action, entity, entity\_id, details, at |
| `settings` | key, value (JSON) |
| `cameras` | id, name, source (index or RTSP URL, encrypted), resolution, enabled |
| `sync_queue` (Phase 2) | id, entity, entity\_id, op, payload, attempts, last\_error |

Indexes: `attendance(session_id, person_id)` unique, `attendance(person_id, check_in_at)`, `recognition_log(ts)`.

### In-memory matching index

On engine start (and after any enrollment change), decrypt all active `face_templates` into one NumPy matrix `E` (N×128) plus a `person_ids` array. 2,000 people × 8 samples = 16,000 rows ≈ 8 MB; one matrix product takes a few milliseconds on a CPU.

### Encryption

- DB key: 32 random bytes generated at first run, stored with Electron `safeStorage` (DPAPI on Windows, Keychain on macOS, libsecret on Linux).
- SQLCipher encrypts the whole file; if you use plain SQLite instead, encrypt `embedding_enc`, `thumbnail_enc`, `signature_png_enc` and camera URLs with AES-256-GCM (`cryptography` package) using a key derived from the DB key.
- Copying the database file to another PC doesn't expose faces without the key.
- Admin can set a recovery passphrase that wraps the key, needed to restore backups on a new PC.

### Backup and restore

- **Manual:** Settings → Backup → choose folder/USB → writes `faceattend-YYYYMMDD-HHMM.fab` (zip of DB + settings, encrypted with the recovery passphrase via AES-GCM + scrypt).
- **Scheduled:** daily at a set time to a chosen folder; keep last 14.
- **Restore:** select file → enter passphrase → validate schema version → replace data (current data backed up first).
- **Schema migrations:** Alembic or simple versioned SQL scripts run on engine start.

### Sync (Phase 2, optional)

- Server: FastAPI + PostgreSQL with org/device registration and API key per device.
- Device pushes attendance records, people metadata (no faces) and corrections from `sync_queue` when online, with retries and idempotent IDs (UUIDv7).
- Face templates never leave the device unless the admin explicitly enables multi-device enrollment sharing, and then only encrypted.
- Web dashboard reads the server for multi-branch reports (Phase 3).

## 9. Screens and UI details

The app has 10 screens. The attendance screen must be readable from 1.5 m away and usable by people who never touch the computer; the admin screens must be simple enough for a school clerk.

### Screens

| Screen | What's on it |
| --- | --- |
| Splash / engine start | Logo, "Starting recognition engine…", error with "Open logs" if it fails |
| First-run wizard | Language → organisation name + logo → admin PIN → recovery passphrase → camera test → consent text (editable template) → first group → done |
| Login / lock | User picker + PIN pad; auto-lock after 5 min idle |
| Home (dashboard) | Today: present / late / absent counts per group, open sessions, "Start attendance" big button, last backup time, camera status |
| Attendance (live) | Large camera preview with face oval, result card (photo thumbnail, name, ID, status colour, time), hint line, last 10 entries list, session info (group, period, open until), counts; kiosk toggle |
| People | Search, filter by group/enrolled/not enrolled, table with enrollment status and sample count; Add, Import CSV, Export |
| Person detail / enroll | Info form, consent status, guided capture view with progress ring and pose arrows, samples grid, "Test recognition", delete face data |
| Groups & schedules | Groups list, mode, rules form (grace, cooldown, half-day), weekly timetable editor |
| Reports | Tabs: Daily register (grid of people × sessions with P/L/A), Monthly summary (%), Late, Absent, Corrections; filters; Export Excel/PDF |
| Settings | Cameras, recognition strictness, liveness (passive / + blink / + head turn), unknown snapshot saving, language, users, backup schedule, sync (Phase 2), about + licences |

### Attendance screen details

- Result card stays 3 s, then fades; sound per outcome (soft chime for marked, double beep for not recognised); volume setting.
- Colour + icon + text for every status (colour-blind safe).
- Big fonts: name 40 px, status 28 px; high contrast; works in a dark room.
- Mirror preview horizontally (people expect a mirror), but recognise on the unmirrored frame.
- Hints from the quality gate in plain words: "Come closer", "Too dark", "Look straight", "One person at a time", "Please blink".
- Privacy: the result card shows name and ID only, not attendance history.
- Kiosk mode: full screen, no window controls, exit with admin PIN (Ctrl+Shift+Q then PIN).

### UI building blocks

- `CameraView` (canvas drawing frames + boxes from the WebSocket), `ResultCard`, `HintBar`, `RecentList`, `PoseGuide` (oval + arrows), `ProgressRing`, `PinPad`, `DataTable`, `TimetableEditor`, `ReportGrid`, `ExportButton`.
- Hindi and English strings in `locales/`; dates in DD-MM-YYYY by default (configurable).
- Keyboard shortcuts for operators: F2 start/stop attendance, F3 manual mark, Ctrl+F search people.

## 10. Repo structure, build and installers

One repo with `app/` (Electron + React), `engine/` (Python) and `models/`. The build runs PyInstaller for the engine, copies it and the models into Electron's `resources`, then electron-builder makes the installer. GitHub Actions builds Windows, macOS and Linux installers on tags.

### Folder layout

```text
faceattend/
├── app/
│   ├── electron/
│   │   ├── main.ts               # window, kiosk, tray, engine spawn/monitor, safeStorage, IPC
│   │   ├── preload.ts            # window.api
│   │   └── engine.ts             # port, token, health wait, restart
│   ├── src/
│   │   ├── pages/                # Wizard, Login, Home, Attendance, People, Person, Groups, Reports, Settings
│   │   ├── components/           # CameraView, ResultCard, PoseGuide, PinPad, ReportGrid...
│   │   ├── hooks/                # useLive, useEngine
│   │   └── locales/en.json, hi.json
│   ├── electron-builder.yml
│   └── package.json
├── engine/
│   ├── faceattend_engine/
│   │   ├── main.py               # args, FastAPI app, uvicorn on 127.0.0.1
│   │   ├── api/                  # people, enroll, attendance, reports, settings, backup, live_ws
│   │   ├── vision/               # camera.py, detector.py, embedder.py, liveness.py, quality.py, matcher.py
│   │   ├── attendance/           # rules.py, sessions.py
│   │   ├── db/                   # models.py, crypto.py, migrations/
│   │   ├── reports/              # excel.py, pdf.py
│   │   └── sync/                 # Phase 2
│   ├── tests/                    # unit + fixtures (face crops of consenting volunteers / public datasets)
│   ├── tools/calibrate.py        # threshold calibration from genuine/impostor pairs
│   ├── faceattend_engine.spec    # PyInstaller spec
│   └── pyproject.toml
├── models/                       # yunet.onnx, sface.onnx, antispoof.onnx + LICENSES.md
├── scripts/build.ps1, build.sh   # engine → copy → electron-builder
├── .github/workflows/release.yml
├── docs/                         # architecture.png, screenshots, user-guide.md, privacy.md
└── README.md
```

### Build steps

1. `cd engine && pyinstaller faceattend_engine.spec` → `dist/faceattend_engine/` (one-folder build starts faster than one-file).
2. Copy engine folder and `models/` into `app/resources/`.
3. `cd app && npm run build && npx electron-builder --win nsis` (or `--mac dmg`, `--linux AppImage`).
4. `extraResources` in `electron-builder.yml` includes `resources/engine` and `resources/models`.
5. Sign the Windows installer (code-signing certificate) and notarise the macOS build (Apple developer account) for public distribution.
6. Smoke test the installer on a clean Windows VM with no Python installed.

### Engine packaging tips

- Use `opencv-python-headless` and `onnxruntime` (CPU) to keep size down; exclude unused packages in the spec (tkinter, matplotlib).
- Expect roughly 150–300 MB for the engine; measure and trim.
- Antivirus false positives are common with PyInstaller: sign the binaries, avoid UPX compression, and submit to Microsoft if flagged.
- Log to `%APPDATA%/FaceAttend/logs` with rotation; include a "Copy diagnostics" button that never includes face data.

### Settings and config

| Setting | Default |
| --- | --- |
| Data folder | `%APPDATA%/FaceAttend` (Windows), `~/Library/Application Support/FaceAttend` (macOS) |
| Process every Nth frame | 2 |
| Detection score threshold | 0.8 |
| Min face width | 80 px |
| Match threshold | Calibrated; preset "balanced" |
| Second-best gap | 0.05 |
| Voting | 3 of last 5 frames |
| Liveness | Passive on; blink challenge off |
| Cooldown | 120 s |
| Save unknown snapshots | Off |
| Backup schedule | Daily 18:00, keep 14 |

## 11. Privacy, consent, security, testing and performance

Face data is sensitive biometric personal data, so FaceAttend collects it only with recorded consent, stores embeddings rather than raw video, encrypts everything at rest, keeps it on the device, and lets people withdraw consent and have their face data deleted. Accuracy and fairness are tested on a diverse volunteer set before any real deployment.

### Privacy and consent

- **Consent first:** no enrollment without a consent record (text version, who agreed, when, operator). For people under 18, consent comes from a parent/guardian; record that.
- **Alternative always available:** anyone who doesn't consent can be marked manually; the app must never force face enrollment.
- **Data minimisation:** store embeddings + optional small thumbnail; no continuous video recording; unknown snapshots off by default and auto-deleted after 7 days if enabled.
- **Purpose limit:** attendance only; no emotion analysis, no tracking outside the attendance screen.
- **Withdrawal and deletion:** "Delete face data" removes templates and thumbnail immediately; deleting a person removes everything except attendance records needed by the institution (configurable).
- **Retention:** recognition logs kept 90 days by default; attendance as per institution policy.
- **Transparency:** printable notice for the attendance point (what is collected, why, who to contact).
- **Law:** in India, follow the Digital Personal Data Protection Act, 2023 and its rules (consent, notice, children's data, security safeguards). Have each client's admin confirm their own obligations; you are building the tool, they run it.

### Security

- Encrypted DB (SQLCipher or field-level AES-GCM); key in OS keychain via `safeStorage`.
- Engine bound to `127.0.0.1` only, random port, per-launch bearer token; rejects all other origins.
- Electron hardening: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, no remote content loaded, `webSecurity` on, route allowlist in main process.
- App users with PINs (argon2 hashed), roles, auto-lock, lockout after 5 wrong PINs.
- Audit log for enrollments, deletions, manual corrections, setting changes, exports and backups.
- Exports and backups require admin or operator role; backups encrypted with the recovery passphrase.
- Signed installers and auto-updates (verify signatures) to prevent tampered builds.

### Testing

| Area | Tests | Tool |
| --- | --- | --- |
| Matching | Correct ID, unknown rejection, second-best gap, voting window | pytest with fixed embeddings |
| Accuracy | 1:N identification on a volunteer set (50+ people, 2 sessions on different days); FAR/FRR at chosen threshold | `tools/calibrate.py` + report |
| Fairness | Accuracy split by skin tone, gender, age band, glasses, beard; flag gaps > 2 points | Same harness, labelled subsets (with consent) |
| Liveness | Printed photos, phone/tablet screens, replay videos vs real faces in different light | Manual test protocol + recorded set |
| Quality gate | Blur, dark, side-pose, two-face images | pytest |
| Rules | Late, half day, cooldown, check-out gap, night shift across midnight, session close absentees | pytest with fake clock |
| DB + crypto | Encryption round trip, wrong key fails, backup/restore, migrations | pytest |
| Electron | Engine start/restart, IPC allowlist, kiosk exit, i18n | Playwright for Electron |
| Installer | Clean Windows 10/11 VMs, no Python, low-spec laptop | Manual checklist |
| Soak | 8-hour run with camera disconnects; memory stable | Script + Task Manager logs |

### Performance targets (CPU, 720p webcam)

| Step | Target |
| --- | --- |
| Detection (YuNet, 640 px) | ≤ 15 ms |
| Align + embed (SFace) | ≤ 20 ms |
| Passive liveness | ≤ 20 ms |
| Match vs 16,000 templates | ≤ 5 ms |
| Face in view → "Marked" (with 3-of-5 voting) | ≤ 1 s |
| Engine cold start | ≤ 8 s |
| RAM use | ≤ 600 MB total app |

These are targets for planning; benchmark on a real low-end laptop and publish the numbers.

## 12. Roadmap, risks and launch plan

A working MVP takes about 5 weeks part-time, with the installer, demo video and GitHub launch in week 6. Prove the recognition engine first in plain Python, because accuracy and speed decide whether the rest is worth building.

### Build plan (one step after another)

1. **Week 1: Vision engine in a script.** Webcam capture, YuNet detection, alignment, SFace embeddings, enroll 10 volunteers (with consent), live matching with voting, quality gate. *Gate: correct recognition of all 10 in normal light in under 1 s.*
2. **Week 2: Liveness + calibration.** Passive anti-spoof model, optional blink check, calibration tool with genuine/impostor pairs, choose thresholds. *Gate: printed photo and phone screen rejected in ≥ 95% of tries.*
3. **Week 3: Engine service + DB.** FastAPI local API, WebSocket live stream, SQLite schema, encryption, people/groups/sessions, attendance rules, reports, Excel/PDF export. *Gate: full flow works via API and a test client.*
4. **Week 4: Electron app.** Main/preload/engine spawn, first-run wizard, login, attendance screen, people + enrollment UI, reports UI, settings, Hindi strings. *Gate: enroll and mark attendance entirely from the app.*
5. **Week 5: Hardening.** Backup/restore, kiosk mode, audit log, camera reconnect, crash restart, tests, fairness check on a wider volunteer set. *Gate: 8-hour soak test passes.*
6. **Week 6: Ship.** PyInstaller + electron-builder installer, clean-VM test, README, user guide, privacy notice template, 2-minute demo video, GitHub release. *Gate: installs and runs on a low-end Windows laptop with no Python.*
7. **Phase 2 (weeks 7–12):** server sync, multiple cameras, SMS/WhatsApp absent alerts, leave/holidays, mask mode, Raspberry Pi/mini-PC kiosk.
8. **Phase 3 (later):** door relay, manager mobile app, multi-branch web dashboard.

### Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Poor lighting / backlight at the entrance | Missed or slow recognition | Placement guide, LED fill light, quality hints, exposure settings |
| Wrong person marked (false accept) | Trust lost, proxy attendance | Calibrated strict threshold, second-best gap, voting, liveness, audit + correction |
| Spoofing with photos/videos | Fake attendance | Passive + active liveness; operator present; IR camera in Phase 2 |
| Accuracy differs across groups | Unfair treatment | Fairness testing, more enrollment samples, report gaps honestly |
| Privacy complaints / legal issues | Project stopped | Consent records, manual alternative, local-only storage, deletion, clear notice |
| Model licence restrictions | Can't sell commercially | Use permissively licensed models (YuNet, SFace); keep `LICENSES.md`; check anti-spoof model licence |
| Antivirus flags the PyInstaller engine | Install fails | Code signing, no UPX, vendor submissions |
| Slow on old PCs | Bad experience | Frame skipping, 640 px detection, ONNX Runtime, minimum spec in docs |
| Face changes over time (children, beards) | Rising failures | Template auto-update, re-enrollment reminders |

### Demo and portfolio plan

- **Demo video (2 min):** first-run wizard → enroll a person in 20 s → attendance screen marks them in under a second → a printed photo is rejected → unknown person rejected → monthly report exported to Excel. Turn off Wi-Fi on screen to prove it works offline.
- **README:** problem, GIF, architecture diagram, model choices + licences, accuracy/fairness/speed tables from your tests, privacy design, download link.
- **Release:** signed Windows installer on GitHub Releases.
- **Portfolio:** move FaceAttend from "next up" to "live".
- **Offer to clients:** coaching centres, schools, small factories in your area: "Offline face attendance on your existing PC, installed in a day."
- **Pairs well with:** ModelOps Board (monitor recognition latency on synced devices) and VisionGuard (same OpenCV/ONNX skills).

### Master checklist

- [ ] Camera capture + YuNet detection + alignment
- [ ] SFace embeddings + matcher + voting
- [ ] Quality gate with hints
- [ ] Passive liveness + optional blink
- [ ] Calibration tool + chosen thresholds
- [ ] Local FastAPI engine + WebSocket
- [ ] Encrypted SQLite schema + migrations
- [ ] People, groups, schedules, sessions
- [ ] Attendance rules (late, half day, cooldown, check-out, night shift)
- [ ] Consent capture + delete face data
- [ ] Reports + Excel/PDF export
- [ ] Electron main/preload/engine spawn + hardening
- [ ] First-run wizard, login, kiosk mode
- [ ] Attendance screen + enrollment UI
- [ ] Backup/restore + scheduled backups
- [ ] Audit log + manual corrections
- [ ] English + Hindi
- [ ] Accuracy, fairness, liveness, soak tests
- [ ] Signed installer tested on clean low-end PC
- [ ] README, privacy notice template, demo video, GitHub release

### Open questions

- First target users: schools/coaching (class mode) or factories/offices (shift mode)? This sets the default screens and reports.
- Is SFace accuracy enough for your target, or do you want to license a stronger model?
- Should Phase 2 sync be built, or keep the product strictly offline as its main selling point?
