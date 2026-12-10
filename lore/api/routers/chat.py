"""Chat endpoints, scoped under /api/workspaces/{wid}:

- POST  .../chat — SSE stream of token/tool_call/tool_result/citations/done/error
- GET   .../chat/meta — composer tray data source (model + agent modes)
- GET   .../chat/suggestions — starter suggestions from settings
- GET   .../conversations — history picker list (latest first, bounded)
- GET   .../conversations/{cid}/messages — restore one conversation (oldest first)
- PATCH .../conversations/{cid}/messages/{mid} — edit a user message, truncate tail
- DELETE .../conversations/{cid}/messages/{mid} — delete a message and its tail

All routes inherit auth + workspace ownership from get_workspace_or_404.
"""

from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse

from lore.api.contracts import (
    ChatMeta,
    ChatRequest,
    ConversationInfo,
    ConversationList,
    EditMessageRequest,
    MessageInfo,
    MessageList,
    RenameConversationRequest,
    SuggestionList,
)
from lore.api.routers.workspaces import get_workspace_or_404
from lore.chat import service as chat_service
from lore.chat.service import starter_suggestions, stream_chat
from lore.core.stream import SSE_HEADERS, sse
from lore.db.models import Workspace

router = APIRouter()


@router.post("/workspaces/{wid}/chat")
async def chat(
    body: ChatRequest,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> StreamingResponse:
    # regenerate 续写既有会话,没有 cid 无从谈起:HTTP 层 422,不起流
    if body.regenerate and not body.conversation_id:
        raise HTTPException(
            status_code=422, detail="conversation_id is required when regenerate=true"
        )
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
                regenerate=body.regenerate,
                doc_ids=body.doc_ids,
                agent_kind=body.agent,
            ):
                yield sse(event)
        except Exception as exc:  # noqa: BLE001 - errors become SSE events, never a broken connection
            detail = str(exc) or exc.__class__.__name__
            yield sse({"type": "error", "detail": detail})

    return StreamingResponse(event_source(), media_type="text/event-stream", headers=SSE_HEADERS)


@router.get("/workspaces/{wid}/chat/meta")
async def chat_meta(
    request: Request, workspace: Workspace = Depends(get_workspace_or_404)
) -> ChatMeta:
    """Composer 工具菜单的数据源:当前模型名 + 可用 agent 模式。
    技能与链接器没有对应后端实现,如实返回空列表(前端显示空态)。"""
    settings = request.app.state.settings
    return ChatMeta(
        model=settings.llm_model,
        modes=[AgentMode(id="chat"), AgentMode(id="research")],
        skills=[],
        connectors=[],
    )


@router.get("/workspaces/{wid}/chat/suggestions")
async def chat_suggestions(
    request: Request, workspace: Workspace = Depends(get_workspace_or_404)
) -> SuggestionList:
    return SuggestionList(items=starter_suggestions(request.app.state.settings))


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


@router.patch("/workspaces/{wid}/conversations/{cid}/messages/{mid}")
async def edit_message(
    cid: str,
    mid: str,
    body: EditMessageRequest,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> MessageInfo:
    async with request.app.state.session_factory() as session:
        edited = await chat_service.edit_user_message(
            session, workspace.id, cid, mid, body.content
        )
    if edited is None:
        raise HTTPException(status_code=404, detail="message not found")
    return MessageInfo.model_validate(edited)


@router.delete("/workspaces/{wid}/conversations/{cid}/messages/{mid}", status_code=204)
async def delete_message(
    cid: str,
    mid: str,
    request: Request,
    workspace: Workspace = Depends(get_workspace_or_404),
) -> None:
    async with request.app.state.session_factory() as session:
        deleted = await chat_service.delete_message_from(session, workspace.id, cid, mid)
    if not deleted:
        raise HTTPException(status_code=404, detail="message not found")
