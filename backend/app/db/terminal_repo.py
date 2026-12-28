"""SQLite persistence for the Elevyn Integrated Terminal.

Stores terminal session metadata, approval requests, and redacted audit events.
Live PTY handles and raw output streams are never persisted here; only metadata
and explicitly redacted summaries are written to disk.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.db.session import get_connection, transaction


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_json(raw: Any, fallback: Any) -> Any:
    if isinstance(raw, (dict, list)):
        return raw
    if not isinstance(raw, str) or not raw:
        return fallback
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return fallback


def _approval_from_row(row: Any) -> Optional[Dict[str, Any]]:
    if row is None:
        return None
    data = {key: row[key] for key in row.keys()}
    data["risk_reasons"] = _parse_json(data.get("risk_reasons"), [])
    return data


def _session_from_row(row: Any) -> Optional[Dict[str, Any]]:
    if row is None:
        return None
    return {key: row[key] for key in row.keys()}


def _audit_from_row(row: Any) -> Optional[Dict[str, Any]]:
    if row is None:
        return None
    data = {key: row[key] for key in row.keys()}
    data["metadata"] = _parse_json(data.get("metadata"), {})
    return data


# ---------------------------------------------------------------------------
# Sessions
# ---------------------------------------------------------------------------

def create_session_record(
    session_id: str,
    shell: str,
    cwd: str,
    workspace_root: str,
    pid: Optional[int],
    cols: int,
    rows: int,
    created_at: Optional[str] = None,
) -> Dict[str, Any]:
    now = created_at or utc_now_iso()
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO terminal_sessions
                (id, shell, cwd, workspace_root, status, pid, cols, rows,
                 command_count, created_at, last_activity_at)
            VALUES (?, ?, ?, ?, 'running', ?, ?, ?, 0, ?, ?)
            """,
            (session_id, shell, cwd, workspace_root, pid, cols, rows, now, now),
        )
        row = conn.execute(
            "SELECT * FROM terminal_sessions WHERE id = ?", (session_id,)
        ).fetchone()
        return _session_from_row(row) or {}


def update_session_record(session_id: str, **fields: Any) -> Optional[Dict[str, Any]]:
    allowed = {
        "status",
        "pid",
        "exit_code",
        "ended_reason",
        "cols",
        "rows",
        "command_count",
        "last_activity_at",
        "closed_at",
        "cwd",
    }
    updates = {k: v for k, v in fields.items() if k in allowed}
    if not updates:
        return get_session_record(session_id)
    assignments = ", ".join(f"{key} = ?" for key in updates)
    values = list(updates.values()) + [session_id]
    with transaction() as conn:
        conn.execute(
            f"UPDATE terminal_sessions SET {assignments} WHERE id = ?", values
        )
        row = conn.execute(
            "SELECT * FROM terminal_sessions WHERE id = ?", (session_id,)
        ).fetchone()
        return _session_from_row(row)


def get_session_record(session_id: str) -> Optional[Dict[str, Any]]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM terminal_sessions WHERE id = ?", (session_id,)
    ).fetchone()
    return _session_from_row(row)


def list_session_records(
    limit: int = 50,
    active_only: bool = False,
    statuses: Optional[List[str]] = None,
) -> List[Dict[str, Any]]:
    conn = get_connection()
    clauses: List[str] = []
    params: List[Any] = []
    if active_only:
        clauses.append("status = 'running'")
    elif statuses:
        placeholders = ",".join("?" for _ in statuses)
        clauses.append(f"status IN ({placeholders})")
        params.extend(statuses)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(
        f"SELECT * FROM terminal_sessions {where} ORDER BY created_at DESC, id DESC LIMIT ?",
        (*params, limit),
    ).fetchall()
    return [_session_from_row(row) for row in rows if row is not None]


def mark_stale_sessions_closed(reason: str = "backend_restarted") -> int:
    """Close sessions left 'running' by a previous backend process.

    PTY processes cannot survive a backend restart under this manager, so any
    stale running rows are marked closed on startup instead of pretending to
    be live.
    """
    now = utc_now_iso()
    with transaction() as conn:
        cursor = conn.execute(
            """
            UPDATE terminal_sessions
            SET status = 'closed', ended_reason = ?, closed_at = ?
            WHERE status = 'running'
            """,
            (reason, now),
        )
        return cursor.rowcount or 0


# ---------------------------------------------------------------------------
# Audit events (always store redacted summaries only)
# ---------------------------------------------------------------------------

