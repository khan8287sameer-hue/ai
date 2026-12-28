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


# ============================================================================
# Cybersecurity Ecosystem Models (schema v9)
# ============================================================================

# ---------------------------------------------------------------------------
# Security Scope (global security policies)
# ---------------------------------------------------------------------------

class CyberSecurityScopeBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = ""
    default_policy: str = Field("local_lab_only", pattern="^(local_lab_only|authorized_external|restricted)$")
    allow_passive_recon: bool = True
    allow_active_testing: bool = False
    allow_destructive_testing: bool = False
    allow_external_targets: bool = False
    max_assessment_duration_seconds: int = Field(3600, ge=60, le=86400)
    rate_limit_requests_per_minute: int = Field(60, ge=1, le=10000)


class CyberSecurityScopeCreate(CyberSecurityScopeBase):
    pass


class CyberSecurityScopeUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    description: Optional[str] = None
    default_policy: Optional[str] = Field(None, pattern="^(local_lab_only|authorized_external|restricted)$")
    allow_passive_recon: Optional[bool] = None
    allow_active_testing: Optional[bool] = None
    allow_destructive_testing: Optional[bool] = None
    allow_external_targets: Optional[bool] = None
    max_assessment_duration_seconds: Optional[int] = Field(None, ge=60, le=86400)
    rate_limit_requests_per_minute: Optional[int] = Field(None, ge=1, le=10000)


class CyberSecurityScopeResponse(CyberSecurityScopeBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    created_at: datetime
    updated_at: datetime


class CyberSecurityScopeListResponse(BaseModel):
    scopes: List[CyberSecurityScopeResponse]
    total: int


# ---------------------------------------------------------------------------
# Assessments
# ---------------------------------------------------------------------------

class CyberAssessmentBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    description: Optional[str] = ""
    domain: str = Field(..., pattern="^(reconnaissance|web_app_security|vulnerability_assessment|network_security|source_code_security|cloud_infrastructure|osint_threat_intel|digital_forensics|malware_analysis|security_automation)$")
    target: str = Field(..., min_length=1)
    authorized_scope: str = Field("local_lab", pattern="^(local_lab|user_owned|authorized_external)$")
    excluded_targets: Optional[List[str]] = Field(default_factory=list)
    permitted_operations: Optional[List[str]] = Field(default_factory=list)
    rate_limit_per_minute: int = Field(60, ge=1, le=10000)
    max_duration_seconds: int = Field(3600, ge=60, le=86400)
    network_permission: bool = False


class CyberAssessmentCreate(CyberAssessmentBase):
    pass


class CyberAssessmentUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    description: Optional[str] = None
    domain: Optional[str] = Field(None, pattern="^(reconnaissance|web_app_security|vulnerability_assessment|network_security|source_code_security|cloud_infrastructure|osint_threat_intel|digital_forensics|malware_analysis|security_automation)$")
    target: Optional[str] = Field(None, min_length=1)
    authorized_scope: Optional[str] = Field(None, pattern="^(local_lab|user_owned|authorized_external)$")
    excluded_targets: Optional[List[str]] = None
    permitted_operations: Optional[List[str]] = None
    rate_limit_per_minute: Optional[int] = Field(None, ge=1, le=10000)
    max_duration_seconds: Optional[int] = Field(None, ge=60, le=86400)
    network_permission: Optional[bool] = None
    status: Optional[str] = Field(None, pattern="^(planned|approved|running|completed|cancelled|expired)$")
    approval_state: Optional[str] = Field(None, pattern="^(pending|approved|rejected|expired|cancelled)$")


class CyberAssessmentResponse(CyberAssessmentBase):
    model_config = ConfigDict(from_attributes=True)
    id: str
    status: str
    approval_state: str
    created_by: str
    created_at: datetime
    updated_at: datetime
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None


class CyberAssessmentListResponse(BaseModel):
    assessments: List[CyberAssessmentResponse]
    total: int


# ---------------------------------------------------------------------------
# Assessment Scopes
# ---------------------------------------------------------------------------

class CyberAssessmentScopeBase(BaseModel):
    assessment_id: str
    target_pattern: str = Field(..., min_length=1)
    is_excluded: bool = False
    permitted_operations: Optional[List[str]] = Field(default_factory=list)
    requires_approval: bool = True
    network_access: bool = False


class CyberAssessmentScopeCreate(CyberAssessmentScopeBase):
    pass


class CyberAssessmentScopeResponse(CyberAssessmentScopeBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    created_at: datetime


# ---------------------------------------------------------------------------
# Findings
# ---------------------------------------------------------------------------

class CyberFindingBase(BaseModel):
    assessment_id: Optional[str] = None
    tool_id: Optional[int] = None
    skill_id: Optional[int] = None
    domain: str = Field(..., pattern="^(reconnaissance|web_app_security|vulnerability_assessment|network_security|source_code_security|cloud_infrastructure|osint_threat_intel|digital_forensics|malware_analysis|security_automation)$")
    title: str = Field(..., min_length=1, max_length=200)
    description: str = Field(..., min_length=1)
    risk_level: str = Field("medium", pattern="^(low|medium|high|critical)$")
    cvss_score: Optional[float] = Field(None, ge=0, le=10)
    cvss_vector: Optional[str] = None
    deduplication_key: str = Field(..., min_length=1)
    evidence: Optional[List[str]] = Field(default_factory=list)
    remediation: Optional[str] = ""
    source_tool: Optional[str] = ""
    source_skill: Optional[str] = ""
    status: str = Field("open", pattern="^(open|false_positive|resolved|accepted)$")


class CyberFindingCreate(CyberFindingBase):
    pass


class CyberFindingUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=200)
    description: Optional[str] = Field(None, min_length=1)
    risk_level: Optional[str] = Field(None, pattern="^(low|medium|high|critical)$")
    cvss_score: Optional[float] = Field(None, ge=0, le=10)
    cvss_vector: Optional[str] = None
    evidence: Optional[List[str]] = None
    remediation: Optional[str] = None
    status: Optional[str] = Field(None, pattern="^(open|false_positive|resolved|accepted)$")


class CyberFindingResponse(CyberFindingBase):
    model_config = ConfigDict(from_attributes=True)
    id: str
    created_at: datetime
    updated_at: datetime


class CyberFindingListResponse(BaseModel):
    findings: List[CyberFindingResponse]
    total: int


# ---------------------------------------------------------------------------
# Cyber Tools (registry)
# ---------------------------------------------------------------------------

class CyberToolBase(BaseModel):
    tool_id: str = Field(..., min_length=1, max_length=100)
    name: str = Field(..., min_length=1, max_length=200)
    category: str = Field(..., pattern="^(reconnaissance|web_app_security|vulnerability_assessment|network_security|source_code_security|cloud_infrastructure|osint_threat_intel|digital_forensics|malware_analysis|security_automation|utility)$")
    description: Optional[str] = ""
    version: Optional[str] = ""
    os_compatibility: Optional[List[str]] = Field(default_factory=list)
    required_permissions: Optional[List[str]] = Field(default_factory=list)
    input_schema: Optional[Dict[str, Any]] = Field(default_factory=dict)
    output_schema: Optional[Dict[str, Any]] = Field(default_factory=dict)
    risk_classification: str = Field("medium", pattern="^(low|medium|high|critical)$")
    network_requirements: Optional[List[str]] = Field(default_factory=list)
    execution_method: str = Field("powershell", pattern="^(powershell|cmd|docker|windows_sandbox|vm|python|binary)$")
    documentation: Optional[str] = ""


class CyberToolCreate(CyberToolBase):
    pass


class CyberToolUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    category: Optional[str] = Field(None, pattern="^(reconnaissance|web_app_security|vulnerability_assessment|network_security|source_code_security|cloud_infrastructure|osint_threat_intel|digital_forensics|malware_analysis|security_automation|utility)$")
    description: Optional[str] = None
    version: Optional[str] = None
    installation_status: Optional[str] = Field(None, pattern="^(installed|not_installed|unknown|unavailable)$")
    availability_status: Optional[str] = Field(None, pattern="^(available|unavailable|unknown)$")
    os_compatibility: Optional[List[str]] = None
    required_permissions: Optional[List[str]] = None
    input_schema: Optional[Dict[str, Any]] = None
    output_schema: Optional[Dict[str, Any]] = None
    risk_classification: Optional[str] = Field(None, pattern="^(low|medium|high|critical)$")
    network_requirements: Optional[List[str]] = None
    execution_method: Optional[str] = Field(None, pattern="^(powershell|cmd|docker|windows_sandbox|vm|python|binary)$")
    documentation: Optional[str] = None
    test_status: Optional[str] = Field(None, pattern="^(untested|tested|failed)$")


class CyberToolResponse(CyberToolBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    installation_status: str
    availability_status: str
    detected_at: Optional[datetime] = None
    test_status: str
    created_at: datetime
    updated_at: datetime


class CyberToolListResponse(BaseModel):
    tools: List[CyberToolResponse]
    total: int


# ---------------------------------------------------------------------------
# Tool Executions
# ---------------------------------------------------------------------------

class CyberToolExecutionBase(BaseModel):
    tool_id: int
    assessment_id: Optional[str] = None
    command: str = Field(..., min_length=1)
    adapter_used: str = Field("powershell", pattern="^(powershell|cmd|docker|windows_sandbox|vm|python|binary)$")
    status: str = Field("pending", pattern="^(pending|completed|error|timeout|cancelled)$")
    exit_code: Optional[int] = None
    output: Optional[str] = None
    error_output: Optional[str] = None
    execution_time_ms: Optional[int] = None
    isolation_level: str = Field("application", pattern="^(application|windows_sandbox|docker|vm|none)$")
    approved: bool = False
    approval_id: Optional[int] = None


class CyberToolExecutionCreate(CyberToolExecutionBase):
    pass


class CyberToolExecutionResponse(CyberToolExecutionBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    started_at: datetime
    completed_at: Optional[datetime] = None


# ---------------------------------------------------------------------------
# Cyber Skills
# ---------------------------------------------------------------------------

class CyberSkillBase(BaseModel):
    skill_id: str = Field(..., min_length=1, max_length=100)
    name: str = Field(..., min_length=1, max_length=200)
    category: str = Field(..., pattern="^(reconnaissance|web_app_security|vulnerability_assessment|network_security|source_code_security|cloud_infrastructure|osint_threat_intel|digital_forensics|malware_analysis|security_automation|reporting)$")
    objective: str = Field(..., min_length=1)
    description: Optional[str] = ""
    required_tools: Optional[List[str]] = Field(default_factory=list)
    required_permissions: Optional[List[str]] = Field(default_factory=list)
    input_parameters: Optional[List[str]] = Field(default_factory=list)
    execution_workflow: Optional[List[str]] = Field(default_factory=list)
    expected_outputs: Optional[List[str]] = Field(default_factory=list)
    safety_boundaries: Optional[List[str]] = Field(default_factory=list)
    validation_criteria: Optional[List[str]] = Field(default_factory=list)
    references: Optional[List[str]] = Field(default_factory=list)
    version: Optional[str] = "1.0.0"


class CyberSkillCreate(CyberSkillBase):
    pass


class CyberSkillUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    category: Optional[str] = Field(None, pattern="^(reconnaissance|web_app_security|vulnerability_assessment|network_security|source_code_security|cloud_infrastructure|osint_threat_intel|digital_forensics|malware_analysis|security_automation|reporting)$")
    objective: Optional[str] = Field(None, min_length=1)
    description: Optional[str] = None
    required_tools: Optional[List[str]] = None
    required_permissions: Optional[List[str]] = None
    input_parameters: Optional[List[str]] = None
    execution_workflow: Optional[List[str]] = None
    expected_outputs: Optional[List[str]] = None
    safety_boundaries: Optional[List[str]] = None
    validation_criteria: Optional[List[str]] = None
    references: Optional[List[str]] = None
    version: Optional[str] = None
    is_enabled: Optional[bool] = None


class CyberSkillResponse(CyberSkillBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    is_enabled: bool
    created_at: datetime
    updated_at: datetime


class CyberSkillListResponse(BaseModel):
    skills: List[CyberSkillResponse]
    total: int


# ---------------------------------------------------------------------------
# Skill Executions
# ---------------------------------------------------------------------------

class CyberSkillExecutionBase(BaseModel):
    skill_id: int
    assessment_id: Optional[str] = None
    input_data: Optional[Dict[str, Any]] = Field(default_factory=dict)
    status: str = Field("pending", pattern="^(pending|running|completed|error|cancelled)$")
    output_data: Optional[Dict[str, Any]] = Field(default_factory=dict)
    findings_generated: int = Field(0, ge=0)


class CyberSkillExecutionCreate(CyberSkillExecutionBase):
    pass


class CyberSkillExecutionResponse(CyberSkillExecutionBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    started_at: datetime
    completed_at: Optional[datetime] = None


# ---------------------------------------------------------------------------
# Threat Intelligence
# ---------------------------------------------------------------------------

class CyberThreatIntelBase(BaseModel):
    ioc_type: str = Field(..., pattern="^(ip|domain|url|hash|email|certificate)$")
    ioc_value: str = Field(..., min_length=1)
    reputation_score: Optional[float] = Field(None, ge=0, le=100)
    reputation_label: Optional[str] = "unknown"
    source: str = Field(..., min_length=1)
    confidence: Optional[float] = Field(0.0, ge=0, le=1)
    tags: Optional[List[str]] = Field(default_factory=list)
    evidence: Optional[Dict[str, Any]] = Field(default_factory=dict)
    expires_at: Optional[str] = None


class CyberThreatIntelCreate(CyberThreatIntelBase):
    pass


class CyberThreatIntelResponse(CyberThreatIntelBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    retrieved_at: datetime


class CyberThreatIntelListResponse(BaseModel):
    records: List[CyberThreatIntelResponse]
    total: int


class CyberThreatIntelUpdate(BaseModel):
    reputation_score: Optional[float] = Field(None, ge=0, le=100)
    reputation_label: Optional[str] = None
    confidence: Optional[float] = Field(None, ge=0, le=1)
    tags: Optional[List[str]] = None
    evidence: Optional[Dict[str, Any]] = None
    expires_at: Optional[str] = None


# ---------------------------------------------------------------------------
# Asset Inventory
# ---------------------------------------------------------------------------

class CyberAssetInventoryBase(BaseModel):
    assessment_id: Optional[str] = None
    asset_type: str = Field(..., pattern="^(domain|subdomain|ip|hostname|service|technology|certificate)$")
    asset_value: str = Field(..., min_length=1)
    parent_asset_id: Optional[int] = None
    ports: Optional[List[str]] = Field(default_factory=list)
    services: Optional[List[str]] = Field(default_factory=list)
    technologies: Optional[List[str]] = Field(default_factory=list)
    certificate_info: Optional[Dict[str, Any]] = Field(default_factory=dict)
    geolocation: Optional[Dict[str, Any]] = Field(default_factory=dict)


class CyberAssetInventoryCreate(CyberAssetInventoryBase):
    pass


class CyberAssetInventoryUpdate(BaseModel):
    asset_value: Optional[str] = Field(None, min_length=1)
    parent_asset_id: Optional[int] = None
    ports: Optional[List[str]] = None
    services: Optional[List[str]] = None
    technologies: Optional[List[str]] = None
    certificate_info: Optional[Dict[str, Any]] = None
    geolocation: Optional[Dict[str, Any]] = None
    last_seen: Optional[str] = None
    is_active: Optional[bool] = None


class CyberAssetInventoryResponse(CyberAssetInventoryBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    first_discovered: datetime
    last_seen: datetime
    is_active: bool


class CyberAssetInventoryListResponse(BaseModel):
    assets: List[CyberAssetInventoryResponse]
    total: int


# ---------------------------------------------------------------------------
# Cybersecurity Scans (schema v12)
#
# Scan steps are executed exclusively through the terminal approval gateway
# (app/services/terminal_approvals.py). Each step references one approval
# record; no scan command ever runs without an explicit approval decision.
# ---------------------------------------------------------------------------

class CyberScanStepBase(BaseModel):
    scan_id: str
    tool: str = Field(..., pattern="^(whoami|ipconfig|netstat|nmap|curl)$")
    command: str = Field(..., min_length=1, max_length=4000)
    approval_id: Optional[int] = None


class CyberScanStepCreate(CyberScanStepBase):
    pass


class CyberScanStepUpdate(BaseModel):
    tool: Optional[str] = Field(None, pattern="^(whoami|ipconfig|netstat|nmap|curl)$")
    command: Optional[str] = Field(None, min_length=1, max_length=4000)
    approval_id: Optional[int] = None
    status: Optional[str] = Field(None, pattern="^(pending|approved|rejected|executed|failed|cancelled)$")
    exit_code: Optional[int] = None
    output: Optional[str] = None
    error_output: Optional[str] = None
    execution_time_ms: Optional[int] = None
    tool_available: Optional[bool] = None


class CyberScanStepResponse(CyberScanStepBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    status: str
    exit_code: Optional[int] = None
    output: Optional[str] = None
    error_output: Optional[str] = None
    execution_time_ms: Optional[int] = None
    tool_available: bool
    created_at: datetime
    executed_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None


class CyberScanStepListResponse(BaseModel):
    steps: List[CyberScanStepResponse]
    total: int


class CyberScanBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    target: str = Field(..., min_length=1, max_length=200)
    description: Optional[str] = ""
    tools: Optional[List[str]] = Field(default_factory=list)
    assessment_id: Optional[str] = None


class CyberScanCreate(CyberScanBase):
    pass


class CyberScanUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    target: Optional[str] = Field(None, min_length=1, max_length=200)
    description: Optional[str] = None
    tools: Optional[List[str]] = None
    assessment_id: Optional[str] = None
    status: Optional[str] = Field(None, pattern="^(pending|running|completed|cancelled|failed)$")


class CyberScanResponse(CyberScanBase):
    model_config = ConfigDict(from_attributes=True)

    id: str
    status: str
    created_by: str
    created_at: datetime
    updated_at: datetime
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    steps: List[CyberScanStepResponse] = Field(default_factory=list)


class CyberScanListResponse(BaseModel):
    scans: List[CyberScanResponse]
    total: int


# ============================================================================
# Local Project Models
# ============================================================================

class LocalProjectBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    absolute_path: str = Field(..., min_length=1)
    detected_tech: Optional[List[str]] = Field(default_factory=list)
    package_manager: Optional[str] = ""
    git_repository: bool = False
    git_branch: Optional[str] = ""
    git_status: Optional[str] = "unknown"
    source_directories: Optional[List[str]] = Field(default_factory=list)
    build_commands: Optional[List[str]] = Field(default_factory=list)
    test_commands: Optional[List[str]] = Field(default_factory=list)


class LocalProjectCreate(LocalProjectBase):
    pass


class LocalProjectUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    description: Optional[str] = None
    detected_tech: Optional[List[str]] = None
    package_manager: Optional[str] = None
    git_repository: Optional[bool] = None
    git_branch: Optional[str] = None
    git_status: Optional[str] = None
    source_directories: Optional[List[str]] = None
    build_commands: Optional[List[str]] = None
    test_commands: Optional[List[str]] = None
    last_opened_timestamp: Optional[str] = None
    indexing_status: Optional[str] = Field(None, pattern="^(pending|indexing|indexed|failed)$")
    project_health: Optional[str] = Field(None, pattern="^(unknown|healthy|warning|error|unavailable)$")
    status: Optional[str] = Field(None, pattern="^(active|inactive|unavailable)$")


class LocalProjectResponse(LocalProjectBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    registration_timestamp: str
    last_opened_timestamp: Optional[str] = None
    indexing_status: str
    project_health: str
    status: str
    created_at: datetime
    updated_at: datetime


class LocalProjectListResponse(BaseModel):
    projects: List[LocalProjectResponse]
    total: int


# ============================================================================
# Local Project Path Validation Models
# ============================================================================

class PathValidationRequest(BaseModel):
    path: str = Field(..., min_length=1)


class PathValidationResponse(BaseModel):
    valid: bool
    canonical_path: str
    exists: bool
    is_directory: bool
    is_readable: bool
    warnings: List[str] = Field(default_factory=list)
    errors: List[str] = Field(default_factory=list)
    detected_tech: Optional[List[str]] = None
    git_info: Optional[Dict[str, Any]] = None


# ============================================================================
# AI Task Orchestration Models
# ============================================================================

class SubtaskBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    description: str = Field("", max_length=1000)
    command: Optional[str] = Field(None, max_length=4000)
    shell: Optional[str] = Field("powershell", max_length=20)
    rationale: str = Field("", max_length=1000)
    requires_approval: bool = True


class Subtask(SubtaskBase):
    model_config = ConfigDict(from_attributes=True)

    id: str
    status: str = Field("pending")
    risk_level: str = "medium"
    risk_reasons: List[str] = Field(default_factory=list)
    forbidden: bool = False
    approval_id: Optional[int] = None
    exit_code: Optional[int] = None
    output: Optional[str] = None
    error: Optional[str] = None


class TaskPlanBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    description: str = Field("", max_length=1000)
    request: str = Field(..., min_length=1)
    source: str = Field("ai", pattern="^(ai|manual)$")


class TaskPlanCreate(TaskPlanBase):
    pass


class TaskPlanUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=200)
    description: Optional[str] = Field(None, max_length=1000)
    status: Optional[str] = Field(None, pattern="^(pending|approved|rejected|executed|failed|cancelled|partial)$")
    source: Optional[str] = Field(None, pattern="^(ai|manual)$")


class TaskPlanResponse(TaskPlanBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    status: str
    subtasks: List[Subtask] = Field(default_factory=list)
    summary: str
    created_at: datetime
    updated_at: datetime
    decided_at: Optional[datetime] = None
    executed_at: Optional[datetime] = None


class TaskPlanListResponse(BaseModel):
    plans: List[TaskPlanResponse]
    total: int


class TaskStatusResponse(BaseModel):
    plan_id: int
    status: str
    subtask_count: int
    subtask_statuses: Dict[str, int] = Field(default_factory=dict)
    pending_approvals: int
    executable: bool
