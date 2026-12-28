"""AI task orchestration API.

Natural language requests are decomposed into ordered subtasks by the task
planner. Every subtask that carries a shell command is registered in the
terminal approval queue, so all commands run only after an explicit human
decision through the approval gateway.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from app.services import task_planner
from app.services.task_planner import DOMAINS
from app.services.terminal_policy import TerminalError

logger = logging.getLogger(__name__)

router = APIRouter()


def _raise(exc: TerminalError) -> None:
    detail: Dict[str, Any] = {
        "detail": exc.message,
        "type": exc.code,
        "code": exc.code,
    }
    if exc.details:
        detail.update(exc.details)
    raise HTTPException(status_code=exc.status_code, detail=detail)


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------

class TaskCreate(BaseModel):
    request: str = Field(..., min_length=1, max_length=2000)
    shell: Optional[str] = Field(None, max_length=20)
    cwd: Optional[str] = Field(None, max_length=1024)
    source: str = Field("ai", max_length=20)
    domain_hint: Optional[str] = Field(None, max_length=50)


class TaskDecision(BaseModel):
    note: Optional[str] = Field("", max_length=1000)


class TaskCancel(BaseModel):
    reason: Optional[str] = Field("", max_length=1000)


# ---------------------------------------------------------------------------
# Routes (mounted under /api by main.py)
# ---------------------------------------------------------------------------

@router.post(
    "/tasks",
    status_code=201,
    summary="Decompose a natural language request into an executable plan",
)
async def create_task(payload: TaskCreate) -> Dict[str, Any]:
    """Accept a natural language request and return a structured plan.

    Subtasks carrying shell commands are queued as pending terminal approvals;
    none execute until approved through the gateway.
    """
    domain_hint = (payload.domain_hint or "").strip() or None
    if domain_hint is not None and domain_hint not in DOMAINS:
        raise HTTPException(
            status_code=400,
            detail={
                "detail": f"Invalid domain hint '{domain_hint}'.",
                "type": "invalid_domain",
                "code": "invalid_domain",
                "allowed_domains": sorted(DOMAINS),
            },
        )
    try:
        return await task_planner.create_plan(
            request=payload.request,
            shell=payload.shell,
            cwd=payload.cwd,
            source=payload.source or "ai",
            domain_hint=domain_hint,
        )
    except TerminalError as exc:
        _raise(exc)


@router.get("/tasks", summary="List task plans")
def list_tasks(
    status: Optional[str] = Query("all", max_length=20),
    domain: Optional[str] = Query(None, max_length=50),
    limit: int = Query(50, ge=1, le=200),
) -> Dict[str, Any]:
    try:
        return task_planner.list_plans(status=status, domain=domain, limit=limit)
    except TerminalError as exc:
        _raise(exc)


@router.get("/tasks/{task_id}", summary="Get one task plan")
def get_task(task_id: int) -> Dict[str, Any]:
    try:
        return task_planner.get_plan(task_id)
    except TerminalError as exc:
        _raise(exc)


@router.post(
    "/tasks/{task_id}/approve",
    summary="Approve pending subtasks of a plan through the terminal gateway",
)
def approve_task(
    task_id: int, payload: Optional[TaskDecision] = None
) -> Dict[str, Any]:
    """Approve every pending subtask of the plan.

    Each approval executes once through the one-shot gateway, so commands run
    only after an explicit human decision.
    """
    body = payload or TaskDecision()
    try:
        return task_planner.approve_plan(task_id, note=body.note or "")
    except TerminalError as exc:
        _raise(exc)


@router.post("/tasks/{task_id}/cancel", summary="Cancel pending subtasks of a plan")
def cancel_task(
    task_id: int, payload: Optional[TaskCancel] = None
) -> Dict[str, Any]:
    """Cancel every pending or approved subtask of the plan."""
    body = payload or TaskCancel()
    try:
        return task_planner.cancel_plan(task_id, reason=body.reason or "")
    except TerminalError as exc:
        _raise(exc)


@router.get("/tasks/{task_id}/status", summary="Get the aggregated status of a task plan")
def task_status(task_id: int) -> Dict[str, Any]:
    try:
        return task_planner.plan_status(task_id)
    except TerminalError as exc:
        _raise(exc)
