from fakes import FakeLLMProvider, FakeToolLLMProvider, parse_sse


async def test_chat_streams_tokens_and_done(app, client) -> None:
    app.state.provider = FakeLLMProvider()

    response = await client.post(
        "/api/chat",
        json={"message": "Hi there", "conversation_id": None, "use_rag": False},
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


async def test_chat_runs_tool_loop_offline(app, client) -> None:
    provider = FakeToolLLMProvider()
    app.state.provider = provider

    response = await client.post("/api/chat", json={"message": "search for things"})
    assert response.status_code == 200
    events = parse_sse(response.text)
    types = [event["type"] for event in events]

    assert types.count("tool_call") == 1
    assert types.count("tool_result") == 1
    assert events[types.index("tool_call")]["name"] == "search_documents"
    assert types.index("tool_result") < types.index("done")
    assert provider.calls == 2  # tool round-trip completed, then final answer
    assert events[-1]["type"] == "done"


async def test_chat_error_surfaces_as_error_event(app, client) -> None:
    class ExplodingProvider:
        async def stream_completion(self, *, system, messages, tools):  # noqa: ANN001
            raise RuntimeError("no api key configured")
            yield  # pragma: no cover - makes this an async generator

    app.state.provider = ExplodingProvider()

    response = await client.post("/api/chat", json={"message": "Hi", "use_rag": False})
    assert response.status_code == 200
    events = parse_sse(response.text)
    assert events[-1]["type"] == "error"
    assert "no api key configured" in events[-1]["detail"]
