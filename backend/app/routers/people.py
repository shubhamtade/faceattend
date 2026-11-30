import base64
import csv
import io

import numpy as np
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from ..db import get_db
from ..security import any_user, decrypt, encrypt, operator
from ..services.faces import MODEL_NAME, MODEL_VERSION, dec_embedding, enc_embedding, reload_index
from ..settings_store import get_settings
from ..utils import audit, now_iso, oid
from ..vision.engine import decide, decode_image, engine, index, to_thumbnail

router = APIRouter(prefix="/api/people")

TARGET_SAMPLES = 8
MAX_SAMPLES = 12


async def person_out(p: dict, groups: dict | None = None, counts: dict | None = None) -> dict:
    db = get_db()
    pid = str(p["_id"])
    if groups is None:
        g = await db.groups.find_one({"_id": oid(p["group_id"])}) if p.get("group_id") else None
        gname = g["name"] if g else "-"
    else:
        gname = groups.get(p.get("group_id"), "-")
    n = counts.get(pid, 0) if counts is not None else await db.face_templates.count_documents({"person_id": pid})
    thumb = None
    if p.get("thumbnail_enc"):
        try:
            thumb = decrypt(bytes(p["thumbnail_enc"])).decode()
        except Exception:
            thumb = None
    consent = p.get("consent")
    return {
        "id": pid, "code": p["code"], "name": p["name"], "group_id": p.get("group_id"), "group_name": gname,
        "phone": p.get("phone", ""), "email": p.get("email", ""), "notes": p.get("notes", ""),
        "active": p.get("active", True), "enrolled": n > 0, "sample_count": n,
        "has_consent": bool(consent and not consent.get("withdrawn_at")),
        "consent": consent if consent and not consent.get("withdrawn_at") else None,
        "thumbnail": thumb, "created_at": p.get("created_at"), "enrolled_at": p.get("enrolled_at"),
    }


async def _get(pid: str) -> dict:
    p = await get_db().people.find_one({"_id": oid(pid)})
    if not p:
        raise HTTPException(404, "Person not found")
    return p


class PersonIn(BaseModel):
    code: str
    name: str
    group_id: str | None = None
    phone: str | None = ""
    email: str | None = ""
    notes: str | None = ""


class PersonPatch(BaseModel):
    code: str | None = None
    name: str | None = None
    group_id: str | None = None
    phone: str | None = None
    email: str | None = None
    notes: str | None = None
    active: bool | None = None


@router.get("")
async def list_people(q: str = "", group_id: str = "", enrolled: str = "", user=Depends(any_user)):
    db = get_db()
    filt: dict = {}
    if q:
        filt["$or"] = [{"name": {"$regex": q, "$options": "i"}}, {"code": {"$regex": q, "$options": "i"}}]
    if group_id:
        filt["group_id"] = group_id
    groups = {str(g["_id"]): g["name"] async for g in db.groups.find({}, {"name": 1})}
    counts: dict = {}
    async for row in db.face_templates.aggregate([{"$group": {"_id": "$person_id", "n": {"$sum": 1}}}]):
        counts[row["_id"]] = row["n"]
    out = []
    async for p in db.people.find(filt).sort("name"):
        item = await person_out(p, groups, counts)
        if enrolled == "true" and not item["enrolled"]:
            continue
        if enrolled == "false" and item["enrolled"]:
            continue
        out.append(item)
    return out


@router.post("")
async def create_person(body: PersonIn, user=Depends(operator)):
    db = get_db()
    code = body.code.strip()
    if not code or not body.name.strip():
        raise HTTPException(400, "Code and name are required")
    if await db.people.find_one({"code": code}):
        raise HTTPException(400, f"ID/code '{code}' already exists")
    doc = {"code": code, "name": body.name.strip(), "group_id": body.group_id or None, "phone": body.phone or "",
           "email": body.email or "", "notes": body.notes or "", "active": True, "created_at": now_iso(),
           "consent": None, "thumbnail_enc": None, "enrolled_at": None}
    res = await db.people.insert_one(doc)
    doc["_id"] = res.inserted_id
    await audit(user, "create_person", "person", str(res.inserted_id), f"{code} {doc['name']}")
    return await person_out(doc)


