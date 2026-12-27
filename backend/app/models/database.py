"""Pydantic models for database entities (conversations, projects, files, memory, settings)."""

from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, ConfigDict


# ---------------------------------------------------------------------------
# Conversation models
# ---------------------------------------------------------------------------

class ConversationBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    model: Optional[str] = Field("qwen3.5:4b")
    project_id: Optional[int] = None


class ConversationCreate(ConversationBase):
    pass


class ConversationUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=200)
    model: Optional[str] = None
    archived: Optional[bool] = None


class ConversationResponse(ConversationBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    updated_at: datetime
    archived_at: Optional[datetime] = None
    message_count: int = 0


class ConversationListResponse(BaseModel):
    conversations: List[ConversationResponse]
    total: int


# ---------------------------------------------------------------------------
# Message models
# ---------------------------------------------------------------------------

class MessageBase(BaseModel):
    role: str = Field(..., pattern="^(user|assistant|system)$")
    content: str = Field(..., min_length=1)
    model: Optional[str] = None
    request_id: Optional[str] = None
    status: Optional[str] = Field("completed", pattern="^(completed|streaming|stopped|error)$")
    generation_metadata: Optional[Dict[str, Any]] = Field(default_factory=dict)


class MessageCreate(MessageBase):
    conversation_id: int


class MessageResponse(MessageBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    conversation_id: int
    created_at: datetime
    updated_at: datetime


class MessageListResponse(BaseModel):
    messages: List[MessageResponse]
    total: int


# ---------------------------------------------------------------------------
# Project models
# ---------------------------------------------------------------------------

class ProjectBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = ""
    instructions: Optional[str] = ""
    default_model: Optional[str] = "qwen3.5:4b"
    generation_settings: Optional[Dict[str, Any]] = Field(default_factory=dict)


class ProjectCreate(ProjectBase):
    pass


class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    description: Optional[str] = None
    instructions: Optional[str] = None
    default_model: Optional[str] = None
    generation_settings: Optional[Dict[str, Any]] = None


class ProjectResponse(ProjectBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    updated_at: datetime
    conversation_count: int = 0


class ProjectListResponse(BaseModel):
    projects: List[ProjectResponse]
    total: int


# ---------------------------------------------------------------------------
# Project file models
# ---------------------------------------------------------------------------

class ProjectFileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    original_filename: str
    stored_filename: str
    mime_type: str
    file_size: int
    checksum: str
    created_at: datetime


class ProjectFileUploadResponse(BaseModel):
    id: int
    original_filename: str
    stored_filename: str
    mime_type: str
    file_size: int
    checksum: str


# ---------------------------------------------------------------------------
# Memory models
# ---------------------------------------------------------------------------

class MemoryEntryBase(BaseModel):
    content: str = Field(..., min_length=1)
    category: Optional[str] = Field("fact", max_length=50)
    source: Optional[str] = Field("manual", max_length=50)
    importance: Optional[int] = Field(5, ge=1, le=10)
    project_id: Optional[int] = None


class MemoryEntryCreate(MemoryEntryBase):
    pass


class MemoryEntryUpdate(BaseModel):
    content: Optional[str] = Field(None, min_length=1)
    category: Optional[str] = Field(None, max_length=50)
    source: Optional[str] = Field(None, max_length=50)
    importance: Optional[int] = Field(None, ge=1, le=10)


class MemoryEntryResponse(MemoryEntryBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    updated_at: datetime


class MemoryEntryListResponse(BaseModel):
    memories: List[MemoryEntryResponse]
    total: int


# ---------------------------------------------------------------------------
# Settings models
# ---------------------------------------------------------------------------

class SettingItem(BaseModel):
    key: str
    value: str


class SettingsUpdate(BaseModel):
    settings: Dict[str, str]


class SettingsResponse(BaseModel):
    settings: Dict[str, str]


# ---------------------------------------------------------------------------
# Backup models
# ---------------------------------------------------------------------------

class BackupInfo(BaseModel):
    filename: str
    path: str
    size_bytes: int
    checksum: str
    created_at: str


class BackupListResponse(BaseModel):
    backups: List[BackupInfo]


class RestoreResponse(BaseModel):
    restored_from: str
    restored_at: str


# ---------------------------------------------------------------------------
# Search models
# ---------------------------------------------------------------------------

class SearchResult(BaseModel):
    type: str  # "conversation" | "message" | "project" | "memory"
    id: int
    title: Optional[str] = None
    content: Optional[str] = None
    created_at: Optional[str] = None


class SearchResponse(BaseModel):
    results: List[SearchResult]
    total: int
