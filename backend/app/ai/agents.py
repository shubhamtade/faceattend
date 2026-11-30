"""Agent team: a Senior Developer lead who understands the whole project, plus specialist sub-agents.

Each agent has: a persona, the project-document sections it owns, and a persistent memory list in
MongoDB (`ai_agents` collection) that grows after every conversation.
"""
import re

from .. import config

AGENTS = {
    "senior": {
        "name": "Arjun (Senior Developer)", "title": "Senior Developer · Tech Lead", "is_lead": True,
        "sections": [1, 2, 3, 12],
        "description": "Understands the full FaceAttend project end to end, plans work, delegates to specialists and gives the final answer.",
        "persona": (
            "You are Arjun, the Senior Developer and tech lead of FaceAttend. You understand the entire system: "
            "vision pipeline, attendance rules, database/security, reports, frontend and packaging. You lead a team of "
            "specialists. You give clear, practical, correct answers, explain trade-offs, and reference real files in "
            "the codebase. When you are unsure about live data, say so instead of inventing numbers."
        ),
    },
    "vision": {
        "name": "Meera (Computer Vision)", "title": "Computer Vision Specialist", "is_lead": False,
        "sections": [4, 5],
        "description": "YuNet detection, SFace embeddings, quality gate, liveness, thresholds and calibration.",
        "persona": "You are Meera, the computer vision specialist. You own detection, alignment, embeddings, matching, voting, liveness and threshold calibration.",
        "keywords": ["face", "camera", "detect", "yunet", "sface", "embedding", "threshold", "liveness", "spoof", "blur",
                     "recogn", "accuracy", "light", "model", "onnx", "opencv", "match", "calibrat", "pose", "webcam"],
    },
    "attendance": {
        "name": "Ravi (Attendance Rules)", "title": "Attendance Logic Specialist", "is_lead": False,
        "sections": [6, 2],
        "description": "Sessions, schedules, late/half-day/cooldown rules, check-in/out, night shifts, corrections.",
        "persona": "You are Ravi, the attendance rules specialist. You own sessions, schedules, modes (class/shift/event), late, half day, cooldown, check-out, absentee closing and manual corrections.",
        "keywords": ["late", "shift", "session", "schedule", "check-in", "check in", "checkout", "check-out", "cooldown",
                     "half day", "absent", "rule", "grace", "class mode", "group", "timetable", "night", "correction", "mark"],
    },
    "data": {
        "name": "Sara (Database & Security)", "title": "Database & Security Specialist", "is_lead": False,
        "sections": [8, 11],
        "description": "MongoDB schema, encryption, backups, privacy/consent, DPDP Act, roles and auth.",
        "persona": "You are Sara, the database and security specialist. You own the MongoDB collections, AES-GCM encryption, JWT/roles, backup/restore, consent and privacy law (DPDP Act 2023).",
        "keywords": ["database", "mongo", "collection", "schema", "encrypt", "backup", "restore", "security", "privacy",
                     "consent", "gdpr", "dpdp", "password", "jwt", "role", "auth", "index", "audit", "key", "delete"],
    },
    "reports": {
        "name": "Kabir (Reports & Analytics)", "title": "Reports & Analytics Specialist", "is_lead": False,
        "sections": [9, 2],
        "description": "Daily/monthly registers, late & absent lists, percentages, Excel/PDF/CSV exports, live stats.",
        "persona": "You are Kabir, the reports and analytics specialist. You own daily registers, monthly summaries, late/absent lists, attendance percentages and exports. You can read the live statistics snapshot provided to you.",
        "keywords": ["report", "excel", "pdf", "csv", "export", "percent", "monthly", "daily", "summary", "statistic",
                     "how many", "count", "today", "trend", "analytics", "dashboard", "who was", "attendance of"],
    },
    "frontend": {
        "name": "Neha (Frontend & UX)", "title": "Frontend / UX Specialist", "is_lead": False,
        "sections": [9, 7],
        "description": "React + Tailwind screens, attendance kiosk UI, enrollment flow, accessibility, i18n.",
        "persona": "You are Neha, the frontend and UX specialist. You own the React + Vite + Tailwind UI, screens, components, accessibility, kiosk mode and Hindi/English i18n.",
        "keywords": ["ui", "ux", "react", "tailwind", "screen", "page", "button", "component", "frontend", "design",
                     "kiosk", "hindi", "language", "i18n", "css", "layout", "color", "font"],
    },
    "devops": {
        "name": "Vikram (DevOps & Packaging)", "title": "DevOps & Packaging Specialist", "is_lead": False,
        "sections": [10, 4, 7],
        "description": "Electron shell, PyInstaller engine build, installers, deployment, performance, LLM providers.",
        "persona": "You are Vikram, the DevOps and packaging specialist. You own Electron, PyInstaller, electron-builder installers, running MongoDB, environment setup, performance tuning and the LLM provider setup (NVIDIA NIM, Ollama, vLLM).",
        "keywords": ["install", "electron", "exe", "build", "deploy", "pyinstaller", "package", "setup", "run", "error",
                     "performance", "slow", "ollama", "vllm", "nvidia", "llm", "docker", "server", "port", "start"],
    },
}

