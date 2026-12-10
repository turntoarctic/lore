"""API contracts: pydantic models for request/response bodies."""

from lore.api.contracts.auth import AuthUser, LoginRequest, LoginResponse
from lore.api.contracts.calendar import (
    CalendarEventCreate,
    CalendarEventInfo,
    CalendarEventList,
    CalendarEventUpdate,
)
from lore.api.contracts.chat import (
    AgentMode,
    ChatMeta,
    ChatRequest,
    ConversationInfo,
    ConversationList,
    EditMessageRequest,
    MessageInfo,
    MessageList,
    RenameConversationRequest,
    SuggestionList,
)
from lore.api.contracts.documents import DocumentInfo, DocumentList, UploadResponse
from lore.api.contracts.notebooks import (
    NotebookCreate,
    NotebookInfo,
    NotebookList,
    NotebookRecordInfo,
    NotebookRecordList,
    NotebookUpdate,
    RecordCreate,
)
from lore.api.contracts.practice import (
    AttemptCreate,
    AttemptInfo,
    GenerateRequest,
    PracticeSummary,
    QuestionInfo,
    QuestionList,
)
from lore.api.contracts.research import ResearchRequest
from lore.api.contracts.tasks import (
    TaskCreate,
    TaskInfo,
    TaskList,
    TaskStatus,
    TaskUpdate,
)
from lore.api.contracts.workspaces import CreateWorkspaceRequest, WorkspaceInfo, WorkspaceList

__all__ = [
    "AttemptCreate",
    "AttemptInfo",
    "AuthUser",
    "CalendarEventCreate",
    "CalendarEventInfo",
    "CalendarEventList",
    "CalendarEventUpdate",
    "AgentMode",
    "ChatMeta",
    "ChatRequest",
    "ConversationInfo",
    "ConversationList",
    "CreateWorkspaceRequest",
    "DocumentInfo",
    "DocumentList",
    "EditMessageRequest",
    "GenerateRequest",
    "LoginRequest",
    "LoginResponse",
    "MessageInfo",
    "MessageList",
    "NotebookCreate",
    "NotebookInfo",
    "NotebookList",
    "NotebookRecordInfo",
    "NotebookRecordList",
    "NotebookUpdate",
    "PracticeSummary",
    "QuestionInfo",
    "QuestionList",
    "RecordCreate",
    "RenameConversationRequest",
    "ResearchRequest",
    "SuggestionList",
    "TaskCreate",
    "TaskInfo",
    "TaskList",
    "TaskStatus",
    "TaskUpdate",
    "UploadResponse",
    "WorkspaceInfo",
    "WorkspaceList",
]
