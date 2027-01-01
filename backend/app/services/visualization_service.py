"""Read-only aggregation for the elevyn.log Intelligence Center.

Every value returned by this module is derived from real local state:

- persisted SQLite records (projects, conversations, messages, memory,
  knowledge, skills, agents, tools, tool executions, agent activity, Git
  repositories),
- the aggregated activity feed (``services.activity.collect_activity``),
- registered Git working trees (safe, read-only ``git status`` summaries),
- the local Ollama runtime (``/api/tags`` and ``/api/ps``), and
- the FastAPI route table (API attack surface counts, supplied by the API
  layer).

Nothing here fabricates network hosts, threats, vulnerabilities, agent
delegation or live attacks. When a telemetry source does not exist, the
endpoint returns empty collections plus an explicit availability flag so the
frontend can show an honest empty state.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

import httpx

from app.core.config import settings
from app.db import git_repositories as git_db
from app.db.repositories import get_all_settings
from app.db.session import get_connection
from app.services import git_service as git
from app.services.activity import collect_activity

WINDOWS: Tuple[str, ...] = ("24h", "7d", "30d", "all")
ACTIVITY_TYPES: Tuple[str, ...] = (
    "tool",
    "agent",
    "conversation",
    "knowledge",
    "skill",
    "memory",
    "project",
)
ACTIVITY_STATUSES: Tuple[str, ...] = ("success", "info", "warning", "error")
AI_EVENT_TYPES: Tuple[str, ...] = (
    "tool",
    "agent",
    "conversation",
    "knowledge",
    "memory",
    "skill",
)

# Caps keep payloads and graph layouts bounded on low-power machines.
MAX_TOPOLOGY_EVENTS = 150
MAX_OVERVIEW_EVENTS = 200
MAX_AI_EVENTS = 120
TOPOLOGY_NODE_CAPS = {
    "projects": 40,
    "conversations": 60,
    "messages": 120,
    "knowledge": 60,
    "memory": 80,
    "skills": 40,
    "agents": 40,
    "tools": 60,
    "git": 40,
    "files": 60,
}
AI_LIMITS = {"conversations": 10, "agents": 24, "tools": 30, "models": 16}

NOT_AVAILABLE: List[Dict[str, str]] = [
    {
        "id": "network_inventory",
        "label": "Network inventory & authorized scan data",
        "reason": "No authorized network scan or inventory source is connected.",
    },
    {
        "id": "vulnerability_scan",
        "label": "Vulnerability & dependency risk scanner",
        "reason": "No vulnerability scanner or advisory database is integrated.",
    },
    {
        "id": "security_events",
        "label": "Security event correlation feed",
        "reason": "No SIEM, IDS or host security event source is connected.",
    },
    {
        "id": "network_traffic",
        "label": "Network flow / packet telemetry",
        "reason": "No packet capture or flow telemetry source is connected.",
    },
    {
        "id": "geo_threat_feed",
        "label": "Verified geographic threat intelligence",
        "reason": "No verified geolocation threat feed is connected; the live map is intentionally empty.",
    },
    {
        "id": "code_dependency_graph",
        "label": "Code dependency graph",
        "reason": "No static code/dependency analyzer is integrated.",
    },
]


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.astimezone(timezone.utc).isoformat() if dt else None


def _parse_ts(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        dt = value
    elif value:
        text = str(value).strip().replace(" ", "T").replace("Z", "+00:00")
        try:
            dt = datetime.fromisoformat(text)
        except ValueError:
            return None
    else:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _floor_hour(dt: datetime) -> datetime:
    return dt.replace(minute=0, second=0, microsecond=0)


def _floor_day(dt: datetime) -> datetime:
    return dt.replace(hour=0, minute=0, second=0, microsecond=0)


def _month_start(dt: datetime) -> datetime:
    return dt.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def _add_months(dt: datetime, months: int) -> datetime:
    total = dt.year * 12 + (dt.month - 1) + months
    return dt.replace(year=total // 12, month=(total % 12) + 1, day=1)


def _shorten(text: Any, length: int = 120) -> str:
    clean = " ".join(str(text or "").split())
    if len(clean) <= length:
        return clean
    return clean[: length - 1].rstrip() + "…"


def _safe_json_list(raw: Any) -> List[Any]:
    if isinstance(raw, list):
        return raw
    try:
        value = json.loads(raw or "[]")
        return value if isinstance(value, list) else []
    except (TypeError, ValueError):
        return []


def _window_cutoff(window: str, now: datetime) -> Optional[datetime]:
    """Aligned cutoff so timeline bucket sums equal window event counts."""
    if window == "24h":
        return _floor_hour(now) - timedelta(hours=23)
    if window == "7d":
        return _floor_day(now) - timedelta(days=6)
    if window == "30d":
        return _floor_day(now) - timedelta(days=29)
    return None


def _filter_events(events: Iterable[dict], cutoff: Optional[datetime]) -> List[dict]:
    if cutoff is None:
        return list(events)
    selected: List[dict] = []
    for event in events:
        ts = _parse_ts(event.get("timestamp"))
        if ts is not None and ts >= cutoff:
            selected.append(event)
    return selected


def _table_count(conn, table: str) -> int:
    row = conn.execute(f"SELECT COUNT(*) AS c FROM {table}").fetchone()
    return int(row["c"]) if row else 0


def _rows(conn, sql: str, params: Tuple[Any, ...] = ()) -> List[dict]:
    return [dict(row) for row in conn.execute(sql, params).fetchall()]


# ---------------------------------------------------------------------------
# Live collectors (runtime, Git, activity, timeline, heatmap)
# ---------------------------------------------------------------------------

def _active_model() -> str:
    """Persisted active model preference (DB setting, env fallback)."""
    try:
        stored = repositories.get_setting("default_model")
        if stored and str(stored).strip():
            return str(stored).strip()
    except Exception:
        pass
    return settings.DEFAULT_MODEL


def _collect_runtime() -> Dict[str, Any]:
    """Read-only probe of the fixed local Ollama runtime."""
    base = settings.OLLAMA_BASE_URL.rstrip("/")
    active_model = _active_model()
    result: Dict[str, Any] = {
        "ollama_connected": False,
        "ollama_url": base,
        "current_model": active_model,
        "active_models": [],
        "models": [],
    }
    try:
        with httpx.Client(timeout=1.5) as client:
            tags_res = client.get(f"{base}/api/tags")
            tags_res.raise_for_status()
            tags = tags_res.json()
            running_res = client.get(f"{base}/api/ps")
            running_res.raise_for_status()
            ps = running_res.json()
    except Exception:
        return result

    running_names = {
        str(item.get("name", ""))
        for item in (ps.get("models") or [])
        if item.get("name")
    }
    models: List[Dict[str, Any]] = []
    for item in tags.get("models") or []:
        details = item.get("details") or {}
        name = str(item.get("name", "unknown"))
        models.append(
            {
                "name": name,
                "size": item.get("size"),
                "family": details.get("family"),
                "parameter_size": details.get("parameter_size"),
                "quantization": details.get("quantization_level"),
                "context_length": details.get("context_length"),
                "capabilities": list(item.get("capabilities") or []),
                "installed": True,
                "running": name in running_names,
            }
        )
    models.sort(key=lambda m: (m["name"] != active_model, m["name"]))
    result.update(
        {
            "ollama_connected": True,
            "active_models": sorted(running_names),
            "models": models,
        }
    )
    return result


def _collect_git() -> Dict[str, Any]:
    """Read-only summary of registered repositories using safe Git calls."""
    repositories: List[Dict[str, Any]] = []
    clean = dirty = unavailable = 0
    for record in git_db.list_git_repositories():
        entry: Dict[str, Any] = {
            "id": record["id"],
            "name": record["name"],
            "provider": record.get("provider") or "unknown",
            "managed": False,
            "remote_url": record.get("remote_url") or "",
            "available": False,
            "branch": "",
            "clean": None,
            "changed": 0,
            "staged": 0,
            "unstaged": 0,
            "untracked": 0,
            "conflicted": 0,
            "ahead": 0,
            "behind": 0,
            "operation_state": {},
            "last_synced_at": record.get("last_synced_at"),
            "error": None,
        }
        try:
            entry["managed"] = git.is_managed_path(record["path"])
            summary = git.get_summary(record["path"])
            entry["available"] = bool(summary.get("available"))
            entry["branch"] = summary.get("branch") or ""
            entry["clean"] = bool(summary.get("clean")) if entry["available"] else None
            counts = summary.get("counts") or {}
            entry["changed"] = int(counts.get("changed", 0))
            entry["staged"] = int(counts.get("staged", 0))
            entry["unstaged"] = int(counts.get("unstaged", 0))
            entry["untracked"] = int(counts.get("untracked", 0))
            entry["conflicted"] = int(counts.get("conflicted", 0))
            entry["ahead"] = int(summary.get("ahead", 0))
            entry["behind"] = int(summary.get("behind", 0))
            entry["operation_state"] = summary.get("state") or {}
            try:
                remote = git.remote_url(record["path"])
                if remote:
                    entry["remote_url"] = remote
            except Exception:
                pass
        except Exception as exc:  # pragma: no cover - defensive
            entry["available"] = False
            entry["error"] = _shorten(str(exc), 160)
        if not entry["available"]:
            unavailable += 1
        elif entry["clean"]:
            clean += 1
        else:
            dirty += 1
        repositories.append(entry)
    return {
        "repositories": repositories,
        "total": len(repositories),
        "clean": clean,
        "dirty": dirty,
        "unavailable": unavailable,
    }


def _load_activity(window: str, now: datetime) -> Tuple[List[dict], Dict[str, Any]]:
    feed = collect_activity(limit=500)
    all_events = feed.get("events") or []
    cutoff = _window_cutoff(window, now)
    events = _filter_events(all_events, cutoff)
    events.sort(key=lambda e: _parse_ts(e.get("timestamp")) or now, reverse=True)
    meta = {
        "feed_total": int(feed.get("total", len(all_events))),
        "fetched": len(all_events),
        "window_total": len(events),
        "truncated": bool(feed.get("total", 0) > len(all_events)),
    }
    return events, meta


def _build_timeline(events: List[dict], window: str, now: datetime) -> Dict[str, Any]:
    buckets: List[Dict[str, Any]] = []
    bucket_unit: str
    first_start: datetime

    if window == "24h":
        bucket_unit = "hour"
        first_start = _floor_hour(now) - timedelta(hours=23)
        for i in range(24):
            start = first_start + timedelta(hours=i)
            buckets.append(
                {"key": start.isoformat(), "label": start.strftime("%H:00"), "start": _iso(start)}
            )
    elif window in ("7d", "30d"):
        bucket_unit = "day"
        days = 7 if window == "7d" else 30
        first_start = _floor_day(now) - timedelta(days=days - 1)
        for i in range(days):
            start = first_start + timedelta(days=i)
            buckets.append(
                {"key": start.isoformat(), "label": start.strftime("%m-%d"), "start": _iso(start)}
            )
    else:
        parsed = [ts for ts in (_parse_ts(e.get("timestamp")) for e in events) if ts]
        if not parsed:
            bucket_unit = "day"
            first_start = _floor_day(now)
            buckets.append(
                {
                    "key": first_start.isoformat(),
                    "label": first_start.strftime("%m-%d"),
                    "start": _iso(first_start),
                }
            )
        else:
            earliest = min(parsed)
            span_days = (_floor_day(now) - _floor_day(earliest)).days
            if span_days < 31:
                bucket_unit = "day"
                first_start = _floor_day(earliest)
                count = span_days + 1
                for i in range(count):
                    start = first_start + timedelta(days=i)
                    buckets.append(
                        {
                            "key": start.isoformat(),
                            "label": start.strftime("%m-%d"),
                            "start": _iso(start),
                        }
                    )
            else:
                bucket_unit = "month"
                first_start = _month_start(earliest)
                current_month = _month_start(now)
                count = (current_month.year - first_start.year) * 12 + (
                    current_month.month - first_start.month
                ) + 1
                for i in range(count):
                    start = _add_months(first_start, i)
                    buckets.append(
                        {
                            "key": start.isoformat(),
                            "label": start.strftime("%Y-%m"),
                            "start": _iso(start),
                        }
                    )

    for bucket in buckets:
        bucket["counts"] = {t: 0 for t in ACTIVITY_TYPES}
        bucket["total"] = 0

    n = len(buckets)
    for event in events:
        ts = _parse_ts(event.get("timestamp"))
        if ts is None:
            continue
        if bucket_unit == "hour":
            index = int((ts - first_start).total_seconds() // 3600)
        elif bucket_unit == "day":
            index = int((ts - first_start).total_seconds() // 86400)
        else:
            index = (ts.year - first_start.year) * 12 + (ts.month - first_start.month)
        index = max(0, min(n - 1, index))
        kind = event.get("type")
        if kind in ACTIVITY_TYPES:
            buckets[index]["counts"][kind] += 1
            buckets[index]["total"] += 1

    return {"bucket": bucket_unit, "buckets": buckets}


def _build_heatmap(events: List[dict]) -> List[Dict[str, int]]:
    """Aggregate events by UTC weekday (0=Mon) and hour (0-23)."""
    cells: Dict[Tuple[int, int], int] = {}
    for event in events:
        ts = _parse_ts(event.get("timestamp"))
        if ts is None:
            continue
        key = (ts.weekday(), ts.hour)
        cells[key] = cells.get(key, 0) + 1
    return [
        {"day": day, "hour": hour, "count": count}
        for (day, hour), count in sorted(cells.items())
    ]


def _activity_summary(events: List[dict]) -> Dict[str, Any]:
    by_type = {t: 0 for t in ACTIVITY_TYPES}
    by_status = {s: 0 for s in ACTIVITY_STATUSES}
    for event in events:
        kind = event.get("type")
        status = event.get("status")
        if kind in by_type:
            by_type[kind] += 1
        if status in by_status:
            by_status[status] += 1
    return {
        "total": len(events),
        "by_type": by_type,
        "by_status": by_status,
    }


# ---------------------------------------------------------------------------
# Overview (analytics + security posture + data integrity)
# ---------------------------------------------------------------------------

def get_overview(window: str = "7d", surface: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    now = _utc_now()
    conn = get_connection()

    counts = {
        "projects": _table_count(conn, "projects"),
        "conversations": _table_count(conn, "conversations"),
        "messages": _table_count(conn, "messages"),
        "memory_entries": _table_count(conn, "memory_entries"),
        "knowledge_documents": _table_count(conn, "knowledge_documents"),
        "skills": _table_count(conn, "skills"),
        "agents": _table_count(conn, "agents"),
        "agent_activity": _table_count(conn, "agent_activity"),
        "tools": _table_count(conn, "tools"),
        "tool_executions": _table_count(conn, "tool_executions"),
        "git_repositories": _table_count(conn, "git_repositories"),
    }

    knowledge_groups = _rows(
        conn,
        """
        SELECT category AS name, COUNT(*) AS documents,
               COALESCE(SUM(LENGTH(content)), 0) AS characters
        FROM knowledge_documents
        GROUP BY category
        ORDER BY documents DESC, category ASC
        """,
    )
    knowledge_docs = _rows(
        conn,
        """
        SELECT id, title, category, LENGTH(content) AS characters, updated_at
        FROM knowledge_documents
        ORDER BY LENGTH(content) DESC, id DESC
        LIMIT 200
        """,
    )

    memory_groups = _rows(
        conn,
        """
        SELECT category AS name, COUNT(*) AS count,
               ROUND(AVG(importance), 2) AS avg_importance
        FROM memory_entries
        GROUP BY category
        ORDER BY count DESC, category ASC
        """,
    )
    memory_row = conn.execute(
        """
        SELECT COUNT(*) AS total,
               COALESCE(SUM(CASE WHEN project_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS project_scoped,
               ROUND(AVG(importance), 2) AS avg_importance
        FROM memory_entries
        """
    ).fetchone()

    agent_row = conn.execute(
        """
        SELECT COUNT(*) AS total,
               COALESCE(SUM(CASE WHEN is_enabled = 1 THEN 1 ELSE 0 END), 0) AS enabled,
               COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END), 0) AS active
        FROM agents
        """
    ).fetchone()
    tool_row = conn.execute(
        """
        SELECT COUNT(*) AS total,
               COALESCE(SUM(CASE WHEN is_enabled = 1 THEN 1 ELSE 0 END), 0) AS enabled
        FROM tools
        """
    ).fetchone()
    tool_exec_row = conn.execute(
        """
        SELECT
            COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed,
            COALESCE(SUM(CASE WHEN status IN ('error', 'timeout') THEN 1 ELSE 0 END), 0) AS failed,
            COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
            COALESCE(SUM(execution_time_ms), 0) AS total_time_ms,
            COUNT(execution_time_ms) AS timed_runs
        FROM tool_executions
        """
    ).fetchone()
    skill_row = conn.execute(
        """
        SELECT COUNT(*) AS total,
               COALESCE(SUM(CASE WHEN is_enabled = 1 THEN 1 ELSE 0 END), 0) AS enabled
        FROM skills
        """
    ).fetchone()
    model_usage_rows = _rows(
        conn,
        """
        SELECT COALESCE(NULLIF(model, ''), 'unknown') AS model,
               COUNT(*) AS messages,
               COALESCE(SUM(CASE WHEN role = 'assistant' THEN 1 ELSE 0 END), 0) AS assistant_messages,
               COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS errors
        FROM messages
        GROUP BY COALESCE(NULLIF(model, ''), 'unknown')
        ORDER BY messages DESC, model ASC
        """,
    )
    streaming_row = conn.execute(
        "SELECT COUNT(*) AS c FROM messages WHERE status = 'streaming'"
    ).fetchone()

    events, activity_meta = _load_activity(window, now)
    activity = _activity_summary(events)
    activity["timeline"] = _build_timeline(events, window, now)
    activity["heatmap"] = _build_heatmap(events)
    activity["meta"] = activity_meta
    activity["events"] = events[:MAX_OVERVIEW_EVENTS]

    app_settings = get_all_settings()
    runtime = _collect_runtime()
    git_summary = _collect_git()

    memory_total = int(memory_row["total"]) if memory_row else 0
    memory_scoped = int(memory_row["project_scoped"]) if memory_row else 0
    avg_importance = float(memory_row["avg_importance"]) if memory_row and memory_row["avg_importance"] is not None else None
    timed_runs = int(tool_exec_row["timed_runs"]) if tool_exec_row else 0
    avg_exec_ms = (
        round(float(tool_exec_row["total_time_ms"]) / timed_runs, 1)
        if tool_exec_row and timed_runs > 0
        else None
    )
    try:
        git_auth_configured = bool(git.get_auth_status().get("configured"))
    except Exception:
        git_auth_configured = False

    frontend_origin = settings.FRONTEND_ORIGIN
    cors_origins = list(
        dict.fromkeys(
            [
                frontend_origin,
                frontend_origin.replace("localhost", "127.0.0.1"),
                frontend_origin.replace("127.0.0.1", "localhost"),
            ]
        )
    )

    security = {
        "backend_bind": settings.BACKEND_HOST,
        "loopback_only": settings.BACKEND_HOST in ("127.0.0.1", "localhost", "::1"),
        "cors_origins": cors_origins,
        "tools_simulated": True,
        "agent_orchestration": True,
        "knowledge_rag": True,
        "memory_retrieval_enabled": app_settings.get("memory_retrieval_enabled", "true") == "true",
        "memory_retrieval_mode": "static_top_5_context_injection",
        "git_remote_policy": "GitHub HTTPS only (clone / remote update)",
        "git_hooks_disabled": True,
        "git_token_configured": git_auth_configured,
        "uploaded_files_executed": False,
        "surface": surface or {
            "total_routes": 0,
            "mutating_routes": 0,
            "read_only_routes": 0,
            "areas": [],
        },
    }

    return {
        "generated_at": _iso(now),
        "window": window,
        "window_cutoff": _iso(_window_cutoff(window, now)),
        "data_source": "live_local_database",
        "db_path": settings.DATABASE_PATH,
        "counts": counts,
        "activity": activity,
        "knowledge": {
            "total_documents": counts["knowledge_documents"],
            "total_characters": sum(int(g["characters"]) for g in knowledge_groups),
            "by_category": knowledge_groups,
            "documents": knowledge_docs,
        },
        "memory": {
            "total": memory_total,
            "project_scoped": memory_scoped,
            "global": memory_total - memory_scoped,
            "avg_importance": avg_importance,
            "by_category": memory_groups,
            "retrieval_enabled": security["memory_retrieval_enabled"],
            "retrieval_mode": security["memory_retrieval_mode"],
        },
        "agents": {
            "total": int(agent_row["total"]) if agent_row else 0,
            "enabled": int(agent_row["enabled"]) if agent_row else 0,
            "active_flag": int(agent_row["active"]) if agent_row else 0,
            "activity_logs": counts["agent_activity"],
            "orchestration_engine": True,
        },
        "tools": {
            "total": int(tool_row["total"]) if tool_row else 0,
            "enabled": int(tool_row["enabled"]) if tool_row else 0,
            "executions": counts["tool_executions"],
            "completed": int(tool_exec_row["completed"]) if tool_exec_row else 0,
            "failed": int(tool_exec_row["failed"]) if tool_exec_row else 0,
            "pending": int(tool_exec_row["pending"]) if tool_exec_row else 0,
            "avg_execution_ms": avg_exec_ms,
            "simulated": True,
        },
        "skills": {
            "total": int(skill_row["total"]) if skill_row else 0,
            "enabled": int(skill_row["enabled"]) if skill_row else 0,
            "execution_engine": False,
        },
        "streaming_messages": int(streaming_row["c"]) if streaming_row else 0,
        "model_usage": {
            "models": model_usage_rows,
            "tokens_recorded": False,
            "token_note": "Prompt and completion token counts are not stored in message metadata.",
        },
        "runtime": runtime,
        "git": git_summary,
        "settings": {
            "thinking_enabled": app_settings.get("thinking_enabled", "false") == "true",
            "streaming_enabled": app_settings.get("streaming_enabled", "true") == "true",
            "memory_retrieval_enabled": security["memory_retrieval_enabled"],
            "default_model": app_settings.get("default_model", settings.DEFAULT_MODEL),
        },
        "security": security,
        "not_available": NOT_AVAILABLE,
    }


# ---------------------------------------------------------------------------
# Workspace network topology (real records + real relationships)
# ---------------------------------------------------------------------------

def _event_node_map(event: dict) -> Optional[str]:
    kind = event.get("type")
    entity_id = event.get("entity_id")
    if entity_id is None:
        return None
    if kind == "tool":
        return f"tool:{entity_id}"
    if kind == "agent":
        return f"agent:{entity_id}"
    if kind == "conversation":
        return f"conv:{entity_id}"
    if kind == "knowledge":
        return f"knowledge:{entity_id}"
    if kind == "skill":
        return f"skill:{entity_id}"
    if kind == "memory":
        return f"memory:{entity_id}"
    if kind == "project":
        return f"project:{entity_id}"
    return None


def get_topology(window: str = "7d") -> Dict[str, Any]:
    now = _utc_now()
    events, _ = _load_activity(window, now)
    events = events[:MAX_TOPOLOGY_EVENTS]
    runtime = _collect_runtime()
    conn = get_connection()

    # Totals for honest truncation flags.
    totals = {
        "projects": _table_count(conn, "projects"),
        "conversations": _table_count(conn, "conversations"),
        "messages": _table_count(conn, "messages"),
        "knowledge": _table_count(conn, "knowledge_documents"),
        "memory": _table_count(conn, "memory_entries"),
        "skills": _table_count(conn, "skills"),
        "agents": _table_count(conn, "agents"),
        "tools": _table_count(conn, "tools"),
        "git": _table_count(conn, "git_repositories"),
        "files": _table_count(conn, "project_files"),
    }

    projects = _rows(
        conn,
        "SELECT id, name, description, default_model, updated_at FROM projects ORDER BY updated_at DESC, id DESC LIMIT ?",
        (TOPOLOGY_NODE_CAPS["projects"],),
    )
    conversations = _rows(
        conn,
        "SELECT id, title, project_id, model, message_count, updated_at, archived_at FROM conversations ORDER BY updated_at DESC, id DESC LIMIT ?",
        (TOPOLOGY_NODE_CAPS["conversations"],),
    )
    knowledge_docs = _rows(
        conn,
        "SELECT id, title, category, LENGTH(content) AS characters, updated_at FROM knowledge_documents ORDER BY updated_at DESC, id DESC LIMIT ?",
        (TOPOLOGY_NODE_CAPS["knowledge"],),
    )
    memory_entries = _rows(
        conn,
        "SELECT id, project_id, category, content, importance, updated_at FROM memory_entries ORDER BY updated_at DESC, id DESC LIMIT ?",
        (TOPOLOGY_NODE_CAPS["memory"],),
    )
    skills = _rows(
        conn,
        "SELECT id, name, description, is_enabled, updated_at FROM skills ORDER BY updated_at DESC, id DESC LIMIT ?",
        (TOPOLOGY_NODE_CAPS["skills"],),
    )
    agents = _rows(
        conn,
        "SELECT id, name, description, model, allowed_tools, is_enabled, is_active, permission_profile, updated_at FROM agents ORDER BY updated_at DESC, id DESC LIMIT ?",
        (TOPOLOGY_NODE_CAPS["agents"],),
    )
    tools = _rows(
        conn,
        "SELECT id, name, description, tool_type, is_enabled, requires_approval FROM tools ORDER BY name ASC LIMIT ?",
        (TOPOLOGY_NODE_CAPS["tools"],),
    )
    project_files = _rows(
        conn,
        "SELECT id, project_id, original_filename, mime_type, file_size FROM project_files ORDER BY id DESC LIMIT ?",
        (TOPOLOGY_NODE_CAPS["files"],),
    )
    git_records = git_db.list_git_repositories()
    truncated_git = len(git_records) > TOPOLOGY_NODE_CAPS["git"]
    git_records = git_records[: TOPOLOGY_NODE_CAPS["git"]]

    project_ids = {int(p["id"]) for p in projects}
    conv_ids = {int(c["id"]) for c in conversations}
    agent_ids = {int(a["id"]) for a in agents}
    tool_ids = {int(t["id"]) for t in tools}
    tool_names = {str(t["name"]): int(t["id"]) for t in tools}

    # Agent activity + tool execution aggregates (real records).
    agent_activity_stats: Dict[int, dict] = {
        int(r["agent_id"]): r
        for r in _rows(
            conn,
            """
            SELECT agent_id, COUNT(*) AS total,
                   COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed,
                   COALESCE(SUM(CASE WHEN status IN ('error', 'timeout') THEN 1 ELSE 0 END), 0) AS failed,
                   MAX(created_at) AS last_at
            FROM agent_activity GROUP BY agent_id
            """,
        )
    }
    tool_exec_stats: Dict[int, dict] = {
        int(r["tool_id"]): r
        for r in _rows(
            conn,
            """
            SELECT tool_id, COUNT(*) AS total,
                   COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed,
                   COALESCE(SUM(CASE WHEN status IN ('error', 'timeout') THEN 1 ELSE 0 END), 0) AS failed,
                   MAX(started_at) AS last_at
            FROM tool_executions GROUP BY tool_id
            """,
        )
    }
    agent_tool_execs = _rows(
        conn,
        """
        SELECT agent_id, tool_id, COUNT(*) AS executions, MAX(started_at) AS last_at
        FROM tool_executions
        WHERE agent_id IS NOT NULL
        GROUP BY agent_id, tool_id
        """,
    )
    messages = _rows(
        conn,
        "SELECT id, conversation_id, role, content, status, created_at FROM messages ORDER BY id DESC LIMIT ?",
        (TOPOLOGY_NODE_CAPS["messages"] * 2,),
    )

    nodes: Dict[str, Dict[str, Any]] = {}
    edges: List[Dict[str, Any]] = []
    edge_ids: set[str] = set()

    def add_node(
        node_id: str,
        label: str,
        category: str,
        sublabel: str,
        description: str,
        weight: float = 1.0,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> None:
        if node_id in nodes:
            return
        nodes[node_id] = {
            "id": node_id,
            "label": _shorten(label, 42) or category,
            "category": category,
            "sublabel": _shorten(sublabel, 64),
            "description": _shorten(description, 240),
            "weight": max(1.0, float(weight)),
            "recent_events": 0,
            "metadata": metadata or {},
        }

    def add_edge(
        source: str,
        target: str,
        kind: str,
        label: str,
        weight: float = 1.0,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> None:
        if source not in nodes or target not in nodes or source == target:
            return
        edge_id = f"{source}->{target}:{kind}"
        if edge_id in edge_ids:
            for existing in edges:
                if existing["id"] == edge_id:
                    existing["weight"] = float(existing["weight"]) + float(weight)
                    return
            return
        edge_ids.add(edge_id)
        edges.append(
            {
                "id": edge_id,
                "source": source,
                "target": target,
                "kind": kind,
                "label": label,
                "weight": max(1.0, float(weight)),
                "recent_events": 0,
                "active": False,
                "metadata": metadata or {},
            }
        )

    # Core orchestrator node (always real: this backend process).
    add_node(
        "core",
        "elevyn.log",
        "core",
        "Local-first workspace core",
        "FastAPI backend + SQLite registry. Every node in this graph is a real persisted record or registered resource.",
        weight=6,
        metadata={
            "runtime_connected": runtime["ollama_connected"],
            "current_model": runtime["current_model"],
            "data_source": "live_local_database",
        },
    )

    # Models from the local Ollama runtime.
    runtime_models = {m["name"]: m for m in runtime.get("models") or []}
    for model in runtime_models.values():
        name = model["name"]
        running = bool(model.get("running"))
        is_current = name == runtime.get("current_model")
        node_id = f"model:{name}"
        add_node(
            node_id,
            name,
            "model",
            "Ollama model" + (" · running" if running else "") + (" · current" if is_current else ""),
            f"Installed runtime: {model.get('family') or 'unknown family'}, {model.get('parameter_size') or 'size unknown'}, {model.get('quantization') or 'quantization unknown'}.",
            weight=3 + (2 if running or is_current else 0),
            metadata={
                "installed": True,
                "running": running,
                "current": is_current,
                "family": model.get("family"),
                "parameter_size": model.get("parameter_size"),
                "quantization": model.get("quantization"),
                "size_bytes": model.get("size"),
                "context_length": model.get("context_length"),
                "capabilities": model.get("capabilities") or [],
            },
        )
        add_edge("core", node_id, "runtime", "Ollama runtime", 2)

    # Projects + files.
    for p in projects:
        pid = int(p["id"])
        add_node(
            f"project:{pid}",
            p["name"],
            "project",
            "Project workspace",
            p.get("description") or "Project workspace (no description).",
            weight=2,
            metadata={
                "default_model": p.get("default_model"),
                "updated_at": p.get("updated_at"),
            },
        )
        add_edge("core", f"project:{pid}", "registry", "registered project", 1)

    for f in project_files:
        proj_id = int(f["project_id"])
        if proj_id not in project_ids:
            continue
        fid = int(f["id"])
        size_kb = round(float(f.get("file_size") or 0) / 1024, 1)
        add_node(
            f"file:{fid}",
            f["original_filename"],
            "file",
            f"Project file · {size_kb} KB",
            f"Stored project file ({f.get('mime_type') or 'unknown type'}). Uploaded files are never executed.",
            weight=1 + min(3, float(f.get("file_size") or 0) / (1024 * 1024)),
            metadata={"project_id": proj_id, "mime_type": f.get("mime_type"), "size_bytes": f.get("file_size")},
        )
        add_edge(f"project:{proj_id}", f"file:{fid}", "contains", "project file", 1)

    # Conversations + messages.
    message_counts = {
        int(r["conversation_id"]): int(r["c"])
        for r in _rows(
            conn,
            "SELECT conversation_id, COUNT(*) AS c FROM messages GROUP BY conversation_id",
        )
    }
    for c in conversations:
        cid = int(c["id"])
        proj_id = c.get("project_id")
        in_project = proj_id is not None and int(proj_id) in project_ids
        msg_total = message_counts.get(cid, int(c.get("message_count") or 0))
        add_node(
            f"conv:{cid}",
            c["title"],
            "conversation",
            f"{msg_total} messages · {c.get('model') or 'unknown model'}",
            "Persisted conversation record." + (" Archived." if c.get("archived_at") else ""),
            weight=2 + min(6, float(msg_total)),
            metadata={
                "project_id": proj_id,
                "model": c.get("model"),
                "message_count": msg_total,
                "archived": bool(c.get("archived_at")),
                "updated_at": c.get("updated_at"),
            },
        )
        add_edge("core", f"conv:{cid}", "hosts", "conversation", 1 + float(msg_total) * 0.25)
        if in_project:
            add_edge(f"project:{int(proj_id)}", f"conv:{cid}", "belongs_to", "project conversation", 2)

    message_count = 0
    for m in messages:
        if message_count >= TOPOLOGY_NODE_CAPS["messages"]:
            break
        cid = int(m["conversation_id"])
        if cid not in conv_ids:
            continue
        mid = int(m["id"])
        preview = _shorten(m.get("content"), 56)
        add_node(
            f"msg:{mid}",
            f"{m.get('role', 'message')}: {preview}",
            "message",
            f"Message · {m.get('status') or 'completed'}",
            _shorten(m.get("content"), 220) or "(empty message)",
            weight=1,
            metadata={
                "conversation_id": cid,
                "role": m.get("role"),
                "status": m.get("status"),
                "created_at": m.get("created_at"),
            },
        )
        add_edge(f"conv:{cid}", f"msg:{mid}", "contains", "message", 1)
        message_count += 1

    # Knowledge documents.
    for k in knowledge_docs:
        kid = int(k["id"])
        chars = int(k.get("characters") or 0)
        add_node(
            f"knowledge:{kid}",
            k["title"],
            "knowledge",
            f"{k.get('category') or 'general'} · {chars} chars",
            f"Knowledge Base document in category '{k.get('category') or 'general'}'. Indexed with SQLite FTS5 and optionally embedded for hybrid RAG retrieval.",
            weight=2 + min(5, chars / 2000),
            metadata={"category": k.get("category"), "characters": chars, "updated_at": k.get("updated_at")},
        )
        add_edge("core", f"knowledge:{kid}", "indexed", "hybrid RAG index", 1)

    # Memory entries.
    for mem in memory_entries:
        mem_id = int(mem["id"])
        proj_id = mem.get("project_id")
        scoped = proj_id is not None and int(proj_id) in project_ids
        add_node(
            f"memory:{mem_id}",
            f"{mem.get('category') or 'fact'} memory #{mem_id}",
            "memory",
            ("Project-scoped" if scoped else "Global") + f" · importance {mem.get('importance')}/10",
            _shorten(mem.get("content"), 220),
            weight=1 + float(mem.get("importance") or 5) * 0.4,
            metadata={
                "project_id": proj_id if scoped else None,
                "category": mem.get("category"),
                "importance": mem.get("importance"),
                "updated_at": mem.get("updated_at"),
            },
        )
        add_edge("core", f"memory:{mem_id}", "stored", "memory entry", 1)
        if scoped:
            add_edge(f"project:{int(proj_id)}", f"memory:{mem_id}", "scoped_to", "project memory", 1)

    # Skills.
    for s in skills:
        sid = int(s["id"])
        add_node(
            f"skill:{sid}",
            s["name"],
            "skill",
            "Skill · " + ("enabled" if s.get("is_enabled") else "disabled"),
            (s.get("description") or "Skill registry record.") + " Skills are configuration records only; no execution engine is implemented.",
            weight=2,
            metadata={"enabled": bool(s.get("is_enabled")), "updated_at": s.get("updated_at")},
        )
        add_edge("core", f"skill:{sid}", "registered", "skill registry", 1)

    # Tools.
    for t in tools:
        tid = int(t["id"])
        stats = tool_exec_stats.get(tid) or {}
        total_exec = int(stats.get("total", 0))
        add_node(
            f"tool:{tid}",
            t["name"],
            "tool",
            f"{t.get('tool_type') or 'tool'} · simulated execution" + (" · enabled" if t.get("is_enabled") else " · disabled"),
            (t.get("description") or "Tool registry record.") + f" Executions recorded: {total_exec} (simulated; no command is run).",
            weight=2 + min(6, float(total_exec) * 0.5),
            metadata={
                "tool_type": t.get("tool_type"),
                "enabled": bool(t.get("is_enabled")),
                "requires_approval": bool(t.get("requires_approval")),
                "executions": total_exec,
                "completed": int(stats.get("completed", 0)),
                "failed": int(stats.get("failed", 0)),
                "last_execution_at": stats.get("last_at"),
                "simulated": True,
            },
        )
        add_edge("core", f"tool:{tid}", "registry", "tool registry", 1 + float(total_exec) * 0.5)

    # Agents + model / tool references.
    for a in agents:
        aid = int(a["id"])
        stats = agent_activity_stats.get(aid) or {}
        logs = int(stats.get("total", 0))
        allowed = [str(x) for x in _safe_json_list(a.get("allowed_tools"))]
        model_name = str(a.get("model") or "").strip()
        add_node(
            f"agent:{aid}",
            a["name"],
            "agent",
            ("enabled" if a.get("is_enabled") else "disabled") + f" · {a.get('permission_profile') or 'restricted'} · orchestration engine available",
            (a.get("description") or "Configured agent record.") + f" Activity log entries: {logs}. Agents are used by the orchestration engine for bounded jobs and task delegation; direct agent-to-agent messaging is not implemented.",
            weight=2 + min(5, float(logs) * 0.5),
            metadata={
                "enabled": bool(a.get("is_enabled")),
                "active_flag": bool(a.get("is_active")),
                "model": model_name,
                "allowed_tools": allowed,
                "permission_profile": a.get("permission_profile"),
                "activity_logs": logs,
                "completed_logs": int(stats.get("completed", 0)),
                "failed_logs": int(stats.get("failed", 0)),
                "last_activity_at": stats.get("last_at"),
                "orchestration_engine": True,
            },
        )
        add_edge("core", f"agent:{aid}", "registry", "configured agent (orchestration available)", 1)

        if model_name:
            if model_name not in runtime_models:
                add_node(
                    f"model:{model_name}",
                    model_name,
                    "model",
                    "Referenced model · not installed in runtime",
                    "Model name referenced by an agent configuration but not returned by the local Ollama runtime.",
                    weight=2,
                    metadata={"installed": False, "running": False, "current": False},
                )
            add_edge(f"agent:{aid}", f"model:{model_name}", "uses_model", "configured model", 1)

        for tool_name in allowed:
            if tool_name in tool_names:
                target = f"tool:{tool_names[tool_name]}"
                add_edge(f"agent:{aid}", target, "allowed_tool", "allowed tool (config)", 1)
            else:
                ref_id = f"tool-ref:{tool_name}"
                add_node(
                    ref_id,
                    tool_name,
                    "tool",
                    "Unresolved tool reference",
                    "Tool name listed in an agent's allowed_tools but not present in the tool registry.",
                    weight=1,
                    metadata={"registered": False},
                )
                add_edge(f"agent:{aid}", ref_id, "allowed_tool", "allowed tool (not registered)", 1)

    # Agent -> tool execution links (real tool_executions rows with agent_id).
    for row in agent_tool_execs:
        aid = int(row["agent_id"])
        tid = int(row["tool_id"])
        if aid in agent_ids and tid in tool_ids:
            add_edge(
                f"agent:{aid}",
                f"tool:{tid}",
                "execution",
                f"recorded simulated executions ({int(row['executions'])})",
                float(row["executions"]),
                {"last_at": row.get("last_at")},
            )

    # Git repositories.
    for rec in git_records:
        rid = int(rec["id"])
        add_node(
            f"git:{rid}",
            rec["name"],
            "git",
            f"{rec.get('provider') or 'git'} repository",
            f"Registered repository. Open the Git workspace for live branch, diff and sync controls. Remote: {rec.get('remote_url') or 'none'}.",
            weight=2,
            metadata={
                "provider": rec.get("provider"),
                "managed": git.is_managed_path(rec["path"]),
                "remote_url": rec.get("remote_url") or "",
                "last_synced_at": rec.get("last_synced_at"),
            },
        )
        add_edge("core", f"git:{rid}", "workspace", "Git workspace", 1)

    # Map real activity events to nodes (event history + real traffic pulses).
    event_node_counts: Dict[str, int] = {}
    mapped_events: List[Dict[str, Any]] = []
    for event in events:
        node_id = _event_node_map(event)
        if node_id not in nodes:
            node_id = None
        if node_id:
            event_node_counts[node_id] = event_node_counts.get(node_id, 0) + 1
        mapped_events.append({**event, "node_id": node_id})

    for node_id, node in nodes.items():
        node["recent_events"] = event_node_counts.get(node_id, 0)
        node["degree"] = 0

    for edge in edges:
        source_events = event_node_counts.get(edge["source"], 0)
        target_events = event_node_counts.get(edge["target"], 0)
        traffic = target_events
        if edge["kind"] in ("uses_model", "allowed_tool", "execution"):
            traffic = max(source_events, target_events)
        edge["recent_events"] = traffic
        edge["active"] = traffic > 0
        nodes[edge["source"]]["degree"] += 1
        nodes[edge["target"]]["degree"] += 1

    truncated_categories = [
        name for name, cap in TOPOLOGY_NODE_CAPS.items() if totals.get(name, 0) > cap
    ]
    if truncated_git:
        truncated_categories.append("git")

    category_counts: Dict[str, int] = {}
    for node in nodes.values():
        category_counts[node["category"]] = category_counts.get(node["category"], 0) + 1

    return {
        "generated_at": _iso(now),
        "window": window,
        "data_source": "live_local_database",
        "title": "Workspace system topology",
        "description": "Nodes are real persisted records, installed models and registered repositories. Edges are real relationships such as project membership, configured model/tool references and recorded activity. This is not network-scan or host inventory data.",
        "nodes": list(nodes.values()),
        "edges": edges,
        "categories": [
            {"id": cat, "label": cat.replace("_", " ").title(), "count": count}
            for cat, count in sorted(category_counts.items())
        ],
        "events": mapped_events,
        "event_total": len(mapped_events),
        "truncated": bool(truncated_categories),
        "truncated_categories": sorted(set(truncated_categories)),
        "not_available": [
            {
                "id": "network_inventory",
                "label": "Network inventory & scan data",
                "reason": "No authorized network scan or inventory source is connected. Use Preview Demo to explore the clearly labelled illustrative network dataset.",
            }
        ],
    }


# ---------------------------------------------------------------------------
# AI neural graph (real orchestration-adjacent records only)
# ---------------------------------------------------------------------------

def get_ai_graph(window: str = "7d") -> Dict[str, Any]:
    now = _utc_now()
    events, _ = _load_activity(window, now)
    events = [e for e in events if e.get("type") in AI_EVENT_TYPES][:MAX_AI_EVENTS]
    runtime = _collect_runtime()
    conn = get_connection()
    app_settings = get_all_settings()

    agents = _rows(
        conn,
        "SELECT id, name, description, model, allowed_tools, is_enabled, is_active, permission_profile, updated_at FROM agents ORDER BY updated_at DESC, id DESC LIMIT ?",
        (AI_LIMITS["agents"],),
    )
    tools = _rows(
        conn,
        "SELECT id, name, description, tool_type, is_enabled, requires_approval FROM tools ORDER BY name ASC LIMIT ?",
        (AI_LIMITS["tools"],),
    )
    conversations = _rows(
        conn,
        "SELECT id, title, project_id, model, message_count, updated_at, archived_at FROM conversations ORDER BY updated_at DESC, id DESC LIMIT ?",
        (AI_LIMITS["conversations"],),
    )
    knowledge_categories = _rows(
        conn,
        "SELECT category AS name, COUNT(*) AS documents FROM knowledge_documents GROUP BY category ORDER BY documents DESC LIMIT 6",
    )
    knowledge_totals = conn.execute(
        "SELECT COUNT(*) AS docs, COALESCE(SUM(LENGTH(content)), 0) AS chars FROM knowledge_documents"
    ).fetchone()
    memory_totals = conn.execute(
        "SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN project_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS scoped, ROUND(AVG(importance), 2) AS avg_importance FROM memory_entries"
    ).fetchone()
    skill_row = conn.execute(
        "SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN is_enabled = 1 THEN 1 ELSE 0 END), 0) AS enabled FROM skills"
    ).fetchone()
    streaming_messages = conn.execute(
        "SELECT COUNT(*) AS c FROM messages WHERE status = 'streaming'"
    ).fetchone()
    streaming_count = int(streaming_messages["c"]) if streaming_messages else 0
    conversation_total = _table_count(conn, "conversations")
    agent_total = _table_count(conn, "agents")
    tool_total = _table_count(conn, "tools")
    tool_exec_stats: Dict[int, dict] = {
        int(r["tool_id"]): r
        for r in _rows(
            conn,
            """
            SELECT tool_id, COUNT(*) AS total,
                   COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed,
                   COALESCE(SUM(CASE WHEN status IN ('error', 'timeout') THEN 1 ELSE 0 END), 0) AS failed,
                   MAX(started_at) AS last_at
            FROM tool_executions GROUP BY tool_id
            """,
        )
    }
    agent_activity_stats: Dict[int, dict] = {
        int(r["agent_id"]): r
        for r in _rows(
            conn,
            """
            SELECT agent_id, COUNT(*) AS total,
                   COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed,
                   COALESCE(SUM(CASE WHEN status IN ('error', 'timeout') THEN 1 ELSE 0 END), 0) AS failed,
                   MAX(created_at) AS last_at
            FROM agent_activity GROUP BY agent_id
            """,
        )
    }

    nodes: Dict[str, Dict[str, Any]] = {}
    edges: List[Dict[str, Any]] = []
    edge_ids: set[str] = set()

    def add_node(
        node_id: str,
        label: str,
        category: str,
        sublabel: str,
        description: str,
        weight: float = 1.0,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> None:
        if node_id in nodes:
            return
        nodes[node_id] = {
            "id": node_id,
            "label": _shorten(label, 40) or category,
            "category": category,
            "sublabel": _shorten(sublabel, 64),
            "description": _shorten(description, 260),
            "weight": max(1.0, float(weight)),
            "recent_events": 0,
            "degree": 0,
            "present": True,
            "metadata": metadata or {},
        }

    def add_edge(source: str, target: str, kind: str, label: str, weight: float = 1.0) -> None:
        if source not in nodes or target not in nodes or source == target:
            return
        edge_id = f"{source}->{target}:{kind}"
        if edge_id in edge_ids:
            return
        edge_ids.add(edge_id)
        edges.append(
            {
                "id": edge_id,
                "source": source,
                "target": target,
                "kind": kind,
                "label": label,
                "weight": max(1.0, float(weight)),
                "recent_events": 0,
                "active": False,
            }
        )

    # Central orchestrator core.
    add_node(
        "core",
        "Orchestrator Core",
        "core",
        "elevyn.log · FastAPI + SQLite",
        "Central local backend. It handles chat streaming, persistence, registries, and the bounded multi-agent orchestration engine (jobs + task delegation). Direct agent-to-agent messaging is not implemented.",
        weight=8,
        metadata={
            "streaming_messages": streaming_count,
            "orchestration_engine": True,
            "task_delegation": "implemented",
            "agent_to_agent_messaging": "not_implemented",
            "active_conversations": conversation_total,
        },
    )

    # Hubs for knowledge, memory and skills (architecture subsystems, real counts).
    k_docs = int(knowledge_totals["docs"]) if knowledge_totals else 0
    k_chars = int(knowledge_totals["chars"]) if knowledge_totals else 0
    add_node(
        "knowledge_hub",
        "Knowledge Base",
        "knowledge",
        f"{k_docs} documents · FTS5 + hybrid RAG",
        "Local knowledge CRUD with SQLite FTS5 search and hybrid RAG (embeddings when Ollama is available).",
        weight=2 + min(5, float(k_docs)),
        metadata={
            "documents": k_docs,
            "characters": k_chars,
            "categories": knowledge_categories,
            "rag": True,
            "fts5": True,
        },
    )
    add_edge("core", "knowledge_hub", "indexed", "FTS5 + hybrid RAG", 1 + min(4, k_docs * 0.2))

    memory_total = int(memory_totals["total"]) if memory_totals else 0
    memory_scoped = int(memory_totals["scoped"]) if memory_totals else 0
    retrieval_enabled = app_settings.get("memory_retrieval_enabled", "true") == "true"
    add_node(
        "memory_hub",
        "Memory",
        "memory",
        f"{memory_total} entries · " + ("static retrieval enabled" if retrieval_enabled else "retrieval disabled"),
        "Persisted memory entries. When enabled, up to 5 global/project memories ordered by importance are prepended to the chat prompt. This is static context injection, not semantic retrieval or RAG.",
        weight=2 + min(5, float(memory_total)),
        metadata={
            "entries": memory_total,
            "project_scoped": memory_scoped,
            "global": memory_total - memory_scoped,
            "avg_importance": memory_totals["avg_importance"] if memory_totals else None,
            "retrieval_enabled": retrieval_enabled,
            "retrieval_mode": "static_top_5_context_injection",
            "semantic_rag": False,
        },
    )
    add_edge("core", "memory_hub", "memory_context", "static prompt injection" if retrieval_enabled else "retrieval disabled", 1 + min(4, memory_total * 0.2))

    s_total = int(skill_row["total"]) if skill_row else 0
    s_enabled = int(skill_row["enabled"]) if skill_row else 0
    add_node(
        "skills_hub",
        "Skills",
        "skill",
        f"{s_total} records · {s_enabled} enabled",
        "Skill registry records only. There is no skill execution engine and no skill invocation from chat.",
        weight=2 + min(4, float(s_total)),
        metadata={"total": s_total, "enabled": s_enabled, "execution_engine": False},
    )
    add_edge("core", "skills_hub", "registered", "registry only · no execution engine", 1)

    # Installed runtime models.
    runtime_models = {m["name"]: m for m in runtime.get("models") or []}
    for model in list(runtime_models.values())[: AI_LIMITS["models"]]:
        name = model["name"]
        running = bool(model.get("running"))
        is_current = name == runtime.get("current_model")
        node_id = f"model:{name}"
        add_node(
            node_id,
            name,
            "model",
            "Ollama · " + ("current" if is_current else "installed") + (" · running" if running else ""),
            f"Installed local model ({model.get('parameter_size') or 'size unknown'}, {model.get('quantization') or 'quantization unknown'}). Runtime at {runtime['ollama_url']}.",
            weight=3 + (2 if running or is_current else 0),
            metadata={
                "installed": True,
                "running": running,
                "current": is_current,
                "parameter_size": model.get("parameter_size"),
                "quantization": model.get("quantization"),
                "size_bytes": model.get("size"),
                "family": model.get("family"),
                "capabilities": model.get("capabilities") or [],
            },
        )
        add_edge("core", node_id, "runtime", "Ollama runtime", 2)

    # Configured agents. Tool nodes are added below, so allowed-tool edges
    # are queued and resolved once the tool nodes exist.
    tool_names = {str(t["name"]): int(t["id"]) for t in tools}
    pending_allowed_edges: List[Tuple[int, str]] = []
    for a in agents:
        aid = int(a["id"])
        logs = agent_activity_stats.get(aid) or {}
        log_total = int(logs.get("total", 0))
        allowed = [str(x) for x in _safe_json_list(a.get("allowed_tools"))]
        model_name = str(a.get("model") or "").strip()
        add_node(
            f"agent:{aid}",
            a["name"],
            "agent",
            ("enabled" if a.get("is_enabled") else "disabled") + " · configured · orchestration engine available",
            (a.get("description") or "Agent configuration record.") + f" Recorded activity log entries: {log_total}. Agents are used by the orchestration engine for bounded jobs and task delegation.",
            weight=2 + min(5, float(log_total) * 0.5),
            metadata={
                "enabled": bool(a.get("is_enabled")),
                "active_flag": bool(a.get("is_active")),
                "model": model_name,
                "allowed_tools": allowed,
                "permission_profile": a.get("permission_profile"),
                "activity_logs": log_total,
                "completed_logs": int(logs.get("completed", 0)),
                "failed_logs": int(logs.get("failed", 0)),
                "last_activity_at": logs.get("last_at"),
                "orchestration_engine": True,
            },
        )
        add_edge("core", f"agent:{aid}", "configured", "configured record · orchestration available", 1)
        if model_name:
            if model_name not in runtime_models and f"model:{model_name}" not in nodes:
                add_node(
                    f"model:{model_name}",
                    model_name,
                    "model",
                    "referenced · not installed",
                    "Model referenced by an agent configuration but not returned by the local Ollama runtime.",
                    weight=2,
                    metadata={"installed": False, "running": False, "current": False},
                )
                add_edge("core", f"model:{model_name}", "runtime", "referenced model (not installed)", 1)
            add_edge(f"agent:{aid}", f"model:{model_name}", "uses_model", "configured model", 1)
        for tool_name in allowed:
            pending_allowed_edges.append((aid, tool_name))

    # Tools.
    for t in tools:
        tid = int(t["id"])
        stats = tool_exec_stats.get(tid) or {}
        total_exec = int(stats.get("total", 0))
        add_node(
            f"tool:{tid}",
            t["name"],
            "tool",
            f"{t.get('tool_type') or 'tool'} · simulated execution",
            (t.get("description") or "Tool registry record.") + f" Recorded executions: {total_exec}. Runs are simulated; no command is executed.",
            weight=2 + min(6, float(total_exec) * 0.5),
            metadata={
                "tool_type": t.get("tool_type"),
                "enabled": bool(t.get("is_enabled")),
                "requires_approval": bool(t.get("requires_approval")),
                "executions": total_exec,
                "completed": int(stats.get("completed", 0)),
                "failed": int(stats.get("failed", 0)),
                "last_execution_at": stats.get("last_at"),
                "simulated": True,
            },
        )
        add_edge("core", f"tool:{tid}", "tool", "tool registry · simulated runs", 1 + float(total_exec) * 0.5)

    for aid, tool_name in pending_allowed_edges:
        if tool_name in tool_names:
            add_edge(
                f"agent:{aid}",
                f"tool:{tool_names[tool_name]}",
                "allowed_tool",
                "allowed tool (config)",
                1,
            )

    # Recent conversations as "task" nodes (explicitly labelled as conversations).
    message_counts = {
        int(r["conversation_id"]): int(r["c"])
        for r in _rows(
            conn,
            "SELECT conversation_id, COUNT(*) AS c FROM messages GROUP BY conversation_id",
        )
    }
    for c in conversations:
        cid = int(c["id"])
        msg_total = message_counts.get(cid, int(c.get("message_count") or 0))
        model_name = str(c.get("model") or "").strip()
        add_node(
            f"conv:{cid}",
            c["title"],
            "task",
            f"Conversation · {msg_total} messages" + (" · archived" if c.get("archived_at") else ""),
            "Persisted chat conversation record. Shown as a task context because it is where model calls happen; it is not an autonomous agent task.",
            weight=2 + min(5, float(msg_total)),
            metadata={
                "record_type": "conversation",
                "project_id": c.get("project_id"),
                "model": model_name,
                "message_count": msg_total,
                "updated_at": c.get("updated_at"),
                "archived": bool(c.get("archived_at")),
            },
        )
        add_edge("core", f"conv:{cid}", "conversation", "chat conversation", 1 + float(msg_total) * 0.25)
        if model_name and f"model:{model_name}" in nodes:
            add_edge(f"conv:{cid}", f"model:{model_name}", "uses_model", "chat model", 1)

    # Map real events to AI graph nodes/edges.
    hub_map = {
        "knowledge": "knowledge_hub",
        "memory": "memory_hub",
        "skill": "skills_hub",
    }
    event_counts: Dict[str, int] = {}
    mapped_events: List[Dict[str, Any]] = []
    for event in events:
        kind = event.get("type")
        entity_id = event.get("entity_id")
        node_id: Optional[str] = None
        if kind in hub_map:
            node_id = hub_map[kind]
        elif kind == "tool":
            candidate = f"tool:{entity_id}"
            node_id = candidate if candidate in nodes else "core"
        elif kind == "agent":
            candidate = f"agent:{entity_id}"
            node_id = candidate if candidate in nodes else "core"
        elif kind == "conversation":
            candidate = f"conv:{entity_id}"
            node_id = candidate if candidate in nodes else "core"
        if node_id is None:
            continue
        event_counts[node_id] = event_counts.get(node_id, 0) + 1
        # Resolve the edge that carries the pulse from the core toward the node.
        route: List[str] = []
        if node_id == "core":
            route = []
        else:
            direct = next(
                (e for e in edges if e["source"] == "core" and e["target"] == node_id),
                None,
            )
            if direct is not None:
                route = [direct["id"]]
            else:
                parent_edge = next(
                    (e for e in edges if e["target"] == node_id),
                    None,
                )
                if parent_edge is not None:
                    grand = next(
                        (
                            e
                            for e in edges
                            if e["source"] == "core" and e["target"] == parent_edge["source"]
                        ),
                        None,
                    )
                    route = ([grand["id"]] if grand else []) + [parent_edge["id"]]
        mapped_events.append({**event, "node_id": node_id, "route": route})

    for node in nodes.values():
        node["recent_events"] = event_counts.get(node["id"], 0)

    for edge in edges:
        source_events = event_counts.get(edge["source"], 0)
        target_events = event_counts.get(edge["target"], 0)
        traffic = target_events
        if edge["kind"] in ("uses_model", "allowed_tool"):
            traffic = max(source_events, target_events)
        edge["recent_events"] = traffic
        edge["active"] = traffic > 0
        nodes[edge["source"]]["degree"] += 1
        nodes[edge["target"]]["degree"] += 1

    recent_tool_executions = int(
        sum(1 for e in events if e.get("type") == "tool")
    )

    return {
        "generated_at": _iso(now),
        "window": window,
        "data_source": "live_local_database",
        "title": "AI neural orchestration graph",
        "description": "The core, models, configured agents, tools, recent conversations and subsystem hubs come from live local records. Particles replay only recorded activity events inside the selected time window; no synthetic agent activity is generated.",
        "nodes": list(nodes.values()),
        "edges": edges,
        "events": mapped_events,
        "event_total": len(mapped_events),
        "orchestration": {
            "engine_implemented": True,
            "task_delegation": "implemented",
            "agent_to_agent_messages": 0,
            "recorded_events_in_window": len(events),
            "recent_tool_executions": recent_tool_executions,
            "note": "The orchestration engine plans jobs into bounded tasks and delegates them to role-scoped workers via /api/orchestration and /api/jobs. Direct agent-to-agent messaging is not implemented, and legacy tool registry executions are simulated. Event particles replay persisted activity events from the selected window.",
        },
        "truncated_agents": agent_total > AI_LIMITS["agents"],
        "truncated_tools": tool_total > AI_LIMITS["tools"],
        "truncated_conversations": conversation_total > AI_LIMITS["conversations"],
    }


# ---------------------------------------------------------------------------
# Cyber threat intelligence map (verified geodata only; none connected)
# ---------------------------------------------------------------------------

def get_threats(window: str = "7d") -> Dict[str, Any]:
    return {
        "generated_at": _iso(_utc_now()),
        "window": window,
        "data_source": "live_local_database",
        "available": False,
        "verified_events": [],
        "sources": [],
        "event_total": 0,
        "message": "No verified geographic threat intelligence source is connected. Live mode intentionally plots no attack events.",
        "demo_available": True,
        "demo_note": "Preview Demo uses a static, synthetic illustrative dataset. It is not real threat telemetry and is never mixed with live data.",
    }
