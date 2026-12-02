"""LLM provider 实现（协议见 core.protocols.LLMProvider）。

Extension point: everything that talks to a chat-completion backend goes
through the LLMProvider protocol. `AnthropicProvider` is the default
implementation over the Anthropic Messages API (streaming, tool-aware);
swap `get_provider` or inject any object with the same `stream_completion`
signature to plug in another vendor or a test fake.
"""

from collections.abc import AsyncIterator
from typing import Any

import anthropic

from lore.core.config import Settings
from lore.core.protocols import LLMProvider

__all__ = ["AnthropicProvider", "LLMProvider", "get_provider"]


class AnthropicProvider:
    """LLMProvider over the Anthropic Messages API."""

    def __init__(self, client: anthropic.AsyncAnthropic | None, *, model: str) -> None:
        # Client is created lazily so a missing API key surfaces as a
        # catchable error at request time (-> SSE error event), not at import.
        self._client = client
        self._model = model

    async def stream_completion(
        self, *, system: str, messages: list[dict[str, Any]], tools: list[dict[str, Any]]
    ) -> AsyncIterator[dict[str, Any]]:
        client = self._client or anthropic.AsyncAnthropic()
        kwargs: dict[str, Any] = {
            "model": self._model,
            "max_tokens": 8192,
            "system": system,
            "messages": messages,
        }
        if tools:
            kwargs["tools"] = tools
        async with client.messages.stream(**kwargs) as stream:
            async for text in stream.text_stream:
                yield {"type": "text_delta", "text": text}
            response = await stream.get_final_message()
        yield {"type": "response", "message": response}


def get_provider(settings: Settings) -> LLMProvider:
    client: anthropic.AsyncAnthropic | None = None
    if settings.anthropic_api_key:
        client = anthropic.AsyncAnthropic(api_key=settings.anthropic_api_key)
    return AnthropicProvider(client, model=settings.llm_model)
