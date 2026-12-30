"""Shared guard engine: policies, task budgets, and decision logging.

The guard engine is the single evaluation point for actions taken by agents,
scans, MCP servers and UI-driven operations. It evaluates an action against a
policy (explicit, attached to a task, or the latest enabled global policy) and
persists every decision with the payload hash for auditability.

It never raises for a deny/require_approval outcome; GuardError is reserved
for invalid input or missing records.
"""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.db.session import get_connection, transaction


class GuardError(Exception):
    """Structured error raised by the guard engine and its API routes."""

    def __init__(
        self,
        message: str,
        code: str = "guard_error",
        status_code: int = 400,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code


POLICY_SCOPES = ("global", "task", "scan", "agent", "mcp")
TASK_STATUSES = ("active", "paused", "completed", "cancelled", "failed")
TERMINAL_TASK_STATUSES = ("completed", "cancelled", "failed")
DECISIONS = ("allow", "deny", "require_approval")

DEFAULT_TASK_LIMITS = {
    "max_turns": 20,
    "max_tokens": 100000,
    "max_runtime_seconds": 300,
    "max_requests_per_minute": 30,
}

# Action types that are considered read-only and therefore exempt from a
# policy-wide require_approval flag.
READ_ONLY_ACTIONS = ("file_read", "knowledge_search")
# Action types that always require human approval when not denied.
ALWAYS_APPROVAL_ACTIONS = ("shell", "terminal", "mcp_call", "network")

_POLICY_JSON_FIELDS = (
    ("allowed_tools", []),
    ("blocked_tools", []),
    ("allowed_paths", []),
    ("rules", {}),
)

_POLICY_UPDATE_FIELDS = (
    "name",
    "description",
    "scope",
    "enabled",
    "allow_network",
    "allowed_tools",
    "blocked_tools",
    "allowed_paths",
    "require_approval",
    "max_runtime_seconds",
    "max_turns",
    "max_tokens",
    "max_requests_per_minute",
    "rules",
)

_TASK_UPDATE_FIELDS = (
    "name",
    "kind",
    "status",
    "policy_id",
    "max_turns",
    "max_tokens",
    "max_runtime_seconds",
    "max_requests_per_minute",
    "metadata",
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _utc_now() -> str:
    """Return the current UTC timestamp as an ISO 8601 string."""
    return datetime.now(timezone.utc).isoformat()


def _row_to_dict(row: Any) -> Optional[dict]:
    if row is None:
        return None
    return {key: row[key] for key in row.keys()}


def _parse_json(raw: Any, default: Any) -> Any:
    if isinstance(raw, (list, dict)):
        return raw
    if not isinstance(raw, str):
        return default
    try:
        value = json.loads(raw)
    except (TypeError, ValueError):
        return default
    if isinstance(default, list):
        return value if isinstance(value, list) else default
    if isinstance(default, dict):
        return value if isinstance(value, dict) else default
    return value


def _parse_ts(value: Any) -> Optional[datetime]:
    """Parse ISO or SQLite datetime strings into timezone-aware UTC datetimes."""
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _policy_from_row(row: Any) -> Optional[dict]:
    result = _row_to_dict(row)
    if result is None:
        return None
    result["enabled"] = bool(result.get("enabled"))
    result["allow_network"] = bool(result.get("allow_network"))
    result["require_approval"] = bool(result.get("require_approval"))
    for field, default in _POLICY_JSON_FIELDS:
        result[field] = _parse_json(result.get(field), default)
    for field in (
        "max_runtime_seconds",
        "max_turns",
        "max_tokens",
        "max_requests_per_minute",
    ):
        try:
            result[field] = int(result.get(field) or 0)
        except (TypeError, ValueError):
            result[field] = DEFAULT_TASK_LIMITS[field]
    return result


def _task_from_row(row: Any) -> Optional[dict]:
    result = _row_to_dict(row)
    if result is None:
        return None
    for field in (
        "used_turns",
        "used_tokens",
        "max_runtime_seconds",
        "max_turns",
        "max_tokens",
        "max_requests_per_minute",
    ):
        try:
            result[field] = int(result.get(field) or 0)
        except (TypeError, ValueError):
            result[field] = 0
    timestamps = _parse_json(result.get("request_timestamps"), [])
    clean_timestamps: List[float] = []
    for item in timestamps:
        if isinstance(item, bool):
            continue
        if isinstance(item, (int, float)):
            clean_timestamps.append(float(item))
        elif isinstance(item, str):
            try:
                clean_timestamps.append(float(item))
            except ValueError:
                continue
    result["request_timestamps"] = clean_timestamps
    result["metadata"] = _parse_json(result.get("metadata"), {})
    return result


def _decision_from_row(row: Any) -> Optional[dict]:
    result = _row_to_dict(row)
    if result is None:
        return None
    result["reasons"] = _parse_json(result.get("reasons"), [])
    return result


def _clean_str_list(value: Any, field: str) -> List[str]:
    if value is None:
        return []
    if isinstance(value, str):
        items = value.split(",")
    elif isinstance(value, (list, tuple)):
        items = list(value)
    else:
        raise GuardError(f"{field} must be a list of strings.", code="invalid_input")
    cleaned: List[str] = []
    for item in items:
        if item is None:
            continue
        text = str(item).strip()
        if text and text not in cleaned:
            cleaned.append(text)
    return cleaned


def _positive_int(value: Any, field: str) -> int:
    if isinstance(value, bool):
        raise GuardError(f"{field} must be a positive integer.", code="invalid_input")
    if isinstance(value, float) and not value.is_integer():
        raise GuardError(f"{field} must be a positive integer.", code="invalid_input")
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        raise GuardError(f"{field} must be a positive integer.", code="invalid_input")
    if parsed <= 0:
        raise GuardError(f"{field} must be a positive integer.", code="invalid_input")
    return parsed


def _non_negative_int(value: Any, field: str) -> int:
    if isinstance(value, bool):
        raise GuardError(f"{field} must be a non-negative integer.", code="invalid_input")
    if isinstance(value, float) and not value.is_integer():
        raise GuardError(f"{field} must be a non-negative integer.", code="invalid_input")
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        raise GuardError(f"{field} must be a non-negative integer.", code="invalid_input")
    if parsed < 0:
        raise GuardError(f"{field} must be a non-negative integer.", code="invalid_input")
    return parsed


def _payload_fingerprint(payload: Any) -> tuple[str, str]:
    """Return (summary <= 500 chars, sha256 hex) for a payload."""
    if isinstance(payload, str):
        canonical = payload
    elif payload is None:
        canonical = ""
    else:
        try:
            canonical = json.dumps(
                payload,
                sort_keys=True,
                separators=(",", ":"),
                ensure_ascii=False,
                default=str,
            )
        except (TypeError, ValueError):
            canonical = str(payload)
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    return canonical[:500], digest


def _normalize_path(value: str, base: Optional[Path] = None) -> str:
    expanded = os.path.expanduser(str(value).strip())
    try:
        candidate = Path(expanded)
        if not candidate.is_absolute() and base is not None:
            candidate = base / candidate
        resolved = candidate.resolve(strict=False)
    except (OSError, RuntimeError):
        resolved = Path(os.path.abspath(expanded))
    return os.path.normcase(os.path.normpath(str(resolved)))


def _extract_path(payload: Any) -> Optional[str]:
    if isinstance(payload, dict):
        for key in ("path", "file_path", "target_path"):
            value = payload.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
        return None
    if isinstance(payload, str):
        text = payload.strip()
        return text or None
    return None


def _path_allowed(path_value: str, allowed_paths: List[str]) -> bool:
    allowed = [str(item).strip() for item in allowed_paths if str(item).strip()]
    if not allowed or "*" in allowed:
        return True
    base = Path.cwd()
    candidate = _normalize_path(path_value, base)
    for entry in allowed:
        root = _normalize_path(entry, base)
        prefix = root if root.endswith(os.sep) else root + os.sep
        if candidate == root or candidate.startswith(prefix):
            return True
    return False


def _insert_decision(
    actor: str,
    action_type: str,
    tool_name: str,
    payload_summary: str,
    payload_hash: str,
    decision: str,
    reasons: List[str],
    task_id: Optional[int],
    policy_id: Optional[int],
    latency_ms: int,
) -> int:
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO guard_decisions
            (task_id, policy_id, actor, action_type, tool_name, payload_summary,
             payload_hash, decision, reasons, latency_ms, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                task_id,
                policy_id,
                actor,
                action_type,
                tool_name,
                payload_summary,
                payload_hash,
                decision,
                json.dumps(reasons),
                int(latency_ms),
                _utc_now(),
            ),
        )
        return int(cur.lastrowid)


# ---------------------------------------------------------------------------
# Policies
# ---------------------------------------------------------------------------


def get_policy(policy_id: int) -> Optional[dict]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM guard_policies WHERE id = ?", (policy_id,)
    ).fetchone()
    return _policy_from_row(row)


