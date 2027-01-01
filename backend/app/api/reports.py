"""Reports API: report generation and management."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.services import report_service

router = APIRouter(prefix="/reports", tags=["Reports"])


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------

class ReportCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    kind: str = Field(..., pattern="^(case|investigation|audit|agent|platform)$")
    content: str = Field(..., min_length=1)
    case_id: Optional[int] = None
    format: str = Field("markdown", pattern="^(markdown|html|json)$")
    summary: str = Field("", max_length=2000)
    metadata: Dict[str, Any] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# Reports CRUD
# ---------------------------------------------------------------------------

@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="Create a report",
)
def create_report(payload: ReportCreate) -> Dict[str, Any]:
    try:
        return report_service.create_report(
            title=payload.title,
            kind=payload.kind,
            content=payload.content,
            case_id=payload.case_id,
            format=payload.format,
            summary=payload.summary,
            metadata=payload.metadata,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("", summary="List reports")
def list_reports(
    kind: Optional[str] = Query(None, pattern="^(case|investigation|audit|agent|platform)$"),
    case_id: Optional[int] = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    return report_service.list_reports(kind=kind, case_id=case_id, limit=limit, offset=offset)


@router.get("/{report_id}", summary="Get a report")
def get_report(report_id: int) -> Dict[str, Any]:
    report = report_service.get_report(report_id)
    if report is None:
        raise HTTPException(status_code=404, detail={"detail": "Report not found", "type": "not_found"})
    return report


@router.delete("/{report_id}", summary="Delete a report")
def delete_report(report_id: int) -> Dict[str, Any]:
    if not report_service.delete_report(report_id):
        raise HTTPException(status_code=404, detail={"detail": "Report not found", "type": "not_found"})
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Report Generators
# ---------------------------------------------------------------------------

@router.post("/generate/case/{case_id}", summary="Generate a case report")
def generate_case_report(
    case_id: int,
    format: str = Query("markdown", pattern="^(markdown|html|json)$"),
) -> Dict[str, Any]:
    try:
        return report_service.generate_case_report(case_id, format=format)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.post("/generate/audit", summary="Generate an audit report")
def generate_audit_report(
    start_date: str = Query(..., description="Start date (YYYY-MM-DD)"),
    end_date: str = Query(..., description="End date (YYYY-MM-DD)"),
    format: str = Query("markdown", pattern="^(markdown|html|json)$"),
) -> Dict[str, Any]:
    try:
        return report_service.generate_audit_report(start_date, end_date, format=format)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc