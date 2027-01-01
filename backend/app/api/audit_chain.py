"""Audit Chain API: tamper-evident audit log with hash chaining."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.services import audit_service

router = APIRouter(prefix="/audit-chain", tags=["Audit Chain"])


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------

class AuditEventCreate(BaseModel):
    event_type: str = Field(..., min_length=1, max_length=100)
    category: str = Field("platform", max_length=50)
    actor: str = Field("local_user", max_length=100)
    entity_type: str = Field("", max_length=50)
    entity_id: str = Field("", max_length=100)
    summary: str = Field("", max_length=2000)
    metadata: Dict[str, Any] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# Audit Chain Events
# ---------------------------------------------------------------------------

@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="Append an event to the audit chain",
)
def append_audit_event(payload: AuditEventCreate) -> Dict[str, Any]:
    try:
        return audit_service.append_audit_event(
            event_type=payload.event_type,
            category=payload.category,
            actor=payload.actor,
            entity_type=payload.entity_type,
            entity_id=payload.entity_id,
            summary=payload.summary,
            metadata=payload.metadata,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("", summary="List audit chain events")
def list_audit_events(
    event_type: Optional[str] = None,
    category: Optional[str] = None,
    actor: Optional[str] = None,
    entity_type: Optional[str] = None,
    entity_id: Optional[str] = None,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    return audit_service.list_chain_events(limit=limit, offset=offset)


@router.get("/verify", summary="Verify audit chain integrity")
def verify_chain() -> Dict[str, Any]:
    verified = audit_service.verify_chain()
    return {"verified": verified}


@router.get("/stats", summary="Get audit chain statistics")
def chain_stats() -> Dict[str, Any]:
    return audit_service.get_chain_stats()


@router.get("/{event_id}", summary="Get an audit event by ID")
def get_audit_event(event_id: int) -> Dict[str, Any]:
    event = audit_service.get_audit_event(event_id)
    if event is None:
        raise HTTPException(status_code=404, detail={"detail": "Audit event not found", "type": "not_found"})
    return event