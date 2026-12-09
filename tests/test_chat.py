import uuid

from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from fakes import FakeLLMProvider, FakeToolLLMProvider, parse_sse
from lore.chat.service import stream_chat
from lore.core.config import Settings
from lore.db.models import Conversation, Workspace, utcnow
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
