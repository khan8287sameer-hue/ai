"""Prompt Templates API: reusable prompt library with variables."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.services import prompt_service

router = APIRouter(prefix="/prompts", tags=["Prompt Templates"])


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------

class PromptTemplateCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    content: str = Field(..., min_length=1)
    category: str = Field("general", max_length=50)
    description: str = Field("", max_length=2000)
    variables: List[str] = Field(default_factory=list)
    tags: List[str] = Field(default_factory=list)
    is_builtin: bool = False


class PromptTemplateUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    category: Optional[str] = Field(None, max_length=50)
    description: Optional[str] = Field(None, max_length=2000)
    content: Optional[str] = None
    variables: Optional[List[str]] = None
    tags: Optional[List[str]] = None


class RenderRequest(BaseModel):
    variables: Dict[str, str] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# Prompt Templates CRUD
# ---------------------------------------------------------------------------

@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="Create a prompt template",
)
def create_prompt_template(payload: PromptTemplateCreate) -> Dict[str, Any]:
    try:
        return prompt_service.create_prompt_template(
            name=payload.name,
            content=payload.content,
            category=payload.category,
            description=payload.description,
            variables=payload.variables,
            tags=payload.tags,
            is_builtin=payload.is_builtin,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("", summary="List prompt templates")
def list_prompt_templates(
    category: Optional[str] = None,
    tag: Optional[str] = None,
    include_builtin: bool = True,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    return prompt_service.list_prompt_templates(
        category=category, tag=tag, include_builtin=include_builtin, limit=limit, offset=offset
    )


@router.get("/search", summary="Search prompt templates")
def search_prompt_templates(
    q: str = Query(..., min_length=1, max_length=100),
    limit: int = Query(20, ge=1, le=100),
) -> List[Dict[str, Any]]:
    return prompt_service.search_prompt_templates(q, limit=limit)


@router.get("/{template_id}", summary="Get a prompt template")
def get_prompt_template(template_id: int) -> Dict[str, Any]:
    template = prompt_service.get_prompt_template(template_id)
    if template is None:
        raise HTTPException(status_code=404, detail={"detail": "Template not found", "type": "not_found"})
    return template


@router.patch("/{template_id}", summary="Update a prompt template")
def update_prompt_template(template_id: int, payload: PromptTemplateUpdate) -> Dict[str, Any]:
    try:
        data = {k: v for k, v in payload.model_dump().items() if v is not None}
        updated = prompt_service.update_prompt_template(template_id, data)
        if updated is None:
            raise HTTPException(status_code=404, detail={"detail": "Template not found", "type": "not_found"})
        return updated
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.delete("/{template_id}", summary="Delete a prompt template")
def delete_prompt_template(template_id: int) -> Dict[str, Any]:
    try:
        if not prompt_service.delete_prompt_template(template_id):
            raise HTTPException(status_code=404, detail={"detail": "Template not found", "type": "not_found"})
        return {"deleted": True}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


# ---------------------------------------------------------------------------
# Rendering
# ---------------------------------------------------------------------------

@router.post("/{template_id}/render", summary="Render a prompt template")
def render_prompt_template(template_id: int, payload: RenderRequest) -> Dict[str, Any]:
    try:
        return prompt_service.render_prompt_template(template_id, payload.variables)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc