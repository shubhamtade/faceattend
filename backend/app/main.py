import logging
from contextlib import asynccontextmanager
from logging.handlers import RotatingFileHandler

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import config
from .ai.orchestrator import ensure_agents
from .db import ensure_indexes, get_db, ping
from .routers import ai, attendance, backup, groups, live, people, reports, system
from .services.faces import reload_index
from .utils import set_tz
from .vision.engine import engine

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s",
                    handlers=[logging.StreamHandler(),
                              RotatingFileHandler(config.DATA_DIR / "logs" / "engine.log", maxBytes=2_000_000, backupCount=5,
                                                  encoding="utf-8")])
log = logging.getLogger("faceattend")


@asynccontextmanager
async def lifespan(app: FastAPI):
    engine.load()
    if await ping():
        await ensure_indexes()
        await ensure_agents()
        org = await get_db().org.find_one({})
        if org:
            set_tz(org.get("timezone", "Asia/Kolkata"))
        # retention: recognition logs older than 90 days are removed (design doc §11)
        from datetime import timedelta
        from .utils import now
        cutoff = (now() - timedelta(days=90)).isoformat()
        await get_db().recognition_log.delete_many({"ts": {"$lt": cutoff}})
        n = await reload_index()
        log.info("Loaded %d face templates", n)
    else:
        log.error("MongoDB not reachable at %s", config.MONGO_URI)
    yield


app = FastAPI(title="FaceAttend API", version=config.VERSION, lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

for r in (system, groups, people, attendance, live, reports, backup, ai):
    app.include_router(r.router)


@app.exception_handler(Exception)
async def unhandled(request, exc):
    log.exception("Unhandled error on %s", request.url.path)
    return JSONResponse(status_code=500, content={"detail": f"Server error: {exc.__class__.__name__}: {exc}"})


# Serve the built React app (single-port deployment / Electron)
if config.FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=config.FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    async def spa(path: str):
        f = config.FRONTEND_DIST / path
        if path and f.is_file():
            return FileResponse(f)
        return FileResponse(config.FRONTEND_DIST / "index.html")
