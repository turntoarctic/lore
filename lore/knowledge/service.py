"""Knowledge service: document persistence + RAG ingest/list/delete."""

import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from lore.core.config import Settings
from lore.db.session import ensure_default_workspace
from lore.db.models import Document, utcnow
from lore.rag.embeddings import EmbeddingProvider
from lore.rag.pipeline import ingest_document
from lore.rag.vectorstore import VectorStore


async def upload_document(
    session: AsyncSession,
    *,
    store: VectorStore,
    embedder: EmbeddingProvider,
    settings: Settings,
    filename: str,
    content: str,
) -> Document:
    ws = await ensure_default_workspace(session)  # workspace 路由改造前,一律归默认区
    doc = Document(
        id=str(uuid.uuid4()),
        filename=filename,
        content=content,
        chunk_count=0,
        created_at=utcnow(),
        workspace_id=ws.id,
    )
    session.add(doc)
    await session.flush()  # assign row before ingest so id is stable
    doc.chunk_count = await ingest_document(
        store=store,
        embedder=embedder,
        doc_id=doc.id,
        workspace_id=ws.id,
        filename=filename,
        content=content,
        chunk_size=settings.chunk_size,
        chunk_overlap=settings.chunk_overlap,
    )
    await session.commit()
    return doc


async def list_documents(session: AsyncSession) -> list[Document]:
    result = await session.execute(select(Document).order_by(Document.created_at))
    return list(result.scalars())


async def delete_document(
    session: AsyncSession, *, store: VectorStore, doc_id: str
) -> bool:
    result = await session.execute(delete(Document).where(Document.id == doc_id))
    removed = (result.rowcount or 0) > 0  # ty: ignore[missing-attribute] (execute returns CursorResult at runtime)
    await session.commit()
    if removed:
        store.remove_document(doc_id)
    return removed
