"""Live attendance WebSocket: browser sends webcam JPEG frames, server returns faces + results."""
import asyncio
import json
import logging
import time
from collections import Counter, deque

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool

from ..db import get_db
from ..security import decrypt, user_from_token
from ..services.attendance import log_recognition, mark
from ..settings_store import get_settings
from ..utils import now_iso, oid
from ..vision.engine import MotionTracker, decide, decode_image, engine, index

router = APIRouter()
log = logging.getLogger("faceattend.live")


def _frame(data: str, settings: dict, tracker: MotionTracker):
    img = decode_image(data)
    if img is None:
        return None
    a = engine.analyze(img, settings)
    out = {"width": a.width, "height": a.height, "faces": [], "hint": a.hint, "candidate": None,
           "score": 0.0, "liveness": 0.0, "has_face": a.primary is not None, "quality_ok": False}
    for f in a.faces[:5]:
        out["faces"].append({"box": f.box, "state": "matching"})
    if not a.primary:
        tracker.reset()
        return out
    if a.hint:
        return out
    out["quality_ok"] = True
    emb, aligned = engine.embed(img, a.primary)
    tex = engine.texture_liveness(aligned, img, a.primary)
    motion = tracker.update(a.primary)
    live = tex if engine.antispoof is not None else 0.65 * tex + 0.35 * motion
    out["liveness"] = live
    if settings["liveness_enabled"] and live < settings["liveness_threshold"]:
        out["spoof"] = True
        out["faces"][0]["state"] = "spoof"
        return out
    pid, s1, s2 = index.match(emb)
    out["score"] = s1
    out["candidate"] = decide(pid, s1, s2, settings)
    if out["candidate"] is None:
        out["faces"][0]["state"] = "unknown" if s1 < settings["match_threshold"] else "matching"
    return out


@router.websocket("/api/ws/live")
async def live(ws: WebSocket):
    token = ws.query_params.get("token", "")
    group_filter = ws.query_params.get("group_id") or None
    try:
        await user_from_token(token)
    except Exception:
        await ws.close(code=4401)
        return
    await ws.accept()
    db = get_db()
    tracker = MotionTracker()
    latest: dict = {"data": None}
    new_frame = asyncio.Event()
    closed = False

    async def reader():
        nonlocal closed
        try:
            while True:
                msg = json.loads(await ws.receive_text())
                if msg.get("type") == "frame":
                    latest["data"] = msg.get("image")
                    new_frame.set()
                elif msg.get("type") == "group":
                    nonlocal group_filter
                    group_filter = msg.get("group_id") or None
        except (WebSocketDisconnect, RuntimeError, json.JSONDecodeError):
            pass
        finally:
            closed = True
            new_frame.set()

    reader_task = asyncio.create_task(reader())
    votes: deque = deque(maxlen=5)
    last_emit: dict = {}
    last_unknown = last_spoof = 0.0
    person_cache: dict = {}

    async def person_info(pid: str):
        if pid not in person_cache:
            p = await db.people.find_one({"_id": oid(pid)})
            if not p:
                return None
            g = await db.groups.find_one({"_id": oid(p["group_id"])}) if p.get("group_id") else None
            thumb = None
            if p.get("thumbnail_enc"):
                try:
                    thumb = decrypt(bytes(p["thumbnail_enc"])).decode()
                except Exception:
                    pass
            person_cache[pid] = (p, {"id": pid, "name": p["name"], "code": p["code"],
                                     "group_name": g["name"] if g else "-", "thumbnail": thumb})
        return person_cache[pid]

    try:
        while not closed:
            await new_frame.wait()
            new_frame.clear()
            data, latest["data"] = latest["data"], None
            if closed or not data:
                continue
            settings = await get_settings()
            if not engine.ready:
                await ws.send_text(json.dumps({"type": "faces", "faces": [], "hint": "Face engine not ready"}))
                continue
            r = await run_in_threadpool(_frame, data, settings, tracker)
            if r is None:
                continue
            votes = deque(votes, maxlen=int(settings["vote_window"]))
            if r["has_face"] and r["quality_ok"]:
                votes.append("__spoof__" if r.get("spoof") else (r["candidate"] or "__unknown__"))
            elif not r["has_face"]:
                votes.clear()
            tnow = time.monotonic()
            winner, n = (Counter(votes).most_common(1)[0] if votes else (None, 0))
            result = None
            if winner and n >= int(settings["vote_needed"]):
                if winner == "__spoof__":
                    if tnow - last_spoof > 4:
                        last_spoof = tnow
                        await log_recognition(None, "spoof", r["score"], r["liveness"])
                        result = {"status": "spoof_suspected", "person": None, "action": None, "time": now_iso(),
                                  "score": round(r["score"], 3), "liveness": round(r["liveness"], 3),
                                  "message": "Spoof suspected — please look at the camera directly"}
                elif winner == "__unknown__":
                    if tnow - last_unknown > 4 and len(votes) >= int(settings["vote_window"]):
                        last_unknown = tnow
                        await log_recognition(None, "unknown", r["score"], r["liveness"])
                        result = {"status": "unknown", "person": None, "action": None, "time": now_iso(),
                                  "score": round(r["score"], 3), "liveness": round(r["liveness"], 3),
                                  "message": "Face not recognised, contact operator"}
                else:
                    if r["faces"]:
                        r["faces"][0]["state"] = "confirmed"
                    if tnow - last_emit.get(winner, 0) > 5:
                        last_emit[winner] = tnow
                        info = await person_info(winner)
                        if info:
                            p, pub = info
                            res = await mark(p, r["score"], r["liveness"], group_filter)
                            result = {**res, "person": pub, "score": round(r["score"], 3),
                                      "liveness": round(r["liveness"], 3)}
                    votes.clear()
            await ws.send_text(json.dumps({"type": "faces", "width": r["width"], "height": r["height"],
                                           "faces": r["faces"], "hint": r["hint"]}))
            if result:
                await ws.send_text(json.dumps({"type": "result", **result}))
    except (WebSocketDisconnect, RuntimeError):
        pass
    except Exception:
        log.exception("live loop error")
    finally:
        reader_task.cancel()
