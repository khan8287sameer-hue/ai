"""Backup Records API: backup history and scheduled backup management."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.services import backup_records_service

router = APIRouter(prefix="/backup-records", tags=["Backup Records"])


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------

class SchedulerConfig(BaseModel):
    interval_hours: int = Field(24, ge=1, le=168)
    retention_count: int = Field(10, ge=1, le=100)


# ---------------------------------------------------------------------------
# Backup Records
# ---------------------------------------------------------------------------

@router.get("", summary="List backup records")
def list_backup_records(
    status: Optional[str] = Query(None, pattern="^(completed|failed)$"),
    trigger_type: Optional[str] = Query(None, pattern="^(manual|schedule|webhook)$"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> Dict[str, Any]:
    return backup_records_service.list_backup_records(
        status=status, trigger_type=trigger_type, limit=limit, offset=offset
    )


@router.get("/{record_id}", summary="Get a backup record")
def get_backup_record(record_id: int) -> Dict[str, Any]:
    record = backup_records_service.get_backup_record(record_id)
    if record is None:
        raise HTTPException(status_code=404, detail={"detail": "Record not found", "type": "not_found"})
    return record


# ---------------------------------------------------------------------------
# Scheduled Backups
# ---------------------------------------------------------------------------

@router.post("/run", summary="Run a backup now (manual trigger)")
def run_backup_now() -> Dict[str, Any]:
    return backup_records_service.run_scheduled_backup()


@router.post("/cleanup", summary="Clean up old backups beyond retention")
def cleanup_backups(retention_count: int = Query(10, ge=1, le=100)) -> Dict[str, Any]:
    removed = backup_records_service.cleanup_old_backups(retention_count)
    return {"removed": removed}


@router.post("/scheduler/start", summary="Start the scheduled backup worker")
def start_scheduler(config: SchedulerConfig) -> Dict[str, Any]:
    backup_records_service.start_backup_scheduler(
        interval_hours=config.interval_hours,
        retention_count=config.retention_count,
    )
    return {"started": True, "interval_hours": config.interval_hours, "retention_count": config.retention_count}


@router.post("/scheduler/stop", summary="Stop the scheduled backup worker")
def stop_scheduler() -> Dict[str, Any]:
    backup_records_service.stop_backup_scheduler()
    return {"stopped": True}


@router.get("/scheduler/status", summary="Get scheduler status")
def scheduler_status() -> Dict[str, Any]:
    # Could add a proper status check; for now return settings
    from app.db import repositories
    settings_dict = repositories.get_all_settings()
    return {
        "enabled": settings_dict.get("backup_schedule_enabled", "false") == "true",
        "interval_hours": int(settings_dict.get("backup_interval_hours", "24")),
        "retention_count": int(settings_dict.get("backup_retention_count", "10")),
        "last_run_at": settings_dict.get("backup_last_run_at", ""),
    }