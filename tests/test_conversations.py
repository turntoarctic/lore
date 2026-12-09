"""Conversations API: history list + message restore, workspace-scoped."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from lore.chat.service import get_conversation_messages, list_conversations
from lore.core.config import Settings
from lore.db.models import Conversation, Message, Workspace
from lore.db.session import init_db

_T = datetime(2026, 1, 1, tzinfo=timezone.utc)  # 只需单调可比,固定 UTC 即可


@pytest.fixture
async def factory(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'conv.db'}")
    await init_db(engine)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        session.add(Workspace(id="ws-a", name="a"))
        session.add(Workspace(id="ws-b", name="b"))
        await session.commit()
    yield factory
    await engine.dispose()


async def _seed_conversation(factory, cid, workspace_id, messages, at=_T):
    async with factory() as session:
        session.add(Conversation(id=cid, workspace_id=workspace_id, created_at=at))
        await session.commit()
    async with factory() as session:
        for i, (role, content) in enumerate(messages):
            session.add(
                Message(
                    id=f"{cid}-m{i}",
                    conversation_id=cid,
                    role=role,
                    content=content,
                    created_at=_T.replace(microsecond=i),
                )
            )
        await session.commit()


async def test_list_conversations_scoped_and_latest_first(factory) -> None:
    await _seed_conversation(factory, "old-a", "ws-a", [("user", "hi")], at=_T)
    await _seed_conversation(factory, "new-a", "ws-a", [("user", "again")], at=_T + timedelta(seconds=30))
    await _seed_conversation(factory, "foreign-b", "ws-b", [("user", "elsewhere")], at=_T + timedelta(seconds=60))

    async with factory() as session:
        rows = await list_conversations(session, "ws-a")
    assert [c.id for c in rows] == ["new-a", "old-a"]  # latest first, ws-b 不可见


async def test_get_messages_oldest_first_and_foreign_workspace_none(factory) -> None:
    await _seed_conversation(
        factory, "conv-a", "ws-a", [("user", "first"), ("assistant", "second")]
    )

    async with factory() as session:
        messages = await get_conversation_messages(session, "ws-a", "conv-a")
    assert [(m.role, m.content) for m in messages] == [
        ("user", "first"),
        ("assistant", "second"),
    ]

    # 跨区读取被拒:返回 None(与续聊防御同一规则)
    async with factory() as session:
        assert await get_conversation_messages(session, "ws-b", "conv-a") is None
        assert await get_conversation_messages(session, "ws-a", "missing") is None


async def test_conversation_endpoints_scoped(app, client, default_wid, auth) -> None:
    async with app.state.session_factory() as session:
        session.add(Conversation(id="c-keep", workspace_id=default_wid, created_at=_T))
        session.add(Conversation(id="c-far", workspace_id="other-ws", created_at=_T))
        await session.commit()
    async with app.state.session_factory() as session:
        session.add(
            Message(
                id="c-keep-m0",
                conversation_id="c-keep",
                role="user",
                content="hello there",
                created_at=_T,
            )
        )
        await session.commit()

    # 列表:默认区只见自己的会话
    listed = await client.get(f"/api/workspaces/{default_wid}/conversations", headers=auth)
    assert listed.status_code == 200
    assert [c["id"] for c in listed.json()["items"]] == ["c-keep"]

    # 消息恢复:顺序 + 字段
    restored = await client.get(
        f"/api/workspaces/{default_wid}/conversations/c-keep/messages", headers=auth
    )
    assert restored.status_code == 200
    items = restored.json()["items"]
    assert len(items) == 1
    assert items[0]["role"] == "user"
    assert items[0]["content"] == "hello there"
    assert items[0]["created_at"]

    # 跨区会话 id -> 404;不存在的会话 -> 404
    base = f"/api/workspaces/{default_wid}/conversations"
    assert (await client.get(f"{base}/c-far/messages", headers=auth)).status_code == 404
    assert (await client.get(f"{base}/missing/messages", headers=auth)).status_code == 404
