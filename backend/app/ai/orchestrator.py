"""Senior Developer orchestration: route -> consult specialists in parallel -> synthesise -> update memories.

Memory model
- Long-term agent memory: `ai_agents` documents {key, memory:[{id,text,source,created_at}], interactions}. After each
  exchange an extraction step stores new durable facts for every agent that took part (deduplicated, capped).
- Chat memory: `ai_chats` documents keep every message; the last messages are sent verbatim and older ones are
  compressed into a rolling `summary` that is always included.
"""
import asyncio
import difflib
import json
import uuid

from ..db import get_db
from ..utils import now_iso, today
from . import providers
from .agents import AGENTS, IMPLEMENTATION, knowledge_for, route_by_keywords

MAX_MEMORY = 60
RECENT_MESSAGES = 10


# ------------------------------------------------------------------ memory store

async def ensure_agents() -> None:
    db = get_db()
    for key in AGENTS:
        await db.ai_agents.update_one({"key": key}, {"$setOnInsert": {"key": key, "memory": [], "interactions": 0}}, upsert=True)


async def get_agent(key: str) -> dict:
    doc = await get_db().ai_agents.find_one({"key": key}) or {"memory": [], "interactions": 0}
    a = AGENTS[key]
    return {"key": key, "name": a["name"], "title": a["title"], "description": a["description"], "is_lead": a["is_lead"],
            "interactions": doc.get("interactions", 0), "memory": doc.get("memory", [])}


async def list_agents() -> list[dict]:
    return [await get_agent(k) for k in AGENTS]


async def add_memory(key: str, text: str, source: str = "manual") -> bool:
    text = " ".join(text.split())[:400]
    if len(text) < 4:
        return False
    db = get_db()
    doc = await db.ai_agents.find_one({"key": key}) or {"memory": []}
    mem = doc.get("memory", [])
    low = text.lower()
    for m in mem:
        if difflib.SequenceMatcher(None, m["text"].lower(), low).ratio() > 0.85:
            return False
    mem.append({"id": uuid.uuid4().hex[:12], "text": text, "source": source, "created_at": now_iso()})
    if len(mem) > MAX_MEMORY:  # drop the oldest automatic memories first
        autos = [i for i, m in enumerate(mem) if m["source"] == "auto"]
        mem.pop(autos[0] if autos else 0)
    await db.ai_agents.update_one({"key": key}, {"$set": {"memory": mem}}, upsert=True)
    return True


async def delete_memory(key: str, mem_id: str) -> None:
    await get_db().ai_agents.update_one({"key": key}, {"$pull": {"memory": {"id": mem_id}}})


def _memory_block(agent: dict) -> str:
    if not agent["memory"]:
        return "Your long-term memory is empty so far."
    return "Your long-term memory (facts learned from earlier conversations):\n" + "\n".join(
        f"- {m['text']}" for m in agent["memory"][-40:])


# ------------------------------------------------------------------ live snapshot

async def system_snapshot() -> str:
    db = get_db()
    try:
        d = today()
        org = await db.org.find_one({}) or {}
        groups = [g async for g in db.groups.find({}, {"name": 1, "mode": 1, "schedules": 1})]
        people = await db.people.count_documents({"active": True})
        enrolled = len(await db.face_templates.distinct("person_id"))
        by_status: dict = {}
        async for r in db.attendance.aggregate([{"$match": {"date": d}}, {"$group": {"_id": "$status", "n": {"$sum": 1}}}]):
            by_status[r["_id"]] = r["n"]
        outcomes: dict = {}
        async for r in db.recognition_log.aggregate([{"$match": {"ts": {"$gte": d}}}, {"$group": {"_id": "$outcome", "n": {"$sum": 1}}}]):
            outcomes[r["_id"]] = r["n"]
        settings = (await db.settings.find_one({"key": "recognition"}) or {}).get("value", {})
        return json.dumps({
            "organisation": org.get("name"), "today": d, "active_people": people, "people_with_face_enrolled": enrolled,
            "groups": [{"name": g["name"], "mode": g.get("mode"), "schedules": len(g.get("schedules", []))} for g in groups],
            "today_attendance_by_status": by_status, "today_recognition_outcomes": outcomes,
            "recognition_settings": {k: settings.get(k) for k in ("preset", "match_threshold", "liveness_enabled",
                                                                    "liveness_threshold", "cooldown_sec", "vote_needed", "vote_window")},
        }, default=str)
    except Exception as e:
        return f"(snapshot unavailable: {e})"


