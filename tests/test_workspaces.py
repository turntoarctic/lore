"""Workspace 模型 + 默认区 + 旧库补列(Task 2)+ knowledge 域隔离(Task 4)+ 路由(Task 6)。"""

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

    # 被拒的删除不得动向量库:ws-a 里 chunk 仍然检索得到
    (query_vector,) = await embedder.embed(["hello workspace"])
    assert store.search(query_vector, k=4, workspace_id="ws-a"), (
        "refused delete must not strip the doc's chunks from the store"
    )

    # 本区删除成功
    assert (
        await knowledge_service.delete_document(
            session, store=store, doc_id=doc.id, workspace_id="ws-a"
        )
        is True
    )
    assert await knowledge_service.list_documents(session, "ws-a") == []


async def test_default_workspace_created(app, client, auth):
    resp = await client.get("/api/workspaces", headers=auth)
    assert resp.status_code == 200
    items = resp.json()["items"]
    defaults = [w for w in items if w["is_default"]]
    assert len(defaults) == 1
    assert defaults[0]["name"] == "默认工作区"
    assert defaults[0]["id"]
    assert defaults[0]["created_at"]
    assert defaults[0]["user_id"] is None  # 内置默认区:共享兜底,无 owner


async def test_workspace_crud_router(app, client, auth):
    # create → 201 + appears in listing alongside the untouched default
    created = await client.post("/api/workspaces", json={"name": "ws-x"}, headers=auth)
    assert created.status_code == 201
    body = created.json()
    assert body["name"] == "ws-x"
    assert body["is_default"] is False
    assert body["user_id"] == "u-alice"  # 个人区挂 owner
    assert body["id"]

    items = (await client.get("/api/workspaces", headers=auth)).json()["items"]
    assert any(w["id"] == body["id"] and w["name"] == "ws-x" for w in items)

    wid = body["id"]

    # default delete refused → 400
    default_id = next(w["id"] for w in items if w["is_default"])
    resp = await client.delete(f"/api/workspaces/{default_id}", headers=auth)
    assert resp.status_code == 400
    assert resp.json() == {"detail": "default workspace cannot be deleted"}

    # non-empty delete refused → 400
    upload = await client.post(
        f"/api/workspaces/{wid}/documents",
        files={"file": ("a.txt", b"hello workspace", "text/plain")},
        headers=auth,
    )
    assert upload.status_code == 201
    resp = await client.delete(f"/api/workspaces/{wid}", headers=auth)
    assert resp.status_code == 400
    assert resp.json() == {"detail": "workspace not empty"}

    # empty again → 204, gone from listing
    doc_id = upload.json()["id"]
    deleted = await client.delete(f"/api/workspaces/{wid}/documents/{doc_id}", headers=auth)
    assert deleted.status_code == 204
    resp = await client.delete(f"/api/workspaces/{wid}", headers=auth)
    assert resp.status_code == 204
    assert resp.content == b""
    items = (await client.get("/api/workspaces", headers=auth)).json()["items"]
    assert all(w["id"] != wid for w in items)


async def test_nested_routes_unknown_workspace_404(client, auth):
    wid = "no-such-workspace"
    for method, url in (
        ("GET", f"/api/workspaces/{wid}/documents"),
        ("DELETE", f"/api/workspaces/{wid}/documents/some-doc"),
        ("POST", f"/api/workspaces/{wid}/chat"),
        ("POST", f"/api/workspaces/{wid}/research"),
    ):
        resp = await client.request(
            method, url, json={"message": "hi", "question": "q"}, headers=auth
        )
        assert resp.status_code == 404, f"{method} {url}"
        assert resp.json() == {"detail": "workspace not found"}


async def test_business_routes_require_auth(client):
    """业务路由一律 401 先于任何域逻辑(get_workspace_or_404 链上 get_current_user)。"""
    for method, url in (
        ("GET", "/api/workspaces"),
        ("POST", "/api/workspaces"),
        ("GET", "/api/workspaces/some-wid/documents"),
        ("POST", "/api/workspaces/some-wid/chat"),
        ("GET", "/api/workspaces/some-wid/conversations"),
    ):
        resp = await client.request(method, url, json={"message": "hi", "name": "n"})
        assert resp.status_code == 401, f"{method} {url}"
        assert resp.json() == {"detail": "not authenticated"}


async def test_personal_workspaces_are_private_per_user(client, auth, auth_bob):
    # alice 建个人区
    created = await client.post("/api/workspaces", json={"name": "alice-zone"}, headers=auth)
    assert created.status_code == 201
    wid = created.json()["id"]

    # bob 的列表:默认区在,alice 的个人区不可见
    bob_items = (await client.get("/api/workspaces", headers=auth_bob)).json()["items"]
    assert all(w["id"] != wid for w in bob_items)
    default_id = next(w["id"] for w in bob_items if w["is_default"])

    # alice 的列表:自己的区 + 共享默认区
    alice_items = (await client.get("/api/workspaces", headers=auth)).json()["items"]
    assert {w["id"] for w in alice_items} == {wid, default_id}

    # bob 直连 alice 的区 → 404(存在性不泄露)
    resp = await client.get(f"/api/workspaces/{wid}/documents", headers=auth_bob)
    assert resp.status_code == 404
    assert resp.json() == {"detail": "workspace not found"}
    # bob 删不掉 alice 的区
    assert (await client.delete(f"/api/workspaces/{wid}", headers=auth_bob)).status_code == 404

    # 默认区是共享兜底:双方都可用
    up = await client.post(
        f"/api/workspaces/{default_id}/documents",
        files={"file": ("bob.txt", b"bob doc", "text/plain")},
        headers=auth_bob,
    )
    assert up.status_code == 201
    listed = await client.get(f"/api/workspaces/{default_id}/documents", headers=auth)
    assert [d["id"] for d in listed.json()["items"]] == [up.json()["id"]]


async def test_flat_routes_are_gone(client):
    assert (await client.post("/api/chat", json={"message": "hi"})).status_code == 404
    assert (await client.get("/api/documents")).status_code == 404
    assert (await client.post("/api/research", json={"question": "q"})).status_code == 404


async def test_legacy_db_gets_column_and_backfill(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'legacy.db'}")
    # 裸 SQL 造旧库:documents/conversations 均无 workspace_id 列 + 各一行存量数据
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
        await conn.execute(text("INSERT INTO conversations (id) VALUES ('legacy-conv')"))

    await ensure_workspace_columns(engine)
    await ensure_workspace_columns(engine)  # 重复列必须被吞掉,不炸第二次
    await init_db(engine)

    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    async with session_factory() as session:
        ws = await ensure_default_workspace(session)
    assert ws.is_default is True
    assert ws.name == "默认工作区"
    async with session_factory() as session:
        doc_ws = (
            await session.execute(
                text("SELECT workspace_id FROM documents WHERE id = 'legacy-doc'")
            )
        ).scalar_one()
        conv_ws = (
            await session.execute(
                text("SELECT workspace_id FROM conversations WHERE id = 'legacy-conv'")
            )
        ).scalar_one()
    assert doc_ws == ws.id
    assert conv_ws == ws.id
    await engine.dispose()
