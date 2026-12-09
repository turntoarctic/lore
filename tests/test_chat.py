import uuid
from datetime import timedelta

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from fakes import FakeLLMProvider, FakeToolLLMProvider, parse_sse
from lore.chat.service import (
    delete_message_from,
    edit_user_message,
    starter_suggestions,
    stream_chat,
)
from lore.core.config import Settings
from lore.db.models import Conversation, Message, Workspace, utcnow
from lore.db.session import init_db
from lore.knowledge.service import upload_document
from lore.rag.embeddings import HashingEmbedder
from lore.rag.vectorstore import InMemoryVectorStore

LEAK_DOC = "The sky is blue on a clear day.\n\nRainbows appear when sunlight refracts."


async def _make_env(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'chat.db'}")
    await init_db(engine)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        session.add(Workspace(id="ws-a", name="a"))
        session.add(Workspace(id="ws-b", name="b"))
        await session.commit()
    return factory, InMemoryVectorStore(), HashingEmbedder()


async def test_chat_streams_tokens_and_done(app, client, default_wid, auth) -> None:
    app.state.provider = FakeLLMProvider()

    response = await client.post(
        f"/api/workspaces/{default_wid}/chat",
        json={"message": "Hi there", "conversation_id": None, "use_rag": False},
        headers=auth,
    )
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")

    events = parse_sse(response.text)
    tokens = [event for event in events if event["type"] == "token"]
    done = [event for event in events if event["type"] == "done"]

    assert len(tokens) >= 1
    assert tokens[0]["content"]
    assert len(done) == 1
    assert done[0]["conversation_id"]
    assert done[0]["message_id"]

    types = [event["type"] for event in events]
    assert "citations" not in types
    assert types.index("token") < types.index("done")


async def test_chat_runs_tool_loop_offline(app, client, default_wid, auth) -> None:
    provider = FakeToolLLMProvider()
    app.state.provider = provider

    response = await client.post(
        f"/api/workspaces/{default_wid}/chat",
        json={"message": "search for things"},
        headers=auth,
    )
    assert response.status_code == 200
    events = parse_sse(response.text)
    types = [event["type"] for event in events]

    assert types.count("tool_call") == 1
    assert types.count("tool_result") == 1
    assert events[types.index("tool_call")]["name"] == "search_documents"
    assert types.index("tool_result") < types.index("done")
    assert provider.calls == 2  # tool round-trip completed, then final answer
    assert events[-1]["type"] == "done"


async def test_chat_error_surfaces_as_error_event(app, client, default_wid, auth) -> None:
    class ExplodingProvider:
        async def stream_completion(self, *, system, messages, tools):  # noqa: ANN001
            raise RuntimeError("no api key configured")
            yield  # pragma: no cover - makes this an async generator

    app.state.provider = ExplodingProvider()

    response = await client.post(
        f"/api/workspaces/{default_wid}/chat",
        json={"message": "Hi", "use_rag": False},
        headers=auth,
    )
    assert response.status_code == 200
    events = parse_sse(response.text)
    assert events[-1]["type"] == "error"
    assert "no api key configured" in events[-1]["detail"]


# --- workspace isolation (service level; router wiring lands in Task 6) ---


async def test_chat_rag_does_not_leak_other_workspace_documents(tmp_path) -> None:
    factory, store, embedder = await _make_env(tmp_path)
    async with factory() as session:
        await upload_document(
            session,
            store=store,
            embedder=embedder,
            settings=Settings(),
            workspace_id="ws-a",
            filename="sky.txt",
            content=LEAK_DOC,
        )

    provider = FakeToolLLMProvider()
    events = [
        event
        async for event in stream_chat(
            settings=Settings(),
            session_factory=factory,
            provider=provider,
            store=store,
            embedder=embedder,
            workspace_id="ws-b",
            message="the sky is blue",
            conversation_id=None,
            use_rag=True,
        )
    ]

    citations = [event for event in events if event["type"] == "citations"]
    assert citations, "use_rag=True must emit a citations event"
    assert all(source["filename"] != "sky.txt" for source in citations[0]["sources"])

    tool_results = [event for event in events if event["type"] == "tool_result"]
    assert tool_results, "FakeToolLLMProvider forces one search_documents call"
    assert "sky.txt" not in tool_results[0]["content"]


