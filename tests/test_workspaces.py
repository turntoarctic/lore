"""Workspace 模型 + 默认区 + 旧库补列(Task 2)+ knowledge 域隔离(Task 4)。"""

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy import text

from lore.core.config import Settings
from lore.db.models import Workspace
from lore.db.session import ensure_default_workspace, ensure_workspace_columns, init_db
from lore.knowledge import service as knowledge_service
from lore.rag.embeddings import HashingEmbedder
from lore.rag.vectorstore import InMemoryVectorStore


@pytest.fixture
async def session(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'knowledge.db'}")
    await init_db(engine)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as s:
        yield s
    await engine.dispose()


async def _add_workspace(session, ws_id: str) -> None:
    session.add(Workspace(id=ws_id, name=ws_id))
    await session.commit()


async def test_workspace_scoped_upload_and_list(session) -> None:
    await _add_workspace(session, "ws-a")
    await _add_workspace(session, "ws-b")
    store = InMemoryVectorStore()
    embedder = HashingEmbedder()

    doc = await knowledge_service.upload_document(
        session,
        store=store,
        embedder=embedder,
        settings=Settings(),
        workspace_id="ws-a",
        filename="a.txt",
        content="hello workspace",
    )
    assert doc.workspace_id == "ws-a"
    assert doc.chunk_count >= 1

    listed_a = await knowledge_service.list_documents(session, "ws-a")
    assert [d.id for d in listed_a] == [doc.id]

    listed_b = await knowledge_service.list_documents(session, "ws-b")
    assert listed_b == []


async def test_delete_never_crosses_workspaces(session) -> None:
    await _add_workspace(session, "ws-a")
    await _add_workspace(session, "ws-b")
    store = InMemoryVectorStore()
    embedder = HashingEmbedder()
    common = dict(store=store, embedder=embedder, settings=Settings())

    doc = await knowledge_service.upload_document(
        session, workspace_id="ws-a", filename="a.txt", content="hello workspace", **common
    )

    # 不存在 → False
    assert (
        await knowledge_service.delete_document(
            session, store=store, doc_id="missing", workspace_id="ws-a"
        )
        is False
    )
    # 跨区删除被拒:False 且行还在
    assert (
        await knowledge_service.delete_document(
            session, store=store, doc_id=doc.id, workspace_id="ws-b"
        )
        is False
    )
    assert [d.id for d in await knowledge_service.list_documents(session, "ws-a")] == [doc.id]

    # 本区删除成功
    assert (
        await knowledge_service.delete_document(
            session, store=store, doc_id=doc.id, workspace_id="ws-a"
        )
        is True
    )
    assert await knowledge_service.list_documents(session, "ws-a") == []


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
