"""Agent registry: kind -> builder（DeepTutor 的 agents 装配模式）。"""

from lore.agents.base_agent import Agent
from lore.core.config import Settings
from lore.core.llm import LLMProvider
from lore.rag.embeddings import EmbeddingProvider
from lore.rag.vectorstore import VectorStore


def build_agent(
    kind: str,
    *,
    provider: LLMProvider,
    store: VectorStore,
    embedder: EmbeddingProvider,
    settings: Settings,
    workspace_id: str,
) -> Agent:
    """Build an agent by kind. Register new kinds here (one line each)."""
    if kind == "chat":
        from lore.agents.chat import build_chat_agent

        return build_chat_agent(provider, store, embedder, settings, workspace_id=workspace_id)
    if kind == "research":
        from lore.agents.research import build_research_agent

        return build_research_agent(provider, store, embedder, settings, workspace_id=workspace_id)
    raise ValueError(f"unknown agent kind: {kind!r}")
