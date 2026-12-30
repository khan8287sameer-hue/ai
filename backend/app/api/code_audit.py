"""Code security analysis API routes.

Endpoints:
- GET    /api/code-audit/tools             - detect installed audit tools
- POST   /api/code-audit/scans             - create an awaiting-approval scan
- GET    /api/code-audit/scans             - list scans
- GET    /api/code-audit/scans/{scan_id}   - get a scan (refreshes approval status)
- GET    /api/code-audit/scans/{scan_id}/findings
- PATCH  /api/code-audit/findings/{finding_id}
- POST   /api/code-audit/scans/{scan_id}/cancel
- DELETE /api/code-audit/scans/{scan_id}
- GET    /api/code-audit/scans/{scan_id}/report?format=markdown|json

All scans are gated by the terminal approval gateway: creation only queues
approval requests; nothing executes until a human approves each tool command.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, Response, status
from pydantic import BaseModel, Field

from app.services.code_audit import (
    CodeAuditError,
    SUPPORTED_TOOLS,
    code_audit_service,
)

router = APIRouter()


# ---------------------------------------------------------------------------
# Request / response models
# ---------------------------------------------------------------------------


class ScanCreate(BaseModel):
    name: Optional[str] = Field(default=None, description="Scan name.")
    project_id: int = Field(..., description="Registered local project id.")
    tools: Optional[List[str]] = Field(
        default=None,
        description="Audit tools to run. Defaults to installed offline tools.",
    )
    allow_network: bool = Field(
        default=False,
        description="Allow network-dependent tools (pip-audit, npm audit, trivy).",
    )


class ScanDetail(BaseModel):
    id: str
    name: str
    project_id: int
    target_path: str
    tools: str
    allow_network: bool
    status: str
    summary: Dict[str, Any]
    error: str
    created_at: str
    updated_at: str
    started_at: Optional[str]
    completed_at: Optional[str]


class ScanListResponse(BaseModel):
    scans: List[Dict[str, Any]]
    total: int


class FindingUpdate(BaseModel):
    status: str = Field(..., description="open | false_positive | resolved | accepted")


class ReportFormat(str):
    pass


# ---------------------------------------------------------------------------
# Tools
# ---------------------------------------------------------------------------


@router.get(
    "/code-audit/tools",
    summary="List detected code audit tools",
)
def list_audit_tools() -> Dict[str, Any]:
    """Report which security scan tools are installed on this host.

    Never auto-installs: missing tools carry an ``install_hint`` for the user
    to run themselves.
    """
    return code_audit_service.list_tools()


# ---------------------------------------------------------------------------
# Scans
# ---------------------------------------------------------------------------


@router.post(
    "/code-audit/scans",
    status_code=status.HTTP_201_CREATED,
    summary="Create a code audit scan",
)
def create_audit_scan(payload: ScanCreate) -> Dict[str, Any]:
    """Create an awaiting-approval code audit scan.

    Creates one terminal approval per selected tool. Nothing is executed at
    creation time; each command runs only after a human approves it through
    the terminal approval queue.
    """
    try:
        return code_audit_service.create_scan(
            name=payload.name,
            local_project_id=payload.project_id,
            tools=payload.tools,
            allow_network=payload.allow_network,
        )
    except CodeAuditError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"detail": exc.message, "type": exc.code, **exc.details},
        )


@router.get(
    "/code-audit/scans",
    response_model=ScanListResponse,
    summary="List code audit scans",
)
def list_audit_scans(
    project_id: Optional[int] = Query(None, description="Filter by local project id."),
    status: Optional[str] = Query(None, description="Filter by scan status."),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    return code_audit_service.list_scans(
        project_id=project_id, status=status, limit=limit, offset=offset
    )


@router.get(
    "/code-audit/scans/{scan_id}",
    summary="Get a code audit scan",
)
def get_audit_scan(scan_id: str) -> Dict[str, Any]:
    """Get a scan, syncing live approval statuses.

    Findings are available via the separate findings endpoint.
    """
    scan = code_audit_service.get_scan(scan_id)
    if scan is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Code audit scan not found.", "type": "scan_not_found"},
        )
    return {"scan": scan}


@router.get(
    "/code-audit/scans/{scan_id}/findings",
    summary="List findings for a scan",
)
def get_audit_findings(
    scan_id: str,
    severity: Optional[str] = Query(None, description="Filter by severity."),
    tool: Optional[str] = Query(None, description="Filter by tool."),
    status: Optional[str] = Query(None, description="Filter by finding status."),
) -> Dict[str, Any]:
    scan = code_audit_service._scan_row(scan_id)
    if scan is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Code audit scan not found.", "type": "scan_not_found"},
        )
    return code_audit_service.get_findings(
        scan_id, severity=severity, tool=tool, finding_status=status
    )


@router.patch(
    "/code-audit/findings/{finding_id}",
    summary="Update a finding status",
)
def update_audit_finding(finding_id: int, payload: FindingUpdate) -> Dict[str, Any]:
    try:
        updated = code_audit_service.update_finding_status(finding_id, payload.status)
    except CodeAuditError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"detail": exc.message, "type": exc.code},
        )
    if updated is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Finding not found.", "type": "finding_not_found"},
        )
    return {"finding": updated}


@router.post(
    "/code-audit/scans/{scan_id}/cancel",
    summary="Cancel a code audit scan",
)
def cancel_audit_scan(scan_id: str) -> Dict[str, Any]:
    """Cancel a scan: cancel pending/in-flight approvals and mark cancelled."""
    try:
        result = code_audit_service.cancel_scan(scan_id)
    except CodeAuditError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"detail": exc.message, "type": exc.code},
        )
    if result is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Code audit scan not found.", "type": "scan_not_found"},
        )
    return {"scan": result}


@router.delete(
    "/code-audit/scans/{scan_id}",
    summary="Delete a code audit scan",
)
def delete_audit_scan(scan_id: str) -> Dict[str, Any]:
    """Delete a scan (and its findings) when in a terminal state."""
    try:
        deleted = code_audit_service.delete_scan(scan_id)
    except CodeAuditError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"detail": exc.message, "type": exc.code},
        )
    if not deleted:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Code audit scan not found.", "type": "scan_not_found"},
        )
    return {"deleted": True}


@router.get(
    "/code-audit/scans/{scan_id}/report",
    summary="Download a code audit report",
)
def get_audit_report(
    scan_id: str,
    format: str = Query("markdown", description="markdown | json"),
) -> Response:
    """Return a scan report as a downloadable file."""
    if format not in ("markdown", "json"):
        raise HTTPException(
            status_code=400,
            detail={"detail": "format must be 'markdown' or 'json'.", "type": "invalid_format"},
        )
    try:
        content, mime_type, filename = code_audit_service.get_report(scan_id, format)
    except CodeAuditError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"detail": exc.message, "type": exc.code},
        )
    return Response(
        content=content,
        media_type=mime_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