def list_policies() -> List[dict]:
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM guard_policies ORDER BY updated_at DESC, id DESC"
    ).fetchall()
    return [_policy_from_row(row) for row in rows]


def _validate_policy_payload(data: Dict[str, Any], *, partial: bool) -> Dict[str, Any]:
    cleaned: Dict[str, Any] = {}

    if "name" in data or not partial:
        name = str(data.get("name") or "").strip()
        if not name:
            raise GuardError("Policy name is required.", code="invalid_input")
        cleaned["name"] = name

    if "description" in data:
        cleaned["description"] = str(data.get("description") or "")
    elif not partial:
        cleaned["description"] = ""

    if "scope" in data or not partial:
        scope = str(data.get("scope") or "global").strip().lower()
        if scope not in POLICY_SCOPES:
            raise GuardError(
                f"Invalid policy scope '{scope}'. Allowed: {', '.join(POLICY_SCOPES)}.",
                code="invalid_input",
            )
        cleaned["scope"] = scope

    for bool_field, default in (
        ("enabled", True),
        ("allow_network", False),
        ("require_approval", True),
    ):
        if bool_field in data or not partial:
            cleaned[bool_field] = bool(data.get(bool_field, default))

    for list_field in ("allowed_tools", "blocked_tools", "allowed_paths"):
        if list_field in data or not partial:
            cleaned[list_field] = _clean_str_list(
                data.get(list_field, []), list_field
            )

    if "rules" in data or not partial:
        rules = data.get("rules", {})
        if rules is None:
            rules = {}
        if not isinstance(rules, dict):
            raise GuardError("rules must be a JSON object.", code="invalid_input")
        cleaned["rules"] = rules

    for limit_field in (
        "max_runtime_seconds",
        "max_turns",
        "max_tokens",
        "max_requests_per_minute",
    ):
        if limit_field in data or not partial:
            default = DEFAULT_TASK_LIMITS[limit_field]
            raw = data.get(limit_field, default)
            cleaned[limit_field] = _positive_int(
                default if raw is None else raw, limit_field
            )

    return cleaned


def create_policy(data: Dict[str, Any]) -> dict:
    if not isinstance(data, dict):
        raise GuardError("Policy payload must be an object.", code="invalid_input")
    cleaned = _validate_policy_payload(data, partial=False)
    now = _utc_now()
    try:
        with transaction() as conn:
            cur = conn.execute(
                """
                INSERT INTO guard_policies
                (name, description, scope, enabled, allow_network, allowed_tools,
                 blocked_tools, allowed_paths, require_approval,
                 max_runtime_seconds, max_turns, max_tokens,
                 max_requests_per_minute, rules, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    cleaned["name"],
                    cleaned["description"],
                    cleaned["scope"],
                    1 if cleaned["enabled"] else 0,
                    1 if cleaned["allow_network"] else 0,
                    json.dumps(cleaned["allowed_tools"]),
                    json.dumps(cleaned["blocked_tools"]),
                    json.dumps(cleaned["allowed_paths"]),
                    1 if cleaned["require_approval"] else 0,
                    cleaned["max_runtime_seconds"],
                    cleaned["max_turns"],
                    cleaned["max_tokens"],
                    cleaned["max_requests_per_minute"],
                    json.dumps(cleaned["rules"]),
                    now,
                    now,
                ),
            )
            policy_id = int(cur.lastrowid)
    except sqlite3.IntegrityError as exc:
        if "unique" in str(exc).lower():
            raise GuardError(
                f"Policy name '{cleaned['name']}' already exists.",
                code="conflict",
                status_code=409,
            )
        raise GuardError(f"Could not create policy: {exc}", code="error", status_code=400)
    policy = get_policy(policy_id)
    assert policy is not None
    return policy


def update_policy(policy_id: int, data: Dict[str, Any]) -> dict:
    existing = get_policy(policy_id)
    if existing is None:
        raise GuardError("Guard policy not found.", code="not_found", status_code=404)
    if not isinstance(data, dict):
        raise GuardError("Policy payload must be an object.", code="invalid_input")

    unknown = [key for key in data.keys() if key not in _POLICY_UPDATE_FIELDS]
    if unknown:
        raise GuardError(
            f"Unsupported policy field(s): {', '.join(sorted(unknown))}.",
            code="invalid_input",
        )

    # Treat explicit None values as "not provided" for partial updates.
    provided = {key: value for key, value in data.items() if value is not None}
    if not provided:
        return existing

    cleaned = _validate_policy_payload(provided, partial=True)
    if not cleaned:
        return existing

    updates: List[str] = []
    params: List[Any] = []
    for field, value in cleaned.items():
        updates.append(f"{field} = ?")
        if field in ("enabled", "allow_network", "require_approval"):
            params.append(1 if value else 0)
        elif field in ("allowed_tools", "blocked_tools", "allowed_paths", "rules"):
            params.append(json.dumps(value))
        else:
            params.append(value)
    updates.append("updated_at = ?")
    params.append(_utc_now())
    params.append(policy_id)

    try:
        with transaction() as conn:
            conn.execute(
                f"UPDATE guard_policies SET {', '.join(updates)} WHERE id = ?",
                params,
            )
    except sqlite3.IntegrityError as exc:
        if "unique" in str(exc).lower():
            raise GuardError(
                f"Policy name '{cleaned.get('name', existing['name'])}' already exists.",
                code="conflict",
                status_code=409,
            )
        raise GuardError(f"Could not update policy: {exc}", code="error", status_code=400)
    return get_policy(policy_id)  # type: ignore[return-value]


def delete_policy(policy_id: int) -> bool:
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM guard_policies WHERE id = ?", (policy_id,)
    ).fetchone()
    if row is None:
        return False
    with transaction() as conn:
        conn.execute("DELETE FROM guard_policies WHERE id = ?", (policy_id,))
    return True


# ---------------------------------------------------------------------------
# Tasks and budgets
# ---------------------------------------------------------------------------


def create_task(
    name: str,
    kind: str = "general",
    policy_id: Optional[int] = None,
    max_turns: Optional[int] = None,
    max_tokens: Optional[int] = None,
    max_runtime_seconds: Optional[int] = None,
    max_requests_per_minute: Optional[int] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> dict:
    clean_name = str(name or "").strip()
    if not clean_name:
        raise GuardError("Task name is required.", code="invalid_input")
    clean_kind = str(kind or "general").strip() or "general"

    policy = None
    if policy_id is not None:
        policy = get_policy(_non_negative_int(policy_id, "policy_id"))
        if policy is None:
            raise GuardError("Guard policy not found.", code="not_found", status_code=404)

    limits: Dict[str, int] = {}
    raw_values = {
        "max_turns": max_turns,
        "max_tokens": max_tokens,
        "max_runtime_seconds": max_runtime_seconds,
        "max_requests_per_minute": max_requests_per_minute,
    }
    for field, raw in raw_values.items():
        if raw is None:
            default = (
                int(policy[field]) if policy is not None else DEFAULT_TASK_LIMITS[field]
            )
            limits[field] = _positive_int(default, field)
        else:
            limits[field] = _positive_int(raw, field)

    if metadata is None:
        clean_metadata: Dict[str, Any] = {}
    elif isinstance(metadata, dict):
        clean_metadata = metadata
    else:
        raise GuardError("metadata must be a JSON object.", code="invalid_input")

    now = _utc_now()
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO guard_tasks
            (name, kind, status, policy_id, max_turns, max_tokens,
             max_runtime_seconds, max_requests_per_minute, used_turns,
             used_tokens, request_timestamps, started_at, ended_at, metadata,
             created_at, updated_at)
            VALUES (?, ?, 'active', ?, ?, ?, ?, ?, 0, 0, '[]', ?, NULL, ?, ?, ?)
            """,
            (
                clean_name,
                clean_kind,
                policy["id"] if policy is not None else None,
                limits["max_turns"],
                limits["max_tokens"],
                limits["max_runtime_seconds"],
                limits["max_requests_per_minute"],
                now,
                json.dumps(clean_metadata),
                now,
                now,
            ),
        )
        task_id = int(cur.lastrowid)
    task = get_task(task_id)
    assert task is not None
    return task


def get_task(task_id: int) -> Optional[dict]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM guard_tasks WHERE id = ?", (task_id,)
    ).fetchone()
    return _task_from_row(row)


def list_tasks(status: Optional[str] = None, limit: int = 50) -> List[dict]:
    conditions: List[str] = []
    params: List[Any] = []
    if status is not None:
        clean_status = str(status).strip().lower()
        if clean_status not in TASK_STATUSES:
            raise GuardError(
                f"Invalid task status '{status}'. Allowed: {', '.join(TASK_STATUSES)}.",
                code="invalid_input",
            )
        conditions.append("status = ?")
        params.append(clean_status)
    limit_value = max(1, min(int(limit), 500))
    where = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    params.append(limit_value)
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM guard_tasks
        {where}
        ORDER BY created_at DESC, id DESC
        LIMIT ?
        """,
        params,
    ).fetchall()
    return [_task_from_row(row) for row in rows]


def update_task(task_id: int, **fields: Any) -> dict:
    existing = get_task(task_id)
    if existing is None:
        raise GuardError("Guard task not found.", code="not_found", status_code=404)

    unknown = [key for key in fields.keys() if key not in _TASK_UPDATE_FIELDS]
    if unknown:
        raise GuardError(
            f"Unsupported task field(s): {', '.join(sorted(unknown))}.",
            code="invalid_input",
        )
    provided = {key: value for key, value in fields.items() if value is not None}
    if not provided:
        return existing

    now = _utc_now()
    updates: List[str] = []
    params: List[Any] = []

    if "name" in provided:
        name = str(provided["name"]).strip()
        if not name:
            raise GuardError("Task name is required.", code="invalid_input")
        updates.append("name = ?")
        params.append(name)

    if "kind" in provided:
        kind = str(provided["kind"]).strip()
        if not kind:
            raise GuardError("Task kind is required.", code="invalid_input")
        updates.append("kind = ?")
        params.append(kind)

    if "status" in provided:
        status = str(provided["status"]).strip().lower()
        if status not in TASK_STATUSES:
            raise GuardError(
                f"Invalid task status '{status}'. Allowed: {', '.join(TASK_STATUSES)}.",
                code="invalid_input",
            )
        updates.append("status = ?")
        params.append(status)
        if status in TERMINAL_TASK_STATUSES:
            if existing["status"] != status or not existing.get("ended_at"):
                updates.append("ended_at = ?")
                params.append(now)
        else:
            updates.append("ended_at = NULL")

    if "policy_id" in fields and "policy_id" in provided:
        policy_id = _non_negative_int(provided["policy_id"], "policy_id")
        policy = get_policy(policy_id)
        if policy is None:
            raise GuardError("Guard policy not found.", code="not_found", status_code=404)
        updates.append("policy_id = ?")
        params.append(policy_id)
    elif "policy_id" in fields and fields["policy_id"] is None:
        # Explicit None detaches the task from its policy.
        updates.append("policy_id = NULL")

    for limit_field in (
        "max_turns",
        "max_tokens",
        "max_runtime_seconds",
        "max_requests_per_minute",
    ):
        if limit_field in provided:
            updates.append(f"{limit_field} = ?")
            params.append(_positive_int(provided[limit_field], limit_field))

    if "metadata" in provided:
        metadata = provided["metadata"]
        if not isinstance(metadata, dict):
            raise GuardError("metadata must be a JSON object.", code="invalid_input")
        updates.append("metadata = ?")
        params.append(json.dumps(metadata))

    if not updates:
        return existing
    updates.append("updated_at = ?")
    params.append(now)
    params.append(task_id)

    with transaction() as conn:
        conn.execute(
            f"UPDATE guard_tasks SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    return get_task(task_id)  # type: ignore[return-value]


def consume_request(task_id: int) -> dict:
    with transaction() as conn:
        row = conn.execute(
            "SELECT * FROM guard_tasks WHERE id = ?", (task_id,)
        ).fetchone()
        if row is None:
            raise GuardError("Guard task not found.", code="not_found", status_code=404)
        timestamps = _parse_json(row["request_timestamps"], [])
        now_ts = time.time()
        kept: List[float] = []
        for item in timestamps:
            if isinstance(item, bool):
                continue
            try:
                value = float(item)
            except (TypeError, ValueError):
                continue
            if value > now_ts - 60:
                kept.append(round(value, 3))
        kept.append(round(now_ts, 3))
        conn.execute(
            "UPDATE guard_tasks SET request_timestamps = ?, updated_at = ? WHERE id = ?",
            (json.dumps(kept), _utc_now(), task_id),
        )
    return get_task(task_id)  # type: ignore[return-value]


def check_budget(task_id: int) -> dict:
    task = get_task(task_id)
    if task is None:
        raise GuardError("Guard task not found.", code="not_found", status_code=404)

    reasons: List[str] = []
    if task["status"] != "active":
        reasons.append(
            f"Task '{task['name']}' is {task['status']}; only active tasks can execute actions."
        )

    if task["used_turns"] >= task["max_turns"]:
        reasons.append(
            f"Turn budget exhausted ({task['used_turns']}/{task['max_turns']} turns used)."
        )

    if task["used_tokens"] >= task["max_tokens"]:
        reasons.append(
            f"Token budget exhausted ({task['used_tokens']}/{task['max_tokens']} tokens used)."
        )

    started = _parse_ts(task.get("started_at"))
    if started is not None:
        elapsed = (datetime.now(timezone.utc) - started).total_seconds()
        if elapsed >= task["max_runtime_seconds"]:
            reasons.append(
                f"Runtime budget exceeded ({int(elapsed)}s elapsed; "
                f"max {task['max_runtime_seconds']}s)."
            )

    now_ts = time.time()
    recent_requests = [
        stamp for stamp in task["request_timestamps"] if stamp > now_ts - 60
    ]
    if len(recent_requests) >= task["max_requests_per_minute"]:
        reasons.append(
            f"Rate limit exceeded ({len(recent_requests)} requests in the last 60s; "
            f"max {task['max_requests_per_minute']})."
        )

    return {"allowed": len(reasons) == 0, "reasons": reasons, "task": task}


def record_usage(task_id: int, turns: int = 0, tokens: int = 0) -> dict:
    clean_turns = _non_negative_int(turns, "turns")
    clean_tokens = _non_negative_int(tokens, "tokens")
    existing = get_task(task_id)
    if existing is None:
        raise GuardError("Guard task not found.", code="not_found", status_code=404)
    with transaction() as conn:
        conn.execute(
            """
            UPDATE guard_tasks
            SET used_turns = used_turns + ?, used_tokens = used_tokens + ?,
                updated_at = ?
            WHERE id = ?
            """,
            (clean_turns, clean_tokens, _utc_now(), task_id),
        )
    return get_task(task_id)  # type: ignore[return-value]


# ---------------------------------------------------------------------------
# Decisions
# ---------------------------------------------------------------------------


def log_decision(
    actor: str,
    action_type: str,
    tool_name: str = "",
    payload: Any = "",
    decision: str = "allow",
    reasons: Optional[List[str]] = None,
    task_id: Optional[int] = None,
    policy_id: Optional[int] = None,
) -> dict:
    if not isinstance(action_type, str) or not action_type.strip():
        raise GuardError("action_type is required.", code="invalid_input")
    decision_value = str(decision or "").strip().lower()
    if decision_value not in DECISIONS:
        raise GuardError(
            f"Invalid decision '{decision}'. Allowed: {', '.join(DECISIONS)}.",
            code="invalid_input",
        )
    if task_id is not None and get_task(task_id) is None:
        raise GuardError("Guard task not found.", code="not_found", status_code=404)
    if policy_id is not None and get_policy(policy_id) is None:
        raise GuardError("Guard policy not found.", code="not_found", status_code=404)

    reason_list = [str(item) for item in (reasons or [])]
    summary, digest = _payload_fingerprint(payload)
    decision_id = _insert_decision(
        actor=str(actor or "").strip() or "system",
        action_type=action_type.strip(),
        tool_name=str(tool_name or "").strip(),
        payload_summary=summary,
        payload_hash=digest,
        decision=decision_value,
        reasons=reason_list,
        task_id=task_id,
        policy_id=policy_id,
        latency_ms=0,
    )
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM guard_decisions WHERE id = ?", (decision_id,)
    ).fetchone()
    return _decision_from_row(row)  # type: ignore[return-value]


def list_decisions(
    task_id: Optional[int] = None,
    decision: Optional[str] = None,
    action_type: Optional[str] = None,
    limit: int = 100,
) -> List[dict]:
    conditions: List[str] = []
    params: List[Any] = []
    if task_id is not None:
        conditions.append("task_id = ?")
        params.append(task_id)
    if decision is not None:
        clean_decision = str(decision).strip().lower()
        if clean_decision not in DECISIONS:
            raise GuardError(
                f"Invalid decision '{decision}'. Allowed: {', '.join(DECISIONS)}.",
                code="invalid_input",
            )
        conditions.append("decision = ?")
        params.append(clean_decision)
    if action_type is not None:
        conditions.append("action_type = ?")
        params.append(str(action_type).strip())
    limit_value = max(1, min(int(limit), 500))
    where = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    params.append(limit_value)
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM guard_decisions
        {where}
        ORDER BY created_at DESC, id DESC
        LIMIT ?
        """,
        params,
    ).fetchall()
    return [_decision_from_row(row) for row in rows]


