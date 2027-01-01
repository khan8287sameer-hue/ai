"""Safe Checks API: beginner-safe passive domain and secret-leak checks."""

from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.services import safe_check_service

router = APIRouter(prefix="/safe-checks", tags=["Safe Checks"])


class SafeCheckRunRequest(BaseModel):
    kind: str = Field(..., pattern="^(domain|secrets)$")
    target: str = Field(..., min_length=1, max_length=600)
    create_case: bool = True


@router.post("/run", status_code=status.HTTP_201_CREATED, summary="Run a beginner-safe check")
def run_safe_check(payload: SafeCheckRunRequest) -> Dict[str, Any]:
    try:
        return safe_check_service.run_check(payload.kind, payload.target, create_case=payload.create_case)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("/runs", summary="List safe check runs")
def list_runs(
    kind: Optional[str] = Query(None, pattern="^(domain|secrets)$"),
    limit: int = Query(20, ge=1, le=100),
) -> Dict[str, Any]:
    return safe_check_service.list_runs(kind=kind, limit=limit)


@router.get("/score/latest", summary="Latest security score")
def latest_score() -> Dict[str, Any]:
    return safe_check_service.latest_score()


@router.get("/runs/{run_id}", summary="Get one safe check run")
def get_run(run_id: int) -> Dict[str, Any]:
    run = safe_check_service.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail={"detail": "Run not found", "type": "not_found"})
    return run
