"""Activity feed aggregation.

The activity feed is built from real, persisted local records: tool
executions, agent activity logs, projects, conversations, knowledge
documents, skills, and memory entries. No synthetic or placeholder events
are produced — an empty database yields an empty feed.
"""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.db.session import get_connection

# Supported event types (also used by the API for ?type= filtering).
EVENT_TYPES: Tuple[str, ...] = (
    "tool",
    "agent",
    "conversation",
    "knowledge",
    "skill",
    "memory",
    "project",
)

_EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)

_STATUS_MAP = {
    "completed": "success",
    "error": "error",
    "timeout": "error",
    "pending": "warning",
    "stopped": "warning",
}


def _parse_ts(value: Any) -> datetime:
    """Parse a stored timestamp into an aware UTC datetime for sorting."""
    if isinstance(value, datetime):
        dt = value
    elif value:
        text = str(value).strip().replace(" ", "T").replace("Z", "+00:00")
        try:
            dt = datetime.fromisoformat(text)
        except ValueError:
            return _EPOCH
    else:
        return _EPOCH
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _shorten(text: str, length: int = 140) -> str:
    clean = " ".join((text or "").split())
    if len(clean) <= length:
        return clean
    return clean[: length - 1].rstrip() + "…"


def _count(conn, table: str) -> int:
    row = conn.execute(f"SELECT COUNT(*) AS c FROM {table}").fetchone()
    return int(row["c"]) if row else 0


def collect_activity(
    limit: int = 100,
    event_type: Optional[str] = None,
) -> Dict[str, Any]:
    """Collect a merged, newest-first activity feed from the local database."""
    conn = get_connection()
    events: List[Tuple[datetime, Dict[str, Any]]] = []

    def add(
        kind: str,
        entity_id: int,
        title: str,
        description: str,
        status: str,
        raw_ts: Any,
    ) -> None:
        dt = _parse_ts(raw_ts)
        events.append(
            (
                dt,
                {
                    "id": f"{kind}-{entity_id}",
                    "type": kind,
                    "title": title,
                    "description": description,
                    "status": status,
                    "timestamp": dt.isoformat(),
                    "entity_id": entity_id,
                },
            )
        )

    # Per-source cap: collect enough rows to fill the requested feed even when
    # one source dominates. Final ordering/limit is applied below.
    per_source = max(limit, 50)

    # Tool executions ------------------------------------------------------
    rows = conn.execute(
        """
        SELECT e.id, e.status, e.command_executed, e.started_at,
               e.execution_time_ms, t.name AS tool_name
        FROM tool_executions e
        LEFT JOIN tools t ON t.id = e.tool_id
        ORDER BY e.started_at DESC, e.id DESC
        LIMIT ?
        """,
        (per_source,),
    ).fetchall()
    for r in rows:
        duration = (
            f" · {r['execution_time_ms']} ms"
            if r["execution_time_ms"] is not None
            else ""
        )
        add(
            "tool",
            r["id"],
            f"Tool execution: {r['tool_name'] or 'unknown tool'}",
            f"Simulated run · {_shorten(r['command_executed'], 120)}{duration}",
            _STATUS_MAP.get(r["status"], "info"),
            r["started_at"],
        )

    # Agent activity -------------------------------------------------------
    rows = conn.execute(
        """
        SELECT a.id, a.action, a.status, a.created_at, ag.name AS agent_name
        FROM agent_activity a
        LEFT JOIN agents ag ON ag.id = a.agent_id
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT ?
        """,
        (per_source,),
    ).fetchall()
    for r in rows:
        add(
            "agent",
            r["id"],
            f"Agent: {r['agent_name'] or 'unknown agent'} — {r['action']}",
            "Agent activity log entry",
            _STATUS_MAP.get(r["status"], "info"),
            r["created_at"],
        )

    # Conversations --------------------------------------------------------
    rows = conn.execute(
        """
        SELECT id, title, message_count, model, updated_at
        FROM conversations
        ORDER BY updated_at DESC, id DESC
        LIMIT ?
        """,
        (per_source,),
    ).fetchall()
    for r in rows:
        add(
            "conversation",
            r["id"],
            f"Conversation: {r['title']}",
            f"{r['message_count']} messages · {r['model']}",
            "info",
            r["updated_at"],
        )

    # Knowledge documents --------------------------------------------------
    rows = conn.execute(
        """
        SELECT id, title, category, content, updated_at
        FROM knowledge_documents
        ORDER BY updated_at DESC, id DESC
        LIMIT ?
        """,
        (per_source,),
    ).fetchall()
    for r in rows:
        add(
            "knowledge",
            r["id"],
            f"Knowledge document: {r['title']}",
            f"{r['category']} · {len(r['content'] or '')} characters",
            "info",
            r["updated_at"],
        )

    # Skills ---------------------------------------------------------------
    rows = conn.execute(
        """
        SELECT id, name, description, is_enabled, updated_at
        FROM skills
        ORDER BY updated_at DESC, id DESC
        LIMIT ?
        """,
        (per_source,),
    ).fetchall()
    for r in rows:
        enabled = bool(r["is_enabled"])
        desc = "Enabled" if enabled else "Disabled"
        if r["description"]:
            desc += f" · {_shorten(r['description'], 100)}"
        add(
            "skill",
            r["id"],
            f"Skill: {r['name']}",
            desc,
            "success" if enabled else "info",
            r["updated_at"],
        )

    # Memory entries -------------------------------------------------------
    rows = conn.execute(
        """
        SELECT id, category, content, updated_at
        FROM memory_entries
        ORDER BY updated_at DESC, id DESC
        LIMIT ?
        """,
        (per_source,),
    ).fetchall()
    for r in rows:
        add(
            "memory",
            r["id"],
            f"Memory ({r['category']})",
            _shorten(r["content"], 140),
            "info",
            r["updated_at"],
        )

    # Projects -------------------------------------------------------------
    rows = conn.execute(
        """
        SELECT id, name, description, updated_at
        FROM projects
        ORDER BY updated_at DESC, id DESC
        LIMIT ?
        """,
        (per_source,),
    ).fetchall()
    for r in rows:
        add(
            "project",
            r["id"],
            f"Project: {r['name']}",
            _shorten(r["description"] or "Project workspace", 120),
            "info",
            r["updated_at"],
        )

    counts = {
        "tool": _count(conn, "tool_executions"),
        "agent": _count(conn, "agent_activity"),
        "conversation": _count(conn, "conversations"),
        "knowledge": _count(conn, "knowledge_documents"),
        "skill": _count(conn, "skills"),
        "memory": _count(conn, "memory_entries"),
        "project": _count(conn, "projects"),
    }

    if event_type and event_type != "all":
        events = [(dt, e) for dt, e in events if e["type"] == event_type]

    events.sort(key=lambda pair: (pair[0], pair[1]["entity_id"]), reverse=True)
    selected = [e for _, e in events[:limit]]

    return {
        "events": selected,
        "total": len(events),
        "counts": counts,
    }
