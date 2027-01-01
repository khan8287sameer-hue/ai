"""Cases API: case management with evidence chain and timeline."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.services import case_service

router = APIRouter(prefix="/api/cases", tags=["Cases"])


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------

class CaseCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    description: str = Field("", max_length=5000)
    severity: str = Field("medium", pattern="^(low|medium|high|critical)$")
    owner: str = Field("local_user", max_length=100)
    tags: List[str] = Field(default_factory=list)


class CaseUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=200)
    description: Optional[str] = Field(None, max_length=5000)
    status: Optional[str] = Field(None, pattern="^(open|active|on_hold|closed)$")
    severity: Optional[str] = Field(None, pattern="^(low|medium|high|critical)$")
    owner: Optional[str] = Field(None, max_length=100)
    tags: Optional[List[str]] = None


class CaseItemCreate(BaseModel):
    item_type: str = Field(..., pattern="^(note|investigation|asset|finding|evidence|scan|job|observation|report|link)$")
    item_id: str = Field(..., max_length=100)
    title: str = Field(..., min_length=1, max_length=200)
    summary: str = Field("", max_length=2000)
    metadata: Dict[str, Any] = Field(default_factory=dict)


class TimelineEventCreate(BaseModel):
    event_type: str = Field(..., min_length=1, max_length=100)
    actor: str = Field("local_user", max_length=100)
    summary: str = Field("", max_length=2000)
    metadata: Dict[str, Any] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# Cases
# ---------------------------------------------------------------------------

@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="Create a new case",
)
def create_case(payload: CaseCreate) -> Dict[str, Any]:
    try:
        return case_service.create_case(
            title=payload.title,
            description=payload.description,
            severity=payload.severity,
            owner=payload.owner,
            tags=payload.tags,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("", summary="List cases")
def list_cases(
    status: Optional[str] = Query(None, pattern="^(open|active|on_hold|closed)$"),
    severity: Optional[str] = Query(None, pattern="^(low|medium|high|critical)$"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    return case_service.list_cases(status=status, severity=severity, limit=limit, offset=offset)


@router.get("/{case_id}", summary="Get a case")
def get_case(case_id: int) -> Dict[str, Any]:
    case = case_service.get_case(case_id)
    if case is None:
        raise HTTPException(status_code=404, detail={"detail": "Case not found", "type": "not_found"})
    return case


@router.patch("/{case_id}", summary="Update a case")
def update_case(case_id: int, payload: CaseUpdate) -> Dict[str, Any]:
    try:
        data = {k: v for k, v in payload.model_dump().items() if v is not None}
        updated = case_service.update_case(case_id, data)
        if updated is None:
            raise HTTPException(status_code=404, detail={"detail": "Case not found", "type": "not_found"})
        return updated
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.post("/{case_id}/close", summary="Close a case")
def close_case(case_id: int) -> Dict[str, Any]:
    case = case_service.close_case(case_id)
    if case is None:
        raise HTTPException(status_code=404, detail={"detail": "Case not found", "type": "not_found"})
    return case


@router.delete("/{case_id}", summary="Delete a case")
def delete_case(case_id: int) -> Dict[str, Any]:
    if not case_service.delete_case(case_id):
        raise HTTPException(status_code=404, detail={"detail": "Case not found", "type": "not_found"})
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Case Items (Evidence Chain)
# ---------------------------------------------------------------------------

@router.post("/{case_id}/items", status_code=status.HTTP_201_CREATED, summary="Add an item to a case")
def add_case_item(case_id: int, payload: CaseItemCreate) -> Dict[str, Any]:
    try:
        return case_service.add_case_item(
            case_id=case_id,
            item_type=payload.item_type,
            item_id=payload.item_id,
            title=payload.title,
            summary=payload.summary,
            metadata=payload.metadata,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("/{case_id}/items", summary="List case items")
def list_case_items(
    case_id: int,
    item_type: Optional[str] = Query(None, pattern="^(note|investigation|asset|finding|evidence|scan|job|observation|report|link)$"),
) -> List[Dict[str, Any]]:
    return case_service.list_case_items(case_id, item_type=item_type)


@router.delete("/{case_id}/items/{item_id}", summary="Remove an item from a case")
def remove_case_item(case_id: int, item_id: int) -> Dict[str, Any]:
    if not case_service.remove_case_item(item_id):
        raise HTTPException(status_code=404, detail={"detail": "Item not found", "type": "not_found"})
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Case Timeline
# ---------------------------------------------------------------------------

@router.post("/{case_id}/timeline", status_code=status.HTTP_201_CREATED, summary="Add a timeline event")
def add_timeline_event(case_id: int, payload: TimelineEventCreate) -> Dict[str, Any]:
    try:
        return case_service.add_timeline_event(
            case_id=case_id,
            event_type=payload.event_type,
            actor=payload.actor,
            summary=payload.summary,
            metadata=payload.metadata,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("/{case_id}/timeline", summary="List timeline events")
def list_timeline_events(
    case_id: int,
    limit: int = Query(100, ge=1, le=500),
) -> List[Dict[str, Any]]:
    return case_service.list_timeline_events(case_id, limit=limit)