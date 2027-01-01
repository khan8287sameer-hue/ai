"""Tamper-evident audit chain service for elevyn.log.

Implements a hash-linked audit log where each entry contains the hash of the
previous entry, creating an immutable chain. Modeled after the vault audit pattern.
"""

from __future__ import annotations

import hashlib
import json
import threading
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.db.session import get_connection, transaction


_AUDIT_LOCK = threading.Lock()


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _hash_entry(prev_hash: str, event_type: str, category: str, actor: str,
                entity_type: str, entity_id: str, summary: str, metadata: Dict[str, Any],
                created_at: str) -> str:
    """Compute the entry hash for an audit chain event."""
    payload = prev_hash + event_type + category + actor + entity_type + entity_id + summary + \
              json.dumps(metadata, sort_keys=True, separators=(",", ":")) + created_at
    return hashlib.sha256(payload.encode()).hexdigest()


# ---------------------------------------------------------------------------
# Append / Read
# ---------------------------------------------------------------------------

def append_audit_event(
    event_type: str,
    category: str = "platform",
    actor: str = "local_user",
    entity_type: str = "",
    entity_id: str = "",
    summary: str = "",
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Append an event to the audit chain. Thread-safe."""
    meta = metadata or {}
    created_at = _utc_now()

    with _AUDIT_LOCK:
        with transaction() as conn:
            # Get the last entry hash
            last = conn.execute(
                "SELECT entry_hash FROM audit_chain_events ORDER BY id DESC LIMIT 1"
            ).fetchone()
            prev_hash = last[0] if last else ""

            entry_hash = _hash_entry(
                prev_hash, event_type, category, actor,
                entity_type, entity_id, summary, meta, created_at
            )

            cur = conn.execute(
                """
                INSERT INTO audit_chain_events
                    (event_type, category, actor, entity_type, entity_id, summary, metadata, prev_hash, entry_hash, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (event_type, category, actor, entity_type, entity_id, summary,
                 json.dumps(meta), prev_hash, entry_hash, created_at),
            )
            event_id = cur.lastrowid

    return get_audit_event(event_id)  # type: ignore[return-value]


def get_audit_event(event_id: int) -> Optional[Dict[str, Any]]:
    """Get an audit chain event by ID."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM audit_chain_events WHERE id = ?", (event_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["metadata"] = json.loads(result["metadata"] or "{}")
    return result


def get_chain_events(
    event_type: Optional[str] = None,
    category: Optional[str] = None,
    actor: Optional[str] = None,
    entity_type: Optional[str] = None,
    entity_id: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
) -> List[Dict[str, Any]]:
    """Query audit chain events with filters."""
    conn = get_connection()
    where = []
    params: List[Any] = []
    if event_type:
        where.append("event_type = ?")
        params.append(event_type)
    if category:
        where.append("category = ?")
        params.append(category)
    if actor:
        where.append("actor = ?")
        params.append(actor)
    if entity_type:
        where.append("entity_type = ?")
        params.append(entity_type)
    if entity_id:
        where.append("entity_id = ?")
        params.append(entity_id)
    where_sql = f"WHERE {' AND '.join(where)}" if where else ""
    params.extend([limit, offset])
    rows = conn.execute(
        f"SELECT * FROM audit_chain_events {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?", params
    ).fetchall()
    result = [dict(r) for r in rows]
    for r in result:
        r["metadata"] = json.loads(r["metadata"] or "{}")
    return result


def list_chain_events(limit: int = 100, offset: int = 0) -> Dict[str, Any]:
    """List audit chain events with total count."""
    conn = get_connection()
    total = conn.execute("SELECT COUNT(*) FROM audit_chain_events").fetchone()[0]
    rows = conn.execute(
        "SELECT * FROM audit_chain_events ORDER BY created_at DESC LIMIT ? OFFSET ?",
        (limit, offset),
    ).fetchall()
    events = [dict(r) for r in rows]
    for e in events:
        e["metadata"] = json.loads(e["metadata"] or "{}")
    return {"events": events, "total": total}


# ---------------------------------------------------------------------------
# Verification
# ---------------------------------------------------------------------------

def verify_chain() -> bool:
    """Verify the integrity of the entire audit chain."""
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM audit_chain_events ORDER BY id ASC"
    ).fetchall()

    if not rows:
        return True  # Empty chain is valid

    prev_hash = ""
    for row in rows:
        r = dict(row)
        meta = json.loads(r["metadata"] or "{}")
        expected = _hash_entry(
            prev_hash, r["event_type"], r["category"], r["actor"],
            r["entity_type"], r["entity_id"], r["summary"], meta, r["created_at"]
        )
        if r["entry_hash"] != expected:
            return False
        if r["prev_hash"] != prev_hash:
            return False
        prev_hash = r["entry_hash"]

    return True


def get_chain_stats() -> Dict[str, Any]:
    """Get statistics about the audit chain."""
    conn = get_connection()
    total = conn.execute("SELECT COUNT(*) FROM audit_chain_events").fetchone()[0]
    categories = conn.execute(
        "SELECT category, COUNT(*) FROM audit_chain_events GROUP BY category"
    ).fetchall()
    event_types = conn.execute(
        "SELECT event_type, COUNT(*) FROM audit_chain_events GROUP BY event_type"
    ).fetchall()
    first = conn.execute(
        "SELECT created_at FROM audit_chain_events ORDER BY id ASC LIMIT 1"
    ).fetchone()
    last = conn.execute(
        "SELECT created_at, entry_hash FROM audit_chain_events ORDER BY id DESC LIMIT 1"
    ).fetchone()

    return {
        "total_events": total,
        "categories": {k: v for k, v in categories},
        "event_types": {k: v for k, v in event_types},
        "first_event": first[0] if first else None,
        "last_event": last[0] if last else None,
        "last_hash": last[1] if last else None,
        "chain_verified": verify_chain(),
    }