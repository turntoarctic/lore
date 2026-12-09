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


async def ensure_workspace_columns(engine: AsyncEngine) -> None:
    # shortcut: SQLite ADD COLUMN 无法补 NOT NULL,靠回填+新写入保证,重建表时收紧
    for table in ("documents", "conversations"):
        try:
            async with engine.begin() as conn:
                await conn.execute(
                    text(f"ALTER TABLE {table} ADD COLUMN workspace_id VARCHAR(36)")
                )
        except OperationalError as exc:
            if "duplicate column" not in str(exc).lower():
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
