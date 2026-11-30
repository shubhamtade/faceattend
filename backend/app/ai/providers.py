"""OpenAI-compatible LLM providers: NVIDIA NIM (cloud), Ollama (local), vLLM (local/server)."""
import json
import re
import time

import httpx

from .. import config
from ..db import get_db
from ..security import decrypt_str, encrypt_str

DEFAULT_AI = {
    "provider": "nvidia",
    "temperature": 0.3,
    "max_tokens": 1500,
    "providers": {
        "nvidia": {"base_url": "https://integrate.api.nvidia.com/v1", "model": "meta/llama-3.3-70b-instruct", "api_key_enc": ""},
        "ollama": {"base_url": "http://localhost:11434/v1", "model": "llama3.1:8b", "api_key_enc": ""},
        "vllm": {"base_url": "http://localhost:8001/v1", "model": "meta-llama/Llama-3.1-8B-Instruct", "api_key_enc": ""},
    },
}


async def load_config() -> dict:
    doc = await get_db().settings.find_one({"key": "ai"})
    cfg = json.loads(json.dumps(DEFAULT_AI))
    if doc and doc.get("value"):
        v = doc["value"]
        for k in ("provider", "temperature", "max_tokens"):
            if k in v:
                cfg[k] = v[k]
        for name, p in (v.get("providers") or {}).items():
            cfg["providers"].setdefault(name, {}).update(p)
    return cfg


async def save_config(patch: dict) -> dict:
    cfg = await load_config()
    if patch.get("provider") in cfg["providers"]:
        cfg["provider"] = patch["provider"]
    if patch.get("temperature") is not None:
        cfg["temperature"] = max(0.0, min(2.0, float(patch["temperature"])))
    if patch.get("max_tokens") is not None:
        cfg["max_tokens"] = max(64, min(8192, int(patch["max_tokens"])))
    for name, p in (patch.get("providers") or {}).items():
        if name not in cfg["providers"]:
            continue
        tgt = cfg["providers"][name]
        if p.get("base_url"):
            tgt["base_url"] = p["base_url"].strip().rstrip("/")
        if p.get("model"):
            tgt["model"] = p["model"].strip()
        if p.get("api_key"):
            tgt["api_key_enc"] = encrypt_str(p["api_key"].strip())
        if p.get("clear_api_key"):
            tgt["api_key_enc"] = ""
    await get_db().settings.update_one({"key": "ai"}, {"$set": {"value": cfg}}, upsert=True)
    return cfg


def public_config(cfg: dict) -> dict:
    return {
        "provider": cfg["provider"], "temperature": cfg["temperature"], "max_tokens": cfg["max_tokens"],
        "providers": {n: {"base_url": p["base_url"], "model": p["model"],
                          "api_key_set": bool(p.get("api_key_enc")) or (n == "nvidia" and bool(config.NVIDIA_API_KEY))}
                      for n, p in cfg["providers"].items()},
    }


def _key(cfg: dict, name: str) -> str:
    p = cfg["providers"][name]
    key = decrypt_str(p["api_key_enc"]) if p.get("api_key_enc") else ""
    if not key and name == "nvidia":
        key = config.NVIDIA_API_KEY
    return key


class LLMError(Exception):
    pass


async def chat(messages: list[dict], cfg: dict | None = None, provider: str | None = None,
               max_tokens: int | None = None, temperature: float | None = None, json_mode: bool = False) -> str:
    cfg = cfg or await load_config()
    name = provider or cfg["provider"]
    p = cfg["providers"][name]
    headers = {"Content-Type": "application/json"}
    key = _key(cfg, name)
    if key:
        headers["Authorization"] = f"Bearer {key}"
    elif name == "nvidia":
        raise LLMError("NVIDIA API key is not set. Add it in Settings → AI Models.")
    body = {"model": p["model"], "messages": messages,
            "temperature": cfg["temperature"] if temperature is None else temperature,
            "max_tokens": max_tokens or cfg["max_tokens"], "stream": False}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=10.0)) as client:
            r = await client.post(f"{p['base_url']}/chat/completions", headers=headers, json=body)
    except httpx.HTTPError as e:
        raise LLMError(f"Cannot reach {name} at {p['base_url']}: {e.__class__.__name__}")
    if r.status_code >= 400:
        raise LLMError(f"{name} error {r.status_code}: {r.text[:300]}")
    try:
        msg = r.json()["choices"][0]["message"]
        content = msg.get("content") or msg.get("reasoning_content") or ""
    except Exception:
        raise LLMError(f"Unexpected response from {name}: {r.text[:300]}")
    # strip <think> blocks from reasoning models
    return re.sub(r"<think>.*?</think>", "", content, flags=re.S).strip()


async def list_models(provider: str | None = None) -> list[str]:
    cfg = await load_config()
    name = provider or cfg["provider"]
    p = cfg["providers"][name]
    headers = {}
    key = _key(cfg, name)
    if key:
        headers["Authorization"] = f"Bearer {key}"
    async with httpx.AsyncClient(timeout=20.0) as client:
        r = await client.get(f"{p['base_url']}/models", headers=headers)
        r.raise_for_status()
        data = r.json()
    items = data.get("data") or data.get("models") or []
    return sorted({(m.get("id") or m.get("name")) for m in items if isinstance(m, dict)} - {None})


async def test(provider: str | None = None) -> dict:
    t = time.perf_counter()
    try:
        reply = await chat([{"role": "user", "content": "Reply with exactly: FaceAttend AI is connected."}],
                           provider=provider, max_tokens=30, temperature=0)
        return {"ok": True, "reply": reply, "latency_ms": int((time.perf_counter() - t) * 1000)}
    except LLMError as e:
        return {"ok": False, "error": str(e), "latency_ms": int((time.perf_counter() - t) * 1000)}


def extract_json(text: str):
    """Best-effort JSON extraction from an LLM reply."""
    text = text.strip()
    m = re.search(r"```(?:json)?\s*(.*?)```", text, flags=re.S)
    if m:
        text = m.group(1)
    for opener, closer in (("{", "}"), ("[", "]")):
        s, e = text.find(opener), text.rfind(closer)
        if s != -1 and e > s:
            try:
                return json.loads(text[s:e + 1])
            except Exception:
                continue
    return None
