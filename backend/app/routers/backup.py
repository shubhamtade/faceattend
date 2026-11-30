"""Encrypted backup/restore (.fab = scrypt(passphrase) + AES-256-GCM over a zip of JSON dumps)."""
import io
import json
import os
import zipfile

from bson import json_util
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .. import config
from ..db import get_db
from ..security import admin, decrypt, encrypt
from ..services.faces import reload_index
from ..settings_store import _cache as settings_cache
from ..utils import audit, now, now_iso

router = APIRouter(prefix="/api")

COLLECTIONS = ["org", "users", "groups", "people", "consents", "face_templates", "attendance", "corrections",
               "audit_log", "settings", "recognition_log", "ai_agents", "ai_chats"]
MAGIC = b"FAB1"
SCHEMA_VERSION = 1


def _kdf(passphrase: str, salt: bytes) -> bytes:
    return Scrypt(salt=salt, length=32, n=2**15, r=8, p=1).derive(passphrase.encode())


async def build_backup(passphrase: str) -> bytes:
    db = get_db()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("meta.json", json.dumps({"schema": SCHEMA_VERSION, "version": config.VERSION, "created": now_iso()}))
        # device key is included so encrypted fields can be re-keyed on another PC (the whole file is encrypted)
        z.writestr("device.key", config.DEVICE_KEY)
        for c in COLLECTIONS:
            docs = [d async for d in db[c].find({})]
            z.writestr(f"{c}.json", json_util.dumps(docs))
    salt, nonce = os.urandom(16), os.urandom(12)
    return MAGIC + salt + nonce + AESGCM(_kdf(passphrase, salt)).encrypt(nonce, buf.getvalue(), None)


class BackupIn(BaseModel):
    passphrase: str


@router.post("/backup")
async def backup(body: BackupIn, user=Depends(admin)):
    if len(body.passphrase) < 6:
        raise HTTPException(400, "Passphrase must be at least 6 characters")
    data = await build_backup(body.passphrase)
    name = f"faceattend-{now().strftime('%Y%m%d-%H%M')}.fab"
    (config.DATA_DIR / "backups" / name).write_bytes(data)
    db = get_db()
    await db.org.update_one({}, {"$set": {"last_backup": now_iso()}})
    await audit(user, "backup", "system", "", name)
    return StreamingResponse(io.BytesIO(data), media_type="application/octet-stream",
                             headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.post("/restore")
async def restore(file: UploadFile = File(...), passphrase: str = Form(...), user=Depends(admin)):
    raw = await file.read()
    if not raw.startswith(MAGIC):
        raise HTTPException(400, "Not a FaceAttend backup file")
    salt, nonce, ct = raw[4:20], raw[20:32], raw[32:]
    try:
        plain = AESGCM(_kdf(passphrase, salt)).decrypt(nonce, ct, None)
    except Exception:
        raise HTTPException(400, "Wrong passphrase or corrupted file")
    z = zipfile.ZipFile(io.BytesIO(plain))
    meta = json.loads(z.read("meta.json"))
    if meta.get("schema", 0) > SCHEMA_VERSION:
        raise HTTPException(400, "Backup is from a newer version")
    old_key = z.read("device.key")
    # safety copy of current data first
    safety = await build_backup(passphrase)
    (config.DATA_DIR / "backups" / f"pre-restore-{now().strftime('%Y%m%d-%H%M%S')}.fab").write_bytes(safety)

    def rekey(blob):
        if blob is None:
            return None
        return encrypt(decrypt(bytes(blob), old_key)) if old_key != config.DEVICE_KEY else blob

    db = get_db()
    restored = {}
    for c in COLLECTIONS:
        if f"{c}.json" not in z.namelist():
            continue
        docs = json_util.loads(z.read(f"{c}.json"))
        for d in docs:
            if c == "face_templates":
                d["embedding_enc"] = rekey(d.get("embedding_enc"))
            if c == "people" and d.get("thumbnail_enc"):
                d["thumbnail_enc"] = rekey(d["thumbnail_enc"])
        await db[c].delete_many({})
        if docs:
            await db[c].insert_many(docs)
        restored[c] = len(docs)
    settings_cache.clear()
    await reload_index()
    await audit(user, "restore", "system", "", json.dumps(restored))
    return {"ok": True, "restored": restored}
