from datetime import datetime

from pydantic import BaseModel, ConfigDict


class NotebookCreate(BaseModel):
    name: str
    color: str | None = None


class NotebookUpdate(BaseModel):
    # 全可选:PATCH 只动请求体里出现的字段(default None = 未传)。
    # NOT NULL 列不用 | None:显式传 null 被 str 校验拒成 422,
    # 而不是 setattr(None) 炸 IntegrityError 变 500;可空列保留 | None 供清空。
    name: str = None
    color: str | None = None


class NotebookInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    color: str | None
    created_at: datetime


class NotebookList(BaseModel):
    items: list[NotebookInfo]


class RecordCreate(BaseModel):
    content: str
    summary: str | None = None
    kind: str = "chat_snippet"
    conversation_id: str | None = None
    message_id: str | None = None


class NotebookRecordInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    kind: str
    content: str
    summary: str | None
    conversation_id: str | None
    message_id: str | None
    created_at: datetime


class NotebookRecordList(BaseModel):
    items: list[NotebookRecordInfo]
