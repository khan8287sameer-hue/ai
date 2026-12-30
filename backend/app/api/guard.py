"""Guard engine API routes (policies, budgeted tasks, decisions, evaluate)."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.services import guard as guard_service
from app.services.guard import GuardError

router = APIRouter()


def _raise_guard(exc: GuardError) -> None:
    raise HTTPException(
        status_code=exc.status_code,
        detail={"detail": exc.message, "type": exc.code},
    )


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------


class PolicyCreate(BaseModel):
    name: str
    description: str = ""
    scope: str = "global"
    enabled: bool = True
    allow_network: bool = False
    allowed_tools: List[str] = Field(default_factory=list)
    blocked_tools: List[str] = Field(default_factory=list)
    allowed_paths: List[str] = Field(default_factory=list)
    require_approval: bool = True
    max_runtime_seconds: int = 300
    max_turns: int = 20
    max_tokens: int = 100000
    max_requests_per_minute: int = 30
    rules: Dict[str, Any] = Field(default_factory=dict)


class PolicyUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    scope: Optional[str] = None
    enabled: Optional[bool] = None
    allow_network: Optional[bool] = None
    allowed_tools: Optional[List[str]] = None
    blocked_tools: Optional[List[str]] = None
    allowed_paths: Optional[List[str]] = None
    require_approval: Optional[bool] = None
    max_runtime_seconds: Optional[int] = None
    max_turns: Optional[int] = None
    max_tokens: Optional[int] = None
    max_requests_per_minute: Optional[int] = None
    rules: Optional[Dict[str, Any]] = None


class TaskCreate(BaseModel):
    name: str
    kind: str = "general"
    policy_id: Optional[int] = None
    max_turns: Optional[int] = None
    max_tokens: Optional[int] = None
    max_runtime_seconds: Optional[int] = None
    max_requests_per_minute: Optional[int] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)


class TaskUpdate(BaseModel):
    name: Optional[str] = None
    kind: Optional[str] = None
    status: Optional[str] = None
    policy_id: Optional[int] = None
    max_turns: Optional[int] = None
    max_tokens: Optional[int] = None
    max_runtime_seconds: Optional[int] = None
    max_requests_per_minute: Optional[int] = None
    metadata: Optional[Dict[str, Any]] = None


class UsageUpdate(BaseModel):
    turns: int = 0
    tokens: int = 0


class EvaluateRequest(BaseModel):
    actor: str = "system"
    action_type: str
    tool_name: str = ""
    payload: Any = ""
    task_id: Optional[int] = None
    policy_id: Optional[int] = None


# ---------------------------------------------------------------------------
# Policies
# ---------------------------------------------------------------------------


@router.get("/guard/policies", summary="List guard policies")
def list_policies() -> Dict[str, Any]:
    policies = guard_service.list_policies()
    return {"policies": policies, "total": len(policies)}


@router.post(
    "/guard/policies",
    status_code=status.HTTP_201_CREATED,
    summary="Create a guard policy",
)
def create_policy(payload: PolicyCreate) -> Dict[str, Any]:
    try:
        return guard_service.create_policy(payload.model_dump())
    except GuardError as exc:
        _raise_guard(exc)


@router.get("/guard/policies/{policy_id}", summary="Get a guard policy")
def get_policy(policy_id: int) -> Dict[str, Any]:
    policy = guard_service.get_policy(policy_id)
    if policy is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Guard policy not found", "type": "not_found"},
        )
    return policy


@router.patch("/guard/policies/{policy_id}", summary="Update a guard policy")
def update_policy(policy_id: int, payload: PolicyUpdate) -> Dict[str, Any]:
    try:
        return guard_service.update_policy(
            policy_id, payload.model_dump(exclude_unset=True)
        )
    except GuardError as exc:
        _raise_guard(exc)


@router.delete("/guard/policies/{policy_id}", summary="Delete a guard policy")
def delete_policy(policy_id: int) -> Dict[str, Any]:
    if not guard_service.delete_policy(policy_id):
        raise HTTPException(
            status_code=404,
            detail={"detail": "Guard policy not found", "type": "not_found"},
        )
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Tasks & budgets
# ---------------------------------------------------------------------------


@router.get("/guard/tasks", summary="List guard tasks")
def list_tasks(
    status_filter: Optional[str] = Query(None, alias="status", max_length=20),
    limit: int = Query(50, ge=1, le=200),
) -> Dict[str, Any]:
    try:
        tasks = guard_service.list_tasks(status=status_filter, limit=limit)
    except GuardError as exc:
        _raise_guard(exc)
    return {"tasks": tasks, "total": len(tasks)}


@router.post(
    "/guard/tasks",
    status_code=status.HTTP_201_CREATED,
    summary="Create a budgeted guard task",
)
def create_task(payload: TaskCreate) -> Dict[str, Any]:
    try:
        return guard_service.create_task(
            name=payload.name,
            kind=payload.kind,
            policy_id=payload.policy_id,
            max_turns=payload.max_turns,
            max_tokens=payload.max_tokens,
            max_runtime_seconds=payload.max_runtime_seconds,
            max_requests_per_minute=payload.max_requests_per_minute,
            metadata=payload.metadata,
        )
    except GuardError as exc:
        _raise_guard(exc)


@router.get("/guard/tasks/{task_id}", summary="Get a guard task")
def get_task(task_id: int) -> Dict[str, Any]:
    task = guard_service.get_task(task_id)
    if task is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Guard task not found", "type": "not_found"},
        )
    return task


@router.patch("/guard/tasks/{task_id}", summary="Update a guard task")
def update_task(task_id: int, payload: TaskUpdate) -> Dict[str, Any]:
    try:
        return guard_service.update_task(
            task_id, **payload.model_dump(exclude_unset=True)
        )
    except GuardError as exc:
        _raise_guard(exc)


@router.post("/guard/tasks/{task_id}/usage", summary="Record task token/turn usage")
def record_task_usage(task_id: int, payload: UsageUpdate) -> Dict[str, Any]:
    try:
        return guard_service.record_usage(
            task_id, turns=payload.turns, tokens=payload.tokens
        )
    except GuardError as exc:
        _raise_guard(exc)


@router.get("/guard/tasks/{task_id}/budget", summary="Check task budget status")
def get_task_budget(task_id: int) -> Dict[str, Any]:
    try:
        return guard_service.check_budget(task_id)
    except GuardError as exc:
        _raise_guard(exc)


# ---------------------------------------------------------------------------
# Decisions & evaluation
# ---------------------------------------------------------------------------


@router.get("/guard/decisions", summary="List guard decisions")
def list_decisions(
    task_id: Optional[int] = Query(None),
    decision: Optional[str] = Query(None, max_length=32),
    action_type: Optional[str] = Query(None, max_length=64),
    limit: int = Query(100, ge=1, le=500),
) -> Dict[str, Any]:
    try:
        decisions = guard_service.list_decisions(
            task_id=task_id,
            decision=decision,
            action_type=action_type,
            limit=limit,
        )
    except GuardError as exc:
        _raise_guard(exc)
    return {"decisions": decisions, "total": len(decisions)}


@router.post("/guard/evaluate", summary="Evaluate an action against guard policy")
def evaluate(payload: EvaluateRequest) -> Dict[str, Any]:
    try:
        if payload.task_id is not None:
            return guard_service.evaluate_for_task(
                task_id=payload.task_id,
                actor=payload.actor,
                action_type=payload.action_type,
                tool_name=payload.tool_name,
                payload=payload.payload,
            )
        return guard_service.evaluate_action(
            actor=payload.actor,
            action_type=payload.action_type,
            tool_name=payload.tool_name,
            payload=payload.payload,
            policy_id=payload.policy_id,
        )
    except GuardError as exc:
        _raise_guard(exc)
