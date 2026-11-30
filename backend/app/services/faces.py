"""Face template storage (encrypted embeddings) and the in-memory index loader."""
import numpy as np

from ..db import get_db
from ..security import decrypt, encrypt
from ..vision.engine import index

MODEL_NAME = "sface"
MODEL_VERSION = "2021dec"


def enc_embedding(vec: np.ndarray) -> bytes:
    return encrypt(vec.astype(np.float32).tobytes())


def dec_embedding(blob: bytes) -> np.ndarray:
    return np.frombuffer(decrypt(bytes(blob)), dtype=np.float32)


async def reload_index() -> int:
    db = get_db()
    active = {str(p["_id"]) async for p in db.people.find({"active": True}, {"_id": 1})}
    rows = []
    async for t in db.face_templates.find({}):
        pid = t["person_id"]
        if pid not in active:
            continue
        try:
            rows.append((pid, dec_embedding(t["embedding_enc"])))
        except Exception:
            continue  # wrong key / corrupt
    index.set(rows)
    return len(rows)