@router.post("/import")
async def import_people(file: UploadFile = File(...), user=Depends(operator)):
    db = get_db()
    raw = await file.read()
    rows: list[dict] = []
    name = (file.filename or "").lower()
    try:
        if name.endswith((".xlsx", ".xlsm")):
            from openpyxl import load_workbook

            ws = load_workbook(io.BytesIO(raw), read_only=True).active
            it = ws.iter_rows(values_only=True)
            header = [str(h or "").strip().lower() for h in next(it)]
            for r in it:
                rows.append({header[i]: ("" if v is None else str(v)).strip() for i, v in enumerate(r) if i < len(header)})
        else:
            text = raw.decode("utf-8-sig", errors="ignore")
            rows = [{(k or "").strip().lower(): (v or "").strip() for k, v in r.items()} for r in csv.DictReader(io.StringIO(text))]
    except Exception as e:
        raise HTTPException(400, f"Could not read file: {e}")
    groups = {g["name"].lower(): str(g["_id"]) async for g in db.groups.find({})}
    created, skipped, errors = 0, 0, []
    for i, r in enumerate(rows, start=2):
        code, pname = r.get("code") or r.get("id") or r.get("roll") or "", r.get("name", "")
        if not code or not pname:
            errors.append(f"Row {i}: code and name required")
            continue
        if await db.people.find_one({"code": code}):
            skipped += 1
            continue
        gname = (r.get("group") or "").strip()
        gid = groups.get(gname.lower()) if gname else None
        if gname and not gid:
            res = await db.groups.insert_one({"name": gname, "type": "class", "mode": "class", "rules": {}, "schedules": []})
            gid = groups[gname.lower()] = str(res.inserted_id)
        await db.people.insert_one({"code": code, "name": pname, "group_id": gid, "phone": r.get("phone", ""),
                                    "email": r.get("email", ""), "notes": "", "active": True, "created_at": now_iso(),
                                    "consent": None, "thumbnail_enc": None, "enrolled_at": None})
        created += 1
    await audit(user, "import_people", "person", "", f"created={created} skipped={skipped}")
    return {"created": created, "skipped": skipped, "errors": errors}


@router.get("/{pid}")
async def get_person(pid: str, user=Depends(any_user)):
    return await person_out(await _get(pid))


@router.patch("/{pid}")
async def update_person(pid: str, body: PersonPatch, user=Depends(operator)):
    db = get_db()
    await _get(pid)
    upd = {k: v for k, v in body.model_dump().items() if v is not None}
    if "code" in upd and await db.people.find_one({"code": upd["code"], "_id": {"$ne": oid(pid)}}):
        raise HTTPException(400, "That ID/code is used by someone else")
    if upd:
        await db.people.update_one({"_id": oid(pid)}, {"$set": upd})
    if "active" in upd:
        await reload_index()
    await audit(user, "update_person", "person", pid, ",".join(upd))
    return await person_out(await _get(pid))


@router.delete("/{pid}")
async def delete_person(pid: str, user=Depends(operator)):
    db = get_db()
    p = await _get(pid)
    await db.face_templates.delete_many({"person_id": pid})
    await db.people.delete_one({"_id": p["_id"]})
    await reload_index()
    await audit(user, "delete_person", "person", pid, f"{p['code']} {p['name']} (attendance kept)")
    return {"ok": True}


# ------------------------------------------------------------------ consent

class ConsentIn(BaseModel):
    signer_name: str
    given_by: str = "self"


@router.post("/{pid}/consent")
async def give_consent(pid: str, body: ConsentIn, user=Depends(operator)):
    db = get_db()
    await _get(pid)
    org = await db.org.find_one({})
    consent = {"signer_name": body.signer_name.strip(), "given_by": body.given_by if body.given_by in ("self", "guardian") else "self",
               "given_at": now_iso(), "text_version": (org or {}).get("consent_version", 1),
               "operator_id": str(user["_id"]), "withdrawn_at": None}
    if not consent["signer_name"]:
        raise HTTPException(400, "Signer name required")
    await db.people.update_one({"_id": oid(pid)}, {"$set": {"consent": consent}})
    await db.consents.insert_one({"person_id": pid, **consent})
    await audit(user, "consent_given", "person", pid, f"{consent['given_by']}: {consent['signer_name']}")
    return await person_out(await _get(pid))


@router.delete("/{pid}/consent")
async def withdraw_consent(pid: str, user=Depends(operator)):
    db = get_db()
    await _get(pid)
    await db.people.update_one({"_id": oid(pid)}, {"$set": {"consent": None, "thumbnail_enc": None, "enrolled_at": None}})
    await db.consents.update_many({"person_id": pid, "withdrawn_at": None}, {"$set": {"withdrawn_at": now_iso()}})
    await db.face_templates.delete_many({"person_id": pid})
    await reload_index()
    await audit(user, "consent_withdrawn", "person", pid, "face data deleted")
    return await person_out(await _get(pid))


@router.delete("/{pid}/face")
async def delete_face(pid: str, user=Depends(operator)):
    db = get_db()
    await _get(pid)
    await db.face_templates.delete_many({"person_id": pid})
    await db.people.update_one({"_id": oid(pid)}, {"$set": {"thumbnail_enc": None, "enrolled_at": None}})
    await reload_index()
    await audit(user, "delete_face_data", "person", pid)
    return await person_out(await _get(pid))


# ------------------------------------------------------------------ enrollment

class ImageIn(BaseModel):
    image: str


POSE_HINT = {"straight": "Look straight at the camera", "left": "Turn slightly left", "right": "Turn slightly right",
             "up": "Look slightly up", "down": "Look slightly down"}


def _process(img_data: str, settings: dict):
    img = decode_image(img_data)
    if img is None:
        return None, None, None, None, "Could not read image"
    a = engine.analyze(img, settings)
    if not a.primary:
        return img, None, None, None, a.hint or "No face found — look at the camera"
    if a.hint:
        return img, a.primary, None, None, a.hint
    emb, aligned = engine.embed(img, a.primary)
    live = engine.texture_liveness(aligned, img, a.primary)
    return img, a.primary, emb, (aligned, live), None


