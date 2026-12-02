"""Knowledge service: document persistence + RAG ingest/list/delete."""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from lore.core.config import Settings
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
    workspace_id: str,
    filename: str,
    content: str,
) -> Document:
    doc = Document(
        id=str(uuid.uuid4()),
        filename=filename,
        content=content,
        chunk_count=0,
        created_at=utcnow(),
        workspace_id=workspace_id,
    )
    session.add(doc)
    await session.flush()  # assign row before ingest so id is stable
    doc.chunk_count = await ingest_document(
        store=store,
        embedder=embedder,
        doc_id=doc.id,
        workspace_id=workspace_id,
        filename=filename,
        content=content,
        chunk_size=settings.chunk_size,
        chunk_overlap=settings.chunk_overlap,
    )
    await session.commit()
    return doc


async def list_documents(session: AsyncSession, workspace_id: str) -> list[Document]:
    result = await session.execute(
        select(Document)
        .where(Document.workspace_id == workspace_id)
        .order_by(Document.created_at)
    )
    return list(result.scalars())


async def delete_document(
    session: AsyncSession, *, store: VectorStore, doc_id: str, workspace_id: str
) -> bool:
    row = await session.get(Document, doc_id)
    if row is None or row.workspace_id != workspace_id:
        return False
    await session.delete(row)
    await session.commit()
    store.remove_document(doc_id)
    return True
