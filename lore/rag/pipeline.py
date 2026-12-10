"""Ingest (chunk -> embed -> store) and retrieval (embed query -> top-k hits)."""

import uuid
from dataclasses import dataclass

from lore.rag.chunking import chunk_text
from lore.rag.embeddings import EmbeddingProvider
from lore.rag.vectorstore import Chunk, VectorStore

_SNIPPET_MAX_CHARS = 300


@dataclass
class Hit:
    doc_id: str
    filename: str
    score: float
    snippet: str


async def ingest_document(
    *,
    store: VectorStore,
    embedder: EmbeddingProvider,
    doc_id: str,
    workspace_id: str,
    filename: str,
    content: str,
    chunk_size: int = 800,
    chunk_overlap: int = 100,
) -> int:
    """Chunk, embed and index one document. Returns the chunk count."""
    texts = chunk_text(content, size=chunk_size, overlap=chunk_overlap)
    if not texts:
        return 0
    vectors = await embedder.embed(texts)
    store.add(
        [
            Chunk(
                id=str(uuid.uuid4()),
                doc_id=doc_id,
                workspace_id=workspace_id,
                filename=filename,
                index=index,
                text=text,
                vector=vector,
            )
            for index, (text, vector) in enumerate(zip(texts, vectors))
        ]
    )
    return len(texts)


async def retrieve(
    store: VectorStore,
    embedder: EmbeddingProvider,
    query: str,
    k: int = 4,
    workspace_id: str | None = None,
    doc_ids: list[str] | None = None,
) -> list[Hit]:
    """Embed the query and return the top-k matching chunks as Hits.

    doc_ids 非空时只在这些文档里检索(资源选择器限定范围,仍 filter-before-top-k)。
    """
    if not query.strip():
        return []
    (query_vector,) = await embedder.embed([query])
    return [
        Hit(
            doc_id=chunk.doc_id,
            filename=chunk.filename,
            score=round(score, 4),
            snippet=chunk.text[:_SNIPPET_MAX_CHARS],
        )
        for chunk, score in store.search(
            query_vector,
            k,
            workspace_id=workspace_id,
            doc_ids=frozenset(doc_ids) if doc_ids else None,
        )
    ]
