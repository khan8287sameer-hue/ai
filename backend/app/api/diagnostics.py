"""Diagnostics and onboarding API."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from app.services.diagnostics_service import collect_diagnostics, collect_onboarding

router = APIRouter()


@router.get("/diagnostics", summary="Run environment diagnostics")
async def get_diagnostics() -> dict[str, Any]:
    """Collect real environment checks with honest errors/unavailable states."""
    return await collect_diagnostics()


@router.get("/diagnostics/onboarding", summary="Onboarding checklist")
async def get_onboarding() -> dict[str, Any]:
    """Derive onboarding steps from diagnostics + DB state."""
    return await collect_onboarding()
