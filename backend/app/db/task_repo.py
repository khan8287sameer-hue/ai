"""SQLite persistence for AI task plans and their decomposed subtasks.

Task plans are the durable record of a natural language request that the task
planner decomposed into ordered subtasks. Subtasks that carry a shell command
are tracked by their terminal approval id so every command must pass through
the human approval gateway before it can run.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.db.session import get_connection, transaction


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ensure_domain_column() -> None:
    """Add a ``domain`` column to ``task_plans`` if it does not exist yet.

    The ``task_plans`` table predates the domain field, so this guarded
    ``ALTER TABLE`` keeps existing databases compatible without a migration
    that rewrites the table.
    """
    conn = get_connection()
    columns = [row[1] for row in conn.execute("PRAGMA table_info(task_plans)").fetchall()]
    if "domain" not in columns:
        conn.execute("ALTER TABLE task_plans ADD COLUMN domain TEXT NOT NULL DEFAULT ''")


def _parse_json(raw: Any, fallback: Any) -> Any:
    if isinstance(raw, (dict, list)):
        return raw
    if not isinstance(raw, str) or not raw:
        return fallback
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return fallback


def _plan_from_row(row: Any) -> Optional[Dict[str, Any]]:
    if row is None:
        return None
    data = {key: row[key] for key in row.keys()}
    data["subtasks"] = _parse_json(data.get("subtasks"), [])
    return data


def create_task_plan(
    *,
    title: str,
    description: str,
    request: str,
    status: str,
    source: str,
    subtasks: List[Dict[str, Any]],
    summary: str,
    domain: str = "",
) -> Dict[str, Any]:
    """Insert a new task plan and return the persisted record."""
    _ensure_domain_column()
    now = utc_now_iso()
    payload = json.dumps(subtasks or [], ensure_ascii=True, default=str)
    with transaction() as conn:
        cursor = conn.execute(
            """
            INSERT INTO task_plans
                (title, description, request, status, source, domain, subtasks, summary,
                 created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                title,
                description,
                request,
                status,
                source,
                domain,
                payload,
                summary,
                now,
                now,
            ),
        )
        plan_id = cursor.lastrowid
        row = conn.execute(
            "SELECT * FROM task_plans WHERE id = ?", (plan_id,)
        ).fetchone()
        return _plan_from_row(row) or {}


def get_task_plan(plan_id: int) -> Optional[Dict[str, Any]]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM task_plans WHERE id = ?", (plan_id,)
    ).fetchone()
    return _plan_from_row(row)


def list_task_plans(
    status: Optional[str] = None,
    domain: Optional[str] = None,
    limit: int = 50,
) -> List[Dict[str, Any]]:
    conn = get_connection()
    params: List[Any] = []
    clauses: List[str] = []
    if status and status != "all":
        clauses.append("status = ?")
        params.append(status)
    if domain:
        clauses.append("domain = ?")
        params.append(domain)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(
        f"""
        SELECT * FROM task_plans {where}
        ORDER BY created_at DESC, id DESC LIMIT ?
        """,
        (*params, limit),
    ).fetchall()
    return [_plan_from_row(row) for row in rows if row is not None]


def update_task_plan(plan_id: int, **fields: Any) -> Optional[Dict[str, Any]]:
    allowed = {
        "status",
        "description",
        "source",
        "domain",
        "subtasks",
        "summary",
        "updated_at",
        "decided_at",
        "executed_at",
    }
    updates = {k: v for k, v in fields.items() if k in allowed}
    if "subtasks" in updates and not isinstance(updates["subtasks"], str):
        updates["subtasks"] = json.dumps(updates["subtasks"], ensure_ascii=True, default=str)
    updates["updated_at"] = utc_now_iso()
    if not updates:
        return get_task_plan(plan_id)
    assignments = ", ".join(f"{key} = ?" for key in updates)
    values = list(updates.values()) + [plan_id]
    with transaction() as conn:
        conn.execute(
            f"UPDATE task_plans SET {assignments} WHERE id = ?", values
        )
        row = conn.execute(
            "SELECT * FROM task_plans WHERE id = ?", (plan_id,)
        ).fetchone()
        return _plan_from_row(row)


# ---------------------------------------------------------------------------
# Subtasks (normalized, live execution status)
# ---------------------------------------------------------------------------

def _subtask_from_row(row: Any) -> Optional[Dict[str, Any]]:
    if row is None:
        return None
    data = {key: row[key] for key in row.keys()}
    data["dependencies"] = _parse_json(data.get("dependencies"), [])
    data["requires_approval"] = bool(data.get("requires_approval"))
    return data


def _event_from_row(row: Any) -> Optional[Dict[str, Any]]:
    if row is None:
        return None
    data = {key: row[key] for key in row.keys()}
    data["metadata"] = _parse_json(data.get("metadata"), {})
    return data


