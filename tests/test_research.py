"""Research endpoint: agent explores the knowledge base, streams a cited report."""

from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from fakes import FakeToolLLMProvider, parse_sse
from lore.core.config import Settings
from lore.db.models import Workspace
from lore.db.session import init_db
from lore.knowledge.service import upload_document
from lore.research.service import stream_research
from lore.rag.embeddings import HashingEmbedder
from lore.rag.vectorstore import InMemoryVectorStore

LEAK_DOC = "The sky is blue on a clear day.\n\nRainbows appear when sunlight refracts."


async def test_research_search_does_not_leak_other_workspace_documents(tmp_path) -> None:
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'research.db'}")
    await init_db(engine)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        session.add(Workspace(id="ws-a", name="a"))
        session.add(Workspace(id="ws-b", name="b"))
        await session.commit()
    store = InMemoryVectorStore()
    embedder = HashingEmbedder()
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

    async def run_research(workspace_id: str):
        provider = FakeToolLLMProvider()
        events = [
            event
            async for event in stream_research(
                settings=Settings(),
                provider=provider,
                store=store,
                embedder=embedder,
                workspace_id=workspace_id,
                question="the sky is blue",
            )
        ]
        return provider, events

    # ws-b sees nothing from ws-a: the tool search comes back empty
    _, events_b = await run_research("ws-b")
    tool_result_b = next(event for event in events_b if event["type"] == "tool_result")
    assert "sky.txt" not in tool_result_b["content"]
    assert "No matching passages" in tool_result_b["content"]

    # positive control: the same query in ws-a does find the document
    _, events_a = await run_research("ws-a")
    tool_result_a = next(event for event in events_a if event["type"] == "tool_result")
    assert "sky.txt" in tool_result_a["content"]


async def test_research_runs_tool_loop_and_completes(app, client, default_wid, auth) -> None:
    provider = FakeToolLLMProvider()
    app.state.provider = provider

    response = await client.post(
        f"/api/workspaces/{default_wid}/research",
        json={"question": "what is in the docs?"},
        headers=auth,
    )
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")

    events = parse_sse(response.text)
    types = [event["type"] for event in events]

    assert types.count("tool_call") == 1
    assert types.count("tool_result") == 1
    assert events[types.index("tool_call")]["name"] == "search_documents"
    assert types.index("token") < types.index("done")  # report streams after retrieval
    assert provider.calls == 2  # one retrieval round-trip, then final synthesis
    done = events[-1]
    assert done["type"] == "done"
    assert done["message_id"]
    assert "conversation_id" not in done  # research is one-shot, no conversation


async def test_research_error_surfaces_as_error_event(app, client, default_wid, auth) -> None:
    class ExplodingProvider:
        async def stream_completion(self, *, system, messages, tools):  # noqa: ANN001
            raise RuntimeError("llm unavailable")
            yield  # pragma: no cover - makes this an async generator

    app.state.provider = ExplodingProvider()

    response = await client.post(
        f"/api/workspaces/{default_wid}/research", json={"question": "q"}, headers=auth
    )
    assert response.status_code == 200
    events = parse_sse(response.text)
    assert events[-1]["type"] == "error"
    assert "llm unavailable" in events[-1]["detail"]
