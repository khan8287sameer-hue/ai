"""Universal capability registry API routes.

Registered by the lead in main.py with prefix ``/api`` (paths below therefore
have no ``/api`` prefix):

    from app.api.capabilities import router as capabilities_router
    app.include_router(capabilities_router, prefix="/api")

Errors are returned as HTTPException detail ``{"detail": ..., "type": ...}``
plus any structured details carried by CapabilityError.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.services import capability_service
from app.services.capability_service import CapabilityError

router = APIRouter()


def _http_error(exc: CapabilityError) -> HTTPException:
    return HTTPException(
        status_code=exc.status,
        detail={"detail": exc.message, "type": exc.code, **exc.details},
    )


class ExecuteRequest(BaseModel):
    inputs: Dict[str, Any] = Field(default_factory=dict)
    approval_id: Optional[int] = None


class SkillExecuteRequest(BaseModel):
    inputs: Dict[str, Any] = Field(default_factory=dict)


@router.get("/capabilities/tools", summary="List capability tools")
def list_capability_tools(
    category: Optional[str] = Query(None),
    health: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    limit: Optional[int] = Query(None, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    tools = capability_service.list_tools(category=category, health=health, query=q)
    total = len(tools)
    if limit is not None:
        tools = tools[offset:offset + limit]
    elif offset:
        tools = tools[offset:]
    return {"tools": tools, "total": total}


@router.post("/capabilities/tools/refresh", summary="Refresh tool detection")
def refresh_capability_tools() -> Dict[str, Any]:
    try:
        detected = capability_service.refresh_all()
    except CapabilityError as exc:
        raise _http_error(exc)
    return {"summary": detected, "tools": capability_service.list_tools()}


@router.get("/capabilities/tools/{tool_id}", summary="Get a capability tool")
def get_capability_tool(tool_id: str) -> Dict[str, Any]:
    try:
        return capability_service.get_tool(tool_id)
    except CapabilityError as exc:
        raise _http_error(exc)


@router.post("/capabilities/tools/{tool_id}/health", summary="Re-detect a tool")
def capability_tool_health(tool_id: str) -> Dict[str, Any]:
    try:
        return capability_service.detect_tool(tool_id)
    except CapabilityError as exc:
        raise _http_error(exc)


@router.post("/capabilities/tools/{tool_id}/execute", summary="Execute a capability tool")
def execute_capability_tool(tool_id: str, payload: ExecuteRequest):
    try:
        record, hint = capability_service.execute_tool(
            tool_id, payload.inputs or {}, payload.approval_id
        )
    except CapabilityError as exc:
        raise _http_error(exc)
    return JSONResponse(status_code=hint, content=record)


@router.get("/capabilities/skills", summary="List capability skills")
def list_capability_skills(
    category: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
) -> Dict[str, Any]:
    skills = capability_service.list_skills(category=category, query=q)
    return {"skills": skills, "total": len(skills)}


@router.get("/capabilities/skills/{skill_id}", summary="Get a capability skill")
def get_capability_skill(skill_id: str) -> Dict[str, Any]:
    try:
        return capability_service.get_skill(skill_id)
    except CapabilityError as exc:
        raise _http_error(exc)


@router.post("/capabilities/skills/{skill_id}/execute", summary="Execute a capability skill")
def execute_capability_skill(skill_id: str, payload: SkillExecuteRequest) -> Dict[str, Any]:
    try:
        return capability_service.execute_skill(skill_id, payload.inputs or {})
    except CapabilityError as exc:
        raise _http_error(exc)


@router.get("/capabilities/executions", summary="List capability executions")
def list_capability_executions(
    kind: Optional[str] = Query(None),
    tool_id: Optional[str] = Query(None),
    skill_id: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
) -> Dict[str, Any]:
    executions = capability_service.list_executions(
        kind=kind, tool_id=tool_id, skill_id=skill_id, limit=limit
    )
    return {"executions": executions, "total": len(executions)}


@router.get("/capabilities/agents", summary="Capability agent grants")
def capability_agents() -> Dict[str, Any]:
    agents = capability_service.agent_grants()
    return {"agents": agents, "total": len(agents)}


@router.get("/capabilities/summary", summary="Capability registry summary")
def capability_summary() -> Dict[str, Any]:
    return capability_service.summary()