# ------------------------------------------------------------------ orchestration

def _history(chat: dict) -> list[dict]:
    msgs = chat.get("messages", [])[-RECENT_MESSAGES:]
    return [{"role": m["role"], "content": m["content"][:3000]} for m in msgs]


async def _route(question: str, chat: dict, cfg: dict) -> dict:
    roster = "\n".join(f"- {k}: {a['title']} — {a['description']}" for k, a in AGENTS.items() if not a["is_lead"])
    prompt = (
        "You are the Senior Developer deciding which specialists to consult for the user's latest message.\n"
        f"Specialists:\n{roster}\n\n"
        f"Conversation summary: {chat.get('summary') or '(none)'}\n"
        f"Latest user message: {question}\n\n"
        "Rules: consult 0 specialists for greetings/small talk or questions you can answer alone; 1-3 for technical or "
        "data questions. Give each consulted specialist a focused sub-question.\n"
        'Reply with JSON only: {"consult": [{"agent": "<key>", "question": "<sub-question>"}], "reason": "<short>"}'
    )
    try:
        raw = await providers.chat([{"role": "user", "content": prompt}], cfg, max_tokens=400, temperature=0)
        data = providers.extract_json(raw) or {}
        items = [c for c in data.get("consult", []) if isinstance(c, dict) and c.get("agent") in AGENTS and c["agent"] != "senior"]
        return {"consult": items[:3], "reason": data.get("reason", "")}
    except providers.LLMError:
        raise
    except Exception:
        keys = route_by_keywords(question)
        return {"consult": [{"agent": k, "question": question} for k in keys], "reason": "keyword routing"}


async def _ask_specialist(key: str, question: str, user_msg: str, chat: dict, snapshot: str, cfg: dict) -> dict:
    agent = await get_agent(key)
    a = AGENTS[key]
    system = (
        f"{a['persona']}\nYou work in the FaceAttend team under the Senior Developer (Arjun), who will combine your answer "
        "with others. Be concise, technical and specific (max ~250 words). Mention concrete files, settings or numbers.\n\n"
        f"{_memory_block(agent)}\n\n{IMPLEMENTATION}\n\nRelevant project document sections:\n{knowledge_for(key, 9000)}\n\n"
        f"Live system snapshot (JSON): {snapshot}"
    )
    msgs = [{"role": "system", "content": system}]
    if chat.get("summary"):
        msgs.append({"role": "system", "content": f"Conversation so far (summary): {chat['summary']}"})
    msgs.append({"role": "user", "content": f"User asked: {user_msg}\n\nSenior Developer asks you: {question}"})
    try:
        answer = await providers.chat(msgs, cfg, max_tokens=700)
    except providers.LLMError as e:
        answer = f"(unavailable: {e})"
    return {"key": key, "name": a["name"], "question": question, "answer": answer}


async def _extract_memories(user_msg: str, final: str, consulted: list[dict], cfg: dict) -> list[dict]:
    keys = ["senior"] + [c["key"] for c in consulted]
    prompt = (
        "Extract durable facts worth remembering long-term from this exchange, for each agent listed. Good memories: user "
        "preferences, decisions made, facts about the user's organisation/deployment, recurring problems and their fixes, "
        "agreed thresholds or settings. Do NOT store generic knowledge, greetings or one-off numbers. Each fact <= 25 words. "
        "Usually 0-2 facts per agent; empty lists are fine.\n"
        f"Agents: {', '.join(keys)}\n\nUser: {user_msg}\n\nFinal answer: {final[:2500]}\n\n"
        + "".join(f"\n[{c['key']}] {c['answer'][:1200]}" for c in consulted)
        + '\n\nReply with JSON only, e.g. {"senior": ["..."], "vision": []}'
    )
    try:
        raw = await providers.chat([{"role": "user", "content": prompt}], cfg, max_tokens=400, temperature=0)
        data = providers.extract_json(raw)
    except Exception:
        return []
    updates = []
    if isinstance(data, dict):
        for k, facts in data.items():
            if k not in keys or not isinstance(facts, list):
                continue
            for f in facts[:3]:
                if isinstance(f, str) and await add_memory(k, f, "auto"):
                    updates.append({"agent": k, "text": f})
    return updates


