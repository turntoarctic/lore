"""Deep-research style agent: explore the knowledge base, then synthesize
a cited report. Same tool-use loop as chat, different prompt + pacing.

Extension example: this directory is all it takes to add an agent kind —
a prompt, a builder, and one line in agents/runner.py's registry."""

from lore.agents.base_agent import Agent
from lore.agents.tools import Tool
from lore.agents.tools.rag_search import build_rag_search_tool
from lore.core.config import Settings
from lore.core.llm import LLMProvider
from lore.rag.embeddings import EmbeddingProvider
from lore.rag.vectorstore import VectorStore

SYSTEM_PROMPT = (
    "You are Lore's research agent. Given a question, search the user's "
    "uploaded documents with the search_documents tool from several angles "
    "(rephrase the query between searches to cover different aspects), then "
    "write a structured answer in the user's language. Cite the filenames "
    "you used for every claim. If the documents do not cover the question, "
    "say so explicitly instead of guessing."
)


def build_research_agent(
    provider: LLMProvider,
    store: VectorStore,
    embedder: EmbeddingProvider,
    settings: Settings,
    *,
    workspace_id: str,
) -> Agent:
    tools: list[Tool] = [build_rag_search_tool(store, embedder, settings, workspace_id)]
    return Agent(
        name="research",
        system_prompt=SYSTEM_PROMPT,
        provider=provider,
        tools=tools,
        max_iterations=settings.max_agent_iterations,
    )
