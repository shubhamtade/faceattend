from fastapi import APIRouter, Depends, HTTPException

from ..db import get_db
from ..security import admin, any_user
from ..services.attendance import DEFAULT_RULES
from ..utils import audit, oid

router = APIRouter(prefix="/api/groups")

ALLOWED = ("name", "type", "mode", "rules", "schedules")


def _validate(body: dict) -> dict:
    out = {k: body[k] for k in ALLOWED if k in body}
    if "mode" in out and out["mode"] not in ("class", "shift", "event"):
        raise HTTPException(400, "mode must be class, shift or event")
    if "rules" in out:
        r = {**DEFAULT_RULES, **(out["rules"] or {})}
        for k, v in DEFAULT_RULES.items():
            r[k] = bool(r[k]) if isinstance(v, bool) else int(r[k] or 0)
        out["rules"] = r
    if "schedules" in out:
        sch = []
        for s in out["schedules"] or []:
            try:
                wd = int(s["weekday"])
                st, en = str(s["start"])[:5], str(s["end"])[:5]
                int(st.split(":")[0]); int(en.split(":")[0])
            except Exception:
                raise HTTPException(400, "Each schedule needs weekday (0-6), start and end (HH:MM)")
            sch.append({"weekday": wd, "start": st, "end": en, "label": s.get("label") or f"{st}-{en}"})
        out["schedules"] = sch
    return out


async def _out(g: dict) -> dict:
    count = await get_db().people.count_documents({"group_id": str(g["_id"]), "active": True})
    return {"id": str(g["_id"]), "name": g["name"], "type": g.get("type", "class"), "mode": g.get("mode", "class"),
            "rules": {**DEFAULT_RULES, **(g.get("rules") or {})}, "schedules": g.get("schedules", []),
            "people_count": count}


@router.get("")
async def list_groups(user=Depends(any_user)):
    return [await _out(g) async for g in get_db().groups.find({}).sort("name")]


@router.post("")
async def create_group(body: dict, user=Depends(admin)):
    data = _validate(body)
    if not data.get("name"):
        raise HTTPException(400, "Name required")
    data.setdefault("type", "class")
    data.setdefault("mode", "class")
    data.setdefault("rules", dict(DEFAULT_RULES))
    data.setdefault("schedules", [])
    res = await get_db().groups.insert_one(data)
    data["_id"] = res.inserted_id
    await audit(user, "create_group", "group", str(res.inserted_id), data["name"])
    return await _out(data)


@router.patch("/{gid}")
async def update_group(gid: str, body: dict, user=Depends(admin)):
    db = get_db()
    data = _validate(body)
    if data:
        await db.groups.update_one({"_id": oid(gid)}, {"$set": data})
    g = await db.groups.find_one({"_id": oid(gid)})
    if not g:
        raise HTTPException(404, "Group not found")
    await audit(user, "update_group", "group", gid, ",".join(data))
    return await _out(g)


@router.delete("/{gid}")
async def delete_group(gid: str, user=Depends(admin)):
    db = get_db()
    if await db.people.count_documents({"group_id": gid}):
        raise HTTPException(400, "Move or delete the people in this group first")
    await db.groups.delete_one({"_id": oid(gid)})
    await audit(user, "delete_group", "group", gid)
    return {"ok": True}