# ---------------------------------------------------------------------------
# Evaluation
# ---------------------------------------------------------------------------


def _select_policy(
    task_id: Optional[int], policy_id: Optional[int]
) -> Optional[dict]:
    if task_id is not None:
        task = get_task(task_id)
        if task is None:
            raise GuardError("Guard task not found.", code="not_found", status_code=404)
        if task.get("policy_id") is not None:
            policy = get_policy(int(task["policy_id"]))
            if policy is not None:
                return policy
    if policy_id is not None:
        policy = get_policy(policy_id)
        if policy is None:
            raise GuardError("Guard policy not found.", code="not_found", status_code=404)
        return policy
    conn = get_connection()
    row = conn.execute(
        """
        SELECT * FROM guard_policies
        WHERE scope = 'global' AND enabled = 1
        ORDER BY updated_at DESC, id DESC
        LIMIT 1
        """
    ).fetchone()
    return _policy_from_row(row)


def evaluate_action(
    actor: str,
    action_type: str,
    tool_name: str = "",
    payload: Any = "",
    task_id: Optional[int] = None,
    policy_id: Optional[int] = None,
) -> dict:
    """Evaluate an action against the guard policy and log the decision.

    Returns {"decision", "reasons", "policy_id", "decision_id"}. Deny and
    require_approval outcomes are normal results, not exceptions.
    """
    start = time.perf_counter()
    if not isinstance(action_type, str) or not action_type.strip():
        raise GuardError("action_type is required.", code="invalid_input")
    action = action_type.strip()
    actor_name = str(actor or "").strip() or "system"
    tool = str(tool_name or "").strip()

    policy = _select_policy(task_id, policy_id)
    if policy is not None:
        policy_id_value: Optional[int] = int(policy["id"])
        label = f"policy '{policy['name']}'"
        allow_network = bool(policy["allow_network"])
        allowed_tools = list(policy["allowed_tools"])
        blocked_tools = list(policy["blocked_tools"])
        allowed_paths = list(policy["allowed_paths"])
        require_approval = bool(policy["require_approval"])
    else:
        policy_id_value = None
        label = "safe defaults"
        allow_network = False
        allowed_tools = []
        blocked_tools = []
        allowed_paths = []
        require_approval = False

    deny_reasons: List[str] = []
    approval_reasons: List[str] = []

    if tool:
        tool_lower = tool.lower()
        for entry in blocked_tools:
            entry_text = str(entry).strip().lower()
            if not entry_text:
                continue
            if (
                entry_text == tool_lower
                or entry_text in tool_lower
                or tool_lower in entry_text
            ):
                deny_reasons.append(
                    f"Tool '{tool}' is blocked by {label} (matched '{entry}')."
                )
                break

        allowed_clean = [str(item).strip() for item in allowed_tools if str(item).strip()]
        if allowed_clean and "*" not in allowed_clean:
            if tool_lower not in {item.lower() for item in allowed_clean}:
                deny_reasons.append(
                    f"Tool '{tool}' is not in allowed_tools for {label} "
                    f"(allowed: {', '.join(allowed_clean)})."
                )

    if action == "network" and not allow_network:
        deny_reasons.append(
            f"Network access is denied by {label} (allow_network is disabled)."
        )

    if action in ("file_write", "file_delete", "file_read") and allowed_paths:
        path_value = _extract_path(payload)
        if path_value is not None and not _path_allowed(path_value, allowed_paths):
            deny_reasons.append(
                f"Path '{path_value}' is outside allowed_paths for {label}."
            )

    if not deny_reasons:
        if require_approval and action not in READ_ONLY_ACTIONS:
            approval_reasons.append(
                f"Approval is required by {label} for action '{action}'."
            )
        if action in ALWAYS_APPROVAL_ACTIONS:
            approval_reasons.append(
                f"Action type '{action}' always requires human approval."
            )

    if deny_reasons:
        decision = "deny"
        reasons = deny_reasons
    elif approval_reasons:
        decision = "require_approval"
        reasons = approval_reasons
    else:
        decision = "allow"
        reasons = [f"Allowed by {label}."]

    summary, digest = _payload_fingerprint(payload)
    latency_ms = int(round((time.perf_counter() - start) * 1000))
    decision_id = _insert_decision(
        actor=actor_name,
        action_type=action,
        tool_name=tool,
        payload_summary=summary,
        payload_hash=digest,
        decision=decision,
        reasons=reasons,
        task_id=task_id,
        policy_id=policy_id_value,
        latency_ms=latency_ms,
    )
    return {
        "decision": decision,
        "reasons": reasons,
        "policy_id": policy_id_value,
        "decision_id": decision_id,
    }


