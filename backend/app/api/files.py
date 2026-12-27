"""Project file management API routes."""

import hashlib
import mimetypes
import os
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, HTTPException, UploadFile, File, Query, status

from app.core.config import settings
from app.db import repositories
from app.models.database import (
    ProjectFileResponse,
    ProjectFileUploadResponse,
)

router = APIRouter()

# Allowed file extensions
ALLOWED_EXTENSIONS = {
    ".txt", ".md", ".pdf", ".docx", ".csv", ".json",
    ".py", ".js", ".ts", ".tsx", ".html", ".css",
}

# Max file size: 10 MB
MAX_FILE_SIZE = 10 * 1024 * 1024

WORKSPACE_DIR = Path("workspace")


def _allowed_file(filename: str) -> bool:
    """Check if the file extension is allowed."""
    return Path(filename).suffix.lower() in ALLOWED_EXTENSIONS


def _safe_filename(original_filename: str) -> str:
    """Generate a safe internal filename to prevent collisions and path traversal."""
    stem = Path(original_filename).stem
    suffix = Path(original_filename).suffix.lower()
    safe_stem = "".join(c if c.isalnum() or c in "-_" else "_" for c in stem)
    unique = hashlib.sha256(original_filename.encode()).hexdigest()[:12]
    return f"{safe_stem}_{unique}{suffix}"


def _compute_checksum(file_bytes: bytes) -> str:
    """Compute SHA-256 checksum of file content."""
    return hashlib.sha256(file_bytes).hexdigest()


@router.get(
    "/projects/{project_id}/files",
    response_model=List[ProjectFileResponse],
    summary="List project files",
    description="List all files uploaded to a project.",
)
async def list_project_files(project_id: int):
    """List all files for a project."""
    from app.db import repositories as repo
    project = repo.get_project(project_id)
    if project is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Project not found", "type": "not_found"},
        )
    return repo.list_project_files(project_id)


@router.post(
    "/projects/{project_id}/files",
    response_model=ProjectFileUploadResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a file to a project",
    description="Upload a file to a project workspace. Supported types: "
                "TXT, MD, PDF, DOCX, CSV, JSON, PY, JS, TS, TSX, HTML, CSS. "
                "Max size: 10 MB.",
)
async def upload_project_file(
    project_id: int,
    file: UploadFile = File(...),
):
    """Upload a file to a project."""
    from app.db import repositories as repo

    project = repo.get_project(project_id)
    if project is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Project not found", "type": "not_found"},
        )

    original_filename = file.filename or "unknown"
    if not _allowed_file(original_filename):
        raise HTTPException(
            status_code=400,
            detail={
                "detail": f"File type not allowed. Supported: {', '.join(sorted(ALLOWED_EXTENSIONS))}",
                "type": "invalid_file_type",
            },
        )

    content = await file.read()
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=413,
            detail={
                "detail": f"File too large. Max size: {MAX_FILE_SIZE // (1024*1024)} MB",
                "type": "file_too_large",
            },
        )

    checksum = _compute_checksum(content)
    stored_name = _safe_filename(original_filename)
    mime_type = file.content_type or mimetypes.guess_type(original_filename)[0] or "application/octet-stream"

    # Check for duplicate stored filename (shouldn't happen with hash, but be safe)
    existing = repo.get_project_file(0)  # placeholder - we'll check by stored name
    # Actually let's just check if stored_name already exists for this project
    files = repo.list_project_files(project_id)
    if any(f["stored_filename"] == stored_name for f in files):
        raise HTTPException(
            status_code=409,
            detail={"detail": "File with this name already exists", "type": "duplicate_file"},
        )

    # Write file to workspace
    WORKSPACE_DIR.mkdir(parents=True, exist_ok=True)
    file_path = WORKSPACE_DIR / stored_name
    try:
        file_path.write_bytes(content)
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail={"detail": f"Failed to write file: {str(exc)}", "type": "storage_error"},
        )

    # Save metadata to database
    file_record = repo.save_project_file(
        project_id=project_id,
        original_filename=original_filename,
        stored_filename=stored_name,
        mime_type=mime_type,
        file_size=len(content),
        checksum=checksum,
    )

    return ProjectFileUploadResponse(
        id=file_record["id"],
        original_filename=file_record["original_filename"],
        stored_filename=file_record["stored_filename"],
        mime_type=file_record["mime_type"],
        file_size=file_record["file_size"],
        checksum=file_record["checksum"],
    )


@router.get(
    "/projects/{project_id}/files/{file_id}/content",
    summary="Read file content",
    description="Read the content of a supported text file.",
)
async def read_project_file(project_id: int, file_id: int):
    """Read the content of a project file."""
    from app.db import repositories as repo

    project = repo.get_project(project_id)
    if project is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Project not found", "type": "not_found"},
        )

    file_record = repo.get_project_file(file_id)
    if not file_record or file_record["project_id"] != project_id:
        raise HTTPException(
            status_code=404,
            detail={"detail": "File not found", "type": "not_found"},
        )

    file_path = WORKSPACE_DIR / file_record["stored_filename"]
    if not file_path.exists():
        raise HTTPException(
            status_code=404,
            detail={"detail": "File not found on disk", "type": "not_found"},
        )

    mime_type = file_record["mime_type"]
    # Only return content for text-based files
    text_mimes = {
        "text/plain", "text/markdown", "text/csv",
        "application/json", "text/x-python", "application/javascript",
        "text/javascript", "text/typescript", "text/html", "text/css",
    }

    if mime_type not in text_mimes and not file_record["original_filename"].lower().endswith(
        (".py", ".js", ".ts", ".tsx", ".html", ".css", ".json", ".csv", ".md", ".txt")
    ):
        return {
            "content": None,
            "message": f"File type '{mime_type}' is not readable as text.",
            "mime_type": mime_type,
        }

    try:
        content = file_path.read_text(encoding="utf-8", errors="replace")
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail={"detail": f"Failed to read file: {str(exc)}", "type": "read_error"},
        )

    return {
        "content": content,
        "mime_type": mime_type,
        "original_filename": file_record["original_filename"],
    }


@router.delete(
    "/projects/{project_id}/files/{file_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a project file",
    description="Delete a file from a project.",
)
async def delete_project_file(project_id: int, file_id: int):
    """Delete a project file."""
    from app.db import repositories as repo

    project = repo.get_project(project_id)
    if project is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Project not found", "type": "not_found"},
        )

    file_record = repo.get_project_file(file_id)
    if not file_record or file_record["project_id"] != project_id:
        raise HTTPException(
            status_code=404,
            detail={"detail": "File not found", "type": "not_found"},
        )

    success = repo.delete_project_file(file_id)
    if not success:
        raise HTTPException(
            status_code=404,
            detail={"detail": "File not found", "type": "not_found"},
        )
    return None
