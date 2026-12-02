"""Research orchestration: agent-driven multi-query retrieval + cited synthesis.

Unlike chat there is no conversation persistence — each request is a
one-shot run; the agent's tool calls stream as events so clients can show
the retrieval steps live.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

from lore.agents.runner import build_agent
from lore.core.config import Settings
from lore.core.llm import LLMProvider
from lore.rag.embeddings import EmbeddingProvider
from lore.rag.vectorstore import VectorStore


async def stream_research(
    *,
    settings: Settings,
    provider: LLMProvider,
    store: VectorStore,
    embedder: EmbeddingProvider,
    question: str,
) -> AsyncIterator[dict[str, Any]]:
    """Yield SSE-ready event dicts for one research run."""
    agent = build_agent(
        "research",
        provider=provider,
        store=store,
        embedder=embedder,
        settings=settings,
        workspace_id="",  # 暂无 workspace 上下文,先 fail-closed;Task 5 接入真值
    )
    message_id = str(uuid.uuid4())

    parts: list[str] = []
    async for event in agent.run_stream(
        system=agent.system_prompt, messages=[{"role": "user", "content": question}]
    ):
        if event["type"] == "token":
            parts.append(event["content"])
        yield event

    yield {"type": "done", "message_id": message_id}
