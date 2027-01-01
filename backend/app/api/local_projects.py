"""Local Project Management API routes.

Provides endpoints for registering and managing local workspace folders
as projects within elevyn.log. All paths are validated server-side
before registration; no arbitrary filesystem browsing is exposed.
"""

from __future__ import annotations

import json
import subprocess
import sys
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status

from app.db import repositories
from app.models.database import (
    LocalProjectCreate,
    LocalProjectListResponse,
    LocalProjectResponse,
    LocalProjectUpdate,
    PathValidationRequest,
    PathValidationResponse,
)
from app.services.folder_picker import pick_folder

router = APIRouter()


# ---------------------------------------------------------------------------
# Path Validation
# ---------------------------------------------------------------------------

@router.post(
    "/local-projects/validate-path",
    response_model=PathValidationResponse,
    summary="Validate a local project path",
    description="Validates a directory path without registering it. Checks "
                "existence, readability, symlink escapes, and detects tech stack.",
)
def validate_local_path(payload: PathValidationRequest):
    """Validate a local path for project registration."""
    return repositories.validate_local_path(payload.path)


# ---------------------------------------------------------------------------
# Local Projects
# ---------------------------------------------------------------------------

@router.get(
    "/local-projects",
    response_model=LocalProjectListResponse,
    summary="List local projects",
    description="List all registered local project workspaces.",
)
def list_local_projects(
    status: Optional[str] = Query(None, max_length=20),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    rows = repositories.list_local_projects(status=status, limit=limit, offset=offset)
    return {"projects": rows, "total": len(rows)}


@router.post(
    "/local-projects",
    response_model=LocalProjectResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a local project",
    description="Registers an existing local directory as a project workspace. "
                "The path is validated before registration.",
)
def create_local_project(payload: LocalProjectCreate):
    # Duplicate paths are rejected with 409 instead of an uncaught DB IntegrityError.
    existing = repositories.get_local_project_by_path(payload.absolute_path)
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "detail": "A local project is already registered for this path",
                "type": "duplicate_path",
                "existing_project_id": existing.get("id"),
            },
        )

    # Validate the path first
    validation = repositories.validate_local_path(payload.absolute_path)
    if not validation["valid"]:
        raise HTTPException(
            status_code=400,
            detail={
                "detail": "Invalid project path",
                "type": "invalid_path",
                "errors": validation["errors"],
                "warnings": validation["warnings"],
            },
        )

    return repositories.create_local_project(
        name=payload.name,
        absolute_path=payload.absolute_path,
        detected_tech=payload.detected_tech or validation["detected_tech"],
        package_manager=payload.package_manager or validation["package_manager"],
        git_repository=payload.git_repository,
        git_branch=payload.git_branch or validation["git_info"].get("branch", ""),
        git_status=payload.git_status or validation["git_info"].get("status", "unknown"),
        source_directories=payload.source_directories or validation["source_dirs"],
        build_commands=payload.build_commands or validation["build_commands"],
        test_commands=payload.test_commands or validation["test_commands"],
    )


@router.get(
    "/local-projects/{project_id}",
    response_model=LocalProjectResponse,
    summary="Get a local project",
    description="Get a single registered local project by ID.",
)
def get_local_project(project_id: int):
    project = repositories.get_local_project(project_id)
    if project is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Project not found", "type": "not_found"},
        )
    return project


@router.patch(
    "/local-projects/{project_id}",
    response_model=LocalProjectResponse,
    summary="Update a local project",
    description="Update project metadata such as name, tech stack, or status.",
)
def update_local_project(project_id: int, payload: LocalProjectUpdate):
    project = repositories.get_local_project(project_id)
    if project is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Project not found", "type": "not_found"},
        )
    return repositories.update_local_project(
        project_id=project_id,
        name=payload.name,
        detected_tech=payload.detected_tech,
        package_manager=payload.package_manager,
        git_repository=payload.git_repository,
        git_branch=payload.git_branch,
        git_status=payload.git_status,
        source_directories=payload.source_directories,
        build_commands=payload.build_commands,
        test_commands=payload.test_commands,
        last_opened_timestamp=payload.last_opened_timestamp,
        indexing_status=payload.indexing_status,
        project_health=payload.project_health,
        status=payload.status,
    )


@router.delete(
    "/local-projects/{project_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Unregister a local project",
    description="Removes the project from ELEVYN.LOG. The actual local folder "
                "is NOT deleted.",
)
def delete_local_project(project_id: int):
    project = repositories.get_local_project(project_id)
    if project is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Project not found", "type": "not_found"},
        )
    repositories.delete_local_project(project_id)
    return None


@router.post(
    "/local-projects/{project_id}/verify",
    response_model=dict,
    summary="Verify a local project directory",
    description="Checks that the registered project directory still exists "
                "and is accessible.",
)
def verify_local_project(project_id: int):
    return repositories.verify_local_project(project_id)


# ---------------------------------------------------------------------------
# Native Folder Picker
# ---------------------------------------------------------------------------

@router.post(
    "/local-projects/pick-folder",
    response_model=dict,
    summary="Open native folder picker dialog",
    description="Opens a native Windows folder selection dialog for the user "
                "to choose a local project folder. Returns the selected path "
                "for validation and registration.",
)
def pick_folder() -> dict:
    """Open a native Windows folder picker dialog."""
    try:
        folder_path = pick_folder()
        if folder_path is None:
            return {
                "selected": False,
                "path": "",
                "message": "No folder selected.",
            }
        return {
            "selected": True,
            "path": folder_path,
            "message": "Folder selected successfully.",
        }
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail={
                "detail": "Failed to open folder picker dialog",
                "type": "folder_picker_error",
                "errors": [str(exc)],
            },
        )
