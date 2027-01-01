"""Monitoring API: watched domains/paths with change snapshots."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.services import monitor_service

router = APIRouter(prefix="/monitoring", tags=["Monitoring"])


class WatchCreate(BaseModel):
    name: str = Field("", max_length=200)
    kind: str = Field(..., pattern="^(domain|path)$")
    target: str = Field(..., min_length=1, max_length=600)
    enabled: bool = True


class WatchUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=200)
    enabled: Optional[bool] = None


@router.post("/watches", status_code=status.HTTP_201_CREATED, summary="Create a watch")
def create_watch(payload: WatchCreate) -> Dict[str, Any]:
    try:
        return monitor_service.create_watch(payload.name, payload.kind, payload.target, payload.enabled)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("/watches", summary="List watches")
def list_watches(enabled: Optional[bool] = None) -> List[Dict[str, Any]]:
    return monitor_service.list_watches(enabled=enabled)


@router.get("/watches/{watch_id}", summary="Get a watch")
def get_watch(watch_id: int) -> Dict[str, Any]:
    watch = monitor_service.get_watch(watch_id)
    if watch is None:
        raise HTTPException(status_code=404, detail={"detail": "Watch not found", "type": "not_found"})
    return watch


@router.patch("/watches/{watch_id}", summary="Update a watch")
def update_watch(watch_id: int, payload: WatchUpdate) -> Dict[str, Any]:
    data = {k: v for k, v in payload.model_dump().items() if v is not None}
    updated = monitor_service.update_watch(watch_id, data)
    if updated is None:
        raise HTTPException(status_code=404, detail={"detail": "Watch not found", "type": "not_found"})
    return updated


@router.delete("/watches/{watch_id}", summary="Delete a watch")
def delete_watch(watch_id: int) -> Dict[str, Any]:
    if not monitor_service.delete_watch(watch_id):
        raise HTTPException(status_code=404, detail={"detail": "Watch not found", "type": "not_found"})
    return {"deleted": True}


@router.post("/watches/{watch_id}/check", summary="Check a watch now")
def check_watch(watch_id: int) -> Dict[str, Any]:
    try:
        return monitor_service.check_watch(watch_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail={"detail": str(exc), "type": "not_found"}) from exc


@router.get("/watches/{watch_id}/snapshots", summary="List snapshots for a watch")
def list_snapshots(watch_id: int, limit: int = Query(20, ge=1, le=100)) -> List[Dict[str, Any]]:
    if monitor_service.get_watch(watch_id) is None:
        raise HTTPException(status_code=404, detail={"detail": "Watch not found", "type": "not_found"})
    return monitor_service.list_snapshots(watch_id, limit=limit)
