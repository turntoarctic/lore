from datetime import datetime

from pydantic import BaseModel, ConfigDict


class WorkspaceInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    user_id: str | None  # NULL = 内置默认区(共享兜底)
    is_default: bool
    created_at: datetime


class CreateWorkspaceRequest(BaseModel):
    name: str


class WorkspaceList(BaseModel):
    items: list[WorkspaceInfo]
