"""Response models for the ARTEX integration API."""

from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, Field


class ArtexServiceStatus(BaseModel):
    reachable: bool = False
    status_code: Optional[int] = None
    health: Any = None
    ready: Any = None
    error: str = ""


class ArtexStatusResponse(BaseModel):
    enabled: bool
    base_url: str
    service: ArtexServiceStatus
    vendored: dict[str, Any] = Field(default_factory=dict)
    source_commit: str


class SyncPlanRequest(BaseModel):
    existing_ids: list[str] = Field(default_factory=list)
    incoming_ids: list[str] = Field(default_factory=list)


class SyncPlanResponse(BaseModel):
    create: list[str]
    skip: list[str]
