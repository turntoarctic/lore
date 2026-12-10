"""Chat orchestration: history persistence + RAG context + agent streaming."""

import uuid
from collections.abc import AsyncIterator
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from lore.agents.base_agent import Agent
from lore.agents.runner import build_agent
from lore.core.config import Settings
from lore.core.llm import LLMProvider
from lore.db.models import Conversation, Message, utcnow
from lore.rag.embeddings import EmbeddingProvider
from lore.rag.pipeline import retrieve
from lore.rag.vectorstore import VectorStore

HISTORY_LIMIT = 20
CONVERSATION_LIMIT = 50


async def stream_chat(
    *,
    settings: Settings,
    session_factory: async_sessionmaker[AsyncSession],
    provider: LLMProvider,
    store: VectorStore,
    embedder: EmbeddingProvider,
    workspace_id: str,
    message: str,
    conversation_id: str | None,
    use_rag: bool,
    regenerate: bool = False,
    doc_ids: list[str] | None = None,
    agent_kind: str = "chat",
) -> AsyncIterator[dict[str, Any]]:
    """Yield SSE-ready event dicts; the route only serializes them.

    regenerate=True:不落新用户消息、忽略 message,以既有历史续写
    (conversation_id 必填且必须属于该区,否则报错);不截断任何消息。
    doc_ids 非空时 RAG 检索限定在这些文档内(资源选择器)。
    agent_kind 选 agent(chat/research),未知 kind 由 runner 报错 → SSE error。
    """
    async with session_factory() as session:
        if regenerate:
            conversation = await session.get(Conversation, conversation_id or "")
            if conversation is None or conversation.workspace_id != workspace_id:
                raise ValueError("conversation not found")
        else:
            conversation = await _get_or_create_conversation(
                session, conversation_id, workspace_id, message
            )
        agent: Agent = build_agent(
            agent_kind,
            provider=provider,
            store=store,
            embedder=embedder,
            settings=settings,
            workspace_id=conversation.workspace_id,
        )
        if not regenerate:
            session.add(
                Message(
                    id=str(uuid.uuid4()),
                    conversation_id=conversation.id,
                    role="user",
                    content=message,
                    created_at=utcnow(),
                )
            )
            await session.commit()

        system = agent.system_prompt
        # regenerate 无 message 文本可检索,RAG 分支跳过
        if use_rag and not regenerate:
            hits = await retrieve(
                store,
                embedder,
                message,
                settings.vector_top_k,
                workspace_id=conversation.workspace_id,
                doc_ids=doc_ids,
            )
            yield {
                "type": "citations",
                "sources": [
                    {
                        "doc_id": hit.doc_id,
                        "filename": hit.filename,
                        "score": hit.score,
                        "snippet": hit.snippet,
                    }
                    for hit in hits
                ],
            }
            if hits:
                passages = "\n\n".join(
                    f"[{hit.filename} | score={hit.score:.4f}]\n{hit.snippet}"
                    for hit in hits
                )
                system = (
                    f"{system}\n\nAnswer using these passages from the user's "
                    f"uploaded documents when they are relevant:\n{passages}"
                )

        llm_messages = await _recent_history(session, conversation.id)
        parts: list[str] = []
        async for event in agent.run_stream(system=system, messages=llm_messages):
            if event["type"] == "token":
                parts.append(event["content"])
            yield event

        assistant_message = Message(
            id=str(uuid.uuid4()),
            conversation_id=conversation.id,
            role="assistant",
            content="".join(parts),
            created_at=utcnow(),
        )
        session.add(assistant_message)
        await session.commit()
        yield {
            "type": "done",
            "conversation_id": conversation.id,
            "message_id": assistant_message.id,
        }


TITLE_MAX_CHARS = 80


def _title_from(message: str) -> str:
    """首条用户消息截断成会话标题(DeepTutor 同款行为)。"""
    collapsed = " ".join(message.split())
    return collapsed[:TITLE_MAX_CHARS] or None


