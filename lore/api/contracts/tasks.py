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
    # 全可选:PATCH 只动请求体里出现的字段
    title: str | None = None
    note: str | None = None
    status: TaskStatus | None = None
    due_date: str | None = None
    color: str | None = None
    archived: bool | None = None
    position: int | None = None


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
