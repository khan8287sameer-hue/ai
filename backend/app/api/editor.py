"""Code editor API for registered local projects.

All filesystem operations are delegated to ``editor_service`` which enforces
project-root containment (path traversal and symlink escape protection),
size limits and audit logging.
"""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.services import editor_service
from app.services.editor_service import EditorError

router = APIRouter()


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------

class FileWriteRequest(BaseModel):
    path: str = Field(..., min_length=1, max_length=4096)
    content: str
    expected_sha256: Optional[str] = Field(default=None, max_length=128)


class FileCreateRequest(BaseModel):
    path: str = Field(..., min_length=1, max_length=4096)
    content: str = ""


class FolderCreateRequest(BaseModel):
    path: str = Field(..., min_length=1, max_length=4096)


class RenameRequest(BaseModel):
    from_path: str = Field(..., min_length=1, max_length=4096)
    to_path: str = Field(..., min_length=1, max_length=4096)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _call(func, *args, **kwargs):
    """Invoke a service function and map EditorError to a structured 4xx/5xx."""
    try:
        return func(*args, **kwargs)
    except EditorError as exc:
        detail = {**exc.extra, "detail": exc.message, "type": exc.code}
        raise HTTPException(status_code=exc.status_code, detail=detail) from exc


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.get("/editor/projects")
def list_editor_projects():
    """List registered local projects available to the code editor."""
    return _call(editor_service.list_editor_projects)


@router.get("/editor/projects/{project_id}/tree")
def get_project_tree(
    project_id: int,
    path: str = Query("", max_length=4096),
):
    """List one directory level of a project (lazy-loading file tree)."""
    return _call(editor_service.list_tree, project_id, path)


@router.get("/editor/projects/{project_id}/file")
def get_project_file(
    project_id: int,
    path: str = Query(..., min_length=1, max_length=4096),
):
    """Read a text file from a project."""
    return _call(editor_service.read_file, project_id, path)


@router.put("/editor/projects/{project_id}/file")
def put_project_file(project_id: int, payload: FileWriteRequest):
    """Save a file (with optional optimistic-concurrency SHA-256 check)."""
    return _call(
        editor_service.write_file,
        project_id,
        payload.path,
        payload.content,
        payload.expected_sha256,
    )


@router.post(
    "/editor/projects/{project_id}/file",
    status_code=status.HTTP_201_CREATED,
)
def post_project_file(project_id: int, payload: FileCreateRequest):
    """Create a new file in a project."""
    return _call(
        editor_service.create_file,
        project_id,
        payload.path,
        payload.content,
    )


@router.post(
    "/editor/projects/{project_id}/folder",
    status_code=status.HTTP_201_CREATED,
)
def post_project_folder(project_id: int, payload: FolderCreateRequest):
    """Create a new folder in a project."""
    return _call(editor_service.create_folder, project_id, payload.path)


@router.post("/editor/projects/{project_id}/rename")
def post_project_rename(project_id: int, payload: RenameRequest):
    """Rename or move a file/folder inside a project."""
    return _call(
        editor_service.rename_path,
        project_id,
        payload.from_path,
        payload.to_path,
    )


@router.delete("/editor/projects/{project_id}/file")
def delete_project_file(
    project_id: int,
    path: str = Query(..., min_length=1, max_length=4096),
):
    """Delete a file or empty folder from a project."""
    return _call(editor_service.delete_path, project_id, path)


@router.get("/editor/projects/{project_id}/search")
def search_project_files(
    project_id: int,
    q: str = Query(..., min_length=1, max_length=200),
    content: bool = Query(False),
    limit: int = Query(50, ge=1, le=50),
):
    """Search project filenames and optionally file contents."""
    return _call(
        editor_service.search_project,
        project_id,
        q,
        content,
        limit,
    )


@router.get("/editor/projects/{project_id}/revisions")
def get_project_revisions(
    project_id: int,
    path: Optional[str] = Query(None, max_length=4096),
    limit: int = Query(20, ge=1, le=100),
):
    """List revision metadata (save/create/rename/delete) for a project."""
    return _call(editor_service.list_revisions, project_id, path, limit)
