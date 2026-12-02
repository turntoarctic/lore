"""Agent seam: a streaming tool-use loop over any LLMProvider.

Extension point: Agent owns the "generate -> (if tool_use) execute tools ->
feed results back" loop and normalizes it into token/tool_call/tool_result
events. Subclass or construct with different prompts/tools to get different
agent behaviors; the loop itself is provider-agnostic via LLMProvider.
"""

import logging
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

from lore.agents.tools import Tool
from lore.core.llm import LLMProvider

logger = logging.getLogger(__name__)


@dataclass
class Agent:
    name: str
    system_prompt: str
    provider: LLMProvider
    tools: list[Tool] = field(default_factory=list)
    max_iterations: int = 8

    async def run_stream(
        self, *, system: str, messages: list[dict[str, Any]]
    ) -> AsyncIterator[dict[str, Any]]:
        """Run the tool-use loop, yielding chat-service events:
        {"type": "token", "content": str}
        {"type": "tool_call", "name": str, "args": dict}
        {"type": "tool_result", "name": str, "content": str}

        Tool failures become "Tool error: ..." results, never exceptions.
        """
        tool_schemas = [tool.to_anthropic_schema() for tool in self.tools]
        handlers = {tool.name: tool.handler for tool in self.tools}
        working_messages = list(messages)

        for _ in range(max(1, self.max_iterations)):
            response = None
            async for event in self.provider.stream_completion(
                system=system, messages=working_messages, tools=tool_schemas
            ):
                if event["type"] == "text_delta":
                    yield {"type": "token", "content": event["text"]}
                elif event["type"] == "response":
                    response = event["message"]

            if response is None or getattr(response, "stop_reason", None) != "tool_use":
                return

            # anthropic Message objects (or fakes mimicking them)
            content_blocks = response.content
            working_messages.append({"role": "assistant", "content": content_blocks})

            tool_results: list[dict[str, Any]] = []
            for block in content_blocks:
                if getattr(block, "type", None) != "tool_use":
                    continue
                yield {"type": "tool_call", "name": block.name, "args": block.input}
                output = await self._execute(handlers, block.name, block.input)
                tool_results.append(
                    {"type": "tool_result", "tool_use_id": block.id, "content": output}
                )
                yield {"type": "tool_result", "name": block.name, "content": str(output)[:500]}

            working_messages.append({"role": "user", "content": tool_results})

    async def _execute(
        self,
        handlers: dict[str, Any],
        name: str,
        args: Any,
    ) -> str:
        handler = handlers.get(name)
        if handler is None:
            return f"Tool error: unknown tool '{name}'"
        try:
            call_args = args if isinstance(args, dict) else {}
            return await handler(call_args)
        except Exception as exc:  # noqa: BLE001 - feed failures back to the model
            logger.warning("tool %s failed: %s", name, exc)
            return f"Tool error: {exc}"
