"""Evidence vault, asset inventory, finding reports, and exploration graph API."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, Response, status
from pydantic import BaseModel, Field

from app.services import evidence_vault as vault
from app.services.evidence_vault import EvidenceError

router = APIRouter()


def _raise_evidence(exc: EvidenceError) -> None:
    raise HTTPException(
        status_code=exc.status_code,
        detail={"detail": exc.message, "type": exc.code},
    )


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------


class AssetCreate(BaseModel):
    asset_type: str
    value: str
    source: str = "manual"
    metadata: Dict[str, Any] = Field(default_factory=dict)


class AssetUpdate(BaseModel):
    metadata: Optional[Dict[str, Any]] = None
    source: Optional[str] = None


class EvidenceCreate(BaseModel):
    command: str = ""
    reproducible_command: str = ""
    tool_name: str = ""
    tool_version: str = ""
    target: str = ""
    exit_code: Optional[int] = None
    output: Optional[str] = None
    output_excerpt: Optional[str] = None
    stderr_excerpt: str = ""
    observed_at: Optional[str] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)


class FindingCreate(BaseModel):
    title: str
    description: str = ""
    severity: str = "medium"
    domain: str = "other"
    source_tool: str = ""
    deduplication_key: Optional[str] = None
    asset_id: Optional[int] = None
    remediation: str = ""
    confidence: str = "medium"
    evidence: List[Dict[str, Any]] = Field(default_factory=list)
    status: str = "hypothesis"
    risk_score: Optional[float] = None


class FindingUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    severity: Optional[str] = None
    confidence: Optional[str] = None
    status: Optional[str] = None
    domain: Optional[str] = None
    remediation: Optional[str] = None
    risk_score: Optional[float] = None
    asset_id: Optional[int] = None


class StatusUpdate(BaseModel):
    status: str


class NodeCreate(BaseModel):
    node_type: str
    title: str
    key: str = ""
    summary: str = ""
    data: Dict[str, Any] = Field(default_factory=dict)
    parent_id: Optional[int] = None
    status: str = "open"


# ---------------------------------------------------------------------------
# Assets
# ---------------------------------------------------------------------------


@router.get("/evidence/assets", summary="List security assets")
def list_assets(
    asset_type: Optional[str] = Query(None, max_length=32),
    query: Optional[str] = Query(None, max_length=200),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    try:
        assets = vault.list_assets(
            asset_type=asset_type, query=query, limit=limit, offset=offset
        )
    except EvidenceError as exc:
        _raise_evidence(exc)
        raise  # unreachable, keeps type checkers happy
    return {"assets": assets, "total": len(assets)}


@router.post(
    "/evidence/assets",
    status_code=status.HTTP_201_CREATED,
    summary="Create or update a security asset",
)
def create_asset(payload: AssetCreate) -> Dict[str, Any]:
    try:
        return vault.create_or_update_asset(
            asset_type=payload.asset_type,
            value=payload.value,
            source=payload.source,
            metadata=payload.metadata,
        )
    except EvidenceError as exc:
        _raise_evidence(exc)


@router.get("/evidence/assets/{asset_id}", summary="Get a security asset")
def get_asset(asset_id: int) -> Dict[str, Any]:
    asset = vault.get_asset(asset_id)
    if asset is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Asset not found", "type": "not_found"},
        )
    return asset


@router.patch("/evidence/assets/{asset_id}", summary="Update a security asset")
def update_asset(asset_id: int, payload: AssetUpdate) -> Dict[str, Any]:
    try:
        return vault.update_asset(
            asset_id,
            metadata=payload.metadata,
            source=payload.source,
        )
    except EvidenceError as exc:
        _raise_evidence(exc)


@router.delete("/evidence/assets/{asset_id}", summary="Delete a security asset")
def delete_asset(asset_id: int) -> Dict[str, Any]:
    if not vault.delete_asset(asset_id):
        raise HTTPException(
            status_code=404,
            detail={"detail": "Asset not found", "type": "not_found"},
        )
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Findings & evidence
# ---------------------------------------------------------------------------


@router.get("/evidence/findings", summary="List evidence-backed findings")
def list_findings(
    severity: Optional[str] = Query(None, max_length=20),
    status_filter: Optional[str] = Query(None, alias="status", max_length=32),
    domain: Optional[str] = Query(None, max_length=64),
    query: Optional[str] = Query(None, max_length=200),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    try:
        findings = vault.list_findings(
            severity=severity,
            status=status_filter,
            domain=domain,
            query=query,
            limit=limit,
            offset=offset,
        )
    except EvidenceError as exc:
        _raise_evidence(exc)
        raise
    return {"findings": findings, "total": len(findings)}


@router.post(
    "/evidence/findings",
    status_code=status.HTTP_201_CREATED,
    summary="Create a finding (deduplicated by key)",
)
def create_finding(payload: FindingCreate) -> Dict[str, Any]:
    try:
        return vault.create_finding(
            title=payload.title,
            description=payload.description,
            severity=payload.severity,
            domain=payload.domain,
            source_tool=payload.source_tool,
            deduplication_key=payload.deduplication_key,
            asset_id=payload.asset_id,
            remediation=payload.remediation,
            confidence=payload.confidence,
            evidence=payload.evidence,
            status=payload.status,
            risk_score=payload.risk_score,
        )
    except EvidenceError as exc:
        _raise_evidence(exc)


@router.get("/evidence/findings/{finding_id}", summary="Get a finding with evidence")
def get_finding(finding_id: str) -> Dict[str, Any]:
    finding = vault.get_finding(finding_id)
    if finding is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Finding not found", "type": "not_found"},
        )
    return finding


@router.patch("/evidence/findings/{finding_id}", summary="Update a finding")
def update_finding(finding_id: str, payload: FindingUpdate) -> Dict[str, Any]:
    try:
        return vault.update_finding(
            finding_id, **payload.model_dump(exclude_unset=True)
        )
    except EvidenceError as exc:
        _raise_evidence(exc)


@router.delete("/evidence/findings/{finding_id}", summary="Delete a finding")
def delete_finding(finding_id: str) -> Dict[str, Any]:
    if not vault.delete_finding(finding_id):
        raise HTTPException(
            status_code=404,
            detail={"detail": "Finding not found", "type": "not_found"},
        )
    return {"deleted": True}


@router.post(
    "/evidence/findings/{finding_id}/evidence",
    status_code=status.HTTP_201_CREATED,
    summary="Attach evidence to a finding",
)
def add_finding_evidence(finding_id: str, payload: EvidenceCreate) -> Dict[str, Any]:
    try:
        return vault.add_evidence(finding_id, payload.model_dump())
    except EvidenceError as exc:
        _raise_evidence(exc)


@router.post(
    "/evidence/findings/{finding_id}/verify",
    summary="Verify a finding (requires evidence)",
)
def verify_finding(finding_id: str) -> Dict[str, Any]:
    try:
        return vault.verify_finding(finding_id)
    except EvidenceError as exc:
        _raise_evidence(exc)


@router.post(
    "/evidence/findings/{finding_id}/status",
    summary="Set finding status",
)
def set_finding_status(finding_id: str, payload: StatusUpdate) -> Dict[str, Any]:
    try:
        return vault.set_finding_status(finding_id, payload.status)
    except EvidenceError as exc:
        _raise_evidence(exc)


# ---------------------------------------------------------------------------
# Reports
# ---------------------------------------------------------------------------


def _report_response(content: str, filename: str, fmt: str) -> Response:
    normalized = str(fmt or "markdown").strip().lower()
    media_type = (
        "application/json" if normalized in ("json",) else "text/markdown"
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


@router.get("/evidence/findings/{finding_id}/report", summary="Export one finding report")
def export_finding_report(
    finding_id: str,
    format: str = Query("markdown", max_length=20),
) -> Response:
    try:
        content = vault.export_finding_report(finding_id, fmt=format)
    except EvidenceError as exc:
        _raise_evidence(exc)
        raise
    normalized = str(format or "markdown").strip().lower()
    extension = "json" if normalized == "json" else "md"
    return _report_response(
        content, f"finding-{finding_id}.{extension}", format
    )


@router.get("/evidence/report", summary="Export an evidence report")
def export_report(
    format: str = Query("markdown", max_length=20),
    severity: Optional[str] = Query(None, max_length=20),
    status_filter: Optional[str] = Query(None, alias="status", max_length=32),
) -> Response:
    try:
        content = vault.export_report(
            fmt=format, severity=severity, status=status_filter
        )
    except EvidenceError as exc:
        _raise_evidence(exc)
        raise
    normalized = str(format or "markdown").strip().lower()
    extension = "json" if normalized == "json" else "md"
    return _report_response(content, f"elevyn-evidence-report.{extension}", format)


# ---------------------------------------------------------------------------
# Exploration graph
# ---------------------------------------------------------------------------


@router.get("/graph/{run_id}", summary="Get an exploration graph")
def get_graph(run_id: str) -> Dict[str, Any]:
    return vault.get_graph(run_id)


@router.post(
    "/graph/{run_id}/nodes",
    status_code=status.HTTP_201_CREATED,
    summary="Upsert an exploration graph node",
)
def create_node(run_id: str, payload: NodeCreate) -> Dict[str, Any]:
    try:
        return vault.upsert_node(
            run_id=run_id,
            node_type=payload.node_type,
            title=payload.title,
            key=payload.key,
            summary=payload.summary,
            data=payload.data,
            parent_id=payload.parent_id,
            status=payload.status,
        )
    except EvidenceError as exc:
        _raise_evidence(exc)


@router.get("/graph/{run_id}/nodes", summary="List exploration graph nodes")
def list_graph_nodes(
    run_id: str,
    node_type: Optional[str] = Query(None, max_length=32),
) -> List[Dict[str, Any]]:
    try:
        return vault.list_nodes(run_id, node_type=node_type)
    except EvidenceError as exc:
        _raise_evidence(exc)
        raise
