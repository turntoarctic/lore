from datetime import datetime

from pydantic import BaseModel, ConfigDict


class DocumentInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    filename: str
    chunk_count: int
    created_at: datetime


class DocumentList(BaseModel):
    items: list[DocumentInfo]


class UploadResponse(BaseModel):
    id: str
    filename: str
    chunk_count: int
