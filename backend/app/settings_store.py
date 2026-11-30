"""Recognition settings stored in Mongo (`settings` collection, key=recognition)."""
from .db import get_db

PRESETS = {"strict": 0.45, "balanced": 0.40, "lenient": 0.363}

DEFAULTS = {
    "preset": "balanced",
    "match_threshold": 0.40,
    "second_best_gap": 0.05,
    "vote_window": 5,
    "vote_needed": 3,
    "min_face_px": 80,
    "det_score": 0.8,
    "liveness_enabled": True,
    "liveness_threshold": 0.35,
    "cooldown_sec": 120,
    "save_unknown": False,
    "language": "en",
    "blur_min": 40,
}

_cache: dict = {}


async def get_settings() -> dict:
    if not _cache:
        doc = await get_db().settings.find_one({"key": "recognition"})
        _cache.update({**DEFAULTS, **((doc or {}).get("value") or {})})
    return dict(_cache)


async def save_settings(patch: dict) -> dict:
    current = await get_settings()
    for k, v in patch.items():
        if k in DEFAULTS and v is not None:
            current[k] = type(DEFAULTS[k])(v) if not isinstance(DEFAULTS[k], bool) else bool(v)
    if "preset" in patch and patch["preset"] in PRESETS and "match_threshold" not in patch:
        current["match_threshold"] = PRESETS[patch["preset"]]
    await get_db().settings.update_one({"key": "recognition"}, {"$set": {"value": current}}, upsert=True)
    _cache.clear()
    _cache.update(current)
    return current
