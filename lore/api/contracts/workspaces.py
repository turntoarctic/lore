from datetime import datetime

from pydantic import BaseModel, ConfigDict


class WorkspaceInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    is_default: bool
    created_at: datetime


class CreateWorkspaceRequest(BaseModel):
    name: str


class WorkspaceList(BaseModel):
    items: list[WorkspaceInfo]