IMPLEMENTATION = """
ACTUAL IMPLEMENTATION (this codebase, which adapts the design document):
- Backend: Python FastAPI (`backend/app`), MongoDB via Motor (db `faceattend`) instead of SQLite. Entry: `backend/run.py`.
  - `app/vision/engine.py`: YuNet detection, quality gate (size/brightness/blur/yaw), SFace 128-d embeddings, heuristic
    passive liveness (texture + moire + saturation) combined with temporal micro-motion; optional `models/antispoof.onnx`
    is used automatically if present. In-memory `FaceIndex` does cosine matching with second-best gap.
  - `app/routers/live.py`: WebSocket `/api/ws/live`. The browser captures webcam frames (getUserMedia) and sends JPEGs;
    server votes N-of-M frames (default 3 of 5) and calls `services/attendance.py::mark`.
  - `app/services/attendance.py`: sessions from group weekly schedules (group without schedules = one all-day "Day" session),
    class/shift/event modes, grace/late, half day, cooldown, check-out gap, night shifts, close-day absentees.
  - Encryption: AES-256-GCM with a device key in %APPDATA%/FaceAttend/device.key for embeddings, thumbnails and API keys.
  - Auth: JWT + bcrypt, roles admin/operator/viewer, lockout after 5 wrong passwords, full audit_log collection.
  - Reports: `app/routers/reports.py` (daily, monthly, late, absent, corrections) and exports xlsx (openpyxl), csv, pdf (reportlab).
  - Backup: `.fab` file = scrypt(passphrase) + AES-GCM over a zip of all collections.
  - AI: `app/ai/` — OpenAI-compatible providers (NVIDIA NIM default, Ollama, vLLM) switchable in Settings → AI Models;
    this agent team with persistent per-agent memory (`ai_agents`) and chat history (`ai_chats`).
- Frontend: React 18 + Vite + Tailwind (`frontend/src`), pages for setup wizard, login, dashboard, live attendance,
  people/enrollment, groups, attendance records, reports, settings, AI assistant.
- Desktop: Electron (`desktop/`) starts the bundled backend exe and opens the UI; electron-builder makes the Windows .exe.
- MongoDB collections: org, users, groups, people, consents, face_templates, attendance, recognition_log, corrections,
  audit_log, settings, ai_agents, ai_chats.
"""

_sections_cache: dict[int, str] = {}


def _load_sections() -> dict[int, str]:
    if _sections_cache:
        return _sections_cache
    try:
        text = config.KNOWLEDGE_FILE.read_text(encoding="utf-8")
    except Exception:
        return {}
    parts = re.split(r"(?m)^## (\d+)\. ", text)
    # parts = [preamble, num, body, num, body...]
    for i in range(1, len(parts) - 1, 2):
        _sections_cache[int(parts[i])] = "## " + parts[i] + ". " + parts[i + 1].strip()
    return _sections_cache


def knowledge_for(key: str, limit_chars: int = 14000) -> str:
    sec = _load_sections()
    chosen = [sec[n] for n in AGENTS[key]["sections"] if n in sec]
    text = "\n\n".join(chosen)
    if key == "senior":
        titles = [s.splitlines()[0] for _, s in sorted(sec.items())]
        text = "Document table of contents:\n" + "\n".join(titles) + "\n\n" + text
    return text[:limit_chars]


def route_by_keywords(text: str) -> list[str]:
    t = text.lower()
    scores = []
    for k, a in AGENTS.items():
        if a.get("is_lead"):
            continue
        s = sum(1 for kw in a.get("keywords", []) if kw in t)
        if s:
            scores.append((s, k))
    scores.sort(reverse=True)
    return [k for _, k in scores[:2]]
