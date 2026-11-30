from datetime import datetime
from zoneinfo import ZoneInfo

from bson import ObjectId
from fastapi import HTTPException

from .db import get_db

_tz_cache: dict = {"tz": "Asia/Kolkata"}


def oid(value: str) -> ObjectId:
    try:
        return ObjectId(value)
    except Exception:
        raise HTTPException(status_code=404, detail="Not found")


def clean(doc: dict | None) -> dict | None:
    """Mongo doc -> JSON-friendly dict with `id`."""
    if doc is None:
        return None
    out = {}
    for k, v in doc.items():
        if k == "_id":
            out["id"] = str(v)
        elif isinstance(v, ObjectId):
            out[k] = str(v)
        elif isinstance(v, datetime):
            out[k] = v.isoformat()
        elif isinstance(v, bytes):
            continue
        else:
            out[k] = v
    return out


def set_tz(name: str) -> None:
    try:
        ZoneInfo(name)
        _tz_cache["tz"] = name
    except Exception:
        pass


def tz() -> ZoneInfo:
    return ZoneInfo(_tz_cache["tz"])


def now() -> datetime:
    return datetime.now(tz())


def now_iso() -> str:
    return now().isoformat(timespec="seconds")


def today() -> str:
    return now().strftime("%Y-%m-%d")


def parse_dt(s: str | None) -> datetime | None:
    if not s:
        return None
    try:
        d = datetime.fromisoformat(s)
        return d if d.tzinfo else d.replace(tzinfo=tz())
    except Exception:
        return None


async def audit(user: dict | None, action: str, entity: str = "", entity_id: str = "", details: str = "") -> None:
    await get_db().audit_log.insert_one(
        {
            "at": now_iso(),
            "user_id": str(user["_id"]) if user else None,
            "user_name": user["name"] if user else "system",
            "action": action,
            "entity": entity,
            "entity_id": entity_id,
            "details": details,
        }
    )
