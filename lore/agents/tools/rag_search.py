"""RAG retrieval as an agent tool: natural-language query -> formatted passages."""

from typing import Any

from lore.agents.tools import Tool
from lore.core.config import Settings
from lore.rag.embeddings import EmbeddingProvider
from lore.rag.pipeline import retrieve
from lore.rag.vectorstore import VectorStore


def build_rag_search_tool(
    store: VectorStore,
    embedder: EmbeddingProvider,
    settings: Settings,
    workspace_id: str,
) -> Tool:
    """Wrap the RAG retriever as a callable agent tool, scoped to one workspace."""

    async def handler(args: dict[str, Any]) -> str:
        query = str(args.get("query", "")).strip()
        if not query:
            return "Tool error: 'query' is required"
        hits = await retrieve(store, embedder, query, settings.vector_top_k, workspace_id=workspace_id)
        if not hits:
            return "No matching passages found in the uploaded documents."
        return "\n\n".join(
            f"[{hit.filename} | score={hit.score:.4f}]\n{hit.snippet}" for hit in hits
        )

    return Tool(
        name="search_documents",
        description=(
            "Search the user's uploaded documents for passages relevant to a "
            "natural-language query. Use it whenever a question might be "
            "answered by the uploaded documents."
        ),
        parameters={
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "The search query, phrased in natural language.",
                }
            },
            "required": ["query"],
        },
        handler=handler,
    )
