"""Embedding 后端实现（协议见 core.protocols.EmbeddingProvider）。

`HashingEmbedder` is a deterministic offline fallback (stable token
hashing, no network); `OpenAICompatibleEmbedder` talks to any /embeddings
endpoint speaking the OpenAI schema. `get_embedder` picks one from settings.
"""

import hashlib
import math
import re
from collections.abc import Sequence
from typing import Any

import httpx

from lore.core.config import Settings
from lore.core.protocols import EmbeddingProvider

_TOKEN_RE = re.compile(r"\w+")
_HASHING_DIM = 256

__all__ = ["EmbeddingProvider", "HashingEmbedder", "OpenAICompatibleEmbedder", "get_embedder"]


class HashingEmbedder:
    """Deterministic offline embedder: signed token hashing into fixed dims,
    L2-normalized so cosine similarity is a plain dot product."""

    def __init__(self, dim: int = _HASHING_DIM) -> None:
        self.dim = dim

    async def embed(self, texts: Sequence[str]) -> list[list[float]]:
        return [self._embed_one(text) for text in texts]

    def _embed_one(self, text: str) -> list[float]:
        vector = [0.0] * self.dim
        for token in _TOKEN_RE.findall(text.lower()):
            digest = int(hashlib.sha256(token.encode("utf-8")).hexdigest(), 16)
            index = digest % self.dim
            sign = 1.0 if (digest >> 8) & 1 else -1.0
            vector[index] += sign
        norm = math.sqrt(sum(value * value for value in vector)) or 1.0
        return [value / norm for value in vector]


class OpenAICompatibleEmbedder:
    """Embedder for any OpenAI-compatible POST {base_url}/embeddings endpoint."""

    def __init__(self, *, base_url: str, model: str, api_key: str = "") -> None:
        self._base_url = base_url.rstrip("/")
        self._model = model
        self._api_key = api_key

    async def embed(self, texts: Sequence[str]) -> list[list[float]]:
        headers: dict[str, str] = {}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"
        async with httpx.AsyncClient(timeout=60.0) as client:
            response = await client.post(
                f"{self._base_url}/embeddings",
                json={"model": self._model, "input": list(texts)},
                headers=headers,
            )
            response.raise_for_status()
            payload: dict[str, Any] = response.json()
        data = sorted(payload["data"], key=lambda item: item["index"])
        return [item["embedding"] for item in data]


def get_embedder(settings: Settings) -> EmbeddingProvider:
    if settings.embedding_provider == "openai_compatible":
        return OpenAICompatibleEmbedder(
            base_url=settings.embedding_base_url,
            model=settings.embedding_model,
            api_key=settings.embedding_api_key,
        )
    # Default: offline hashing embedder so RAG works with no API keys at all.
    return HashingEmbedder()
