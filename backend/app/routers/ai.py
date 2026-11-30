from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..ai import orchestrator, providers
from ..ai.agents import AGENTS
from ..db import get_db
from ..security import admin, operator
from ..utils import audit, clean, now_iso, oid

router = APIRouter(prefix="/api/ai")


@router.get("/config")
async def get_config(user=Depends(admin)):
    return providers.public_config(await providers.load_config())


@router.put("/config")
async def put_config(body: dict, user=Depends(admin)):
    cfg = await providers.save_config(body)
    await audit(user, "update_ai_config", "settings", "ai", f"provider={cfg['provider']}")
    return providers.public_config(cfg)


class TestIn(BaseModel):
    provider: str | None = None


@router.post("/test")
async def test(body: TestIn, user=Depends(admin)):
    return await providers.test(body.provider)


@router.get("/models")
async def models(provider: str = "", user=Depends(admin)):
    try:
        return {"models": await providers.list_models(provider or None)}
    except Exception as e:
        return {"models": [], "error": f"{e.__class__.__name__}: {e}"[:300]}


# ------------------------------------------------------------------ agents & memory

@router.get("/agents")
async def agents(user=Depends(operator)):
    return await orchestrator.list_agents()


class MemoryIn(BaseModel):
    text: str


@router.post("/agents/{key}/memory")
async def add_memory(key: str, body: MemoryIn, user=Depends(operator)):
    if key not in AGENTS:
        raise HTTPException(404, "Unknown agent")
    if not await orchestrator.add_memory(key, body.text, "manual"):
        raise HTTPException(400, "Memory too short or already known")
    return await orchestrator.get_agent(key)


@router.delete("/agents/{key}/memory/{mem_id}")
async def del_memory(key: str, mem_id: str, user=Depends(operator)):
    if key not in AGENTS:
        raise HTTPException(404, "Unknown agent")
    await orchestrator.delete_memory(key, mem_id)
    return await orchestrator.get_agent(key)


# ------------------------------------------------------------------ chats

def _chat_out(c: dict, full: bool = True) -> dict:
    out = {"id": str(c["_id"]), "title": c.get("title", "New chat"), "updated_at": c.get("updated_at"),
           "message_count": len(c.get("messages", []))}
    if full:
        out["summary"] = c.get("summary", "")
        out["messages"] = c.get("messages", [])
    return out


@router.get("/chats")
async def chats(user=Depends(operator)):
    cur = get_db().ai_chats.find({"user_id": str(user["_id"])}).sort("updated_at", -1)
    return [_chat_out(c, False) async for c in cur]


class ChatIn(BaseModel):
    title: str | None = None


@router.post("/chats")
async def new_chat(body: ChatIn, user=Depends(operator)):
    doc = {"title": body.title or "New chat", "user_id": str(user["_id"]), "messages": [], "summary": "",
           "created_at": now_iso(), "updated_at": now_iso()}
    res = await get_db().ai_chats.insert_one(doc)
    doc["_id"] = res.inserted_id
    return _chat_out(doc)


async def _own(cid: str, user: dict) -> dict:
    c = await get_db().ai_chats.find_one({"_id": oid(cid), "user_id": str(user["_id"])})
    if not c:
        raise HTTPException(404, "Chat not found")
    return c


@router.get("/chats/{cid}")
async def get_chat(cid: str, user=Depends(operator)):
    return _chat_out(await _own(cid, user))


@router.delete("/chats/{cid}")
async def delete_chat(cid: str, user=Depends(operator)):
    c = await _own(cid, user)
    await get_db().ai_chats.delete_one({"_id": c["_id"]})
    return {"ok": True}


class MessageIn(BaseModel):
    content: str


@router.post("/chats/{cid}/message")
async def send_message(cid: str, body: MessageIn, user=Depends(operator)):
    if not body.content.strip():
        raise HTTPException(400, "Empty message")
    c = await _own(cid, user)
    reply = await orchestrator.handle_message(c, body.content.strip())
    fresh = await get_db().ai_chats.find_one({"_id": c["_id"]})
    return {"message": reply, "title": fresh.get("title")}
