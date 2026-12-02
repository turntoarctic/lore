"""向量库实现（协议见 core.protocols.VectorStore）。

Extension point: `InMemoryVectorStore` is the zero-dependency default
(pure-python cosine, rebuilt from the documents table at startup);
implement the same three methods to swap in pgvector, Qdrant, etc.
"""

from lore.core.protocols import Chunk, VectorStore

__all__ = ["Chunk", "InMemoryVectorStore", "VectorStore"]


def _cosine(a: list[float], b: list[float]) -> float:
    if len(a) != len(b):
        raise ValueError("vector dimension mismatch")
    dot = 0.0
    norm_a = 0.0
    norm_b = 0.0
    for x, y in zip(a, b):
        dot += x * y
        norm_a += x * x
        norm_b += y * y
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a**0.5 * norm_b**0.5)


class InMemoryVectorStore:
    """Pure-python store; chunks live in a dict keyed by chunk id."""

    def __init__(self) -> None:
        self._chunks: dict[str, Chunk] = {}

    def add(self, chunks: list[Chunk]) -> None:
        for chunk in chunks:
            self._chunks[chunk.id] = chunk

    def search(self, vector: list[float], k: int = 4) -> list[tuple[Chunk, float]]:
        scored = sorted(
            ((chunk, _cosine(vector, chunk.vector)) for chunk in self._chunks.values()),
            key=lambda pair: pair[1],
            reverse=True,
        )
        return scored[:k]

    def remove_document(self, doc_id: str) -> None:
        for chunk_id in [c.id for c in self._chunks.values() if c.doc_id == doc_id]:
            del self._chunks[chunk_id]
