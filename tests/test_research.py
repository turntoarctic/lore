"""Research endpoint: agent explores the knowledge base, streams a cited report."""

from fakes import FakeToolLLMProvider, parse_sse


async def test_research_runs_tool_loop_and_completes(app, client) -> None:
    provider = FakeToolLLMProvider()
    app.state.provider = provider

    response = await client.post("/api/research", json={"question": "what is in the docs?"})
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


async def test_research_error_surfaces_as_error_event(app, client) -> None:
    class ExplodingProvider:
        async def stream_completion(self, *, system, messages, tools):  # noqa: ANN001
            raise RuntimeError("llm unavailable")
            yield  # pragma: no cover - makes this an async generator

    app.state.provider = ExplodingProvider()

    response = await client.post("/api/research", json={"question": "q"})
    assert response.status_code == 200
    events = parse_sse(response.text)
    assert events[-1]["type"] == "error"
    assert "llm unavailable" in events[-1]["detail"]
