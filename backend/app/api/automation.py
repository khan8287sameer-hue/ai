"""Automation API: scheduled and event-triggered playbook runs."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.services import automation_service

router = APIRouter(prefix="/automation", tags=["Automation"])


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------

class ScheduleCreate(BaseModel):
    playbook_id: int = Field(..., ge=1)
    name: str = Field("", max_length=200)
    interval_minutes: int = Field(60, ge=5, le=10080)
    enabled: bool = True


class ScheduleUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=200)
    interval_minutes: Optional[int] = Field(None, ge=5, le=10080)
    enabled: Optional[bool] = None


class TriggerCreate(BaseModel):
    playbook_id: int = Field(..., ge=1)
    event_name: str = Field(..., min_length=1, max_length=100)
    enabled: bool = True


class PlaybookRunCreate(BaseModel):
    playbook_id: int = Field(..., ge=1)
    trigger_type: str = Field("manual", pattern="^(manual|schedule|event|webhook)$")
    inputs: Dict[str, Any] = Field(default_factory=dict)
    case_id: Optional[int] = None
    agent_job_id: Optional[int] = None


class FireEventRequest(BaseModel):
    event_name: str = Field(..., min_length=1, max_length=100)
    payload: Dict[str, Any] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# Schedules
# ---------------------------------------------------------------------------

@router.post(
    "/schedules",
    status_code=status.HTTP_201_CREATED,
    summary="Create an automation schedule",
)
def create_schedule(payload: ScheduleCreate) -> Dict[str, Any]:
    try:
        return automation_service.create_schedule(
            playbook_id=payload.playbook_id,
            name=payload.name,
            interval_minutes=payload.interval_minutes,
            enabled=payload.enabled,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("/schedules", summary="List automation schedules")
def list_schedules(
    enabled: Optional[bool] = None,
    playbook_id: Optional[int] = None,
) -> List[Dict[str, Any]]:
    return automation_service.list_schedules(enabled=enabled, playbook_id=playbook_id)


@router.get("/schedules/{schedule_id}", summary="Get a schedule")
def get_schedule(schedule_id: int) -> Dict[str, Any]:
    schedule = automation_service.get_schedule(schedule_id)
    if schedule is None:
        raise HTTPException(status_code=404, detail={"detail": "Schedule not found", "type": "not_found"})
    return schedule


@router.patch("/schedules/{schedule_id}", summary="Update a schedule")
def update_schedule(schedule_id: int, payload: ScheduleUpdate) -> Dict[str, Any]:
    try:
        data = {k: v for k, v in payload.model_dump().items() if v is not None}
        updated = automation_service.update_schedule(schedule_id, data)
        if updated is None:
            raise HTTPException(status_code=404, detail={"detail": "Schedule not found", "type": "not_found"})
        return updated
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.delete("/schedules/{schedule_id}", summary="Delete a schedule")
def delete_schedule(schedule_id: int) -> Dict[str, Any]:
    if not automation_service.delete_schedule(schedule_id):
        raise HTTPException(status_code=404, detail={"detail": "Schedule not found", "type": "not_found"})
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Triggers
# ---------------------------------------------------------------------------

VALID_EVENTS = (
    "case_created", "case_updated", "case_closed",
    "investigation_started", "investigation_completed",
    "finding_created", "finding_promoted",
    "evidence_added", "scan_completed",
    "job_completed", "job_failed",
    "approval_created", "approval_decided",
    "tool_executed", "skill_executed",
    "webhook_received",
)

@router.post(
    "/triggers",
    status_code=status.HTTP_201_CREATED,
    summary="Create an event trigger",
)
def create_trigger(payload: TriggerCreate) -> Dict[str, Any]:
    try:
        return automation_service.create_trigger(
            playbook_id=payload.playbook_id,
            event_name=payload.event_name,
            enabled=payload.enabled,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("/triggers", summary="List event triggers")
def list_triggers(
    playbook_id: Optional[int] = None,
    event_name: Optional[str] = None,
) -> List[Dict[str, Any]]:
    return automation_service.list_triggers(playbook_id=playbook_id, event_name=event_name)


@router.get("/triggers/events", summary="List valid event names")
def list_valid_events() -> Dict[str, Any]:
    return {"events": list(VALID_EVENTS)}


@router.delete("/triggers/{trigger_id}", summary="Delete a trigger")
def delete_trigger(trigger_id: int) -> Dict[str, Any]:
    if not automation_service.delete_trigger(trigger_id):
        raise HTTPException(status_code=404, detail={"detail": "Trigger not found", "type": "not_found"})
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Playbook Runs
# ---------------------------------------------------------------------------

@router.post(
    "/runs",
    status_code=status.HTTP_201_CREATED,
    summary="Start a playbook run",
)
def create_playbook_run(payload: PlaybookRunCreate) -> Dict[str, Any]:
    try:
        return automation_service.create_playbook_run(
            playbook_id=payload.playbook_id,
            trigger_type=payload.trigger_type,
            inputs=payload.inputs,
            case_id=payload.case_id,
            agent_job_id=payload.agent_job_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("/runs", summary="List playbook runs")
def list_playbook_runs(
    playbook_id: Optional[int] = None,
    status: Optional[str] = Query(None, pattern="^(queued|running|awaiting_approval|completed|failed|cancelled)$"),
    trigger_type: Optional[str] = Query(None, pattern="^(manual|schedule|event|webhook)$"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    return automation_service.list_playbook_runs(
        playbook_id=playbook_id, status=status, trigger_type=trigger_type, limit=limit, offset=offset
    )


@router.get("/runs/{run_id}", summary="Get a playbook run")
def get_playbook_run(run_id: int) -> Dict[str, Any]:
    run = automation_service.get_playbook_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail={"detail": "Playbook run not found", "type": "not_found"})
    return run


@router.patch("/runs/{run_id}", summary="Update a playbook run")
def update_playbook_run(run_id: int, payload: Dict[str, Any]) -> Dict[str, Any]:
    try:
        updated = automation_service.update_playbook_run(run_id, payload)
        if updated is None:
            raise HTTPException(status_code=404, detail={"detail": "Playbook run not found", "type": "not_found"})
        return updated
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


# ---------------------------------------------------------------------------
# Event Dispatch
# ---------------------------------------------------------------------------

@router.post("/fire", summary="Fire an automation event")
def fire_event(payload: FireEventRequest) -> Dict[str, Any]:
    try:
        run_ids = automation_service.fire_automation_event(payload.event_name, payload.payload)
        return {"triggered_runs": run_ids}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc