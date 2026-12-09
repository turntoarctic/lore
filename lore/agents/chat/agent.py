"""Default assistant agent: chat + document search tool."""

from lore.agents.base_agent import Agent
from lore.agents.tools import Tool
from lore.agents.tools.rag_search import build_rag_search_tool
from lore.core.config import Settings
from lore.core.llm import LLMProvider
from lore.rag.embeddings import EmbeddingProvider
from lore.rag.vectorstore import VectorStore

SYSTEM_PROMPT = (
    "You are Lore, a helpful assistant. You can search the user's uploaded "
    "documents with the search_documents tool; use it when a question might "
    "be answered by those documents, and cite the filenames you used."
)


def build_chat_agent(
    provider: LLMProvider,
    store: VectorStore,
    embedder: EmbeddingProvider,
    settings: Settings,
    *,
    workspace_id: str,
) -> Agent:
    tools: list[Tool] = [build_rag_search_tool(store, embedder, settings, workspace_id)]
    return Agent(
        name="chat",
        system_prompt=SYSTEM_PROMPT,
        provider=provider,
        tools=tools,
        max_iterations=settings.max_agent_iterations,
    )
