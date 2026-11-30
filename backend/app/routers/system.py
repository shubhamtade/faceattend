from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import config
from ..db import get_db, ping
from ..security import admin, any_user, create_token, hash_password, verify_password
from ..services.attendance import DEFAULT_RULES, STATUS_RANK
from ..settings_store import get_settings, save_settings
from ..utils import audit, clean, now, now_iso, oid, set_tz, today
from ..vision.engine import engine, index

router = APIRouter(prefix="/api")

DEFAULT_CONSENT = (
    "I agree that {org} may capture my face to create a face template used only for marking attendance. "
    "The template is stored encrypted on this computer and is not shared. I can withdraw consent at any time "
    "and my face data will be deleted. Manual attendance is available if I do not consent."
)


async def get_org() -> dict | None:
    return await get_db().org.find_one({})


# ------------------------------------------------------------------ health / setup

@router.get("/health")
async def health():
    db_ok = await ping()
    org = await get_org() if db_ok else None
    return {
        "status": "ok" if db_ok and engine.ready else "degraded",
        "setup_complete": bool(org),
        "version": config.VERSION,
        "models": {"detector": "YuNet 2023mar", "recognizer": "SFace 2021dec", "ready": engine.ready,
                   "error": engine.error, "templates_loaded": index.count(),
                   "antispoof": "onnx" if engine.antispoof is not None else "heuristic"},
        "db": "ok" if db_ok else "unreachable",
    }


class SetupIn(BaseModel):
    org_name: str
    timezone: str = "Asia/Kolkata"
    admin_name: str
    admin_username: str
    admin_password: str
    consent_text: str | None = None
    first_group: dict | None = None


@router.post("/setup")
async def setup(body: SetupIn):
    db = get_db()
    if await get_org():
        raise HTTPException(400, "Setup already completed")
    if len(body.admin_password) < 4:
        raise HTTPException(400, "Password must be at least 4 characters")
    set_tz(body.timezone)
    await db.org.insert_one({
        "name": body.org_name, "timezone": body.timezone,
        "consent_text": body.consent_text or DEFAULT_CONSENT.format(org=body.org_name),
        "consent_version": 1, "created_at": now_iso(), "last_backup": None,
    })
    res = await db.users.insert_one({
        "name": body.admin_name, "username": body.admin_username.strip().lower(),
        "password_hash": hash_password(body.admin_password), "role": "admin", "active": True,
        "last_login": None, "failed": 0,
    })
    if body.first_group and body.first_group.get("name"):
        mode = body.first_group.get("mode", "class")
        await db.groups.insert_one({
            "name": body.first_group["name"], "type": "department" if mode == "shift" else "class",
            "mode": mode, "rules": dict(DEFAULT_RULES), "schedules": [],
        })
    await save_settings({})
    await audit({"_id": res.inserted_id, "name": body.admin_name}, "setup", "org", "", body.org_name)
    return {"ok": True}


# ------------------------------------------------------------------ auth

class LoginIn(BaseModel):
    username: str
    password: str


@router.post("/auth/login")
async def login(body: LoginIn):
    db = get_db()
    user = await db.users.find_one({"username": body.username.strip().lower()})
    if not user or not user.get("active", True):
        raise HTTPException(401, "Invalid username or password")
    if user.get("locked_until") and user["locked_until"] > now_iso():
        raise HTTPException(429, "Too many wrong attempts. Try again in a few minutes.")
    if not verify_password(body.password, user["password_hash"]):
        failed = user.get("failed", 0) + 1
        upd = {"failed": failed}
        if failed >= 5:
            upd = {"failed": 0, "locked_until": (now() + timedelta(minutes=5)).isoformat()}
        await db.users.update_one({"_id": user["_id"]}, {"$set": upd})
        raise HTTPException(401, "Invalid username or password")
    await db.users.update_one({"_id": user["_id"]}, {"$set": {"failed": 0, "last_login": now_iso(), "locked_until": None}})
    await audit(user, "login", "user", str(user["_id"]))
    return {"token": create_token(user), "user": _user_out(user)}


