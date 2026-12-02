"""POST /api/research — SSE stream of a deep-research run over the knowledge base."""

from collections.abc import AsyncIterator

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from lore.api.contracts.research import ResearchRequest
from lore.core.stream import SSE_HEADERS, sse
from lore.research.service import stream_research

router = APIRouter()


@router.post("/research")
async def research(body: ResearchRequest, request: Request) -> StreamingResponse:
    app = request.app

    async def event_source() -> AsyncIterator[str]:
        try:
            async for event in stream_research(
                settings=app.state.settings,
                provider=app.state.provider,
                store=app.state.store,
                embedder=app.state.embedder,
                question=body.question,
            ):
                yield sse(event)
        except Exception as exc:  # noqa: BLE001 - errors become SSE events, never a broken connection
            detail = str(exc) or exc.__class__.__name__
            yield sse({"type": "error", "detail": detail})

    return StreamingResponse(event_source(), media_type="text/event-stream", headers=SSE_HEADERS)
