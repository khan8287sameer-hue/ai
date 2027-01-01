"""Mission Mode API: plain-language goal -> Case + agent job."""

from __future__ import annotations

from typing import Any, Dict

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field

from app.services import mission_service

router = APIRouter(prefix="/mission", tags=["Mission Mode"])


class MissionStart(BaseModel):
    goal: str = Field(..., min_length=8, max_length=1000)
    target: str = Field("", max_length=300)
    mode: str = Field("passive_recon", pattern="^(passive_recon|code_audit|full_check)$")


@router.post("/start", status_code=status.HTTP_201_CREATED, summary="Start an agent mission")
async def start_mission(payload: MissionStart) -> Dict[str, Any]:
    try:
        return await mission_service.start_mission(payload.goal, payload.target, payload.mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc
