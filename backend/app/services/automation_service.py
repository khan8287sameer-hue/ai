"""Automation service for scheduled and event-triggered playbook runs.

Supports cron-like schedules, event-driven triggers, and webhook-initiated runs.
"""

from __future__ import annotations

import json
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.db.session import get_connection, transaction
from app.services import playbook_service


# ---------------------------------------------------------------------------
# Schedules
# ---------------------------------------------------------------------------

def create_schedule(
    playbook_id: int,
    name: str = "",
    interval_minutes: int = 60,
    enabled: bool = True,
) -> Dict[str, Any]:
    """Create a new automation schedule."""
    if interval_minutes < 5 or interval_minutes > 10080:
        raise ValueError("interval_minutes must be between 5 and 10080")

    playbook = playbook_service.get_playbook(playbook_id)
    if playbook is None:
        raise ValueError("Playbook not found")

    now = datetime.now(timezone.utc).isoformat()
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO automation_schedules (playbook_id, name, interval_minutes, enabled, next_run_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (playbook_id, name or f"Schedule for {playbook['name']}", interval_minutes,
             1 if enabled else 0, now, now, now),
        )
        schedule_id = cur.lastrowid

    return get_schedule(schedule_id)  # type: ignore[return-value]


def get_schedule(schedule_id: int) -> Optional[Dict[str, Any]]:
    """Get a schedule by ID."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM automation_schedules WHERE id = ?", (schedule_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["enabled"] = bool(result["enabled"])
    return result


def list_schedules(enabled: Optional[bool] = None, playbook_id: Optional[int] = None) -> List[Dict[str, Any]]:
    """List automation schedules."""
    conn = get_connection()
    where = []
    params: List[Any] = []
    if enabled is not None:
        where.append("enabled = ?")
        params.append(1 if enabled else 0)
    if playbook_id is not None:
        where.append("playbook_id = ?")
        params.append(playbook_id)
    where_sql = f"WHERE {' AND '.join(where)}" if where else ""
    rows = conn.execute(
        f"SELECT * FROM automation_schedules {where_sql} ORDER BY created_at DESC", params
    ).fetchall()
    result = [dict(r) for r in rows]
    for r in result:
        r["enabled"] = bool(r["enabled"])
    return result


def update_schedule(schedule_id: int, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Update a schedule."""
    existing = get_schedule(schedule_id)
    if existing is None:
        return None

    fields = []
    params: List[Any] = []
    for key in ("name", "interval_minutes", "enabled"):
        if key in payload:
            if key == "enabled":
                fields.append("enabled = ?")
                params.append(1 if payload[key] else 0)
            else:
                fields.append(f"{key} = ?")
                params.append(payload[key])
    if not fields:
        return existing

    fields.append("updated_at = ?")
    params.append(datetime.now(timezone.utc).isoformat())
    params.append(schedule_id)

    with transaction() as conn:
        conn.execute(f"UPDATE automation_schedules SET {', '.join(fields)} WHERE id = ?", params)

    return get_schedule(schedule_id)


def delete_schedule(schedule_id: int) -> bool:
    """Delete a schedule."""
    with transaction() as conn:
        cur = conn.execute("DELETE FROM automation_schedules WHERE id = ?", (schedule_id,))
    return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Triggers
# ---------------------------------------------------------------------------

VALID_EVENTS = (
    "case_created", "case_updated", "case_closed",
    "investigation_started", "investigation_completed",
    "finding_created", "finding_promoted",
    "evidence_added", "scan_completed",
    "job_completed", "job_failed",
    "approval_created", "approval_decided",
    "tool_executed", "skill_executed",
    "webhook_received",
)


def create_trigger(playbook_id: int, event_name: str, enabled: bool = True) -> Dict[str, Any]:
    """Create an event trigger for a playbook."""
    if event_name not in VALID_EVENTS:
        raise ValueError(f"Invalid event_name: {event_name}")

    playbook = playbook_service.get_playbook(playbook_id)
    if playbook is None:
        raise ValueError("Playbook not found")

    now = datetime.now(timezone.utc).isoformat()
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO automation_triggers (playbook_id, event_name, enabled, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (playbook_id, event_name, 1 if enabled else 0, now),
        )
        trigger_id = cur.lastrowid

    return get_trigger(trigger_id)  # type: ignore[return-value]


def get_trigger(trigger_id: int) -> Optional[Dict[str, Any]]:
    """Get a trigger by ID."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM automation_triggers WHERE id = ?", (trigger_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["enabled"] = bool(result["enabled"])
    return result


def list_triggers(playbook_id: Optional[int] = None, event_name: Optional[str] = None) -> List[Dict[str, Any]]:
    """List automation triggers."""
    conn = get_connection()
    where = []
    params: List[Any] = []
    if playbook_id is not None:
        where.append("playbook_id = ?")
        params.append(playbook_id)
    if event_name:
        where.append("event_name = ?")
        params.append(event_name)
    where_sql = f"WHERE {' AND '.join(where)}" if where else ""
    rows = conn.execute(
        f"SELECT * FROM automation_triggers {where_sql} ORDER BY created_at DESC", params
    ).fetchall()
    result = [dict(r) for r in rows]
    for r in result:
        r["enabled"] = bool(r["enabled"])
    return result


def delete_trigger(trigger_id: int) -> bool:
    """Delete a trigger."""
    with transaction() as conn:
        cur = conn.execute("DELETE FROM automation_triggers WHERE id = ?", (trigger_id,))
    return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Playbook Runs
# ---------------------------------------------------------------------------

def create_playbook_run(
    playbook_id: int,
    trigger_type: str = "manual",
    inputs: Optional[Dict[str, Any]] = None,
    case_id: Optional[int] = None,
    agent_job_id: Optional[int] = None,
) -> Dict[str, Any]:
    """Record the start of a playbook run."""
    playbook = playbook_service.get_playbook(playbook_id)
    if playbook is None:
        raise ValueError("Playbook not found")

    if trigger_type not in ("manual", "schedule", "event", "webhook"):
        raise ValueError("Invalid trigger_type")

    compiled = playbook_service.render_playbook(playbook_id, inputs or {})
    now = datetime.now(timezone.utc).isoformat()

    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO playbook_runs
                (playbook_id, playbook_name, trigger_type, status, inputs, compiled_steps, case_id, agent_job_id, created_at, started_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (playbook_id, playbook["name"], trigger_type, "running",
             json.dumps(inputs or {}), json.dumps(compiled.get("compiled_steps", [])),
             case_id, agent_job_id, now, now),
        )
        run_id = cur.lastrowid

    return get_playbook_run(run_id)  # type: ignore[return-value]


def get_playbook_run(run_id: int) -> Optional[Dict[str, Any]]:
    """Get a playbook run by ID."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM playbook_runs WHERE id = ?", (run_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["inputs"] = json.loads(result["inputs"] or "{}")
    result["compiled_steps"] = json.loads(result["compiled_steps"] or "[]")
    result["step_results"] = json.loads(result["step_results"] or "[]")
    return result


def update_playbook_run(run_id: int, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Update a playbook run (status, step_results, error, etc.)."""
    existing = get_playbook_run(run_id)
    if existing is None:
        return None

    fields = []
    params: List[Any] = []
    for key in ("status", "step_results", "result_markdown", "error"):
        if key in payload:
            if key == "step_results":
                fields.append("step_results = ?")
                params.append(json.dumps(payload[key]))
            else:
                fields.append(f"{key} = ?")
                params.append(payload[key])

    if "status" in payload and payload["status"] in ("completed", "failed", "cancelled"):
        fields.append("completed_at = ?")
        params.append(datetime.now(timezone.utc).isoformat())

    if not fields:
        return existing

    params.append(run_id)
    with transaction() as conn:
        conn.execute(f"UPDATE playbook_runs SET {', '.join(fields)} WHERE id = ?", params)

    return get_playbook_run(run_id)


def list_playbook_runs(
    playbook_id: Optional[int] = None,
    status: Optional[str] = None,
    trigger_type: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> Dict[str, Any]:
    """List playbook runs with filters."""
    conn = get_connection()
    where = []
    params: List[Any] = []
    if playbook_id is not None:
        where.append("playbook_id = ?")
        params.append(playbook_id)
    if status:
        where.append("status = ?")
        params.append(status)
    if trigger_type:
        where.append("trigger_type = ?")
        params.append(trigger_type)
    where_sql = f"WHERE {' AND '.join(where)}" if where else ""
    total = conn.execute(f"SELECT COUNT(*) FROM playbook_runs {where_sql}", params).fetchone()[0]
    params.extend([limit, offset])
    rows = conn.execute(
        f"SELECT * FROM playbook_runs {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?", params
    ).fetchall()
    runs = [dict(r) for r in rows]
    for r in runs:
        r["inputs"] = json.loads(r["inputs"] or "{}")
        r["compiled_steps"] = json.loads(r["compiled_steps"] or "[]")
        r["step_results"] = json.loads(r["step_results"] or "[]")
    return {"runs": runs, "total": total}


# ---------------------------------------------------------------------------
# Event Dispatcher (call from other services)
# ---------------------------------------------------------------------------

_trigger_lock = threading.Lock()
_trigger_listener: Optional[threading.Thread] = None
_trigger_stop = threading.Event()


def fire_automation_event(event_name: str, payload: Dict[str, Any]) -> List[int]:
    """Fire an automation event, triggering matching playbooks.

    Returns list of playbook_run IDs that were started.
    """
    if event_name not in VALID_EVENTS:
        return []

    triggers = list_triggers(event_name=event_name)
    runs = []
    for trigger in triggers:
        if not trigger["enabled"]:
            continue
        run = create_playbook_run(
            playbook_id=trigger["playbook_id"],
            trigger_type="event",
            inputs=payload,
        )
        runs.append(run["id"])
    return runs


def start_trigger_listener(poll_interval: float = 10.0) -> None:
    """Start background listener for schedule-based triggers.

    This is a simple polling implementation. For production, consider APScheduler.
    """
    global _trigger_listener, _trigger_stop
    if _trigger_listener and _trigger_listener.is_alive():
        return

    _trigger_stop.clear()

    def run():
        while not _trigger_stop.is_set():
            try:
                _process_schedules()
            except Exception:
                pass  # Log in production
            time.sleep(poll_interval)

    _trigger_listener = threading.Thread(target=run, daemon=True, name="automation-scheduler")
    _trigger_listener.start()


def stop_trigger_listener() -> None:
    """Stop the background trigger listener."""
    global _trigger_listener, _trigger_stop
    _trigger_stop.set()
    if _trigger_listener:
        _trigger_listener.join(timeout=5.0)
        _trigger_listener = None


def _process_schedules() -> None:
    """Check and execute due schedules."""
    now = datetime.now(timezone.utc).isoformat()
    schedules = list_schedules(enabled=True)
    for sched in schedules:
        next_run = sched.get("next_run_at")
        if next_run and next_run <= now:
            # Execute the schedule
            run = create_playbook_run(
                playbook_id=sched["playbook_id"],
                trigger_type="schedule",
            )
            # Update next run time
            from datetime import timedelta
            next_dt = datetime.fromisoformat(next_run.replace('Z', '+00:00')) if 'Z' in next_run else datetime.fromisoformat(next_run)
            new_next = next_dt + timedelta(minutes=sched["interval_minutes"])
            update_schedule(sched["id"], {"next_run_at": new_next.isoformat()})

            # Update last_run_at
            with transaction() as conn:
                conn.execute(
                    "UPDATE automation_schedules SET last_run_at = ? WHERE id = ?",
                    (now, sched["id"])
                )