def _user_out(u: dict) -> dict:
    return {"id": str(u["_id"]), "name": u["name"], "username": u["username"], "role": u["role"],
            "active": u.get("active", True), "last_login": u.get("last_login")}


@router.get("/auth/me")
async def me(user=Depends(any_user)):
    return _user_out(user)


# ------------------------------------------------------------------ users

class UserIn(BaseModel):
    name: str
    username: str
    password: str
    role: str = "operator"


class UserPatch(BaseModel):
    name: str | None = None
    password: str | None = None
    role: str | None = None
    active: bool | None = None


@router.get("/users")
async def list_users(user=Depends(admin)):
    return [_user_out(u) async for u in get_db().users.find({}).sort("name")]


@router.post("/users")
async def create_user(body: UserIn, user=Depends(admin)):
    if body.role not in ("admin", "operator", "viewer"):
        raise HTTPException(400, "Invalid role")
    db = get_db()
    if await db.users.find_one({"username": body.username.strip().lower()}):
        raise HTTPException(400, "Username already exists")
    doc = {"name": body.name, "username": body.username.strip().lower(), "password_hash": hash_password(body.password),
           "role": body.role, "active": True, "last_login": None, "failed": 0}
    res = await db.users.insert_one(doc)
    doc["_id"] = res.inserted_id
    await audit(user, "create_user", "user", str(res.inserted_id), body.username)
    return _user_out(doc)


@router.patch("/users/{uid}")
async def update_user(uid: str, body: UserPatch, user=Depends(admin)):
    db = get_db()
    upd = {}
    if body.name is not None:
        upd["name"] = body.name
    if body.password:
        upd["password_hash"] = hash_password(body.password)
    if body.role in ("admin", "operator", "viewer"):
        upd["role"] = body.role
    if body.active is not None:
        upd["active"] = body.active
    if upd:
        await db.users.update_one({"_id": oid(uid)}, {"$set": upd})
    u = await db.users.find_one({"_id": oid(uid)})
    if not u:
        raise HTTPException(404, "User not found")
    await audit(user, "update_user", "user", uid, ",".join(k for k in upd if k != "password_hash"))
    return _user_out(u)


@router.delete("/users/{uid}")
async def delete_user(uid: str, user=Depends(admin)):
    if uid == str(user["_id"]):
        raise HTTPException(400, "You cannot delete yourself")
    await get_db().users.delete_one({"_id": oid(uid)})
    await audit(user, "delete_user", "user", uid)
    return {"ok": True}


# ------------------------------------------------------------------ org

def _org_out(o: dict) -> dict:
    return {"name": o["name"], "timezone": o.get("timezone", "Asia/Kolkata"), "consent_text": o.get("consent_text", ""),
            "consent_version": o.get("consent_version", 1), "logo": o.get("logo"), "last_backup": o.get("last_backup")}


@router.get("/org")
async def org(user=Depends(any_user)):
    o = await get_org()
    if not o:
        raise HTTPException(404, "Setup not done")
    return _org_out(o)


class OrgPatch(BaseModel):
    name: str | None = None
    timezone: str | None = None
    consent_text: str | None = None
    logo: str | None = None


@router.put("/org")
async def update_org(body: OrgPatch, user=Depends(admin)):
    o = await get_org()
    upd = {k: v for k, v in body.model_dump().items() if v is not None}
    if "consent_text" in upd and upd["consent_text"] != o.get("consent_text"):
        upd["consent_version"] = o.get("consent_version", 1) + 1
    if "timezone" in upd:
        set_tz(upd["timezone"])
    await get_db().org.update_one({"_id": o["_id"]}, {"$set": upd})
    await audit(user, "update_org", "org", "", ",".join(upd))
    return _org_out(await get_org())


# ------------------------------------------------------------------ settings / audit

@router.get("/settings")
async def read_settings(user=Depends(any_user)):
    return await get_settings()