def evaluate_for_task(
    task_id: int,
    actor: str,
    action_type: str,
    tool_name: str = "",
    payload: Any = "",
) -> dict:
    """Evaluate an action in the context of a budgeted guard task.

    Denies immediately (and logs the deny) when the task is not active or a
    budget limit is exhausted. On allow / require_approval, consumes one turn
    and records a request timestamp.
    """
    if not isinstance(action_type, str) or not action_type.strip():
        raise GuardError("action_type is required.", code="invalid_input")
    task = get_task(task_id)
    if task is None:
        raise GuardError("Guard task not found.", code="not_found", status_code=404)

    budget = check_budget(task_id)
    if not budget["allowed"]:
        reasons = list(budget["reasons"]) or [
            f"Task '{task['name']}' is not allowed to execute actions."
        ]
        summary, digest = _payload_fingerprint(payload)
        decision_id = _insert_decision(
            actor=str(actor or "").strip() or "system",
            action_type=action_type.strip(),
            tool_name=str(tool_name or "").strip(),
            payload_summary=summary,
            payload_hash=digest,
            decision="deny",
            reasons=reasons,
            task_id=task_id,
            policy_id=task.get("policy_id"),
            latency_ms=0,
        )
        return {
            "decision": "deny",
            "reasons": reasons,
            "policy_id": task.get("policy_id"),
            "decision_id": decision_id,
            "budget": budget,
        }

    result = evaluate_action(
        actor=actor,
        action_type=action_type,
        tool_name=tool_name,
        payload=payload,
        task_id=task_id,
    )
    if result["decision"] in ("allow", "require_approval"):
        record_usage(task_id, turns=1)
        consume_request(task_id)
    result["budget"] = budget
    return result
