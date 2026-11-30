# 03. How It Works (Deep Explanation)

All values are the real defaults in the code (`backend/app/settings_store.py`, `vision/engine.py`, `services/attendance.py`).

---

## 1. The face pipeline

File: `backend/app/vision/engine.py`, used by `routers/live.py` and `routers/people.py`.

```
JPEG frame -> decode (max 960px wide) -> YuNet detect -> pick biggest face
   -> quality gate -> align + SFace embedding (128 numbers, unit length)
   -> liveness score -> cosine match vs all templates -> threshold + gap
   -> voting 3 of 5 -> attendance rules
```

### 1.1 Detection (YuNet)
- A small ONNX neural network loaded with `cv2.FaceDetectorYN`.
- For each face it returns a box, a confidence score (`det_score` default 0.8) and **5 landmarks** (two eyes, nose, two mouth corners).
- If two faces are both big (second face wider than 70% of the first) the hint is **"One person at a time"** and nothing is marked.

### 1.2 Quality gate
Run on the biggest face. First failing check gives the hint shown on screen.

| Check | How | Default | Hint |
|---|---|---|---|
| Size | box width | at least 80 px (`min_face_px`) | Come closer |
| Too dark | mean gray level of face crop | below 50 | Too dark |
| Too bright | mean gray level | above 215 | Too bright |
| Blur | **variance of the Laplacian** of the face crop | below 40 (`blur_min`) | Hold still |
| Head turn | yaw = (nose x minus eye-mid x) / eye distance | absolute value above 0.45 | Look straight |

Why Laplacian variance: the Laplacian is a second derivative that highlights edges. A sharp image has strong edges, so a high variance. A blurry image has a low variance.

### 1.3 Alignment and embedding (SFace)
- `alignCrop` uses the 5 landmarks to rotate and scale the face to a standard 112x112 pose. This makes the embedding stable.
- SFace turns the aligned face into a vector of **128 numbers** (an embedding). The vector is then **normalised to length 1** so that a dot product equals cosine similarity.
- Two photos of the same person give vectors that point in nearly the same direction.

### 1.4 Cosine similarity and the threshold
- Similarity = dot product of two unit vectors, from -1 to 1. Higher means more alike.
- `FaceIndex.match` multiplies the query vector with the matrix of **all stored templates** in one go (`E @ q`), keeps the best score per person, and returns best person, best score and second-best score.
- Accept only if `best >= match_threshold` **and** `best - second_best >= second_best_gap` (0.05). The gap rule stops a "maybe A, maybe B" situation.

