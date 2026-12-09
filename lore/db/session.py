"""Async engine / session factory built from settings (no global state)."""

import uuid

from sqlalchemy import select, text, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from lore.core.config import Settings
from lore.db.models import Conversation, Document, Workspace, utcnow


def create_engine_and_sessionmaker(
    settings: Settings,
) -> tuple[AsyncEngine, async_sessionmaker[AsyncSession]]:
    engine = create_async_engine(settings.database_url)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    return engine, session_factory


async def init_db(engine: AsyncEngine) -> None:
    from lore.db import models  # noqa: F401  (register mappings on Base.metadata)

    async with engine.begin() as conn:
        await conn.run_sync(models.Base.metadata.create_all)


# 历史 schema 捷径:SQLite ADD COLUMN 无法补 NOT NULL/FK,靠回填+新写入保证,
# 重建表时收紧。新库走 create_all / Alembic,不会走到这里(列已存在被吞掉)。
# - documents/conversations.workspace_id:工作区化之前的旧库,补列后由
#   ensure_default_workspace 回填进默认区
# - workspaces.user_id:账户化之前的旧库,NULL 即「共享默认区」语义
_LEGACY_COLUMNS = (
    ("documents", "workspace_id", "VARCHAR(36)"),
    ("conversations", "workspace_id", "VARCHAR(36)"),
    ("workspaces", "user_id", "VARCHAR(36)"),
)


async def ensure_workspace_columns(engine: AsyncEngine) -> None:
    for table, column, decl in _LEGACY_COLUMNS:
        try:
            async with engine.begin() as conn:
                await conn.execute(
                    text(f"ALTER TABLE {table} ADD COLUMN {column} {decl}")
                )
        except OperationalError as exc:
            lowered = str(exc).lower()
            # duplicate column = 已是新 schema;no such table = 更老的库,
            # 随后的 create_all 会带全列建表,两条都可安全吞掉
            if "duplicate column" not in lowered and "no such table" not in lowered:
                raise


async def ensure_default_workspace(session: AsyncSession) -> Workspace:
    result = await session.execute(select(Workspace).where(Workspace.is_default.is_(True)))
    ws = result.scalar_one_or_none()
    if ws is None:
        ws = Workspace(
            id=str(uuid.uuid4()), name="默认工作区", is_default=True, created_at=utcnow()
        )
        session.add(ws)
    for model in (Document, Conversation):
        await session.execute(
            update(model).where(model.workspace_id.is_(None)).values(workspace_id=ws.id)
        )
    await session.commit()
    return ws