async def test_foreign_conversation_id_starts_fresh_in_current_workspace(tmp_path) -> None:
    factory, store, embedder = await _make_env(tmp_path)
    async with factory() as session:
        foreign = Conversation(id=str(uuid.uuid4()), workspace_id="ws-a", created_at=utcnow())
        session.add(foreign)
        await session.commit()

    async def collect(workspace_id, conversation_id):
        done = None
        async for event in stream_chat(
            settings=Settings(),
            session_factory=factory,
            provider=FakeLLMProvider(),
            store=store,
            embedder=embedder,
            workspace_id=workspace_id,
            message="hi",
            conversation_id=conversation_id,
            use_rag=False,
        ):
            if event["type"] == "done":
                done = event
        return done

    # ws-a conversation id used from ws-b -> silently fork a new ws-b conversation
    done = await collect("ws-b", foreign.id)
    assert done["conversation_id"] != foreign.id
    async with factory() as session:
        row = await session.get(Conversation, done["conversation_id"])
    assert row is not None
    assert row.workspace_id == "ws-b"

    # a same-workspace conversation id keeps working (no silent fork)
    again = await collect("ws-b", done["conversation_id"])
    assert again["conversation_id"] == done["conversation_id"]


# --- Task 5: message edit/delete/regenerate + starter suggestions ---


async def _seed_turns(client, default_wid, auth, rounds=2):
    """Stream `rounds` chat turns into one conversation; return (cid, messages)."""
    cid = None
    for i in range(rounds):
        body = {"message": f"question {i}"}
        if cid:
            body["conversation_id"] = cid
        response = await client.post(
            f"/api/workspaces/{default_wid}/chat", json=body, headers=auth
        )
        assert response.status_code == 200
        done = [e for e in parse_sse(response.text) if e["type"] == "done"]
        assert len(done) == 1
        cid = done[0]["conversation_id"]
    listing = await client.get(
        f"/api/workspaces/{default_wid}/conversations/{cid}/messages", headers=auth
    )
    assert listing.status_code == 200
    return cid, listing.json()["items"]


