"""Playbooks API: builtin + custom runbooks."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field

from app.services import playbook_service

router = APIRouter()


class PlaybookStepIn(BaseModel):
    title: str = Field(..., description="Step title")
    description: str = Field("", description="Step description")
    optional: bool = Field(False, description="Whether the step is optional")


class PlaybookInputIn(BaseModel):
    key: str = Field(..., description="Input key used as {{key}} placeholder")
    label: str = Field(..., description="Human-readable label")
    type: str = Field("text", description="text | path | select")
    required: bool = Field(False, description="Whether the input is required")
    default: str | None = Field(None, description="Default value")
    options: list[str] | None = Field(None, description="Select options")


class PlaybookCreate(BaseModel):
    name: str = Field(..., description="Playbook display name")
    description: str = Field("", description="Playbook description")
    category: str = Field("general", description="Category")
    inputs: list[PlaybookInputIn] = Field(default_factory=list, description="Input schema")
    steps: list[PlaybookStepIn] = Field(..., description="Runbook steps")


class PlaybookUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    category: str | None = None
    inputs: list[PlaybookInputIn] | None = None
    steps: list[PlaybookStepIn] | None = None


class RenderRequest(BaseModel):
    inputs: dict[str, str] = Field(default_factory=dict, description="Input values keyed by input key")


@router.get("/playbooks", summary="List playbooks (seeds builtins)")
def list_playbooks() -> dict[str, Any]:
    """Seed builtin playbooks (if missing) then return all playbooks."""
    playbook_service.ensure_builtin_playbooks()
    playbooks = playbook_service.list_playbooks(include_builtin=True)
    return {"playbooks": playbooks, "total": len(playbooks)}


@router.get("/playbooks/{playbook_id}", summary="Get a playbook")
def get_playbook(playbook_id: int) -> dict[str, Any]:
    playbook = playbook_service.get_playbook(playbook_id)
    if playbook is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Playbook not found.", "type": "not_found"},
        )
    return playbook


@router.post(
    "/playbooks",
    status_code=status.HTTP_201_CREATED,
    summary="Create a custom playbook",
)
def create_playbook(payload: PlaybookCreate) -> dict[str, Any]:
    try:
        return playbook_service.create_playbook(
            {
                "name": payload.name,
                "description": payload.description,
                "category": payload.category,
                "inputs": [i.model_dump() for i in payload.inputs],
                "steps": [s.model_dump() for s in payload.steps],
            }
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail={"detail": str(exc), "type": "invalid_input"},
        ) from exc


@router.patch("/playbooks/{playbook_id}", summary="Update a playbook")
def update_playbook(playbook_id: int, payload: PlaybookUpdate) -> dict[str, Any]:
    try:
        updated = playbook_service.update_playbook(
            playbook_id,
            {
                k: v
                for k, v in {
                    "name": payload.name,
                    "description": payload.description,
                    "category": payload.category,
                    "inputs": [i.model_dump() for i in payload.inputs]
                    if payload.inputs is not None
                    else None,
                    "steps": [s.model_dump() for s in payload.steps]
                    if payload.steps is not None
                    else None,
                }.items()
                if v is not None
            },
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail={"detail": str(exc), "type": "invalid_input"},
        ) from exc
    if updated is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Playbook not found.", "type": "not_found"},
        )
    return updated


@router.delete("/playbooks/{playbook_id}", summary="Delete a playbook")
def delete_playbook(playbook_id: int) -> dict[str, Any]:
    try:
        deleted = playbook_service.delete_playbook(playbook_id)
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail={"detail": str(exc), "type": "invalid_input"},
        ) from exc
    if not deleted:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Playbook not found.", "type": "not_found"},
        )
    return {"deleted": True}


@router.post("/playbooks/{playbook_id}/render", summary="Render a playbook to markdown")
def render_playbook(playbook_id: int, payload: RenderRequest) -> dict[str, Any]:
    try:
        return playbook_service.render_playbook(playbook_id, payload.inputs)
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail={"detail": str(exc), "type": "invalid_input"},
        ) from exc
