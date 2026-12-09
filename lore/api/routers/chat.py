"""Chat endpoints, scoped under /api/workspaces/{wid}:

- POST  .../chat — SSE stream of token/tool_call/tool_result/citations/done/error
- GET   .../conversations — history picker list (latest first, bounded)
- GET   .../conversations/{cid}/messages — restore one conversation (oldest first)

All three inherit auth + workspace ownership from get_workspace_or_404.
"""

from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse

from lore.api.contracts import (
    ChatRequest,
    ConversationInfo,
    ConversationList,
    MessageInfo,
    MessageList,
    RenameConversationRequest,
)
from lore.api.routers.workspaces import get_workspace_or_404
from lore.chat import service as chat_service
from lore.chat.service import stream_chat
from lore.core.stream import SSE_HEADERS, sse
from lore.db.models import Workspace

router = APIRouter()


@router.post("/workspaces/{wid}/chat")
async def chat(
    body: ChatRequest,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> StreamingResponse:
    app = request.app

    async def event_source() -> AsyncIterator[str]:
        try:
            async for event in stream_chat(
                settings=app.state.settings,
                session_factory=app.state.session_factory,
                provider=app.state.provider,
                store=app.state.store,
                embedder=app.state.embedder,
                workspace_id=workspace.id,
                message=body.message,
                conversation_id=body.conversation_id,
                use_rag=body.use_rag,
            ):
                yield sse(event)
        except Exception as exc:  # noqa: BLE001 - errors become SSE events, never a broken connection
            detail = str(exc) or exc.__class__.__name__
            yield sse({"type": "error", "detail": detail})

    return StreamingResponse(event_source(), media_type="text/event-stream", headers=SSE_HEADERS)


@router.get("/workspaces/{wid}/conversations")
async def list_conversations(
    request: Request, workspace: Workspace = Depends(get_workspace_or_404)
) -> ConversationList:
    async with request.app.state.session_factory() as session:
        conversations = await chat_service.list_conversations(session, workspace.id)
    return ConversationList(
        items=[ConversationInfo.model_validate(item) for item in conversations]
    )


@router.get("/workspaces/{wid}/conversations/{cid}/messages")
async def conversation_messages(
    cid: str, request: Request, workspace: Workspace = Depends(get_workspace_or_404)
) -> MessageList:
    async with request.app.state.session_factory() as session:
        messages = await chat_service.get_conversation_messages(session, workspace.id, cid)
    if messages is None:
        raise HTTPException(status_code=404, detail="conversation not found")
    return MessageList(items=[MessageInfo.model_validate(m) for m in messages])


@router.patch("/workspaces/{wid}/conversations/{cid}")
async def rename_conversation(
    cid: str,
    body: RenameConversationRequest,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> ConversationInfo:
    async with request.app.state.session_factory() as session:
        conversation = await chat_service.rename_conversation(
            session, workspace.id, cid, body.title
        )
    if conversation is None:
        raise HTTPException(status_code=404, detail="conversation not found")
    return ConversationInfo.model_validate(conversation)


@router.delete("/workspaces/{wid}/conversations/{cid}", status_code=204)
async def delete_conversation(
    cid: str, request: Request, workspace: Workspace = Depends(get_workspace_or_404)
) -> None:
    async with request.app.state.session_factory() as session:
        deleted = await chat_service.delete_conversation(session, workspace.id, cid)
    if not deleted:
        raise HTTPException(status_code=404, detail="conversation not found")