async def _maybe_summarise(chat_id, chat: dict, cfg: dict) -> None:
    msgs = chat.get("messages", [])
    if len(msgs) <= RECENT_MESSAGES or len(msgs) % 4 != 0:
        return
    older = msgs[:-RECENT_MESSAGES]
    text = "\n".join(f"{m['role']}: {m['content'][:800]}" for m in older[-20:])
    prompt = (f"Existing summary: {chat.get('summary') or '(none)'}\n\nOlder messages:\n{text}\n\n"
              "Write an updated summary of the conversation (max 150 words) keeping decisions, facts and open questions.")
    try:
        s = await providers.chat([{"role": "user", "content": prompt}], cfg, max_tokens=300, temperature=0)
        await get_db().ai_chats.update_one({"_id": chat_id}, {"$set": {"summary": s}})
    except Exception:
        pass


async def handle_message(chat: dict, user_msg: str) -> dict:
    db = get_db()
    cfg = await providers.load_config()
    snapshot = await system_snapshot()
    user_entry = {"role": "user", "content": user_msg, "created_at": now_iso()}

    try:
        plan = await _route(user_msg, chat, cfg)
    except providers.LLMError as e:
        reply = {"role": "assistant", "agent": "senior", "content": f"⚠️ I could not reach the AI model.\n\n{e}",
                 "consulted": [], "memory_updates": [], "created_at": now_iso()}
        await db.ai_chats.update_one({"_id": chat["_id"]}, {"$push": {"messages": {"$each": [user_entry, reply]}},
                                                             "$set": {"updated_at": now_iso()}})
        return reply

    consulted = await asyncio.gather(*[
        _ask_specialist(c["agent"], c.get("question") or user_msg, user_msg, chat, snapshot, cfg) for c in plan["consult"]
    ])

    senior = await get_agent("senior")
    system = (
        f"{AGENTS['senior']['persona']}\n\n{_memory_block(senior)}\n\n{IMPLEMENTATION}\n\n"
        f"Project document (key sections):\n{knowledge_for('senior', 12000)}\n\nLive system snapshot (JSON): {snapshot}\n\n"
        "Answer in Markdown. When specialists were consulted, merge their input into one coherent answer (credit them "
        "briefly, e.g. 'Meera (CV) notes…'), resolve conflicts, and finish with concrete next steps when useful."
    )
    msgs = [{"role": "system", "content": system}]
    if chat.get("summary"):
        msgs.append({"role": "system", "content": f"Earlier conversation summary: {chat['summary']}"})
    msgs += _history(chat)
    if consulted:
        notes = "\n\n".join(f"### {c['name']}\nQ: {c['question']}\nA: {c['answer']}" for c in consulted)
        msgs.append({"role": "system", "content": f"Specialist reports for the next user message:\n{notes}"})
    msgs.append({"role": "user", "content": user_msg})
    try:
        final = await providers.chat(msgs, cfg)
    except providers.LLMError as e:
        final = f"⚠️ Model error: {e}"

    updates = await _extract_memories(user_msg, final, list(consulted), cfg)
    for k in ["senior"] + [c["key"] for c in consulted]:
        await db.ai_agents.update_one({"key": k}, {"$inc": {"interactions": 1}}, upsert=True)

    reply = {"role": "assistant", "agent": "senior", "content": final,
             "consulted": [{"key": c["key"], "name": c["name"], "question": c["question"], "answer": c["answer"]} for c in consulted],
             "memory_updates": updates, "created_at": now_iso()}
    title = chat.get("title")
    if not title or title == "New chat":
        title = (user_msg[:48] + "…") if len(user_msg) > 48 else user_msg
    await db.ai_chats.update_one({"_id": chat["_id"]}, {"$push": {"messages": {"$each": [user_entry, reply]}},
                                                         "$set": {"updated_at": now_iso(), "title": title}})
    fresh = await db.ai_chats.find_one({"_id": chat["_id"]})
    asyncio.create_task(_maybe_summarise(chat["_id"], fresh, cfg))
    return reply
