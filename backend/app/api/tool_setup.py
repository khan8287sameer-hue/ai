"""Tool Setup Center API: install plans and approval-gated install requests."""

from __future__ import annotations

from typing import Any, Dict, List

from fastapi import APIRouter, HTTPException, status

from app.services import tool_setup_service

router = APIRouter(prefix="/tool-setup", tags=["Tool Setup"])


@router.get("/tools", summary="List tools with curated install plans")
def list_tools() -> List[Dict[str, Any]]:
    return tool_setup_service.list_setup_tools()


@router.get("/tools/{tool_id}/plan", summary="Get the install plan for one tool")
def get_plan(tool_id: str) -> Dict[str, Any]:
    plan = tool_setup_service.get_install_plan(tool_id)
    if plan is None:
        raise HTTPException(status_code=404, detail={"detail": "No curated install plan for this tool", "type": "not_found"})
    return {"tool_id": tool_id, **plan}


@router.post("/tools/{tool_id}/install-request", status_code=status.HTTP_201_CREATED, summary="Request install approval")
def request_install(tool_id: str) -> Dict[str, Any]:
    try:
        return tool_setup_service.request_install(tool_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc
