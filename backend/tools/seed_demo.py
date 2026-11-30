"""Fill the database with demo groups, people and 30 days of attendance so dashboards/reports look alive.

Usage (from backend/):  python tools/seed_demo.py            # adds demo data (needs setup completed)
                        python tools/seed_demo.py --clear    # removes demo data again
Demo people have codes starting with "DEMO-" and have no face data (mark them via the live screen only after enrolling).
"""
import argparse
import random
import sys
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pymongo import MongoClient  # noqa: E402

from app import config  # noqa: E402

FIRST = ["Aarav", "Priya", "Rohan", "Sneha", "Vivaan", "Ananya", "Kabir", "Isha", "Arjun", "Diya", "Reyansh", "Meera",
         "Aditya", "Kavya", "Sai", "Pooja", "Yash", "Riya", "Om", "Tanvi", "Neel", "Sara", "Dev", "Nisha"]
LAST = ["Sharma", "Patil", "Kulkarni", "Deshmukh", "Joshi", "Iyer", "Gupta", "Reddy", "Shinde", "Mehta", "Nair", "Rao"]
GROUPS = [("Class 10A", "class"), ("Class 10B", "class"), ("Office Staff", "shift")]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--clear", action="store_true")
    ap.add_argument("--people", type=int, default=36)
    ap.add_argument("--days", type=int, default=30)
    args = ap.parse_args()
    db = MongoClient(config.MONGO_URI)[config.DB_NAME]
    org = db.org.find_one({})
    if not org:
        print("Complete the setup wizard first.")
        return
    demo_people = [str(p["_id"]) for p in db.people.find({"code": {"$regex": "^DEMO-"}}, {"_id": 1})]
    if demo_people or args.clear:
        db.attendance.delete_many({"person_id": {"$in": demo_people}})
        db.recognition_log.delete_many({"demo": True})
        db.people.delete_many({"code": {"$regex": "^DEMO-"}})
        db.groups.delete_many({"demo": True})
        print(f"Removed {len(demo_people)} demo people and their records.")
        if args.clear:
            return

    from zoneinfo import ZoneInfo
    tz = ZoneInfo(org.get("timezone", "Asia/Kolkata"))
    today = datetime.now(tz).replace(hour=0, minute=0, second=0, microsecond=0)
    rules = {"grace_min": 10, "cooldown_sec": 120, "half_day_after_min": 120, "checkout_min_gap_min": 30,
             "window_before_min": 15, "window_after_min": 30, "strict": False}
    gids = []
    for name, mode in GROUPS:
        start = "09:00" if mode == "class" else "10:00"
        sch = [{"weekday": d, "start": start, "end": "17:00" if mode == "shift" else "10:00", "label": "Morning"} for d in range(6)]
        gids.append((db.groups.insert_one({"name": f"{name} (demo)", "type": "class" if mode == "class" else "department",
                                           "mode": mode, "rules": rules, "schedules": sch, "demo": True}).inserted_id, mode))
    rnd = random.Random(42)
    people = []
    for i in range(args.people):
        gid, mode = gids[i % len(gids)]
        name = f"{rnd.choice(FIRST)} {rnd.choice(LAST)}"
        pid = db.people.insert_one({"code": f"DEMO-{i + 1:03d}", "name": name, "group_id": str(gid), "phone": "", "email": "",
                                    "notes": "demo", "active": True, "created_at": today.isoformat(), "consent": None,
                                    "thumbnail_enc": None, "enrolled_at": None}).inserted_id
        people.append((str(pid), str(gid), mode, rnd.uniform(0.7, 0.97)))
    recs, logs = [], []
    for back in range(args.days, -1, -1):
        day = today - timedelta(days=back)
        if day.weekday() == 6 and back != 0:  # skip Sundays, but always fill today for the dashboard
            continue
        ds = day.strftime("%Y-%m-%d")
        for pid, gid, mode, reliability in people:
            if back == 0 and rnd.random() < 0.25:
                continue  # some not marked yet today
            r = rnd.random()
            if r > reliability:
                recs.append({"person_id": pid, "group_id": gid, "date": ds, "session_label": "Morning", "check_in_at": None,
                             "check_out_at": None, "status": "absent", "method": "manual", "score": None, "liveness": None,
                             "created_at": ds})
                continue
            base = day.replace(hour=9 if mode == "class" else 10)
            late = rnd.random() < 0.15
            t = base + timedelta(minutes=rnd.randint(12, 40) if late else rnd.randint(-15, 9), seconds=rnd.randint(0, 59))
            out = (t + timedelta(hours=rnd.uniform(6.5, 8.5))).isoformat(timespec="seconds") if mode == "shift" and back else None
            score, live = round(rnd.uniform(0.45, 0.8), 3), round(rnd.uniform(0.6, 1.0), 3)
            recs.append({"person_id": pid, "group_id": gid, "date": ds, "session_label": "Morning",
                         "check_in_at": t.isoformat(timespec="seconds"), "check_out_at": out,
                         "status": "late" if late else "present", "method": "face", "score": score, "liveness": live,
                         "created_at": t.isoformat(timespec="seconds")})
            logs.append({"ts": t.isoformat(timespec="seconds"), "person_id": pid, "outcome": "marked", "score": score,
                         "liveness": live, "demo": True})
        for _ in range(rnd.randint(1, 5)):
            t = day.replace(hour=9, minute=rnd.randint(0, 59)).isoformat(timespec="seconds")
            logs.append({"ts": t, "person_id": None, "outcome": rnd.choice(["unknown", "already", "already", "spoof"]),
                         "score": round(rnd.uniform(0.1, 0.35), 3), "liveness": round(rnd.uniform(0.2, 0.9), 3), "demo": True})
    if recs:
        db.attendance.insert_many(recs)
    if logs:
        db.recognition_log.insert_many(logs)
    print(f"Added {len(people)} demo people in {len(gids)} groups, {len(recs)} attendance records, {len(logs)} log rows.")


if __name__ == "__main__":
    main()