def create_task_subtask(
    *,
    plan_id: int,
    title: str,
    description: str = "",
    shell_command: Optional[str] = None,
    tool: str = "terminal",
    shell: str = "powershell",
    cwd: Optional[str] = None,
    workspace_root: Optional[str] = None,
    domain: str = "",
    risk_level: str = "medium",
    requires_approval: bool = True,
    dependencies: Optional[List[str]] = None,
    order_index: int = 0,
    approval_id: Optional[int] = None,
) -> Dict[str, Any]:
    """Insert a normalized subtask row and return it."""

    if dependencies is None:
        dependencies = []
    subtask_id = "sub-" + uuid.uuid4().hex[:12]
    now = utc_now_iso()
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO task_subtasks
                (id, plan_id, title, description, shell_command, tool, shell, cwd,
                 workspace_root, domain, risk_level, requires_approval, dependencies,
                 order_index, status, approval_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
            """,
            (
                subtask_id,
                plan_id,
                title,
                description,
                shell_command,
                tool,
                shell,
                cwd,
                workspace_root,
                domain,
                risk_level,
                1 if requires_approval else 0,
                json.dumps(dependencies),
                order_index,
                approval_id,
                now,
                now,
            ),
        )
        row = conn.execute(
            "SELECT * FROM task_subtasks WHERE id = ?", (subtask_id,)
        ).fetchone()
        return _subtask_from_row(row) or {}


def list_task_subtasks(plan_id: int) -> List[Dict[str, Any]]:
    """List subtasks for a plan in execution order."""
    conn = get_connection()
    rows = conn.execute(
        """
        SELECT * FROM task_subtasks
        WHERE plan_id = ?
        ORDER BY order_index ASC, id ASC
        """,
        (plan_id,),
    ).fetchall()
    return [_subtask_from_row(row) for row in rows if row is not None]


def get_task_subtask(subtask_id: str) -> Optional[Dict[str, Any]]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM task_subtasks WHERE id = ?", (subtask_id,)
    ).fetchone()
    return _subtask_from_row(row)


def update_task_subtask(subtask_id: str, **fields: Any) -> Optional[Dict[str, Any]]:
    allowed = {
        "status",
        "shell_command",
        "tool",
        "shell",
        "cwd",
        "workspace_root",
        "domain",
        "risk_level",
        "requires_approval",
        "dependencies",
        "order_index",
        "approval_id",
        "exit_code",
        "output",
        "error",
        "started_at",
        "completed_at",
        "description",
        "title",
    }
    updates = {k: v for k, v in fields.items() if k in allowed}
    if "dependencies" in updates and not isinstance(updates["dependencies"], str):
        updates["dependencies"] = json.dumps(updates["dependencies"])
    updates["updated_at"] = utc_now_iso()
    if not updates:
        return get_task_subtask(subtask_id)
    assignments = ", ".join(f"{key} = ?" for key in updates)
    values = list(updates.values()) + [subtask_id]
    with transaction() as conn:
        conn.execute(
            f"UPDATE task_subtasks SET {assignments} WHERE id = ?", values
        )
        row = conn.execute(
            "SELECT * FROM task_subtasks WHERE id = ?", (subtask_id,)
        ).fetchone()
        return _subtask_from_row(row)


def get_task_plan_with_subtasks(plan_id: int) -> Optional[Dict[str, Any]]:
    """Return a task plan header together with its live subtask rows."""
    record = get_task_plan(plan_id)
    if record is None:
        return None
    record["subtasks"] = list_task_subtasks(plan_id)
    return record


# ---------------------------------------------------------------------------
# Execution events (audit log)
# ---------------------------------------------------------------------------

def insert_task_execution_event(
    *,
    plan_id: int,
    event_type: str,
    subtask_id: Optional[str] = None,
    actor: str = "system",
    summary: str = "",
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Append an execution/audit event for a task plan."""
    now = utc_now_iso()
    payload = json.dumps(metadata or {}, ensure_ascii=True, default=str)
    with transaction() as conn:
        cursor = conn.execute(
            """
            INSERT INTO task_execution_events
                (plan_id, subtask_id, event_type, actor, summary, metadata, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (plan_id, subtask_id, event_type, actor, summary, payload, now),
        )
        event_id = cursor.lastrowid
        row = conn.execute(
            "SELECT * FROM task_execution_events WHERE id = ?", (event_id,)
        ).fetchone()
        return _event_from_row(row) or {}


def list_task_execution_events(
    plan_id: int,
    subtask_id: Optional[str] = None,
    limit: int = 100,
) -> List[Dict[str, Any]]:
    """List execution events for a plan, optionally filtered by subtask."""
    clauses: List[str] = ["plan_id = ?"]
    params: List[Any] = [plan_id]
    if subtask_id is not None:
        clauses.append("subtask_id = ?")
        params.append(subtask_id)
    where = " AND ".join(clauses)
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM task_execution_events
        WHERE {where}
        ORDER BY created_at DESC, id DESC
        LIMIT ?
        """,
        (*params, limit),
    ).fetchall()
    return [_event_from_row(row) for row in rows if row is not None]
