from datetime import datetime

from pydantic import BaseModel, ConfigDict


class ChatRequest(BaseModel):
    message: str
    conversation_id: str | None = None
    use_rag: bool = False
    regenerate: bool = False
    # 资源选择器:限定检索范围的文档 id(空/None = 全库检索)
    doc_ids: list[str] | None = None
    # 模式菜单:agent kind(chat=标准对话, research=深度研究)
    agent: str = "chat"


class AgentMode(BaseModel):
    """Composer 模式菜单的一个选项(agent runner 的 kind)。"""

    id: str
    label: str | None = None


class ChatMeta(BaseModel):
    """GET .../chat/meta:composer 工具菜单数据源。"""

    model: str
    modes: list[AgentMode] = []
    skills: list[str] = []
    connectors: list[str] = []


class ConversationInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str | None
    created_at: datetime


class ConversationList(BaseModel):
    items: list[ConversationInfo]


class RenameConversationRequest(BaseModel):
    title: str


class MessageInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    role: str
    content: str
    created_at: datetime


class MessageList(BaseModel):
    items: list[MessageInfo]


class EditMessageRequest(BaseModel):
    content: str


class SuggestionList(BaseModel):
    items: list[str]