@router.post("/{pid}/enroll/sample")
async def enroll_sample(pid: str, body: ImageIn, user=Depends(operator)):
    db = get_db()
    p = await _get(pid)
    if not (p.get("consent") and not p["consent"].get("withdrawn_at")):
        raise HTTPException(400, "Record consent before enrolling a face")
    if not engine.ready:
        raise HTTPException(503, engine.error or "Face engine not ready")
    settings = await get_settings()
    img, face, emb, extra, hint = await run_in_threadpool(_process, body.image, settings)
    existing = [t async for t in db.face_templates.find({"person_id": pid}).sort("created_at", 1)]
    count = len(existing)
    box = face.box if face else None
    if hint:
        return {"accepted": False, "reason": "quality", "hint": hint, "sample_count": count, "target": TARGET_SAMPLES, "box": box}
    aligned, live = extra
    if settings["liveness_enabled"] and live < settings["liveness_threshold"] * 0.8:
        return {"accepted": False, "reason": "liveness", "hint": "Please show your real face (no photos/screens)",
                "sample_count": count, "target": TARGET_SAMPLES, "box": box}
    vecs = [dec_embedding(t["embedding_enc"]) for t in existing]
    if vecs:
        sims = np.array([float(v @ emb) for v in vecs])
        mean = np.mean(vecs, axis=0)
        mean /= np.linalg.norm(mean) + 1e-9
        if float(mean @ emb) < 0.5 and len(vecs) >= 2:
            return {"accepted": False, "reason": "outlier", "hint": "Bad capture, try again", "sample_count": count,
                    "target": TARGET_SAMPLES, "box": box}
        if sims.max() > 0.96:
            nxt = ["left", "right", "up", "down", "straight"][count % 5]
            return {"accepted": False, "reason": "same_pose", "hint": POSE_HINT[nxt], "sample_count": count,
                    "target": TARGET_SAMPLES, "box": box}
    if count >= MAX_SAMPLES:
        await db.face_templates.delete_one({"_id": existing[0]["_id"]})
        count -= 1
    await db.face_templates.insert_one({
        "person_id": pid, "embedding_enc": enc_embedding(emb), "model_name": MODEL_NAME, "model_version": MODEL_VERSION,
        "quality": round(face.blur, 1), "pose_label": face.pose_label, "liveness": round(live, 3), "created_at": now_iso(),
    })
    count += 1
    if not p.get("thumbnail_enc") or face.pose_label == "straight" and count <= 2:
        thumb = to_thumbnail(aligned)
        await db.people.update_one({"_id": p["_id"]}, {"$set": {"thumbnail_enc": encrypt(thumb.encode())}})
    nxt = ["straight", "left", "right", "up", "down"][count % 5]
    return {"accepted": True, "hint": POSE_HINT[nxt] if count < TARGET_SAMPLES else "Done! Click Finish",
            "sample_count": count, "target": TARGET_SAMPLES, "box": box, "pose": face.pose_label}


@router.post("/{pid}/enroll/finish")
async def enroll_finish(pid: str, user=Depends(operator)):
    db = get_db()
    p = await _get(pid)
    temps = [dec_embedding(t["embedding_enc"]) async for t in db.face_templates.find({"person_id": pid})]
    if not temps:
        raise HTTPException(400, "No samples captured")
    settings = await get_settings()
    await reload_index()
    dup = None
    best_pid, best_score = None, -1.0
    for v in temps:
        other, s1, _ = index.match(v, exclude=pid)
        if other and s1 > best_score:
            best_pid, best_score = other, s1
    if best_pid and best_score >= settings["match_threshold"] + 0.05:
        o = await db.people.find_one({"_id": oid(best_pid)})
        dup = {"id": best_pid, "name": o["name"] if o else "?", "score": round(best_score, 3)}
    await db.people.update_one({"_id": p["_id"]}, {"$set": {"enrolled_at": now_iso(), "duplicate_flag": dup}})
    await audit(user, "enroll", "person", pid, f"{len(temps)} samples" + (f", possible duplicate of {dup['name']}" if dup else ""))
    return {"ok": True, "sample_count": len(temps), "duplicate_of": dup}


@router.post("/{pid}/test")
async def test_recognition(pid: str, body: ImageIn, user=Depends(operator)):
    settings = await get_settings()
    img, face, emb, extra, hint = await run_in_threadpool(_process, body.image, settings)
    if emb is None:
        return {"match": False, "score": 0.0, "hint": hint}
    best, s1, s2 = index.match(emb)
    chosen = decide(best, s1, s2, settings)
    matched = None
    if chosen:
        o = await get_db().people.find_one({"_id": oid(chosen)})
        matched = {"id": chosen, "name": o["name"] if o else "?"}
    return {"match": chosen == pid, "score": round(s1, 3), "matched_person": matched, "liveness": round(extra[1], 3),
            "hint": None if chosen else "Not recognised above threshold"}