async def test_edit_user_message_updates_content_and_truncates_tail(
    app, client, default_wid, auth
) -> None:
    app.state.provider = FakeLLMProvider()
    cid, items = await _seed_turns(client, default_wid, auth, rounds=2)
    assert len(items) == 4
    assert items[0]["role"] == "user"

    # edit a NON-FIRST user message to pin the response body to that message
    target = items[2]
    assert target["role"] == "user"
    response = await client.patch(
        f"/api/workspaces/{default_wid}/conversations/{cid}/messages/{target['id']}",
        json={"content": "edited question"},
        headers=auth,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == target["id"]
    assert body["content"] == "edited question"
    assert body["role"] == "user"

    listing = await client.get(
        f"/api/workspaces/{default_wid}/conversations/{cid}/messages", headers=auth
    )
    remaining = listing.json()["items"]
    assert len(remaining) == 3
    assert remaining[-1]["id"] == target["id"]
    assert remaining[-1]["content"] == "edited question"


async def test_edit_rejects_assistant_message(app, client, default_wid, auth) -> None:
    app.state.provider = FakeLLMProvider()
    cid, items = await _seed_turns(client, default_wid, auth, rounds=1)
    assistant = next(m for m in items if m["role"] == "assistant")

    response = await client.patch(
        f"/api/workspaces/{default_wid}/conversations/{cid}/messages/{assistant['id']}",
        json={"content": "nope"},
        headers=auth,
    )
    assert response.status_code == 404


async def test_delete_message_from_truncates(app, client, default_wid, auth) -> None:
    app.state.provider = FakeLLMProvider()
    cid, items = await _seed_turns(client, default_wid, auth, rounds=2)

    response = await client.delete(
        f"/api/workspaces/{default_wid}/conversations/{cid}/messages/{items[1]['id']}",
        headers=auth,
    )
    assert response.status_code == 204

    listing = await client.get(
        f"/api/workspaces/{default_wid}/conversations/{cid}/messages", headers=auth
    )
    remaining = listing.json()["items"]
    assert len(remaining) == 1
    assert remaining[0]["id"] == items[0]["id"]

    # already-gone and never-existed ids both 404
    again = await client.delete(
        f"/api/workspaces/{default_wid}/conversations/{cid}/messages/{items[1]['id']}",
        headers=auth,
    )
    assert again.status_code == 404
    missing = await client.delete(
        f"/api/workspaces/{default_wid}/conversations/{cid}/messages/{uuid.uuid4()}",
        headers=auth,
    )
    assert missing.status_code == 404


async def test_regenerate_appends_only_assistant(app, client, default_wid, auth) -> None:
    app.state.provider = FakeLLMProvider()
    cid, items = await _seed_turns(client, default_wid, auth, rounds=1)
    assert len(items) == 2

    response = await client.post(
        f"/api/workspaces/{default_wid}/chat",
        json={"message": "IGNORED", "conversation_id": cid, "regenerate": True},
        headers=auth,
    )
    assert response.status_code == 200
    events = parse_sse(response.text)
    assert events[-1]["type"] == "done"
    assert events[-1]["conversation_id"] == cid

    listing = await client.get(
        f"/api/workspaces/{default_wid}/conversations/{cid}/messages", headers=auth
    )
    messages = listing.json()["items"]
    assert len(messages) == 3
    assert [m["role"] for m in messages] == ["user", "assistant", "assistant"]
    assert messages[0]["content"] == "question 0"  # user message untouched


async def test_regenerate_requires_conversation_id(
    app, client, default_wid, auth
) -> None:
    app.state.provider = FakeLLMProvider()
    response = await client.post(
        f"/api/workspaces/{default_wid}/chat",
        json={"message": "x", "regenerate": True},
        headers=auth,
    )
    assert response.status_code == 422


async def test_regenerate_foreign_conversation_does_not_fork(tmp_path) -> None:
    factory, store, embedder = await _make_env(tmp_path)
    async with factory() as session:
        cid = str(uuid.uuid4())
        session.add(Conversation(id=cid, workspace_id="ws-a", created_at=utcnow()))
        session.add(
            Message(id="m1", conversation_id=cid, role="user", content="q", created_at=utcnow())
        )
        session.add(
            Message(
                id="m2",
                conversation_id=cid,
                role="assistant",
                content="a",
                created_at=utcnow() + timedelta(microseconds=1),
            )
        )
        await session.commit()

    # foreign cid must be rejected, never silently forked like the normal path;
    # the router's event_source wraps the raise into an SSE error event
    with pytest.raises(ValueError, match="conversation not found"):
        async for _ in stream_chat(
            settings=Settings(),
            session_factory=factory,
            provider=FakeLLMProvider(),
            store=store,
            embedder=embedder,
            workspace_id="ws-b",
            message="ignored",
            conversation_id=cid,
            use_rag=False,
            regenerate=True,
        ):  # noqa: B007 - body never reached
            pass


async def test_message_edit_and_delete_are_workspace_scoped(tmp_path) -> None:
    from sqlalchemy import select

    factory, store, embedder = await _make_env(tmp_path)
    async with factory() as session:
        cid = str(uuid.uuid4())
        session.add(Conversation(id=cid, workspace_id="ws-a", created_at=utcnow()))
        session.add(
            Message(id="m1", conversation_id=cid, role="user", content="q", created_at=utcnow())
        )
        session.add(
            Message(
                id="m2",
                conversation_id=cid,
                role="assistant",
                content="a",
                created_at=utcnow() + timedelta(microseconds=1),
            )
        )
        await session.commit()

    async with factory() as session:
        assert await edit_user_message(session, "ws-b", cid, "m1", "hacked") is None
        assert await delete_message_from(session, "ws-b", cid, "m1") is False
        assert await delete_message_from(session, "ws-a", cid, "missing") is False

    async with factory() as session:
        edited = await edit_user_message(session, "ws-a", cid, "m1", "rewritten")
        assert edited is not None and edited.id == "m1"
        rows = list((await session.execute(select(Message))).scalars())
        assert [m.content for m in rows] == ["rewritten"]

    async with factory() as session:
        assert await delete_message_from(session, "ws-a", cid, "m1") is True
        assert list((await session.execute(select(Message))).scalars()) == []


@pytest.fixture
def chat_starters(monkeypatch):
    monkeypatch.setenv("LORE_CHAT_STARTERS", "a, b ,,")


async def test_suggestions_from_settings(chat_starters, app, client, default_wid, auth) -> None:
    assert starter_suggestions(Settings(chat_starters=" x ,, y ")) == ["x", "y"]

    response = await client.get(
        f"/api/workspaces/{default_wid}/chat/suggestions", headers=auth
    )
    assert response.status_code == 200
    assert response.json() == {"items": ["a", "b"]}


async def test_suggestions_default_empty(app, client, default_wid, auth) -> None:
    response = await client.get(
        f"/api/workspaces/{default_wid}/chat/suggestions", headers=auth
    )
    assert response.status_code == 200
    assert response.json() == {"items": []}