async def rename_conversation(
    session: AsyncSession, workspace_id: str, conversation_id: str, title: str
) -> Conversation | None:
    """重命名会话;跨区/不存在返回 None(与消息读取同一规则)。"""
    conversation = await session.get(Conversation, conversation_id)
    if conversation is None or conversation.workspace_id != workspace_id:
        return None
    cleaned = title.strip()
    conversation.title = cleaned[:TITLE_MAX_CHARS] if cleaned else None
    await session.commit()
    return conversation


async def delete_conversation(
    session: AsyncSession, workspace_id: str, conversation_id: str
) -> bool:
    """删除会话及其消息;跨区/不存在返回 False。"""
    conversation = await session.get(Conversation, conversation_id)
    if conversation is None or conversation.workspace_id != workspace_id:
        return False
    await session.execute(
        delete(Message).where(Message.conversation_id == conversation_id)
    )
    await session.delete(conversation)
    await session.commit()
    return True


async def edit_user_message(
    session: AsyncSession,
    workspace_id: str,
    conversation_id: str,
    message_id: str,
    content: str,
) -> Message | None:
    """仅 user 角色可编辑:更新内容并删除其后所有消息,返回被编辑的消息;
    跨区/不存在/非 user 返回 None。"""
    messages = await get_conversation_messages(session, workspace_id, conversation_id)
    if messages is None:
        return None
    index = next(
        (i for i, m in enumerate(messages) if m.id == message_id and m.role == "user"),
        None,
    )
    if index is None:
        return None
    messages[index].content = content
    for message in messages[index + 1 :]:
        await session.delete(message)
    await session.commit()
    return messages[index]


async def delete_message_from(
    session: AsyncSession, workspace_id: str, conversation_id: str, message_id: str
) -> bool:
    """删除该消息及其后所有消息(不分角色);跨区/不存在返回 False。"""
    messages = await get_conversation_messages(session, workspace_id, conversation_id)
    if messages is None:
        return False
    index = next((i for i, m in enumerate(messages) if m.id == message_id), None)
    if index is None:
        return False
    for message in messages[index:]:
        await session.delete(message)
    await session.commit()
    return True


def starter_suggestions(settings: Settings) -> list[str]:
    """chat_starters 按 `,` 切分,去空白、丢空段;未配置 → []。"""
    return [part.strip() for part in settings.chat_starters.split(",") if part.strip()]


async def _get_or_create_conversation(
    session: AsyncSession, conversation_id: str | None, workspace_id: str, title: str
) -> Conversation:
    if conversation_id:
        existing = await session.get(Conversation, conversation_id)
        # 查不到或不属于当前区 → 一律静默新建当前区会话,绝不跨区续聊
        if existing is not None and existing.workspace_id == workspace_id:
            return existing
    conversation = Conversation(
        id=str(uuid.uuid4()),
        created_at=utcnow(),
        workspace_id=workspace_id,
        title=_title_from(title),
    )
    session.add(conversation)
    return conversation


async def list_conversations(
    session: AsyncSession, workspace_id: str
) -> list[Conversation]:
    """Latest-first conversation list for the history picker (bounded)."""
    result = await session.execute(
        select(Conversation)
        .where(Conversation.workspace_id == workspace_id)
        .order_by(Conversation.created_at.desc())
        .limit(CONVERSATION_LIMIT)
    )
    return list(result.scalars())


async def get_conversation_messages(
    session: AsyncSession, workspace_id: str, conversation_id: str
) -> list[Message] | None:
    """Oldest-first messages of a conversation, or None when the conversation
    does not exist or belongs to another workspace (no cross-workspace reads)."""
    conversation = await session.get(Conversation, conversation_id)
    if conversation is None or conversation.workspace_id != workspace_id:
        return None
    result = await session.execute(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.created_at)
    )
    return list(result.scalars())


async def _recent_history(session: AsyncSession, conversation_id: str) -> list[dict[str, str]]:
    result = await session.execute(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.created_at.desc())
        .limit(HISTORY_LIMIT)
    )
    messages = list(result.scalars())
    messages.reverse()  # oldest -> newest
    return [{"role": message.role, "content": message.content} for message in messages]
