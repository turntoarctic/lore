"""Offline test doubles for the LLM seam + SSE helpers."""

import json
from types import SimpleNamespace
from typing import Any


def parse_sse(text: str) -> list[dict]:
    """Parse an SSE body into the JSON objects carried by its data: lines."""
    events = []
    for block in text.split("\n\n"):
        block = block.strip()
        if block.startswith("data: "):
            events.append(json.loads(block[len("data: ") :]))
    return events


def _message(text: str, *, stop_reason: str, tool_uses: list[Any] | None = None) -> Any:
    content: list[Any] = [SimpleNamespace(type="text", text=text)]
    return SimpleNamespace(stop_reason=stop_reason, content=content + (tool_uses or []))


class FakeLLMProvider:
    """No tools, no network: one text delta then a final end_turn message."""

    def __init__(self, reply: str = "Hello from the fake provider.") -> None:
        self.reply = reply

    async def stream_completion(
        self, *, system: str, messages: list[dict], tools: list[dict]
    ) -> Any:
        yield {"type": "text_delta", "text": self.reply}
        yield {"type": "response", "message": _message(self.reply, stop_reason="end_turn")}


class FakeToolLLMProvider(FakeLLMProvider):
    """First turn asks for a tool call, second turn finishes normally."""

    def __init__(self, tool_name: str = "search_documents") -> None:
        super().__init__(reply="Here is what I found.")
        self._tool_name = tool_name
        self.calls = 0

    async def stream_completion(
        self, *, system: str, messages: list[dict], tools: list[dict]
    ) -> Any:
        self.calls += 1
        if self.calls == 1:
            tool_use = SimpleNamespace(
                type="tool_use", id="toolu_1", name=self._tool_name, input={"query": "test"}
            )
            yield {
                "type": "response",
                "message": _message("", stop_reason="tool_use", tool_uses=[tool_use]),
            }
        else:
            async for event in super().stream_completion(
                system=system, messages=messages, tools=tools
            ):
                yield event