def insert_audit_event(
    event_type: str,
    *,
    session_id: Optional[str] = None,
    approval_id: Optional[int] = None,
    actor: str = "user",
    summary: str = "",
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    now = utc_now_iso()
    payload = json.dumps(metadata or {}, ensure_ascii=True, default=str)
    with transaction() as conn:
        cursor = conn.execute(
            """
            INSERT INTO terminal_audit_events
                (session_id, approval_id, event_type, actor, summary, metadata, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (session_id, approval_id, event_type, actor, summary, payload, now),
        )
        audit_id = cursor.lastrowid
        row = conn.execute(
            "SELECT * FROM terminal_audit_events WHERE id = ?", (audit_id,)
        ).fetchone()
        return _audit_from_row(row) or {}


def list_audit_events(
    limit: int = 100,
    session_id: Optional[str] = None,
    approval_id: Optional[int] = None,
) -> List[Dict[str, Any]]:
    conn = get_connection()
    clauses: List[str] = []
    params: List[Any] = []
    if session_id:
        clauses.append("session_id = ?")
        params.append(session_id)
    if approval_id is not None:
        clauses.append("approval_id = ?")
        params.append(approval_id)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(
        f"SELECT * FROM terminal_audit_events {where} ORDER BY id DESC LIMIT ?",
        (*params, limit),
    ).fetchall()
    return [_audit_from_row(row) for row in rows if row is not None]


# ---------------------------------------------------------------------------
# Approvals
# ---------------------------------------------------------------------------

def create_approval(
    *,
    session_id: Optional[str],
    workspace_root: str,
    shell: str,
    command: str,
    rationale: str,
    explanation: Optional[str],
    risk_level: str,
    risk_reasons: List[str],
    source: str,
) -> Dict[str, Any]:
    now = utc_now_iso()
    with transaction() as conn:
        cursor = conn.execute(
            """
            INSERT INTO terminal_approvals
                (session_id, workspace_root, shell, command, rationale, explanation,
                 risk_level, risk_reasons, status, source, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
            """,
            (
                session_id,
                workspace_root,
                shell,
                command,
                rationale,
                explanation,
                risk_level,
                json.dumps(risk_reasons),
                source,
                now,
            ),
        )
        approval_id = cursor.lastrowid
        row = conn.execute(
            "SELECT * FROM terminal_approvals WHERE id = ?", (approval_id,)
        ).fetchone()
        return _approval_from_row(row) or {}


def get_approval(approval_id: int) -> Optional[Dict[str, Any]]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM terminal_approvals WHERE id = ?", (approval_id,)
    ).fetchone()
    return _approval_from_row(row)


def list_approvals(status: Optional[str] = None, limit: int = 50) -> List[Dict[str, Any]]:
    conn = get_connection()
    if status and status != "all":
        rows = conn.execute(
            """
            SELECT * FROM terminal_approvals WHERE status = ?
            ORDER BY created_at DESC, id DESC LIMIT ?
            """,
            (status, limit),
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM terminal_approvals ORDER BY created_at DESC, id DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [_approval_from_row(row) for row in rows if row is not None]


def count_approvals(status: Optional[str] = None) -> int:
    conn = get_connection()
    if status:
        row = conn.execute(
            "SELECT COUNT(*) AS c FROM terminal_approvals WHERE status = ?",
            (status,),
        ).fetchone()
    else:
        row = conn.execute("SELECT COUNT(*) AS c FROM terminal_approvals").fetchone()
    return int(row["c"]) if row else 0


def update_approval(approval_id: int, **fields: Any) -> Optional[Dict[str, Any]]:
    allowed = {
        "status",
        "decided_at",
        "decided_by",
        "executed_at",
        "exit_code",
        "output",
        "error",
        "decision_note",
        "explanation",
        "rationale",
        "risk_level",
        "risk_reasons",
        "workspace_root",
    }
    updates = {k: v for k, v in fields.items() if k in allowed}
    if "risk_reasons" in updates and not isinstance(updates["risk_reasons"], str):
        updates["risk_reasons"] = json.dumps(updates["risk_reasons"])
    if not updates:
        return get_approval(approval_id)
    assignments = ", ".join(f"{key} = ?" for key in updates)
    values = list(updates.values()) + [approval_id]
    with transaction() as conn:
        conn.execute(
            f"UPDATE terminal_approvals SET {assignments} WHERE id = ?", values
        )
        row = conn.execute(
            "SELECT * FROM terminal_approvals WHERE id = ?", (approval_id,)
        ).fetchone()
        return _approval_from_row(row)
