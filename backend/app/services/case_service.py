"""Case management service for elevyn.log.

Cases connect investigations, assets, findings, evidence, scans, jobs, and reports
into a unified workspace with timeline tracking and SHA-256 evidence chain.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.db.session import get_connection, transaction


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _hash_payload(payload: Dict[str, Any]) -> str:
    """Compute SHA-256 of canonical JSON payload."""
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


# ---------------------------------------------------------------------------
# Cases
# ---------------------------------------------------------------------------

def create_case(
    title: str,
    description: str = "",
    severity: str = "medium",
    owner: str = "local_user",
    tags: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Create a new case."""
    if severity not in ("low", "medium", "high", "critical"):
        raise ValueError("Invalid severity")
    tags_json = json.dumps(tags or [])
    now = _utc_now()
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO cases (title, description, severity, owner, tags, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (title, description, severity, owner, tags_json, now, now),
        )
        case_id = cur.lastrowid
    return get_case(case_id)  # type: ignore[return-value]


def get_case(case_id: int) -> Optional[Dict[str, Any]]:
    """Get a case by ID."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM cases WHERE id = ?", (case_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["tags"] = json.loads(result["tags"] or "[]")
    return result


def list_cases(
    status: Optional[str] = None,
    severity: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> Dict[str, Any]:
    """List cases with optional filters."""
    conn = get_connection()
    where = []
    params: List[Any] = []
    if status:
        where.append("status = ?")
        params.append(status)
    if severity:
        where.append("severity = ?")
        params.append(severity)
    where_sql = f"WHERE {' AND '.join(where)}" if where else ""
    total = conn.execute(f"SELECT COUNT(*) FROM cases {where_sql}", params).fetchone()[0]
    params.extend([limit, offset])
    rows = conn.execute(
        f"SELECT * FROM cases {where_sql} ORDER BY updated_at DESC LIMIT ? OFFSET ?", params
    ).fetchall()
    cases = [dict(r) for r in rows]
    for c in cases:
        c["tags"] = json.loads(c["tags"] or "[]")
    return {"cases": cases, "total": total}


def update_case(case_id: int, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Update a case."""
    existing = get_case(case_id)
    if existing is None:
        return None
    fields = []
    params: List[Any] = []
    for key in ("title", "description", "status", "severity", "owner", "tags"):
        if key in payload:
            if key == "tags":
                fields.append("tags = ?")
                params.append(json.dumps(payload[key]))
            else:
                fields.append(f"{key} = ?")
                params.append(payload[key])
    if not fields:
        return existing
    fields.append("updated_at = ?")
    params.append(_utc_now())
    params.append(case_id)
    with transaction() as conn:
        conn.execute(f"UPDATE cases SET {', '.join(fields)} WHERE id = ?", params)
    return get_case(case_id)


def close_case(case_id: int) -> Optional[Dict[str, Any]]:
    """Close a case."""
    return update_case(case_id, {"status": "closed", "closed_at": _utc_now()})


def delete_case(case_id: int) -> bool:
    """Delete a case (cascades to case_items and timeline)."""
    with transaction() as conn:
        cur = conn.execute("DELETE FROM cases WHERE id = ?", (case_id,))
    return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Case Items (evidence chain)
# ---------------------------------------------------------------------------

def add_case_item(
    case_id: int,
    item_type: str,
    item_id: str,
    title: str,
    summary: str = "",
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Add an item to a case with SHA-256 evidence hash."""
    valid_types = (
        "note", "investigation", "asset", "finding", "evidence",
        "scan", "job", "observation", "report", "link"
    )
    if item_type not in valid_types:
        raise ValueError(f"Invalid item_type: {item_type}")

    case = get_case(case_id)
    if case is None:
        raise ValueError("Case not found")

    meta = metadata or {}
    payload = {
        "case_id": case_id,
        "item_type": item_type,
        "item_id": item_id,
        "title": title,
        "summary": summary,
        "metadata": meta,
    }
    sha256 = _hash_payload(payload)
    now = _utc_now()

    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO case_items (case_id, item_type, item_id, title, summary, metadata, sha256, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (case_id, item_type, item_id, title, summary, json.dumps(meta), sha256, now),
        )
        item_id_db = cur.lastrowid

        # Add timeline event
        conn.execute(
            """
            INSERT INTO case_timeline_events (case_id, event_type, actor, summary, metadata, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (case_id, "item_added", "local_user", f"Added {item_type}: {title}", json.dumps({"item_id": item_id_db, "sha256": sha256}), now),
        )

    return get_case_item(item_id_db)  # type: ignore[return-value]


def get_case_item(item_id: int) -> Optional[Dict[str, Any]]:
    """Get a case item by ID."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM case_items WHERE id = ?", (item_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["metadata"] = json.loads(result["metadata"] or "{}")
    return result


def list_case_items(case_id: int, item_type: Optional[str] = None) -> List[Dict[str, Any]]:
    """List items for a case."""
    conn = get_connection()
    if item_type:
        rows = conn.execute(
            "SELECT * FROM case_items WHERE case_id = ? AND item_type = ? ORDER BY created_at DESC",
            (case_id, item_type),
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM case_items WHERE case_id = ? ORDER BY created_at DESC",
            (case_id,),
        ).fetchall()
    result = [dict(r) for r in rows]
    for r in result:
        r["metadata"] = json.loads(r["metadata"] or "{}")
    return result


def remove_case_item(item_id: int) -> bool:
    """Remove an item from a case."""
    with transaction() as conn:
        cur = conn.execute("DELETE FROM case_items WHERE id = ?", (item_id,))
    return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Case Timeline
# ---------------------------------------------------------------------------

def add_timeline_event(
    case_id: int,
    event_type: str,
    actor: str = "local_user",
    summary: str = "",
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Add a timeline event to a case."""
    case = get_case(case_id)
    if case is None:
        raise ValueError("Case not found")

    now = _utc_now()
    meta = metadata or {}

    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO case_timeline_events (case_id, event_type, actor, summary, metadata, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (case_id, event_type, actor, summary, json.dumps(meta), now),
        )
        event_id = cur.lastrowid

    return get_timeline_event(event_id)  # type: ignore[return-value]


def get_timeline_event(event_id: int) -> Optional[Dict[str, Any]]:
    """Get a timeline event by ID."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM case_timeline_events WHERE id = ?", (event_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["metadata"] = json.loads(result["metadata"] or "{}")
    return result


def list_timeline_events(case_id: int, limit: int = 100) -> List[Dict[str, Any]]:
    """List timeline events for a case."""
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM case_timeline_events WHERE case_id = ? ORDER BY created_at DESC LIMIT ?",
        (case_id, limit),
    ).fetchall()
    result = [dict(r) for r in rows]
    for r in result:
        r["metadata"] = json.loads(r["metadata"] or "{}")
    return result