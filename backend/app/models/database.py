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
    # Empty content is valid for persisted assistant placeholders while a
    # stream is starting, or if generation fails before producing output.
    content: str = ""
    model: Optional[str] = None
    request_id: Optional[str] = None
    status: Optional[str] = Field("completed", pattern="^(completed|streaming|stopped|error)$")
    generation_metadata: Optional[Dict[str, Any]] = Field(default_factory=dict)


class MessageCreate(MessageBase):
    conversation_id: int
    content: str = Field(..., min_length=1)


class MessageResponse(MessageBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    conversation_id: int
    created_at: datetime
    updated_at: datetime


class MessageListResponse(BaseModel):
    messages: List[MessageResponse]
    total: int


class SendMessageResponse(BaseModel):
    """Response returned when a message exchange is staged for streaming."""

    user_message: MessageResponse
    assistant_message_id: int
    request_id: str
    stream_url: str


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
# Agent models
# ---------------------------------------------------------------------------

class AgentBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = ""
    instructions: Optional[str] = ""
    model: Optional[str] = "qwen3.5:4b"
    system_prompt: Optional[str] = ""
    allowed_tools: Optional[List[str]] = Field(default_factory=list)
    is_enabled: Optional[bool] = True
    permission_profile: Optional[str] = "restricted"


class AgentCreate(AgentBase):
    pass


class AgentUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    description: Optional[str] = None
    instructions: Optional[str] = None
    model: Optional[str] = None
    system_prompt: Optional[str] = None
    allowed_tools: Optional[List[str]] = None
    is_enabled: Optional[bool] = None
    is_active: Optional[bool] = None
    permission_profile: Optional[str] = None


class AgentResponse(AgentBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    is_active: bool = False
    created_at: datetime
    updated_at: datetime


class AgentListResponse(BaseModel):
    agents: List[AgentResponse]
    total: int


class AgentActivityResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    agent_id: int
    action: str
    input_data: Dict[str, Any]
    output_data: Dict[str, Any]
    status: str
    created_at: datetime
    completed_at: Optional[datetime] = None


# ---------------------------------------------------------------------------
# Tool models
# ---------------------------------------------------------------------------

class ToolBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = ""
    tool_type: Optional[str] = "file"
    command_template: Optional[str] = ""
    allowed_paths: Optional[List[str]] = Field(default_factory=list)
    allowed_args: Optional[List[str]] = Field(default_factory=list)
    is_enabled: Optional[bool] = False
    requires_approval: Optional[bool] = True
    timeout_seconds: Optional[int] = 30
    max_output_size: Optional[int] = 1048576


class ToolCreate(ToolBase):
    pass


class ToolUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    description: Optional[str] = None
    tool_type: Optional[str] = None
    command_template: Optional[str] = None
    allowed_paths: Optional[List[str]] = None
    allowed_args: Optional[List[str]] = None
    is_enabled: Optional[bool] = None
    requires_approval: Optional[bool] = None
    timeout_seconds: Optional[int] = None
    max_output_size: Optional[int] = None


class ToolResponse(ToolBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    updated_at: datetime


class ToolListResponse(BaseModel):
    tools: List[ToolResponse]
    total: int


class ToolExecutionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tool_id: int
    agent_id: Optional[int]
    command_executed: str
    status: str
    exit_code: Optional[int]
    output: Optional[str]
    error_output: Optional[str]
    execution_time_ms: Optional[int]
    started_at: datetime
    completed_at: Optional[datetime] = None


# ---------------------------------------------------------------------------
# Skill models
# ---------------------------------------------------------------------------

class SkillBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = ""
    instructions: Optional[str] = ""


class SkillCreate(SkillBase):
    is_enabled: bool = True


class SkillUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    description: Optional[str] = None
    instructions: Optional[str] = None
    is_enabled: Optional[bool] = None


class SkillResponse(SkillBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    is_enabled: bool = True
    created_at: datetime
    updated_at: datetime


class SkillListResponse(BaseModel):
    skills: List[SkillResponse]
    total: int


# ---------------------------------------------------------------------------
# Knowledge Base models
# ---------------------------------------------------------------------------

class KnowledgeDocumentBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    content: str = Field(..., min_length=1)
    category: Optional[str] = Field("general", max_length=50)
    tags: Optional[List[str]] = Field(default_factory=list)
    source: Optional[str] = Field("manual", max_length=100)


class KnowledgeDocumentCreate(KnowledgeDocumentBase):
    pass


class KnowledgeDocumentUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=200)
    content: Optional[str] = Field(None, min_length=1)
    category: Optional[str] = Field(None, max_length=50)
    tags: Optional[List[str]] = None
    source: Optional[str] = Field(None, max_length=100)


class KnowledgeDocumentResponse(KnowledgeDocumentBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    updated_at: datetime


class KnowledgeListResponse(BaseModel):
    documents: List[KnowledgeDocumentResponse]
    total: int


# ---------------------------------------------------------------------------
# Activity feed models
# ---------------------------------------------------------------------------

class ActivityEvent(BaseModel):
    id: str
    type: str
    title: str
    description: str = ""
    status: str = "info"
    timestamp: str
    entity_id: Optional[int] = None


class ActivityListResponse(BaseModel):
    events: List[ActivityEvent]
    total: int
    counts: Dict[str, int]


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
