from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..db import get_db
from ..security import any_user, operator
from ..services.attendance import close_day
from ..utils import audit, now_iso, oid, today

router = APIRouter(prefix="/api/attendance")

STATUSES = ("present", "late", "half_day", "absent", "leave", "unscheduled")


async def enrich(records: list[dict]) -> list[dict]:
    db = get_db()
    pids = list({r["person_id"] for r in records})
    people = {str(p["_id"]): p async for p in db.people.find({"_id": {"$in": [ObjectId(x) for x in pids if ObjectId.is_valid(x)]}})}
    groups = {str(g["_id"]): g["name"] async for g in db.groups.find({}, {"name": 1})}
    out = []
    for r in records:
        p = people.get(r["person_id"], {})
        out.append({
            "id": str(r["_id"]), "person_id": r["person_id"], "person_name": p.get("name", "(deleted)"),
            "person_code": p.get("code", ""), "group_id": r.get("group_id"),
            "group_name": groups.get(r.get("group_id") or "", "-"), "date": r["date"],
            "session_label": r.get("session_label"), "check_in_at": r.get("check_in_at"),
            "check_out_at": r.get("check_out_at"), "status": r["status"], "method": r.get("method"),
            "score": r.get("score"), "liveness": r.get("liveness"),
        })
    return out


@router.get("")
async def list_attendance(date: str = "", group_id: str = "", user=Depends(any_user)):
    q = {"date": date or today()}
    if group_id:
        q["group_id"] = group_id
    recs = [r async for r in get_db().attendance.find(q).sort("check_in_at", -1)]
    return await enrich(recs)


class ManualIn(BaseModel):
    person_id: str
    date: str
    status: str
    reason: str


@router.post("/manual")
async def manual_mark(body: ManualIn, user=Depends(operator)):
    if body.status not in STATUSES:
        raise HTTPException(400, "Invalid status")
    if not body.reason.strip():
        raise HTTPException(400, "Reason is required")
    db = get_db()
    p = await db.people.find_one({"_id": oid(body.person_id)})
    if not p:
        raise HTTPException(404, "Person not found")
    existing = await db.attendance.find_one({"person_id": body.person_id, "date": body.date})
    if existing:
        await _correct(existing, body.status, body.reason, user)
        rid = existing["_id"]
    else:
        ts = now_iso() if body.date == today() and body.status in ("present", "late") else None
        res = await db.attendance.insert_one({
            "person_id": body.person_id, "group_id": p.get("group_id"), "date": body.date, "session_label": "Day",
            "check_in_at": ts, "check_out_at": None, "status": body.status, "method": "manual",
            "score": None, "liveness": None, "created_at": now_iso(),
        })
        rid = res.inserted_id
        await db.corrections.insert_one({"attendance_id": str(rid), "person_id": body.person_id, "old_value": None,
                                         "new_value": body.status, "reason": body.reason, "by_user": user["name"], "at": now_iso()})
        await audit(user, "manual_mark", "attendance", str(rid), f"{p['name']} {body.date} {body.status}: {body.reason}")
    return (await enrich([await db.attendance.find_one({"_id": rid})]))[0]


class CorrectIn(BaseModel):
    status: str
    reason: str


async def _correct(rec: dict, status: str, reason: str, user: dict) -> None:
    db = get_db()
    await db.attendance.update_one({"_id": rec["_id"]}, {"$set": {"status": status, "corrected": True}})
    await db.corrections.insert_one({"attendance_id": str(rec["_id"]), "person_id": rec["person_id"],
                                     "old_value": rec["status"], "new_value": status, "reason": reason,
                                     "by_user": user["name"], "at": now_iso()})
    await audit(user, "correct_attendance", "attendance", str(rec["_id"]), f"{rec['status']} -> {status}: {reason}")


@router.patch("/{rid}")
async def correct(rid: str, body: CorrectIn, user=Depends(operator)):
    if body.status not in STATUSES:
        raise HTTPException(400, "Invalid status")
    if not body.reason.strip():
        raise HTTPException(400, "Reason is required")
    db = get_db()
    rec = await db.attendance.find_one({"_id": oid(rid)})
    if not rec:
        raise HTTPException(404, "Record not found")
    await _correct(rec, body.status, body.reason, user)
    return (await enrich([await db.attendance.find_one({"_id": rec["_id"]})]))[0]


class CloseIn(BaseModel):
    date: str
    group_id: str | None = None


@router.post("/close-day")
async def close(body: CloseIn, user=Depends(operator)):
    n = await close_day(body.date, body.group_id or None)
    await audit(user, "close_day", "attendance", "", f"{body.date} absent={n}")
    return {"absent_marked": n}
