"""Attendance rules (section 6 of the project document).

Sessions are derived from a group's weekly schedule. A group without schedules gets one all-day
session called "Day" so the system is usable immediately after setup.
"""
from __future__ import annotations

from datetime import datetime, timedelta

from bson import ObjectId

from ..db import get_db
from ..utils import now, parse_dt

DEFAULT_RULES = {
    "grace_min": 10,
    "cooldown_sec": 120,
    "half_day_after_min": 120,
    "checkout_min_gap_min": 30,
    "window_before_min": 15,
    "window_after_min": 30,
    "strict": False,
}

STATUS_RANK = {"present": 6, "late": 5, "half_day": 4, "leave": 3, "unscheduled": 2, "absent": 1}


def rules_of(group: dict) -> dict:
    return {**DEFAULT_RULES, **(group.get("rules") or {})}


def _at(day: datetime, hhmm: str) -> datetime:
    h, m = [int(x) for x in hhmm.split(":")[:2]]
    return day.replace(hour=h, minute=m, second=0, microsecond=0)


def find_session(group: dict, t: datetime) -> dict | None:
    """Return {label, date, start, end} for the session open at time t, or None."""
    schedules = group.get("schedules") or []
    rules = rules_of(group)
    mode = group.get("mode", "class")
    if not schedules:
        return {"label": "Day", "date": t.strftime("%Y-%m-%d"), "start": None, "end": None}
    best = None
    for offset in (0, -1):  # -1 handles night shifts that started yesterday
        day = (t + timedelta(days=offset)).replace(hour=0, minute=0, second=0, microsecond=0)
        for s in schedules:
            if int(s.get("weekday", -1)) != day.weekday():
                continue
            start = _at(day, s["start"])
            end = _at(day, s["end"])
            if end <= start:
                end += timedelta(days=1)  # crosses midnight
            if mode == "shift":
                open_at, close_at = start - timedelta(minutes=60), end + timedelta(hours=4)
            elif mode == "event":
                open_at, close_at = start - timedelta(minutes=rules["window_before_min"]), end
            else:
                open_at = start - timedelta(minutes=rules["window_before_min"])
                close_at = start + timedelta(minutes=rules["window_after_min"])
            if open_at <= t <= close_at:
                cand = {"label": s.get("label") or f"{s['start']}-{s['end']}", "date": day.strftime("%Y-%m-%d"),
                        "start": start, "end": end}
                if best is None or abs((t - start).total_seconds()) < abs((t - best["start"]).total_seconds()):
                    best = cand
    return best


async def mark(person: dict, score: float, liveness: float, group_filter: str | None = None) -> dict:
    """Apply rules for a confirmed recognition. Returns a WS `result` payload (without person)."""
    db = get_db()
    t = now()
    group = await db.groups.find_one({"_id": ObjectId(person["group_id"])}) if person.get("group_id") else None
    group = group or {"_id": None, "name": "-", "mode": "class", "schedules": [], "rules": {}}
    rules = rules_of(group)
    gname = group.get("name", "-")

    if group_filter and str(group.get("_id")) != group_filter:
        return {"status": "not_in_group", "action": None, "time": t.isoformat(timespec="seconds"),
                "message": f"{person['name']} is not in this group ({gname})"}

    sess = find_session(group, t)
    status_new = "present"
    if sess is None:
        if rules["strict"]:
            await _log(person, "no_session", score, liveness)
            return {"status": "no_session", "action": None, "time": t.isoformat(timespec="seconds"),
                    "message": "No class or shift is open right now"}
        sess = {"label": "Unscheduled", "date": t.strftime("%Y-%m-%d"), "start": None, "end": None}
        status_new = "unscheduled"

    pid = str(person["_id"])
    rec = await db.attendance.find_one({"person_id": pid, "date": sess["date"], "session_label": sess["label"]})
    hhmm = t.strftime("%H:%M")

    if rec:
        cin = parse_dt(rec.get("check_in_at"))
        last = parse_dt(rec.get("check_out_at")) or cin
        if group.get("mode") == "shift" and cin and rec.get("method") == "face":
            gap_ok = (t - cin) >= timedelta(minutes=rules["checkout_min_gap_min"])
            cooled = last is None or (t - last).total_seconds() >= rules["cooldown_sec"]
            if gap_ok and cooled:
                await db.attendance.update_one({"_id": rec["_id"]}, {"$set": {"check_out_at": t.isoformat(timespec="seconds")}})
                await _log(person, "marked", score, liveness)
                worked = (t - cin).total_seconds() / 3600
                return {"status": "checked_out", "action": "check_out", "time": t.isoformat(timespec="seconds"),
                        "message": f"{person['name']} — Check-out {hhmm} ({worked:.1f} h)"}
        await _log(person, "already", score, liveness)
        earlier = (cin.strftime("%H:%M") if cin else rec.get("status", ""))
        return {"status": "already", "action": None, "time": rec.get("check_in_at") or t.isoformat(timespec="seconds"),
                "message": f"{person['name']} — Already marked at {earlier}"}

    if sess["start"] is not None and status_new == "present":
        mins_late = (t - sess["start"]).total_seconds() / 60
        if mins_late > rules["half_day_after_min"] and group.get("mode") == "shift":
            status_new = "half_day"
        elif mins_late > rules["grace_min"]:
            status_new = "late"

    doc = {
        "person_id": pid,
        "group_id": str(group["_id"]) if group.get("_id") else None,
        "date": sess["date"],
        "session_label": sess["label"],
        "check_in_at": t.isoformat(timespec="seconds"),
        "check_out_at": None,
        "status": status_new,
        "method": "face",
        "score": round(score, 3),
        "liveness": round(liveness, 3),
        "created_at": t.isoformat(timespec="seconds"),
    }
    try:
        await db.attendance.insert_one(doc)
    except Exception:  # race: duplicate key
        return {"status": "already", "action": None, "time": t.isoformat(timespec="seconds"),
                "message": f"{person['name']} — Already marked"}
    await _log(person, "marked", score, liveness)
    label = {"present": "Check-in", "late": "Late check-in", "half_day": "Half day", "unscheduled": "Unscheduled"}[status_new]
    return {"status": "late" if status_new in ("late", "half_day") else "marked", "action": "check_in",
            "time": doc["check_in_at"], "message": f"{person['name']} — {label} {hhmm}"}


async def _log(person: dict | None, outcome: str, score: float, liveness: float) -> None:
    await get_db().recognition_log.insert_one({
        "ts": now().isoformat(timespec="seconds"),
        "person_id": str(person["_id"]) if person else None,
        "outcome": outcome, "score": round(float(score), 3), "liveness": round(float(liveness), 3),
    })


log_recognition = _log


async def close_day(date: str, group_id: str | None = None) -> int:
    """Everyone active in the group(s) without any record on `date` is marked absent."""
    db = get_db()
    q = {"active": True}
    if group_id:
        q["group_id"] = group_id
    marked = {r["person_id"] async for r in db.attendance.find({"date": date}, {"person_id": 1})}
    count = 0
    async for p in db.people.find(q):
        pid = str(p["_id"])
        if pid in marked:
            continue
        await db.attendance.insert_one({
            "person_id": pid, "group_id": p.get("group_id"), "date": date, "session_label": "Day",
            "check_in_at": None, "check_out_at": None, "status": "absent", "method": "manual",
            "score": None, "liveness": None, "created_at": now().isoformat(timespec="seconds"),
        })
        count += 1
    return count
