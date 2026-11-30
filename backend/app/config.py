"""Runtime configuration. Everything can be overridden with environment variables."""
import os
import secrets
import sys
from pathlib import Path

VERSION = "1.0.0"


def _base_dir() -> Path:
    # When frozen by PyInstaller, bundled files live in sys._MEIPASS
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
    return Path(__file__).resolve().parent.parent


BASE_DIR = _base_dir()


def _default_data_dir() -> Path:
    if os.name == "nt":
        root = os.environ.get("APPDATA") or str(Path.home())
        return Path(root) / "FaceAttend"
    return Path.home() / ".faceattend"


DATA_DIR = Path(os.environ.get("FA_DATA_DIR", _default_data_dir()))
DATA_DIR.mkdir(parents=True, exist_ok=True)
(DATA_DIR / "logs").mkdir(exist_ok=True)
(DATA_DIR / "backups").mkdir(exist_ok=True)

MODELS_DIR = Path(os.environ.get("FA_MODELS_DIR", BASE_DIR / "models"))
DETECTOR_MODEL = MODELS_DIR / "face_detection_yunet_2023mar.onnx"
RECOGNIZER_MODEL = MODELS_DIR / "face_recognition_sface_2021dec.onnx"
ANTISPOOF_MODEL = MODELS_DIR / "antispoof.onnx"  # optional

KNOWLEDGE_FILE = BASE_DIR / "app" / "ai" / "knowledge" / "project.md"

# Frontend build served at "/" (optional)
_frontend_default = BASE_DIR / "frontend_dist"
if not _frontend_default.exists():
    _frontend_default = BASE_DIR.parent / "frontend" / "dist"
FRONTEND_DIST = Path(os.environ.get("FA_FRONTEND_DIST", _frontend_default))

MONGO_URI = os.environ.get("FA_MONGO_URI", "mongodb://127.0.0.1:27017")
DB_NAME = os.environ.get("FA_DB_NAME", "faceattend")

HOST = os.environ.get("FA_HOST", "127.0.0.1")
PORT = int(os.environ.get("FA_PORT", "8000"))


def _load_key(name: str, size: int) -> bytes:
    path = DATA_DIR / name
    if path.exists():
        data = path.read_bytes()
        if len(data) == size:
            return data
    data = secrets.token_bytes(size)
    path.write_bytes(data)
    return data


# 32-byte device key: encrypts face embeddings, thumbnails, API keys (AES-256-GCM)
DEVICE_KEY = _load_key("device.key", 32)
# JWT signing secret
JWT_SECRET = os.environ.get("FA_JWT_SECRET") or _load_key("jwt.key", 32).hex()
JWT_HOURS = int(os.environ.get("FA_JWT_HOURS", "12"))

NVIDIA_API_KEY = os.environ.get("NVIDIA_API_KEY", "")
