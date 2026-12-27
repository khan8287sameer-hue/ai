"""Database backup and recovery API routes."""

from typing import List

from fastapi import APIRouter, HTTPException, Query, status

from app.db import repositories
from app.models.database import BackupInfo, BackupListResponse, RestoreResponse

router = APIRouter()


@router.get(
    "/backup",
    response_model=BackupListResponse,
    summary="List backups",
    description="List available database backup files.",
)
async def list_backups():
    """List all available backups."""
    backups = repositories.list_backups()
    return {"backups": backups}


@router.post(
    "/backup",
    response_model=BackupInfo,
    status_code=status.HTTP_201_CREATED,
    summary="Create a backup",
    description="Create a transaction-safe backup of the SQLite database.",
)
async def create_backup():
    """Create a database backup."""
    try:
        backup = repositories.create_backup()
        return backup
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail={"detail": f"Backup failed: {str(exc)}", "type": "backup_error"},
        )


@router.post(
    "/backup/restore",
    response_model=RestoreResponse,
    summary="Restore from backup",
    description="Restore the database from a backup file. "
                "Validates the backup before replacing the active database.",
)
async def restore_backup(
    filename: str = Query(..., description="Backup filename to restore from"),
):
    """Restore database from a backup file."""
    import os
    from pathlib import Path

    backup_dir = Path("workspace/backups")
    backup_path = backup_dir / filename

    # Security: prevent path traversal
    try:
        backup_path.resolve().relative_to(backup_dir.resolve())
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail={"detail": "Invalid backup path", "type": "invalid_path"},
        )

    if not backup_path.exists():
        raise HTTPException(
            status_code=404,
            detail={"detail": "Backup file not found", "type": "not_found"},
        )

    try:
        result = repositories.restore_backup(str(backup_path))
        return result
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail={"detail": str(exc), "type": "invalid_backup"},
        )
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail={"detail": f"Restore failed: {str(exc)}", "type": "restore_error"},
        )
