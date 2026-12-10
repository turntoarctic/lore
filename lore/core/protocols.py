"""全部扩展点协议，集中一处（DeepTutor 的 capability/tool protocol 模式）。

实现任一协议即可替换对应基础设施，业务层不感知厂商：
- LLMProvider        -> core/llm.py 的 AnthropicProvider（或测试 Fake）
- EmbeddingProvider  -> rag/embeddings.py 的 Hashing / OpenAICompatible
- VectorStore        -> rag/vectorstore.py 的 InMemoryVectorStore（或 Qdrant / pgvector）
"""

from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass
from typing import Any, Protocol


class LLMProvider(Protocol):
    def stream_completion(
        self, *, system: str, messages: list[dict[str, Any]], tools: list[dict[str, Any]]
    ) -> AsyncIterator[dict[str, Any]]:
        """Yield {"type": "text_delta", "text": str} events while generating,
        then finally {"type": "response", "message": <final message object>}
        so callers can read stop_reason and tool_use blocks."""
        ...


class EmbeddingProvider(Protocol):
    async def embed(self, texts: Sequence[str]) -> list[list[float]]:
        """Return one float vector per input text."""
        ...


@dataclass
class Chunk:
    """VectorStore 的检索单元：一段文本 + 其嵌入向量 + 溯源信息。"""

    id: str
    doc_id: str
    workspace_id: str
    filename: str
    index: int
    text: str
    vector: list[float]


class VectorStore(Protocol):
    def add(self, chunks: list[Chunk]) -> None: ...
    def search(
        self,
        vector: list[float],
        k: int = 4,
        workspace_id: str | None = None,
        doc_ids: frozenset[str] | None = None,
    ) -> list[tuple[Chunk, float]]:
        """Return up to k (chunk, cosine-score) pairs, best first.

        workspace_id=None searches all chunks (backward compat); a value must
        filter BEFORE ranking so top-k never crowds out in-workspace matches.
        doc_ids 同理:资源选择器限定检索范围时,先按文档过滤再取 top-k。
        """
        ...
    def remove_document(self, doc_id: str) -> None: ...
