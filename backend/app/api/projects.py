"""Project management API routes."""

from typing import List, Optional

from fastapi import APIRouter, HTTPException, Query, status

from app.db import repositories
from app.models.database import (
    ProjectCreate,
    ProjectListResponse,
    ProjectResponse,
    ProjectUpdate,
)

router = APIRouter()


# ---------------------------------------------------------------------------
# Project CRUD
# ---------------------------------------------------------------------------

@router.get(
    "/projects",
    response_model=ProjectListResponse,
    summary="List projects",
    description="List all projects.",
)
async def list_projects():
    """List all projects ordered by updated_at DESC."""
    rows = repositories.list_projects()
    return {"projects": rows, "total": len(rows)}


@router.post(
    "/projects",
    response_model=ProjectResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a project",
    description="Create a new AI workspace project.",
)
async def create_project(project: ProjectCreate):
    """Create a new project."""
    return repositories.create_project(
        name=project.name,
        description=project.description or "",
        instructions=project.instructions or "",
        default_model=project.default_model or "qwen3.5:4b",
        generation_settings=project.generation_settings or {},
    )


@router.get(
    "/projects/{project_id}",
    response_model=ProjectResponse,
    summary="Get a project",
    description="Get a single project by ID.",
)
async def get_project(project_id: int):
    """Get a project by ID."""
    project = repositories.get_project(project_id)
    if project is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Project not found", "type": "not_found"},
        )
    return project


@router.patch(
    "/projects/{project_id}",
    response_model=ProjectResponse,
    summary="Update a project",
    description="Update project name, description, instructions, model, or settings.",
)
async def update_project(project_id: int, update: ProjectUpdate):
    """Update a project."""
    project = repositories.get_project(project_id)
    if project is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Project not found", "type": "not_found"},
        )
    return repositories.update_project(
        project_id=project_id,
        name=update.name,
        description=update.description,
        instructions=update.instructions,
        default_model=update.default_model,
        generation_settings=update.generation_settings,
    )


@router.delete(
    "/projects/{project_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a project",
    description="Delete a project. Conversations are orphaned (project_id set to NULL), "
                "files and memories belonging to the project are deleted.",
)
async def delete_project(project_id: int):
    """Delete a project with safe deletion policy."""
    success = repositories.delete_project(project_id)
    if not success:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Project not found", "type": "not_found"},
        )
    return None


# ---------------------------------------------------------------------------
# Project conversations
# ---------------------------------------------------------------------------

@router.get(
    "/projects/{project_id}/conversations",
    response_model=List[dict],
    summary="List project conversations",
    description="List all conversations within a project.",
)
async def list_project_conversations(
    project_id: int,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List conversations within a project."""
    project = repositories.get_project(project_id)
    if project is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Project not found", "type": "not_found"},
        )
    rows = repositories.list_conversations(
        project_id=project_id,
        include_archived=False,
        limit=limit,
        offset=offset,
    )
    return rows


@router.post(
    "/projects/{project_id}/conversations",
    response_model=dict,
    status_code=status.HTTP_201_CREATED,
    summary="Create a conversation in a project",
    description="Create a new conversation within the specified project.",
)
async def create_project_conversation(project_id: int, conv_data: dict):
    """Create a new conversation within a project."""
    project = repositories.get_project(project_id)
    if project is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Project not found", "type": "not_found"},
        )

    title = conv_data.get("title", "New conversation")
    model = conv_data.get("model") or project.get("default_model") or "qwen3.5:4b"

    return repositories.create_conversation(
        title=title,
        model=model,
        project_id=project_id,
    )
