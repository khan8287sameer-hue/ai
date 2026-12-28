"""Cybersecurity Ecosystem API routes.

Provides endpoints for the cybersecurity module:
- Security scope policies
- Authorized assessments
- Findings registry
- Cybersecurity tool registry & capability detection
- Tool execution adapters
- Skills registry & workflow engine
- Threat intelligence
- Asset inventory

All data is real — no fabricated findings, scans, or threat maps.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.db import repositories
from app.models.database import (
    CyberAssetInventoryCreate,
    CyberAssetInventoryListResponse,
    CyberAssetInventoryResponse,
    CyberAssetInventoryUpdate,
    CyberAssessmentCreate,
    CyberAssessmentListResponse,
    CyberAssessmentResponse,
    CyberAssessmentScopeCreate,
    CyberAssessmentScopeResponse,
    CyberAssessmentUpdate,
    CyberFindingCreate,
    CyberFindingListResponse,
    CyberFindingResponse,
    CyberFindingUpdate,
    CyberScanCreate,
    CyberSecurityScopeCreate,
    CyberSecurityScopeListResponse,
    CyberSecurityScopeResponse,
    CyberSecurityScopeUpdate,
    CyberSkillCreate,
    CyberSkillExecutionCreate,
    CyberSkillExecutionResponse,
    CyberSkillListResponse,
    CyberSkillResponse,
    CyberSkillUpdate,
    CyberToolCreate,
    CyberToolExecutionCreate,
    CyberToolExecutionResponse,
    CyberToolListResponse,
    CyberToolResponse,
    CyberToolUpdate,
    CyberThreatIntelCreate,
    CyberThreatIntelListResponse,
    CyberThreatIntelResponse,
    CyberThreatIntelUpdate,
)
from app.services.cyber_scanner import scanner
from app.services.terminal_policy import TerminalError

router = APIRouter()

# ---------------------------------------------------------------------------
# Security Scopes
# ---------------------------------------------------------------------------


@router.get(
    "/cybersecurity/scopes",
    response_model=CyberSecurityScopeListResponse,
    summary="List security scope policies",
)
def list_security_scopes():
    rows = repositories.list_security_scopes()
    return {"scopes": rows, "total": len(rows)}


@router.post(
    "/cybersecurity/scopes",
    response_model=CyberSecurityScopeResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a security scope policy",
)
def create_security_scope(payload: CyberSecurityScopeCreate):
    return repositories.create_security_scope(
        name=payload.name,
        description=payload.description,
        default_policy=payload.default_policy,
        allow_passive_recon=payload.allow_passive_recon,
        allow_active_testing=payload.allow_active_testing,
        allow_destructive_testing=payload.allow_destructive_testing,
        allow_external_targets=payload.allow_external_targets,
        max_assessment_duration_seconds=payload.max_assessment_duration_seconds,
        rate_limit_requests_per_minute=payload.rate_limit_requests_per_minute,
    )


@router.get(
    "/cybersecurity/scopes/{scope_id}",
    response_model=CyberSecurityScopeResponse,
    summary="Get a security scope policy",
)
def get_security_scope(scope_id: int):
    row = repositories.get_security_scope(scope_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Security scope not found", "type": "not_found"},
        )
    return row


@router.patch(
    "/cybersecurity/scopes/{scope_id}",
    response_model=CyberSecurityScopeResponse,
    summary="Update a security scope policy",
)
def update_security_scope(scope_id: int, payload: CyberSecurityScopeUpdate):
    row = repositories.get_security_scope(scope_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Security scope not found", "type": "not_found"},
        )
    return repositories.update_security_scope(
        scope_id=scope_id,
        name=payload.name,
        description=payload.description,
        default_policy=payload.default_policy,
        allow_passive_recon=payload.allow_passive_recon,
        allow_active_testing=payload.allow_active_testing,
        allow_destructive_testing=payload.allow_destructive_testing,
        allow_external_targets=payload.allow_external_targets,
        max_assessment_duration_seconds=payload.max_assessment_duration_seconds,
        rate_limit_requests_per_minute=payload.rate_limit_requests_per_minute,
    )


@router.delete(
    "/cybersecurity/scopes/{scope_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a security scope policy",
)
def delete_security_scope(scope_id: int):
    row = repositories.get_security_scope(scope_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Security scope not found", "type": "not_found"},
        )
    repositories.delete_security_scope(scope_id)
    return None


# ---------------------------------------------------------------------------
# Assessments
# ---------------------------------------------------------------------------


@router.get(
    "/cybersecurity/assessments",
    response_model=CyberAssessmentListResponse,
    summary="List security assessments",
)
def list_assessments(
    domain: Optional[str] = Query(None, max_length=50),
    status: Optional[str] = Query(None, max_length=20),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    rows = repositories.list_assessments(
        domain=domain, status=status, limit=limit, offset=offset
    )
    return {"assessments": rows, "total": len(rows)}


@router.post(
    "/cybersecurity/assessments",
    response_model=CyberAssessmentResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a security assessment",
)
def create_assessment(payload: CyberAssessmentCreate):
    return repositories.create_assessment(
        name=payload.name,
        domain=payload.domain,
        target=payload.target,
        description=payload.description,
        authorized_scope=payload.authorized_scope,
        excluded_targets=payload.excluded_targets,
        permitted_operations=payload.permitted_operations,
        rate_limit_per_minute=payload.rate_limit_per_minute,
        max_duration_seconds=payload.max_duration_seconds,
        network_permission=payload.network_permission,
    )


@router.get(
    "/cybersecurity/assessments/{assessment_id}",
    response_model=CyberAssessmentResponse,
    summary="Get a security assessment",
)
def get_assessment(assessment_id: str):
    row = repositories.get_assessment(assessment_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Assessment not found", "type": "not_found"},
        )
    return row


@router.patch(
    "/cybersecurity/assessments/{assessment_id}",
    response_model=CyberAssessmentResponse,
    summary="Update a security assessment",
)
def update_assessment(assessment_id: str, payload: CyberAssessmentUpdate):
    row = repositories.get_assessment(assessment_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Assessment not found", "type": "not_found"},
        )
    return repositories.update_assessment(
        assessment_id=assessment_id,
        name=payload.name,
        description=payload.description,
        domain=payload.domain,
        target=payload.target,
        authorized_scope=payload.authorized_scope,
        excluded_targets=payload.excluded_targets,
        permitted_operations=payload.permitted_operations,
        rate_limit_per_minute=payload.rate_limit_per_minute,
        max_duration_seconds=payload.max_duration_seconds,
        network_permission=payload.network_permission,
        status=payload.status,
        approval_state=payload.approval_state,
        started_at=payload.started_at,
        completed_at=payload.completed_at,
    )


@router.delete(
    "/cybersecurity/assessments/{assessment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a security assessment",
)
def delete_assessment(assessment_id: str):
    row = repositories.get_assessment(assessment_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Assessment not found", "type": "not_found"},
        )
    repositories.delete_assessment(assessment_id)
    return None


# ---------------------------------------------------------------------------
# Assessment Scopes
# ---------------------------------------------------------------------------


@router.get(
    "/cybersecurity/assessments/{assessment_id}/scopes",
    response_model=List[CyberAssessmentScopeResponse],
    summary="List assessment scope rules",
)
def list_assessment_scopes(assessment_id: str):
    row = repositories.get_assessment(assessment_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Assessment not found", "type": "not_found"},
        )
    return repositories.list_assessment_scopes(assessment_id)


@router.post(
    "/cybersecurity/assessments/{assessment_id}/scopes",
    response_model=CyberAssessmentScopeResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create an assessment scope rule",
)
def create_assessment_scope(
    assessment_id: str, payload: CyberAssessmentScopeCreate
):
    row = repositories.get_assessment(assessment_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Assessment not found", "type": "not_found"},
        )
    return repositories.create_assessment_scope(
        assessment_id=assessment_id,
        target_pattern=payload.target_pattern,
        is_excluded=payload.is_excluded,
        permitted_operations=payload.permitted_operations,
        requires_approval=payload.requires_approval,
        network_access=payload.network_access,
    )


# ---------------------------------------------------------------------------
# Findings
# ---------------------------------------------------------------------------


@router.get(
    "/cybersecurity/findings",
    response_model=CyberFindingListResponse,
    summary="List security findings",
)
def list_findings(
    assessment_id: Optional[str] = Query(None, max_length=64),
    domain: Optional[str] = Query(None, max_length=50),
    risk_level: Optional[str] = Query(None, max_length=20),
    status: Optional[str] = Query(None, max_length=20),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    rows = repositories.list_findings(
        assessment_id=assessment_id,
        domain=domain,
        risk_level=risk_level,
        status=status,
        limit=limit,
        offset=offset,
    )
    return {"findings": rows, "total": len(rows)}


@router.post(
    "/cybersecurity/findings",
    response_model=CyberFindingResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a security finding",
)
def create_finding(payload: CyberFindingCreate):
    return repositories.create_finding(
        title=payload.title,
        description=payload.description,
        domain=payload.domain,
        deduplication_key=payload.deduplication_key,
        assessment_id=payload.assessment_id,
        tool_id=payload.tool_id,
        skill_id=payload.skill_id,
        risk_level=payload.risk_level,
        cvss_score=payload.cvss_score,
        cvss_vector=payload.cvss_vector,
        evidence=payload.evidence,
        remediation=payload.remediation,
        source_tool=payload.source_tool,
        source_skill=payload.source_skill,
        status=payload.status,
    )


@router.get(
    "/cybersecurity/findings/{finding_id}",
    response_model=CyberFindingResponse,
    summary="Get a security finding",
)
def get_finding(finding_id: str):
    row = repositories.get_finding(finding_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Finding not found", "type": "not_found"},
        )
    return row


@router.patch(
    "/cybersecurity/findings/{finding_id}",
    response_model=CyberFindingResponse,
    summary="Update a security finding",
)
def update_finding(finding_id: str, payload: CyberFindingUpdate):
    row = repositories.get_finding(finding_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Finding not found", "type": "not_found"},
        )
    return repositories.update_finding(
        finding_id=finding_id,
        title=payload.title,
        description=payload.description,
        risk_level=payload.risk_level,
        cvss_score=payload.cvss_score,
        cvss_vector=payload.cvss_vector,
        evidence=payload.evidence,
        remediation=payload.remediation,
        status=payload.status,
    )


# ---------------------------------------------------------------------------
# Cybersecurity Tools (Registry)
# ---------------------------------------------------------------------------


@router.get(
    "/cybersecurity/tools",
    response_model=CyberToolListResponse,
    summary="List cybersecurity tools",
)
def list_cyber_tools(
    category: Optional[str] = Query(None, max_length=50),
    installation_status: Optional[str] = Query(None, max_length=30),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    rows = repositories.list_cyber_tools(
        category=category,
        installation_status=installation_status,
        limit=limit,
        offset=offset,
    )
    return {"tools": rows, "total": len(rows)}


@router.post(
    "/cybersecurity/tools",
    response_model=CyberToolResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a cybersecurity tool",
)
def register_cyber_tool(payload: CyberToolCreate):
    # Check for duplicate tool_id
    existing = repositories.get_cyber_tool_by_tool_id(payload.tool_id)
    if existing is not None:
        raise HTTPException(
            status_code=409,
            detail={
                "detail": f"Tool '{payload.tool_id}' is already registered",
                "type": "duplicate_tool",
            },
        )
    return repositories.register_cyber_tool(
        tool_id=payload.tool_id,
        name=payload.name,
        category=payload.category,
        description=payload.description,
        version=payload.version,
        os_compatibility=payload.os_compatibility,
        required_permissions=payload.required_permissions,
        input_schema=payload.input_schema,
        output_schema=payload.output_schema,
        risk_classification=payload.risk_classification,
        network_requirements=payload.network_requirements,
        execution_method=payload.execution_method,
        documentation=payload.documentation,
    )


@router.get(
    "/cybersecurity/tools/{tool_row_id}",
    response_model=CyberToolResponse,
    summary="Get a cybersecurity tool",
)
def get_cyber_tool(tool_row_id: int):
    row = repositories.get_cyber_tool(tool_row_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Tool not found", "type": "not_found"},
        )
    return row


@router.patch(
    "/cybersecurity/tools/{tool_row_id}",
    response_model=CyberToolResponse,
    summary="Update a cybersecurity tool",
)
def update_cyber_tool(tool_row_id: int, payload: CyberToolUpdate):
    row = repositories.get_cyber_tool(tool_row_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Tool not found", "type": "not_found"},
        )
    return repositories.update_cyber_tool(
        tool_row_id=tool_row_id,
        name=payload.name,
        category=payload.category,
        description=payload.description,
        version=payload.version,
        installation_status=payload.installation_status,
        availability_status=payload.availability_status,
        os_compatibility=payload.os_compatibility,
        required_permissions=payload.required_permissions,
        input_schema=payload.input_schema,
        output_schema=payload.output_schema,
        risk_classification=payload.risk_classification,
        network_requirements=payload.network_requirements,
        execution_method=payload.execution_method,
        documentation=payload.documentation,
        test_status=payload.test_status,
    )


@router.delete(
    "/cybersecurity/tools/{tool_row_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a cybersecurity tool",
)
def delete_cyber_tool(tool_row_id: int):
    row = repositories.get_cyber_tool(tool_row_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Tool not found", "type": "not_found"},
        )
    repositories.delete_cyber_tool(tool_row_id)
    return None


# ---------------------------------------------------------------------------
# Tool Executions
# ---------------------------------------------------------------------------


@router.get(
    "/cybersecurity/tool-executions",
    response_model=List[CyberToolExecutionResponse],
    summary="List cybersecurity tool executions",
)
def list_cyber_tool_executions(
    tool_row_id: Optional[int] = Query(None, ge=1),
    assessment_id: Optional[str] = Query(None, max_length=64),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    return repositories.list_cyber_tool_executions(
        tool_row_id=tool_row_id,
        assessment_id=assessment_id,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/cybersecurity/tool-executions",
    response_model=CyberToolExecutionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Log a cybersecurity tool execution",
)
def log_cyber_tool_execution(payload: CyberToolExecutionCreate):
    return repositories.log_cyber_tool_execution(
        tool_row_id=payload.tool_row_id,
        command=payload.command,
        assessment_id=payload.assessment_id,
        adapter_used=payload.adapter_used,
        status=payload.status,
        exit_code=payload.exit_code,
        output=payload.output,
        error_output=payload.error_output,
        execution_time_ms=payload.execution_time_ms,
        isolation_level=payload.isolation_level,
        approved=payload.approved,
        approval_id=payload.approval_id,
    )


# ---------------------------------------------------------------------------
# Cybersecurity Skills
# ---------------------------------------------------------------------------


@router.get(
    "/cybersecurity/skills",
    response_model=CyberSkillListResponse,
    summary="List cybersecurity skills",
)
def list_cyber_skills(
    category: Optional[str] = Query(None, max_length=50),
    is_enabled: Optional[bool] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    rows = repositories.list_cyber_skills(
        category=category, is_enabled=is_enabled, limit=limit, offset=offset
    )
    return {"skills": rows, "total": len(rows)}


@router.post(
    "/cybersecurity/skills",
    response_model=CyberSkillResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a cybersecurity skill",
)
def register_cyber_skill(payload: CyberSkillCreate):
    # Check for duplicate skill_id
    existing = repositories.get_cyber_skill_by_skill_id(payload.skill_id)
    if existing is not None:
        raise HTTPException(
            status_code=409,
            detail={
                "detail": f"Skill '{payload.skill_id}' is already registered",
                "type": "duplicate_skill",
            },
        )
    return repositories.create_cyber_skill(
        skill_id=payload.skill_id,
        name=payload.name,
        category=payload.category,
        objective=payload.objective,
        description=payload.description,
        required_tools=payload.required_tools,
        required_permissions=payload.required_permissions,
        input_parameters=payload.input_parameters,
        execution_workflow=payload.execution_workflow,
        expected_outputs=payload.expected_outputs,
        safety_boundaries=payload.safety_boundaries,
        validation_criteria=payload.validation_criteria,
        references=payload.references,
        version=payload.version,
    )


@router.get(
    "/cybersecurity/skills/{skill_row_id}",
    response_model=CyberSkillResponse,
    summary="Get a cybersecurity skill",
)
def get_cyber_skill(skill_row_id: int):
    row = repositories.get_cyber_skill(skill_row_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Skill not found", "type": "not_found"},
        )
    return row


@router.patch(
    "/cybersecurity/skills/{skill_row_id}",
    response_model=CyberSkillResponse,
    summary="Update a cybersecurity skill",
)
def update_cyber_skill(skill_row_id: int, payload: CyberSkillUpdate):
    row = repositories.get_cyber_skill(skill_row_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Skill not found", "type": "not_found"},
        )
    return repositories.update_cyber_skill(
        skill_row_id=skill_row_id,
        name=payload.name,
        category=payload.category,
        objective=payload.objective,
        description=payload.description,
        required_tools=payload.required_tools,
        required_permissions=payload.required_permissions,
        input_parameters=payload.input_parameters,
        execution_workflow=payload.execution_workflow,
        expected_outputs=payload.expected_outputs,
        safety_boundaries=payload.safety_boundaries,
        validation_criteria=payload.validation_criteria,
        references=payload.references,
        version=payload.version,
        is_enabled=payload.is_enabled,
    )


@router.delete(
    "/cybersecurity/skills/{skill_row_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a cybersecurity skill",
)
def delete_cyber_skill(skill_row_id: int):
    row = repositories.get_cyber_skill(skill_row_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Skill not found", "type": "not_found"},
        )
    repositories.delete_cyber_skill(skill_row_id)
    return None


# ---------------------------------------------------------------------------
# Skill Executions
# ---------------------------------------------------------------------------


@router.get(
    "/cybersecurity/skill-executions",
    response_model=List[CyberSkillExecutionResponse],
    summary="List cybersecurity skill executions",
)
def list_cyber_skill_executions(
    skill_row_id: Optional[int] = Query(None, ge=1),
    assessment_id: Optional[str] = Query(None, max_length=64),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    return repositories.list_cyber_skill_executions(
        skill_row_id=skill_row_id,
        assessment_id=assessment_id,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/cybersecurity/skill-executions",
    response_model=CyberSkillExecutionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Log a cybersecurity skill execution",
)
def log_cyber_skill_execution(payload: CyberSkillExecutionCreate):
    return repositories.log_cyber_skill_execution(
        skill_row_id=payload.skill_row_id,
        input_data=payload.input_data,
        assessment_id=payload.assessment_id,
        status=payload.status,
    )


# ---------------------------------------------------------------------------
# Threat Intelligence
# ---------------------------------------------------------------------------


@router.get(
    "/cybersecurity/threat-intel",
    response_model=CyberThreatIntelListResponse,
    summary="List threat intelligence records",
)
def list_threat_intel(
    ioc_type: Optional[str] = Query(None, max_length=30),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    rows = repositories.list_threat_intel(ioc_type=ioc_type, limit=limit, offset=offset)
    return {"records": rows, "total": len(rows)}


@router.post(
    "/cybersecurity/threat-intel",
    response_model=CyberThreatIntelResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a threat intelligence record",
)
def create_threat_intel(payload: CyberThreatIntelCreate):
    return repositories.create_threat_intel(
        ioc_type=payload.ioc_type,
        ioc_value=payload.ioc_value,
        source=payload.source,
        reputation_score=payload.reputation_score,
        reputation_label=payload.reputation_label,
        confidence=payload.confidence,
        tags=payload.tags,
        evidence=payload.evidence,
        expires_at=payload.expires_at,
    )


# ---------------------------------------------------------------------------
# Asset Inventory
# ---------------------------------------------------------------------------


@router.get(
    "/cybersecurity/assets",
    response_model=CyberAssetInventoryListResponse,
    summary="List discovered assets",
)
def list_assets(
    assessment_id: Optional[str] = Query(None, max_length=64),
    asset_type: Optional[str] = Query(None, max_length=30),
    is_active: Optional[bool] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    rows = repositories.list_assets(
        assessment_id=assessment_id,
        asset_type=asset_type,
        is_active=is_active,
        limit=limit,
        offset=offset,
    )
    return {"assets": rows, "total": len(rows)}


@router.post(
    "/cybersecurity/assets",
    response_model=CyberAssetInventoryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a discovered asset record",
)
def create_asset(payload: CyberAssetInventoryCreate):
    return repositories.create_asset(
        asset_type=payload.asset_type,
        asset_value=payload.asset_value,
        assessment_id=payload.assessment_id,
        parent_asset_id=payload.parent_asset_id,
        ports=payload.ports,
        services=payload.services,
        technologies=payload.technologies,
        certificate_info=payload.certificate_info,
        geolocation=payload.geolocation,
    )


@router.get(
    "/cybersecurity/assets/{asset_id}",
    response_model=CyberAssetInventoryResponse,
    summary="Get a discovered asset",
)
def get_asset(asset_id: int):
    row = repositories.get_asset(asset_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Asset not found", "type": "not_found"},
        )
    return row


@router.patch(
    "/cybersecurity/assets/{asset_id}",
    response_model=CyberAssetInventoryResponse,
    summary="Update a discovered asset",
)
def update_asset(asset_id: int, payload: CyberAssetInventoryUpdate):
    row = repositories.get_asset(asset_id)
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Asset not found", "type": "not_found"},
        )
    return repositories.update_asset(
        asset_id=asset_id,
        ports=payload.ports,
        services=payload.services,
        technologies=payload.technologies,
        certificate_info=payload.certificate_info,
        geolocation=payload.geolocation,
        last_seen=payload.last_seen,
        is_active=payload.is_active,
    )


# ---------------------------------------------------------------------------
# Scans (loopback-only, approval-gated)
# ---------------------------------------------------------------------------


class CyberScanStepOut(BaseModel):
    id: int
    scan_id: str
    tool: str
    command: str
    approval_id: Optional[int] = None
    status: str
    exit_code: Optional[int] = None
    output: Optional[str] = None
    error_output: Optional[str] = None
    execution_time_ms: Optional[int] = None
    tool_available: bool


class CyberScanOut(BaseModel):
    id: str
    name: str
    target: str
    description: str = ""
    tools: List[str] = Field(default_factory=list)
    assessment_id: Optional[str] = None
    status: str
    step_count: int = 0
    steps: List[CyberScanStepOut] = Field(default_factory=list)
    created_by: str = "user"
    created_at: datetime
    updated_at: datetime
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None


class CyberScanListOut(BaseModel):
    scans: List[CyberScanOut]
    total: int


def _scan_out(result: Dict[str, Any]) -> Dict[str, Any]:
    """Shape a scanner result dict as a CyberScanOut payload."""
    scan = dict(result.get("scan", {}))
    scan["steps"] = result.get("steps", [])
    scan["status"] = result.get("status", scan.get("status"))
    scan["step_count"] = len(scan.get("steps", []))
    return scan


@router.post(
    "/cybersecurity/scans",
    response_model=CyberScanOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a loopback-only security scan",
)
def create_scan(payload: CyberScanCreate) -> Dict[str, Any]:
    """Create a security scan.

    Creates one terminal approval per requested tool (tools not installed on
    the host are recorded as failed steps without an approval). No command
    runs until a human approves the corresponding request through the
    terminal approval gateway (POST /api/terminal/approvals/{id}/approve).
    Targets are restricted to loopback addresses.
    """
    try:
        result = scanner.create_scan(
            name=payload.name,
            target=payload.target,
            tools=payload.tools,
            description=payload.description,
            assessment_id=payload.assessment_id,
        )
    except TerminalError as exc:
        detail: Dict[str, Any] = {
            "detail": exc.message,
            "type": exc.code,
            "code": exc.code,
        }
        if exc.details:
            detail.update(exc.details)
        raise HTTPException(status_code=exc.status_code, detail=detail)
    return _scan_out(result)


@router.get(
    "/cybersecurity/scans",
    response_model=CyberScanListOut,
    summary="List security scans",
)
def list_scans(
    assessment_id: Optional[str] = Query(None, max_length=64),
    status: Optional[str] = Query(None, max_length=20),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    """List security scans with their live computed statuses."""
    data = scanner.list_scans(
        assessment_id=assessment_id, status=status, limit=limit, offset=offset
    )
    out = []
    for entry in data["scans"]:
        out.append(
            {
                **entry,
                "steps": entry.get("steps", []),
                "step_count": entry.get("step_count", 0),
            }
        )
    return {"scans": out, "total": data["total"]}


@router.get(
    "/cybersecurity/scans/{scan_id}",
    response_model=CyberScanOut,
    summary="Get a security scan",
)
def get_scan(scan_id: str) -> Dict[str, Any]:
    result = scanner.get_scan(scan_id)
    if result is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Scan not found", "type": "not_found"},
        )
    return _scan_out(result)


@router.delete(
    "/cybersecurity/scans/{scan_id}",
    response_model=CyberScanOut,
    summary="Cancel a security scan",
)
def cancel_scan(scan_id: str) -> Dict[str, Any]:
    """Cancel a scan: abort pending/in-flight approvals and mark it cancelled.

    Only pending or in-flight approvals are revoked; already decided steps
    keep their results. The scan record is preserved for audit.
    """
    try:
        updated = scanner.cancel_scan(scan_id)
    except TerminalError as exc:
        detail = {
            "detail": exc.message,
            "type": exc.code,
            "code": exc.code,
        }
        if exc.details:
            detail.update(exc.details)
        raise HTTPException(status_code=exc.status_code, detail=detail)
    if updated is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Scan not found", "type": "not_found"},
        )
    return scanner.get_scan(scan_id)
