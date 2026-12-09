from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

TaskStatus = Literal["todo", "doing", "done"]


class TaskCreate(BaseModel):
    title: str
    status: TaskStatus = "todo"
    note: str | None = None
    due_date: str | None = None
    color: str | None = None


class TaskUpdate(BaseModel):
    # 全可选:PATCH 只动请求体里出现的字段(default None = 未传)。
    # NOT NULL 列不用 | None:显式传 null 被 str/bool/int 校验拒成 422,
    # 而不是setattr(None) 炸 IntegrityError 变 500;可空列保留 | None 供清空。
    title: str = None
    note: str | None = None
    status: TaskStatus = None
    due_date: str | None = None
    color: str | None = None
    archived: bool = None
    position: int = None


class TaskInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    note: str | None
    status: str
    due_date: str | None
    color: str | None
    archived: bool
    position: int
    created_at: datetime


class TaskList(BaseModel):
    items: list[TaskInfo]
