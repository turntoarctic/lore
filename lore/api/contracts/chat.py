from datetime import datetime

from pydantic import BaseModel, ConfigDict


class ChatRequest(BaseModel):
    message: str
    conversation_id: str | None = None
    use_rag: bool = False
    regenerate: bool = False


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
