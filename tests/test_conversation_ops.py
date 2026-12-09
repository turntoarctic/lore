"""Conversation rename/delete + auto title (session-list interactions)."""

from datetime import datetime, timedelta, timezone

from lore.db.models import Conversation, Message

_T = datetime(2026, 1, 1, tzinfo=timezone.utc)


async def _make_conversation(app, default_wid, cid, title=None):
    async with app.state.session_factory() as session:
        session.add(Conversation(id=cid, workspace_id=default_wid, created_at=_T, title=title))
        await session.commit()
    async with app.state.session_factory() as session:
        session.add(
            Message(
                id=cid + "-m0",
                conversation_id=cid,
                role="user",
                content="hello there",
                created_at=_T,
            )
        )
        await session.commit()


async def test_rename_conversation_scoped(app, client, default_wid, auth, auth_bob) -> None:
    await _make_conversation(app, default_wid, "c-rename")
    base = f"/api/workspaces/{default_wid}/conversations"

    renamed = await client.patch(base + "/c-rename", json={"title": "  考研真题讨论  "}, headers=auth)
    assert renamed.status_code == 200
    body = renamed.json()
    assert body["title"] == "考研真题讨论"  # 去首尾空白

    # alice 建个人区放一条会话,bob 不能改(个人区 404,存在性不泄露)
    personal = await client.post("/api/workspaces", json={"name": "alice-zone"}, headers=auth)
    personal_wid = personal.json()["id"]
    await _make_conversation(app, personal_wid, "c-secret")
    bob_base = f"/api/workspaces/{personal_wid}/conversations"
    assert (
        await client.patch(bob_base + "/c-secret", json={"title": "x"}, headers=auth_bob)
    ).status_code == 404

    # 空标题 → 回退 None

    # 空标题 → 回退 None
    blank = await client.patch(base + "/c-rename", json={"title": "   "}, headers=auth)
    assert blank.status_code == 200
    assert blank.json()["title"] is None


async def test_delete_conversation_removes_messages_and_scopes(app, client, default_wid, auth) -> None:
    await _make_conversation(app, default_wid, "c-del")
    base = f"/api/workspaces/{default_wid}/conversations"

    deleted = await client.delete(base + "/c-del", headers=auth)
    assert deleted.status_code == 204
    assert deleted.content == b""

    # 消息级联清除、列表里消失、再次删除 404
    async with app.state.session_factory() as session:
        from sqlalchemy import select

        left = (
            await session.execute(
                select(Message).where(Message.conversation_id == "c-del")
            )
        ).scalars().all()
    assert left == []
    assert (await client.get(base, headers=auth)).json()["items"] == []
    assert (await client.delete(base + "/c-del", headers=auth)).status_code == 404


async def test_chat_auto_titles_first_message(app, client, default_wid, auth) -> None:
    from fakes import FakeLLMProvider, parse_sse

    app.state.provider = FakeLLMProvider()
    response = await client.post(
        f"/api/workspaces/{default_wid}/chat",
        json={"message": "帮我把这道 408 真题讲一遍", "conversation_id": None, "use_rag": False},
        headers=auth,
    )
    assert response.status_code == 200
    cid = next(e for e in parse_sse(response.text) if e["type"] == "done")["conversation_id"]

    listed = await client.get(
        f"/api/workspaces/{default_wid}/conversations", headers=auth
    )
    items = listed.json()["items"]
    assert items[0]["id"] == cid
    assert items[0]["title"] == "帮我把这道 408 真题讲一遍"


async def test_title_truncated_to_limit(app, client, default_wid, auth) -> None:
    from fakes import FakeLLMProvider, parse_sse
    from lore.chat.service import TITLE_MAX_CHARS

    app.state.provider = FakeLLMProvider()
    long_message = "很长的第一句话" * 30
    response = await client.post(
        f"/api/workspaces/{default_wid}/chat",
        json={"message": long_message, "conversation_id": None, "use_rag": False},
        headers=auth,
    )
    cid = next(e for e in parse_sse(response.text) if e["type"] == "done")["conversation_id"]
    listed = await client.get(
        f"/api/workspaces/{default_wid}/conversations", headers=auth
    )
    row = next(item for item in listed.json()["items"] if item["id"] == cid)
    assert len(row["title"]) == TITLE_MAX_CHARS