@router.put("/settings")
async def write_settings(body: dict, user=Depends(admin)):
    s = await save_settings(body)
    await audit(user, "update_settings", "settings", "", ",".join(body.keys()))
    return s


@router.get("/audit")
async def audit_log(limit: int = 200, user=Depends(admin)):
    cur = get_db().audit_log.find({}).sort("at", -1).limit(min(limit, 2000))
    return [clean(a) async for a in cur]


# ------------------------------------------------------------------ dashboard

@router.get("/dashboard")
async def dashboard(user=Depends(any_user)):
    db = get_db()
    d = today()
    groups = [g async for g in db.groups.find({}).sort("name")]
    people = [p async for p in db.people.find({"active": True}, {"group_id": 1, "name": 1, "code": 1})]
    enrolled = len(set(await db.face_templates.distinct("person_id")))
    best = _best_status([r async for r in db.attendance.find({"date": d})])
    totals = {"people": len(people), "enrolled": enrolled, "present": 0, "late": 0, "absent": 0, "not_marked": 0}
    per_group = {str(g["_id"]): {"id": str(g["_id"]), "name": g["name"], "total": 0, "present": 0, "late": 0, "absent": 0}
                 for g in groups}
    for p in people:
        st = best.get(str(p["_id"]))
        key = {"present": "present", "unscheduled": "present", "late": "late", "half_day": "late",
               "absent": "absent", "leave": "absent"}.get(st, "not_marked")
        totals[key] += 1
        g = per_group.get(p.get("group_id") or "")
        if g:
            g["total"] += 1
            if key in g:
                g[key] += 1
    from .attendance import enrich  # local import to avoid cycle
    recent = await enrich([r async for r in db.attendance.find({"date": d, "check_in_at": {"$ne": None}}).sort("check_in_at", -1).limit(10)])
    week = []
    for i in range(6, -1, -1):
        day = (now() - timedelta(days=i)).strftime("%Y-%m-%d")
        b = _best_status([r async for r in db.attendance.find({"date": day})])
        vals = list(b.values())
        week.append({"date": day,
                     "present": sum(v in ("present", "unscheduled") for v in vals),
                     "late": sum(v in ("late", "half_day") for v in vals),
                     "absent": sum(v in ("absent", "leave") for v in vals)})
    o = await get_org()
    # check-ins per hour today (06:00-21:00)
    hourly = {h: 0 for h in range(6, 22)}
    async for r in db.attendance.find({"date": d, "check_in_at": {"$ne": None}}, {"check_in_at": 1}):
        try:
            h = int(r["check_in_at"][11:13])
            if h in hourly:
                hourly[h] += 1
        except Exception:
            pass
    outcomes = {"marked": 0, "already": 0, "unknown": 0, "spoof": 0}
    async for r in db.recognition_log.aggregate([{"$match": {"ts": {"$gte": d}}},
                                                 {"$group": {"_id": "$outcome", "n": {"$sum": 1}}}]):
        if r["_id"] in outcomes:
            outcomes[r["_id"]] = r["n"]
    attended = totals["present"] + totals["late"]
    return {"date": d, "totals": totals, "groups": list(per_group.values()), "recent": recent,
            "last_backup": (o or {}).get("last_backup"), "week": week,
            "hourly": [{"hour": f"{h:02d}:00", "count": c} for h, c in hourly.items()],
            "outcomes": outcomes,
            "attendance_rate": round(100 * attended / totals["people"], 1) if totals["people"] else 0.0,
            "org_name": (o or {}).get("name", "FaceAttend"),
            "engine": {"ready": engine.ready, "templates": index.count(),
                       "liveness": "onnx" if engine.antispoof is not None else "heuristic"}}


def _best_status(records: list[dict]) -> dict:
    best: dict[str, str] = {}
    for r in records:
        cur = best.get(r["person_id"])
        if cur is None or STATUS_RANK.get(r["status"], 0) > STATUS_RANK.get(cur, 0):
            best[r["person_id"]] = r["status"]
    return best


best_status = _best_status
