"""App factory + lifespan (db init, dependency wiring, vector index rebuild)."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from lore import VERSION
from lore.api import api_router
from lore.auth.service import ensure_default_user
from lore.core.config import get_settings
from lore.core.llm import get_provider
from lore.db.models import Document
from lore.db.session import (
    create_engine_and_sessionmaker,
    ensure_default_workspace,
    ensure_workspace_columns,
    init_db,
)
from lore.rag.embeddings import get_embedder
from lore.rag.pipeline import ingest_document
from lore.rag.vectorstore import InMemoryVectorStore


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
    settings = get_settings()
    engine, session_factory = create_engine_and_sessionmaker(settings)
    await init_db(engine)
    await ensure_workspace_columns(engine)

    store = InMemoryVectorStore()
    embedder = get_embedder(settings)
    # Rebuild the in-memory index from persisted documents so uploads survive restarts.
    async with session_factory() as session:
        await ensure_default_workspace(session)
        await ensure_default_user(session, settings=settings)
        documents = (await session.execute(select(Document))).scalars().all()
    for doc in documents:
        await ingest_document(
            store=store,
            embedder=embedder,
            doc_id=doc.id,
            workspace_id=doc.workspace_id,
            filename=doc.filename,
            content=doc.content,
            chunk_size=settings.chunk_size,
            chunk_overlap=settings.chunk_overlap,
        )

    app.state.settings = settings
    app.state.session_factory = session_factory
    app.state.store = store
    app.state.embedder = embedder
    app.state.provider = get_provider(settings)
    yield
    await engine.dispose()


def create_app() -> FastAPI:
    app = FastAPI(title="Lore API", version=VERSION, lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173"],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(api_router, prefix="/api")
    return app


app = create_app()
