"""Passwords (bcrypt), JWT auth, AES-256-GCM field encryption, role guards."""
import base64
import os
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from bson import ObjectId
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import Depends, HTTPException, Request

from . import config
from .db import get_db

# ---------- passwords ----------

def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def verify_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode(), hashed.encode())
    except Exception:
        return False


# ---------- encryption ----------

def encrypt(data: bytes, key: bytes = config.DEVICE_KEY) -> bytes:
    nonce = os.urandom(12)
    return nonce + AESGCM(key).encrypt(nonce, data, None)


def decrypt(blob: bytes, key: bytes = config.DEVICE_KEY) -> bytes:
    return AESGCM(key).decrypt(blob[:12], blob[12:], None)


def encrypt_str(s: str) -> str:
    return base64.b64encode(encrypt(s.encode())).decode()


def decrypt_str(s: str) -> str:
    try:
        return decrypt(base64.b64decode(s)).decode()
    except Exception:
        return ""


# ---------- JWT ----------

def create_token(user: dict) -> str:
    payload = {
        "sub": str(user["_id"]),
        "role": user["role"],
        "name": user["name"],
        "exp": datetime.now(timezone.utc) + timedelta(hours=config.JWT_HOURS),
    }
    return jwt.encode(payload, config.JWT_SECRET, algorithm="HS256")


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, config.JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Session expired, please log in again")


async def user_from_token(token: str) -> dict:
    payload = decode_token(token)
    user = await get_db().users.find_one({"_id": ObjectId(payload["sub"])})
    if not user or not user.get("active", True):
        raise HTTPException(status_code=401, detail="User not found or disabled")
    return user


async def current_user(request: Request) -> dict:
    auth = request.headers.get("authorization", "")
    token = auth[7:] if auth.lower().startswith("bearer ") else request.query_params.get("token")
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return await user_from_token(token)


ROLE_LEVEL = {"viewer": 1, "operator": 2, "admin": 3}


def require(role: str):
    async def dep(user: dict = Depends(current_user)) -> dict:
        if ROLE_LEVEL.get(user.get("role"), 0) < ROLE_LEVEL[role]:
            raise HTTPException(status_code=403, detail=f"{role} role required")
        return user

    return dep


any_user = require("viewer")
operator = require("operator")
admin = require("admin")
