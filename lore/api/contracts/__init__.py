"""API contracts: pydantic models for request/response bodies."""

from lore.api.contracts.auth import AuthUser, LoginRequest, LoginResponse
from lore.api.contracts.chat import ChatRequest
from lore.api.contracts.documents import DocumentInfo, DocumentList, UploadResponse
from lore.api.contracts.research import ResearchRequest

__all__ = [
    "AuthUser",
    "ChatRequest",
    "DocumentInfo",
    "DocumentList",
    "LoginRequest",
    "LoginResponse",
    "ResearchRequest",
    "UploadResponse",
]