| Preset | match_threshold |
|---|---|
| strict | 0.45 |
| **balanced (default)** | **0.40** |
| lenient | 0.363 (OpenCV's benchmark value for SFace) |

Higher threshold = fewer false accepts, more false rejects.

### 1.5 Voting (3 of 5)
In `live.py` each processed frame adds one vote to a window of 5 (`vote_window`): a person id, `__unknown__` or `__spoof__`. A decision needs the same value **3 times** (`vote_needed`). At about 5 frames per second this is around 0.6 to 1 second. Votes are cleared when no face is seen. Extra protection:
- The same person is not emitted again within 5 seconds in the WebSocket loop.
- "Unknown" and "spoof" results are throttled to once per 4 seconds.
- "Unknown" needs a full window of 5 votes.

### 1.6 Performance design
- Only the latest frame is kept; older frames are dropped.
- CPU-heavy OpenCV work runs in a thread pool so the async loop stays free.
- Templates are decrypted once at startup into a NumPy matrix (`reload_index`) and reloaded after enrollment or deletion.

---

## 2. Liveness (anti-spoofing) and its limits

Goal: reject a photo or phone video held in front of the camera.

**Passive heuristic (default)**, computed on the aligned face crop:
1. **Detail:** Laplacian variance. Printed photos have less fine detail.
2. **Moire:** FFT of the image; a strong peak in high frequencies suggests a screen pixel grid, which lowers the score.
3. **Saturation:** very flat, grey colour lowers the score.
4. Score is roughly `0.75*detail + 0.25*saturation - moire penalty`, clipped to 0..1.

**Temporal micro-motion** (`MotionTracker`): keeps the last 6 landmark sets. A real face moves a tiny bit all the time; a perfectly still face (photo on a stand) scores low.

Final live score = `0.65*texture + 0.35*motion` (when the ONNX model is loaded, the model score is used alone). If it is below `liveness_threshold` (default **0.35**) the frame is a spoof vote and the UI shows "Spoof suspected". During enrollment the bar is 80% of that threshold.

**Optional ONNX model:** if `backend/models/antispoof.onnx` exists (MiniFASNet style, 80x80 input, crop expanded 2.7x), it is used automatically instead of the heuristic. The dashboard shows `liveness: heuristic` or `onnx`.

**Limits (say these out loud):**
- A high-quality photo, a moving photo, or a good video on a screen can pass.
- Poor lighting can make a real face fail.
- No active challenge such as blink or head turn.
- For serious use: add the ONNX model, an IR camera, or a human operator nearby.

---

## 3. Enrollment rules

File: `routers/people.py`. Target **8 samples**, maximum **12** per person.

```
Consent recorded? -> no: blocked (HTTP 400)
For each frame (every ~700 ms from the UI):
  quality gate -> liveness (80% of threshold) -> outlier check -> same-pose check -> save
Finish: duplicate-person check
```

| Rule | Detail |
|---|---|
| Consent first | Without consent (or if withdrawn) enrollment returns an error |
| Quality gate | Same checks as live (size, light, blur, pose) |
| Liveness | Must be at least 0.8 x liveness threshold |
| Outlier rejection | New sample's similarity to the mean of existing samples must be at least 0.5 (once 2 or more samples exist), else "Bad capture" |
| Same-pose rejection | If it is more than 0.96 similar to an existing sample, it is too similar; the UI asks for a different pose (left, right, up, down) |
| Max samples | At 12, the oldest sample is deleted to make room |
| Duplicate detection | At finish, each new template is matched against **other** people; if score is at least threshold + 0.05, the person is flagged `duplicate_flag` and the UI shows who |
| Thumbnail | A 96 px aligned face thumbnail is stored **encrypted** |
| Stored data | Only the encrypted embedding (AES-GCM) with model name and version. **No raw photos are stored.** |

---

## 4. Attendance rules

File: `services/attendance.py`.

### 4.1 Groups, schedules and sessions
- A **group** has a mode (`class`, `shift`, `event`), a weekly schedule (weekday 0 = Monday, start, end, label) and rules.
- A **session** is the schedule slot open at the moment of scanning (`find_session`).
- A group with **no schedule** gets one all-day session called "Day" so the demo works right after setup.

### 4.2 Default rules (per group)

| Rule | Default | Meaning |
|---|---|---|
| `grace_min` | 10 | Minutes after start still counted on time |
| `cooldown_sec` | 120 | Minimum seconds between scans before a check-out is allowed |
| `half_day_after_min` | 120 | Shift mode only: arriving later than this gives half day |
| `checkout_min_gap_min` | 30 | Minimum minutes after check-in before check-out (shift mode) |
| `window_before_min` | 15 | Scan window opens this early |
| `window_after_min` | 30 | Class mode: scan window closes this long after start |
| `strict` | false | If true, scans outside any session are rejected (`no_session`) |

### 4.3 Modes: when is a session open?

| Mode | Opens | Closes |
|---|---|---|
| class | start minus 15 min | start plus 30 min |
| shift | start minus 60 min | end plus 4 hours |
| event | start minus 15 min | end |

### 4.4 Decision flow

```mermaid
flowchart TD
  A[Confirmed person] --> B{Group filter set and different?}
  B -- yes --> N1[not_in_group]
  B -- no --> C{Open session?}
  C -- no, strict --> N2[no_session]
  C -- no, relaxed --> U[Unscheduled present]
  C -- yes --> D{Record exists for person+date+session?}
  D -- yes --> E{Shift mode and gap and cooldown OK?}
  E -- yes --> CO[checked_out]
  E -- no --> AL[already]
  D -- no --> F{Minutes after start}
  F -- "<= grace" --> P[present]
  F -- "> grace" --> L[late]
  F -- "> half_day_after (shift)" --> H[half_day]
```

- **Late:** minutes after session start greater than `grace_min` (10).
- **Half day:** shift mode only, more than 120 minutes after start.
- **Already marked:** record exists and it is not a valid check-out. Class and event modes never check out.
- **Check-out (shift mode):** at least 30 minutes since check-in and 120 seconds since the last event; sets `check_out_at` and reports hours worked.
- **Night shift:** `find_session` also looks at yesterday's schedule; if end is before start it adds one day, so 22:00 to 06:00 works and the record's date is the day the shift **started**.
- **Close-day:** `POST /api/attendance/close-day` marks every active person with no record that date as `absent` (method manual). Run it at end of day.
- **Manual marks/corrections:** operator must give a reason; old value, new value, who and when go to `corrections`, and an audit entry is written. Statuses: present, late, half_day, absent, leave, unscheduled.
- **Race safety:** a unique index on (person, date, session) means two simultaneous inserts cannot both succeed; the loser returns "already".

---

## 5. Database collections (MongoDB, db `faceattend`)

| Collection | Holds | Notes / indexes |
|---|---|---|
| `org` | Name, timezone, consent text and version, last backup | One document |
| `users` | name, username, bcrypt hash, role, active, failed count, locked_until | Unique `username` |
| `groups` | name, type, mode, rules, schedules | |
| `people` | code, name, group_id, contact, active, consent, encrypted thumbnail, duplicate flag | Unique `code`; index `group_id` |
| `consents` | Consent history (signer, given_by, version, withdrawn_at) | |
| `face_templates` | `person_id`, `embedding_enc` (encrypted), model name/version, quality, pose, liveness | Index `person_id` |
| `attendance` | person, group, date, session_label, check_in/out, status, method, score, liveness | **Unique (person_id, date, session_label)**; index (date, group_id) |
| `corrections` | old/new status, reason, by_user, time | |
| `recognition_log` | outcome (marked, already, unknown, spoof, no_session), score, liveness | Index ts descending |
| `audit_log` | who did what, when | Index `at` descending |
| `settings` | `recognition` and `ai` documents | Unique `key` |
| `ai_agents` | per-agent memory list and interaction count | |
| `ai_chats` | messages, title, rolling summary | Index `updated_at` |

Design notes: datetimes are stored as **ISO strings with timezone offset** (org timezone, default Asia/Kolkata), dates as `YYYY-MM-DD`. Ids are ObjectIds converted to strings for the API. References between collections are by string id (no joins; the code looks up related documents).

---

## 6. Security and privacy

| Topic | What the code does |
|---|---|
| **Passwords** | `bcrypt` with random salt (slow hash, one-way). Never stored in plain text. |
| **Login lockout** | 5 wrong passwords lock the user for 5 minutes (HTTP 429). |
| **JWT** | HS256 token with user id, role, name and expiry (default 12 hours, `FA_JWT_HOURS`). Secret in `jwt.key`. Sent as `Authorization: Bearer`, or `?token=` for downloads and WebSocket. The user is re-checked in the database on each request, so disabling a user takes effect immediately. |
| **Roles (RBAC)** | `require(role)` dependency with levels viewer 1, operator 2, admin 3. Wrong role gives 403. |
| **AES-256-GCM** | Face embeddings, thumbnails and API keys. Format: 12-byte random nonce + ciphertext + tag. GCM also detects tampering. |
| **Device key** | 32 random bytes in `%APPDATA%\FaceAttend\device.key`, created on first run. Losing it makes face data unreadable (backups include it). |
| **Audit log** | `audit(...)` on every admin or operator change: setup, login, consent, enroll, corrections, backup, restore, close-day, settings. |
| **Consent (DPDP Act 2023)** | Enrollment blocked until consent is recorded (self or guardian for minors, text version saved). Withdrawing consent **deletes face data immediately** and marks `withdrawn_at`. There is also a separate "delete face data" action. |
| **No raw photos** | Only embeddings and a small encrypted thumbnail are kept. |
| **Local only** | Server binds to 127.0.0.1; CORS only for the Vite dev origins. |
| **Electron hardening** | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; navigation to outside origins is blocked and opened in the real browser. |

Hashing vs encryption: hashing (bcrypt) is one-way, used for passwords you only need to verify. Encryption (AES-GCM) is two-way, used for data you must read back (embeddings).

---

## 7. Backup format (`.fab`)

File: `routers/backup.py`. Admin only.

```
"FAB1" (4 bytes) | salt (16) | nonce (12) | AES-256-GCM( zip )
key = scrypt(passphrase, salt, n=2^15, r=8, p=1)
```

- The zip holds `meta.json` (schema 1, version, date), `device.key`, and one `<collection>.json` for each of 13 collections (BSON-safe JSON via `bson.json_util`).
- The whole file is encrypted by the passphrase (min 6 characters). The device key inside is therefore protected too.
- **Restore:** checks the magic bytes, decrypts (wrong passphrase gives a clear error), refuses a newer schema, first saves a `pre-restore-*.fab` safety copy, **re-keys** face templates and thumbnails from the old device key to this PC's key, replaces each collection, clears the settings cache and reloads the in-memory index.
- A copy is also written to `%APPDATA%\FaceAttend\backups`.

---

## 8. Reports and the percentage formula

File: `routers/reports.py`.

- A person can have several records in a day (several sessions). `_best` keeps the record with the highest **status rank** per person per day: present 6, late 5, half_day 4, leave 3, unscheduled 2, absent 1.
- Monthly grid cell codes: P, L, H, A, LV (blank = nothing recorded). "Unscheduled" counts as P.

```
percent = (present + late + 0.5 x half_day) / (marked days - leave days) x 100
```

Only days with a record count, and leave days are removed from the denominator. If the denominator is 0 the percent is 0.

| Report | Content |
|---|---|
| daily | Every active person with status or `not_marked` |
| monthly | Day-by-day grid, counts and percent |
| late | Records with status late or half_day in a date range (default last 30 days) |
| absent | Records with status absent |
| corrections | Manual changes with reasons |

Export: `GET /api/export?report=...&format=xlsx|csv|pdf` (operator). Excel by openpyxl, CSV (UTF-8 with BOM so Excel shows Hindi names correctly), PDF by ReportLab.

Dashboard `attendance_rate` = (present + late today) / active people x 100.

---

## 9. The AI assistant

Files: `ai/providers.py`, `ai/agents.py`, `ai/orchestrator.py`, `routers/ai.py`.

### 9.1 Providers (OpenAI-compatible)
All three speak `POST {base_url}/chat/completions`, so one function (`providers.chat`) serves them all.

| Provider | Default base URL | Default model | Key |
|---|---|---|---|
| NVIDIA NIM (default) | `https://integrate.api.nvidia.com/v1` | `meta/llama-3.3-70b-instruct` | Needed (Settings or `NVIDIA_API_KEY`) |
| Ollama | `http://localhost:11434/v1` | `llama3.1:8b` | Not needed |
| vLLM | `http://localhost:8001/v1` | `meta-llama/Llama-3.1-8B-Instruct` | Optional |

Defaults: temperature 0.3, max_tokens 1500. API keys are stored AES-GCM encrypted. Admin can fetch the model list and test the connection. `<think>` blocks from reasoning models are removed.

### 9.2 One message, step by step

```mermaid
flowchart LR
  Q[User question] --> R["Route (Arjun, JSON)"]
  R --> S1[Specialist 1]
  R --> S2[Specialist 2]
  R --> S3[Specialist 3]
  S1 --> SY[Arjun synthesis]
  S2 --> SY
  S3 --> SY
  SY --> M[Memory extraction]
  SY --> A[Answer to user]
  M --> DB[(ai_agents)]
  A --> C[Summary every 4 messages]
```

1. **Routing:** the lead asks the LLM (temperature 0) for JSON like `{"consult":[{"agent":"vision","question":"..."}]}`. 0 specialists for greetings, 1 to 3 for technical questions. If the JSON fails, **keyword routing** picks up to 2 specialists.
2. **Specialists in parallel** (`asyncio.gather`): each gets its persona, its **long-term memory** (last 40 items), an "actual implementation" note, its owned sections of the project document (trimmed to 9000 chars), and a **live system snapshot** (counts, today's attendance, current settings). They answer in about 250 words.
3. **Synthesis:** Arjun gets his memory, key document sections, the snapshot, the last 10 messages, the chat summary and the specialist reports, then writes one Markdown answer crediting specialists.
4. **Memory extraction:** another LLM call (temperature 0) returns JSON of durable facts per agent that took part (max 25 words, 0 to 2 each, max 3 kept). Each is saved only if not too similar to existing memory: `difflib` ratio above 0.85 means duplicate and is skipped. Cap is 60 per agent; when full, the oldest **auto** memory is removed first. Manual memories added by the user are protected.
5. **Chat memory:** all messages are stored in `ai_chats`. The last 10 are sent verbatim. When the chat has more than 10 messages, every 4th message triggers an LLM summary (max 150 words) of older ones, sent on later turns.
6. **Hallucination control:** answers are grounded in the project document, the implementation note and a live snapshot. Prompts say "if unsure about live data, say so instead of inventing numbers". Specialists must cite real files and settings.
7. **Failure handling:** if the LLM cannot be reached, the user sees a clear error message inside the chat instead of a crash.

Agent roster: Arjun (senior, lead), Meera (vision), Ravi (attendance), Sara (data and security), Kabir (reports), Neha (frontend), Vikram (DevOps). Keys: `senior, vision, attendance, data, reports, frontend, devops`.

---

## 10. Desktop packaging

```mermaid
flowchart LR
  FE["npm run build<br/>frontend/dist"] --> PI["PyInstaller<br/>faceattend-backend.exe<br/>(models + dist inside)"]
  PI --> EB["electron-builder<br/>extraResources: backend"]
  EB --> I["Setup 1.0.0.exe (NSIS)"]
  EB --> P["Portable 1.0.0.exe"]
```

- **PyInstaller** (`faceattend_backend.spec`): one-folder build from `run.py`; bundles `models/`, `app/ai/knowledge/` and `frontend/dist` as `frontend_dist`; lists hidden imports; excludes unused heavy libs. `config.py` detects `sys.frozen` and reads bundled files from `sys._MEIPASS`.
- **Electron main process** (`desktop/main.js`): single-instance lock; finds a free port; spawns the backend exe from `resources/backend` with `FA_PORT`; polls `/api/health` for up to 60 s while showing a splash; warns if MongoDB is down (`db != ok`); restarts a crashed backend up to 3 times; kills the backend tree on exit (`taskkill`).
- **Renderer** is just the web UI at `http://127.0.0.1:<port>/`. No preload or Node access (`contextIsolation`, no `nodeIntegration`, sandbox).
- **Permissions:** only camera (`media`), fullscreen and clipboard-write are allowed, and only from the local origin. Downloads open a save dialog in Documents.
- **Extras:** `Ctrl+Shift+K` toggles kiosk mode; menu to open data folder and logs; links open in the system browser.
- **In dev** (`!app.isPackaged`) it runs `python run.py` instead of the exe.
- **Output:** `desktop/release/FaceAttend Setup 1.0.0.exe` and `FaceAttend-Portable-1.0.0.exe`.
