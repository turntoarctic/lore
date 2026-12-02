"""Paragraph-aware text chunking for the RAG ingest pipeline."""

import re

_PARAGRAPH_SPLIT = re.compile(r"\n\s*\n")


def chunk_text(text: str, size: int = 800, overlap: int = 100) -> list[str]:
    """Split text into chunks of at most `size` characters.

    Keeps whole paragraphs together when they fit; paragraphs longer than
    `size` are hard-split with `overlap` characters carried between pieces.
    Returns [] for blank input.
    """
    if not text.strip():
        return []
    overlap = max(0, min(overlap, size - 1))

    chunks: list[str] = []
    current = ""
    for paragraph in (p.strip() for p in _PARAGRAPH_SPLIT.split(text)):
        if not paragraph:
            continue
        if len(paragraph) > size:
            if current:
                chunks.append(current)
                current = ""
            start = 0
            while start < len(paragraph):
                chunks.append(paragraph[start : start + size])
                if start + size >= len(paragraph):
                    break
                start += size - overlap
            continue
        if current and len(current) + len(paragraph) + 2 > size:
            chunks.append(current)
            current = paragraph
        else:
            current = f"{current}\n\n{paragraph}" if current else paragraph
    if current:
        chunks.append(current)
    return chunks
