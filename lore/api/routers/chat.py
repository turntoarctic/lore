"""POST /api/chat — SSE stream of token/tool_call/tool_result/citations/done/error events."""

from collections.abc import AsyncIterator

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from lore.api.contracts import ChatRequest
from lore.chat.service import stream_chat
from lore.core.stream import SSE_HEADERS, sse

router = APIRouter()


@router.post("/chat")
async def chat(body: ChatRequest, request: Request) -> StreamingResponse:
    app = request.app

    async def event_source() -> AsyncIterator[str]:
        try:
            async for event in stream_chat(
                settings=app.state.settings,
                session_factory=app.state.session_factory,
                provider=app.state.provider,
                store=app.state.store,
                embedder=app.state.embedder,
                message=body.message,
                conversation_id=body.conversation_id,
                use_rag=body.use_rag,
            ):
                yield sse(event)
        except Exception as exc:  # noqa: BLE001 - errors become SSE events, never a broken connection
            detail = str(exc) or exc.__class__.__name__
            yield sse({"type": "error", "detail": detail})

    return StreamingResponse(event_source(), media_type="text/event-stream", headers=SSE_HEADERS)
