from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
from pymongo import ASCENDING, DESCENDING

from . import config

_client: AsyncIOMotorClient | None = None


def get_db() -> AsyncIOMotorDatabase:
    global _client
    if _client is None:
        _client = AsyncIOMotorClient(config.MONGO_URI, serverSelectionTimeoutMS=4000)
    return _client[config.DB_NAME]


async def ping() -> bool:
    try:
        await get_db().command("ping")
        return True
    except Exception:
        return False


async def ensure_indexes() -> None:
    db = get_db()
    await db.users.create_index("username", unique=True)
    await db.people.create_index("code", unique=True)
    await db.people.create_index("group_id")
    await db.face_templates.create_index("person_id")
    await db.attendance.create_index(
        [("person_id", ASCENDING), ("date", ASCENDING), ("session_label", ASCENDING)], unique=True
    )
    await db.attendance.create_index([("date", ASCENDING), ("group_id", ASCENDING)])
    await db.recognition_log.create_index([("ts", DESCENDING)])
    await db.audit_log.create_index([("at", DESCENDING)])
    await db.ai_chats.create_index([("updated_at", DESCENDING)])
    await db.settings.create_index("key", unique=True)
