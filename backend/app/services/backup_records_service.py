"""Backup records service for elevyn.log.

Tracks backup history, encryption status, retention, and scheduled backups.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import threading
import time
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional

from app.core.config import settings
from app.db import repositories
from app.db.session import get_connection, transaction


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _file_checksum(path: str) -> str:
    """Compute SHA-256 checksum of a file."""
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(8192), b""):
            h.update(chunk)
    return h.hexdigest()


# ---------------------------------------------------------------------------
# Backup Records
# ---------------------------------------------------------------------------

def create_backup_record(
    filename: str,
    encrypted: bool = True,
    trigger_type: str = "manual",
    status: str = "completed",
    error: str = "",
) -> Dict[str, Any]:
    """Record a backup operation."""
    backup_dir = getattr(settings, "BACKUP_DIR", "workspace/backups")
    backup_path = os.path.join(backup_dir, filename)

    size_bytes = 0
    sha256 = ""
    if os.path.exists(backup_path):
        size_bytes = os.path.getsize(backup_path)
        sha256 = _file_checksum(backup_path)

    now = _utc_now()
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO backup_records (filename, encrypted, trigger_type, status, size_bytes, sha256, error, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (filename, 1 if encrypted else 0, trigger_type, status, size_bytes, sha256, error, now),
        )
        record_id = cur.lastrowid

    return get_backup_record(record_id)  # type: ignore[return-value]


def get_backup_record(record_id: int) -> Optional[Dict[str, Any]]:
    """Get a backup record by ID."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM backup_records WHERE id = ?", (record_id,)).fetchone()
    if row is None:
        return None
    return dict(row)


def list_backup_records(
    status: Optional[str] = None,
    trigger_type: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> Dict[str, Any]:
    """List backup records with filters."""
    conn = get_connection()
    where = []
    params: List[Any] = []
    if status:
        where.append("status = ?")
        params.append(status)
    if trigger_type:
        where.append("trigger_type = ?")
        params.append(trigger_type)
    where_sql = f"WHERE {' AND '.join(where)}" if where else ""
    total = conn.execute(f"SELECT COUNT(*) FROM backup_records {where_sql}", params).fetchone()[0]
    params.extend([limit, offset])
    rows = conn.execute(
        f"SELECT * FROM backup_records {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?", params
    ).fetchall()
    return {"records": [dict(r) for r in rows], "total": total}


# ---------------------------------------------------------------------------
# Scheduled Backups
# ---------------------------------------------------------------------------

_backup_scheduler: Optional[threading.Thread] = None
_backup_stop = threading.Event()


def run_scheduled_backup() -> Dict[str, Any]:
    """Execute a scheduled backup."""
    try:
        backup = repositories.create_backup()
        filename = backup["filename"]
        record = create_backup_record(
            filename=filename,
            encrypted=True,
            trigger_type="schedule",
            status="completed",
        )
        # Update last run time in settings
        repositories.set_setting("backup_last_run_at", _utc_now())
        return {"success": True, "record": record}
    except Exception as e:
        record = create_backup_record(
            filename="",
            encrypted=True,
            trigger_type="schedule",
            status="failed",
            error=str(e),
        )
        return {"success": False, "record": record, "error": str(e)}


def cleanup_old_backups(retention_count: int = 10) -> int:
    """Remove backup files beyond retention count."""
    backup_dir = getattr(settings, "BACKUP_DIR", "workspace/backups")
    if not os.path.exists(backup_dir):
        return 0

    # Get all backup files sorted by creation time (newest first)
    records = list_backup_records(limit=1000)["records"]
    if len(records) <= retention_count:
        return 0

    removed = 0
    for record in records[retention_count:]:
        filepath = os.path.join(backup_dir, record["filename"])
        if os.path.exists(filepath):
            try:
                os.remove(filepath)
                removed += 1
            except Exception:
                pass
    return removed


def start_backup_scheduler(interval_hours: int = 24, retention_count: int = 10) -> None:
    """Start background scheduled backup worker."""
    global _backup_scheduler, _backup_stop
    if _backup_scheduler and _backup_scheduler.is_alive():
        return

    _backup_stop.clear()

    def run():
        while not _backup_stop.is_set():
            # Check if scheduling is enabled
            enabled = repositories.get_all_settings().get("backup_schedule_enabled", "false")
            if enabled == "true":
                run_scheduled_backup()
                cleanup_old_backups(retention_count)

            # Sleep in small increments to allow quick shutdown
            for _ in range(interval_hours * 3600):
                if _backup_stop.is_set():
                    break
                time.sleep(1)

    _backup_scheduler = threading.Thread(target=run, daemon=True, name="backup-scheduler")
    _backup_scheduler.start()


def stop_backup_scheduler() -> None:
    """Stop the background backup scheduler."""
    global _backup_scheduler, _backup_stop
    _backup_stop.set()
    if _backup_scheduler:
        _backup_scheduler.join(timeout=5.0)
        _backup_scheduler = None