"""Workspace 模型 + 默认区 + 旧库补列(Task 2)。"""

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy import text

from lore.db.session import ensure_default_workspace, ensure_workspace_columns, init_db


@pytest.mark.skip("router in task 6")
async def test_default_workspace_created(app, client):
    resp = await client.get("/api/workspaces")
    assert resp.status_code == 200
    items = resp.json()["items"]
    assert any(w["is_default"] for w in items)


async def test_legacy_db_gets_column_and_backfill(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'legacy.db'}")
    # 裸 SQL 造旧库:documents/conversations 均无 workspace_id 列 + 一行存量数据
    async with engine.begin() as conn:
        await conn.execute(text(
            "CREATE TABLE documents ("
            "id VARCHAR(36) PRIMARY KEY, filename VARCHAR(512), content TEXT, "
            "chunk_count INTEGER, created_at DATETIME)"
        ))
        await conn.execute(text(
            "CREATE TABLE conversations ("
            "id VARCHAR(36) PRIMARY KEY, created_at DATETIME)"
        ))
        await conn.execute(text(
            "INSERT INTO documents (id, filename, content, chunk_count) "
            "VALUES ('legacy-doc', 'old.txt', 'hello', 3)"
        ))

    await ensure_workspace_columns(engine)
    await ensure_workspace_columns(engine)  # 重复列必须被吞掉,不炸第二次
    await init_db(engine)

    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    async with session_factory() as session:
        ws = await ensure_default_workspace(session)
    async with session_factory() as session:
        row = (
            await session.execute(
                text("SELECT workspace_id FROM documents WHERE id = 'legacy-doc'")
            )
        ).scalar_one()
    assert row == ws.id
    await engine.dispose()
