"""MCP server management API.

Local stdio MCP servers: user-configured commands, discovered tools,
approval-gated tool calls with audit trail. Server secrets (env values) are
never exposed through the API.
"""

from __future__ import annotations

import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, HTTPException, Query, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.db.session import get_connection, transaction
from app.services.mcp_client import (
    McpError,
    call_tool,
    format_tool_result,
    list_tools,
    resolve_env,
)

router = APIRouter()


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_json(raw: Any, default: Any) -> Any:
    if isinstance(raw, (list, dict)):
        return raw
    if not isinstance(raw, str):
        return default
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return default


def _row_to_dict(row) -> dict | None:
    if row is None:
        return None
    return {key: row[key] for key in row.keys()}


def _server_public(row) -> dict:
    """Serialize a server row without exposing env or secret values."""
    result = _row_to_dict(row)
    if result is None:
        return None
    result["enabled"] = bool(result.get("enabled"))
    result["requires_approval"] = bool(result.get("requires_approval"))
    result["tools"] = _parse_json(result.get("tools"), [])
    # env_keys: names only, never values
    env_raw = _parse_json(result.get("env"), {})
    result["env_keys"] = list(env_raw.keys()) if isinstance(env_raw, dict) else []
    # secret_refs: mapping env var -> secret name (names only, never values)
    result["secret_refs"] = (
        _parse_json(result.get("secret_refs"), {})
        if isinstance(_parse_json(result.get("secret_refs"), {}), dict)
        else {}
    )
    # Drop raw env (values) from public representation.
    result.pop("env", None)
    return result


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------


class ServerCreate(BaseModel):
    name: str = Field(..., description="Unique server display name")
    description: str = Field("", description="Server description")
    command: str = Field(..., description="Local command to run the MCP server")
    args: list[str] = Field(default_factory=list, description="Command arguments")
    env: dict[str, str] = Field(default_factory=dict, description="Plain environment variables (values are sensitive)")
    secret_refs: dict[str, str] = Field(
        default_factory=dict,
        description="Mapping of ENV_VAR -> vault secret name",
    )
    enabled: bool = Field(True, description="Whether the server can be connected")
    requires_approval: bool = Field(
        True, description="Whether tool calls require explicit approval"
    )


class ServerUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    command: str | None = None
    args: list[str] | None = None
    env: dict[str, str] | None = None
    secret_refs: dict[str, str] | None = None
    enabled: bool | None = None
    requires_approval: bool | None = None


class ToolCallCreate(BaseModel):
    tool_name: str = Field(..., description="MCP tool name to call")
    arguments: dict[str, Any] = Field(default_factory=dict, description="Tool arguments")
    confirm: bool = Field(
        False, description="Client-side acknowledgement that the call may have side effects"
    )


# ---------------------------------------------------------------------------
# Servers
# ---------------------------------------------------------------------------


@router.get("/mcp/servers", summary="List MCP servers")
def list_servers() -> dict[str, Any]:
    conn = get_connection()
    rows = conn.execute(
        """
        SELECT * FROM mcp_servers
        ORDER BY name COLLATE NOCASE ASC
        """
    ).fetchall()
    servers = [_server_public(row) for row in rows]
    return {"servers": servers, "total": len(servers)}


@router.post(
    "/mcp/servers",
    status_code=status.HTTP_201_CREATED,
    summary="Create an MCP server",
)
def create_server(payload: ServerCreate) -> dict[str, Any]:
    name = (payload.name or "").strip()
    if not name:
        raise HTTPException(
            status_code=400,
            detail={"detail": "Server name is required.", "type": "invalid_input"},
        )
    command = (payload.command or "").strip()
    if not command:
        raise HTTPException(
            status_code=400,
            detail={"detail": "Command is required.", "type": "invalid_input"},
        )

    # Validate env values are strings.
    for key, value in (payload.env or {}).items():
        if not isinstance(value, str):
            raise HTTPException(
                status_code=400,
                detail={
                    "detail": f"Environment variable '{key}' must be a string.",
                    "type": "invalid_input",
                },
            )
    # Validate secret_refs keys/values are non-empty strings.
    for key, value in (payload.secret_refs or {}).items():
        if not isinstance(key, str) or not key.strip():
            raise HTTPException(
                status_code=400,
                detail={"detail": "Secret ref keys must be non-empty strings.", "type": "invalid_input"},
            )
        if not isinstance(value, str) or not value.strip():
            raise HTTPException(
                status_code=400,
                detail={"detail": "Secret ref values must be non-empty strings.", "type": "invalid_input"},
            )

    conn = get_connection()
    duplicate = conn.execute(
        "SELECT id FROM mcp_servers WHERE name = ?", (name,)
    ).fetchone()
    if duplicate is not None:
        raise HTTPException(
            status_code=409,
            detail={"detail": f"MCP server '{name}' already exists.", "type": "conflict"},
        )

    now = _utc_now()
    with transaction() as txn:
        cur = txn.execute(
            """
            INSERT INTO mcp_servers
                (name, description, command, args, env, secret_refs, enabled,
                 requires_approval, status, tools, last_error, last_connected_at,
                 created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'disconnected', '[]', '', NULL, ?, ?)
            """,
            (
                name,
                payload.description,
                command,
                json.dumps(payload.args),
                json.dumps(payload.env),
                json.dumps(payload.secret_refs),
                1 if payload.enabled else 0,
                1 if payload.requires_approval else 0,
                now,
                now,
            ),
        )
        server_id = cur.lastrowid
    row = conn.execute(
        "SELECT * FROM mcp_servers WHERE id = ?", (server_id,)
    ).fetchone()
    return _server_public(row)


@router.patch("/mcp/servers/{server_id}", summary="Update an MCP server")
def update_server(server_id: int, payload: ServerUpdate) -> dict[str, Any]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM mcp_servers WHERE id = ?", (server_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "MCP server not found.", "type": "not_found"},
        )

    updates: dict[str, Any] = dict(payload.model_dump(exclude_unset=True))

    # Validate env values if provided.
    if "env" in updates:
        for key, value in updates["env"].items():
            if not isinstance(value, str):
                raise HTTPException(
                    status_code=400,
                    detail={
                        "detail": f"Environment variable '{key}' must be a string.",
                        "type": "invalid_input",
                    },
                )
    if "secret_refs" in updates:
        for key, value in updates["secret_refs"].items():
            if not isinstance(key, str) or not key.strip():
                raise HTTPException(
                    status_code=400,
                    detail={"detail": "Secret ref keys must be non-empty strings.", "type": "invalid_input"},
                )
            if not isinstance(value, str) or not value.strip():
                raise HTTPException(
                    status_code=400,
                    detail={"detail": "Secret ref values must be non-empty strings.", "type": "invalid_input"},
                )

    reset_fields = {"command", "args", "env", "secret_refs"}
    status_reset = any(field in updates for field in reset_fields)

    set_clauses: list[str] = []
    values: list[Any] = []
    for field in ("name", "description", "command", "args", "env", "secret_refs",
                  "enabled", "requires_approval"):
        if field in updates:
            value = updates[field]
            if field in ("args", "env", "secret_refs"):
                value = json.dumps(value)
            elif field in ("enabled", "requires_approval"):
                value = 1 if value else 0
            set_clauses.append(f"{field} = ?")
            values.append(value)

    if status_reset:
        set_clauses.append("status = 'disconnected'")
        set_clauses.append("tools = '[]'")
        set_clauses.append("last_error = ''")

    if not set_clauses:
        return _server_public(row)

    set_clauses.append("updated_at = ?")
    values.append(_utc_now())
    values.append(server_id)

    with transaction() as txn:
        txn.execute(
            f"UPDATE mcp_servers SET {', '.join(set_clauses)} WHERE id = ?",
            values,
        )
    updated = conn.execute(
        "SELECT * FROM mcp_servers WHERE id = ?", (server_id,)
    ).fetchone()
    return _server_public(updated)


@router.delete("/mcp/servers/{server_id}", summary="Delete an MCP server")
def delete_server(server_id: int) -> dict[str, Any]:
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM mcp_servers WHERE id = ?", (server_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "MCP server not found.", "type": "not_found"},
        )
    with transaction() as txn:
        txn.execute("DELETE FROM mcp_servers WHERE id = ?", (server_id,))
    return {"deleted": True}


@router.post("/mcp/servers/{server_id}/connect", summary="Connect to an MCP server")
async def connect_server(server_id: int) -> dict[str, Any]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM mcp_servers WHERE id = ?", (server_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "MCP server not found.", "type": "not_found"},
        )
    if not bool(row["enabled"]):
        raise HTTPException(
            status_code=400,
            detail={"detail": "MCP server is disabled.", "type": "server_disabled"},
        )

    command = row["command"]
    args = _parse_json(row["args"], [])
    env = _parse_json(row["env"], {})
    secret_refs = _parse_json(row["secret_refs"], {})

    # Resolve env (lazy vault import inside resolve_env).
    try:
        resolved_env = resolve_env(env, secret_refs)
    except McpError as exc:
        if exc.code == "missing_secret":
            raise HTTPException(
                status_code=400,
                detail={"detail": exc.message, "type": exc.code},
            ) from exc
        if exc.code == "vault_unavailable":
            raise HTTPException(
                status_code=502,
                detail={"detail": exc.message, "type": exc.code},
            ) from exc
        raise HTTPException(
            status_code=502,
            detail={"detail": exc.message, "type": exc.code},
        ) from exc

    try:
        tools = await list_tools(command, args, resolved_env, timeout=20.0)
    except McpError as exc:
        now = _utc_now()
        with transaction() as txn:
            txn.execute(
                """
                UPDATE mcp_servers
                SET status = 'error', last_error = ?, updated_at = ?
                WHERE id = ?
                """,
                (exc.message, now, server_id),
            )
        raise HTTPException(
            status_code=502,
            detail={"detail": exc.message, "type": "mcp_error"},
        ) from exc

    now = _utc_now()
    tools_json = json.dumps(tools)
    with transaction() as txn:
        txn.execute(
            """
            UPDATE mcp_servers
            SET status = 'connected', tools = ?, last_error = '',
                last_connected_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (tools_json, now, now, server_id),
        )
    updated = conn.execute(
        "SELECT * FROM mcp_servers WHERE id = ?", (server_id,)
    ).fetchone()
    return _server_public(updated)


@router.get("/mcp/servers/{server_id}/tools", summary="List discovered tools for a server")
def get_server_tools(server_id: int) -> dict[str, Any]:
    conn = get_connection()
    row = conn.execute(
        "SELECT status, tools, last_error FROM mcp_servers WHERE id = ?",
        (server_id,),
    ).fetchone()
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "MCP server not found.", "type": "not_found"},
        )
    return {
        "tools": _parse_json(row["tools"], []),
        "status": row["status"],
        "last_error": row["last_error"] or "",
    }


# ---------------------------------------------------------------------------
# Tool calls
# ---------------------------------------------------------------------------


@router.post("/mcp/servers/{server_id}/call", summary="Call an MCP tool")
async def call_server_tool(server_id: int, payload: ToolCallCreate) -> dict[str, Any]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM mcp_servers WHERE id = ?", (server_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "MCP server not found.", "type": "not_found"},
        )
    if not bool(row["enabled"]):
        raise HTTPException(
            status_code=400,
            detail={"detail": "MCP server is disabled.", "type": "server_disabled"},
        )

    tools = _parse_json(row["tools"], [])
    if not tools:
        raise HTTPException(
            status_code=400,
            detail={
                "detail": "Connect the server first to discover tools.",
                "type": "not_connected",
            },
        )
    tool_names = [t.get("name") for t in tools if isinstance(t, dict)]
    if payload.tool_name not in tool_names:
        raise HTTPException(
            status_code=400,
            detail={
                "detail": f"Unknown tool '{payload.tool_name}'. Connect/refresh to discover tools.",
                "type": "unknown_tool",
            },
        )

    arguments = payload.arguments or {}
    args_json = json.dumps(arguments, sort_keys=True)
    args_summary = args_json[:200]
    args_hash = hashlib.sha256(args_json.encode("utf-8")).hexdigest()
    now = _utc_now()
    requires_approval = bool(row["requires_approval"])

    if requires_approval:
        # Insert pending approval call + guard decision (require_approval).
        with transaction() as txn:
            cur = txn.execute(
                """
                INSERT INTO mcp_tool_calls
                    (server_id, tool_name, arguments, status, result, error,
                     approved_at, executed_at, completed_at, created_at, updated_at)
                VALUES (?, ?, ?, 'pending_approval', '', '', NULL, NULL, NULL, ?, ?)
                """,
                (server_id, payload.tool_name, args_json, now, now),
            )
            call_id = cur.lastrowid
            txn.execute(
                """
                INSERT INTO guard_decisions
                    (task_id, policy_id, actor, action_type, tool_name,
                     payload_summary, payload_hash, decision, reasons,
                     latency_ms, created_at)
                VALUES (NULL, NULL, 'mcp', 'mcp_call', ?, ?, ?, 'require_approval', ?, 0, ?)
                """,
                (
                    f"{row['name']}:{payload.tool_name}",
                    args_summary,
                    args_hash,
                    json.dumps(["MCP server requires explicit approval"]),
                    now,
                ),
            )
        call_row = conn.execute(
            "SELECT * FROM mcp_tool_calls WHERE id = ?", (call_id,)
        ).fetchone()
        return JSONResponse(content=_call_from_row(call_row), status_code=202)

    # No approval required: insert approved row, execute now.
    with transaction() as txn:
        cur = txn.execute(
            """
            INSERT INTO mcp_tool_calls
                (server_id, tool_name, arguments, status, result, error,
                 approved_at, executed_at, completed_at, created_at, updated_at)
            VALUES (?, ?, ?, 'approved', '', '', ?, ?, NULL, ?, ?)
            """,
            (server_id, payload.tool_name, args_json, now, now, now, now),
        )
        call_id = cur.lastrowid
    return await _execute_tool_call(
        conn, call_id, row, payload.tool_name, arguments
    )


async def _execute_tool_call(
    conn: sqlite3.Connection,
    call_id: int,
    server_row: sqlite3.Row,
    tool_name: str,
    arguments: dict[str, Any],
) -> dict[str, Any]:
    """Execute a tool call end-to-end (fresh handshake), persist result against call_id."""
    server_id = int(server_row["id"])

    command = server_row["command"]
    args = _parse_json(server_row["args"], [])
    env = _parse_json(server_row["env"], {})
    secret_refs = _parse_json(server_row["secret_refs"], {})

    try:
        resolved_env = resolve_env(env, secret_refs)
    except McpError as exc:
        completed = _utc_now()
        with transaction() as txn:
            txn.execute(
                """
                UPDATE mcp_tool_calls
                SET status = 'failed', error = ?, completed_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (exc.message[:1000], completed, completed, call_id),
            )
            txn.execute(
                """
                INSERT INTO guard_decisions
                    (task_id, policy_id, actor, action_type, tool_name,
                     payload_summary, payload_hash, decision, reasons,
                     latency_ms, created_at)
                VALUES (NULL, NULL, 'mcp', 'mcp_call', ?, ?, ?, 'deny', ?, 0, ?)
                """,
                (
                    f"{server_row['name']}:{tool_name}",
                    str(arguments)[:200],
                    hashlib.sha256(json.dumps(arguments, sort_keys=True).encode("utf-8")).hexdigest(),
                    json.dumps([f"Vault error: {exc.code}"]),
                    completed,
                ),
            )
        raise HTTPException(
            status_code=502,
            detail={"detail": exc.message, "type": exc.code},
        ) from exc

    try:
        result = await call_tool(
            command, args, resolved_env, tool_name, arguments, timeout=60.0
        )
        formatted = format_tool_result(result)
        completed = _utc_now()
        with transaction() as txn:
            txn.execute(
                """
                UPDATE mcp_tool_calls
                SET status = 'completed', result = ?, error = '',
                    approved_at = COALESCE(approved_at, ?), executed_at = ?,
                    completed_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (formatted, _utc_now(), _utc_now(), completed, completed, call_id),
            )
            txn.execute(
                """
                INSERT INTO guard_decisions
                    (task_id, policy_id, actor, action_type, tool_name,
                     payload_summary, payload_hash, decision, reasons,
                     latency_ms, created_at)
                VALUES (NULL, NULL, 'mcp', 'mcp_call', ?, ?, ?, 'allow', ?, 0, ?)
                """,
                (
                    f"{server_row['name']}:{tool_name}",
                    str(arguments)[:200],
                    hashlib.sha256(json.dumps(arguments, sort_keys=True).encode("utf-8")).hexdigest(),
                    json.dumps(["MCP tool call executed"]),
                    completed,
                ),
            )
        call_row = conn.execute(
            "SELECT * FROM mcp_tool_calls WHERE id = ?", (call_id,)
        ).fetchone()
        return _call_from_row(call_row)
    except McpError as exc:
        completed = _utc_now()
        error_message = exc.message[:1000]
        with transaction() as txn:
            txn.execute(
                """
                UPDATE mcp_tool_calls
                SET status = 'failed', error = ?, completed_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (error_message, completed, completed, call_id),
            )
            txn.execute(
                """
                INSERT INTO guard_decisions
                    (task_id, policy_id, actor, action_type, tool_name,
                     payload_summary, payload_hash, decision, reasons,
                     latency_ms, created_at)
                VALUES (NULL, NULL, 'mcp', 'mcp_call', ?, ?, ?, 'deny', ?, 0, ?)
                """,
                (
                    f"{server_row['name']}:{tool_name}",
                    str(arguments)[:200],
                    hashlib.sha256(json.dumps(arguments, sort_keys=True).encode("utf-8")).hexdigest(),
                    json.dumps([f"MCP error: {exc.code}"]),
                    completed,
                ),
            )
        call_row = conn.execute(
            "SELECT * FROM mcp_tool_calls WHERE id = ?", (call_id,)
        ).fetchone()
        return _call_from_row(call_row)


def _call_from_row(row: sqlite3.Row | None) -> dict | None:
    if row is None:
        return None
    result = _row_to_dict(row)
    result["arguments"] = _parse_json(result.get("arguments"), {})
    return result


@router.get("/mcp/calls", summary="List MCP tool calls")
def list_calls(
    server_id: int | None = Query(None),
    status_filter: str | None = Query(None, alias="status"),
    limit: int = Query(50, ge=1, le=500),
) -> dict[str, Any]:
    conn = get_connection()
    conditions: list[str] = []
    params: list[Any] = []
    if server_id is not None:
        conditions.append("server_id = ?")
        params.append(server_id)
    if status_filter is not None:
        conditions.append("c.status = ?")
        params.append(status_filter)
    where = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    params.append(limit)
    rows = conn.execute(
        f"""
        SELECT c.*, s.name AS server_name
        FROM mcp_tool_calls c
        LEFT JOIN mcp_servers s ON s.id = c.server_id
        {where}
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT ?
        """,
        params,
    ).fetchall()
    calls = [_call_from_row(row) for row in rows]
    # total count
    count_params = list(params[:-1])
    total_row = conn.execute(
        f"SELECT COUNT(*) FROM mcp_tool_calls c {where}", count_params
    ).fetchone()
    total = int(total_row[0]) if total_row else 0
    return {"calls": calls, "total": total}


@router.get("/mcp/calls/{call_id}", summary="Get an MCP tool call")
def get_call(call_id: int) -> dict[str, Any]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM mcp_tool_calls WHERE id = ?", (call_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "MCP tool call not found.", "type": "not_found"},
        )
    return _call_from_row(row)


@router.post("/mcp/calls/{call_id}/approve", summary="Approve a pending MCP tool call")
async def approve_call(call_id: int) -> dict[str, Any]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM mcp_tool_calls WHERE id = ?", (call_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "MCP tool call not found.", "type": "not_found"},
        )
    if row["status"] != "pending_approval":
        raise HTTPException(
            status_code=409,
            detail={
                "detail": f"Call is '{row['status']}', only pending_approval calls can be approved.",
                "type": "invalid_transition",
            },
        )

    server_row = conn.execute(
        "SELECT * FROM mcp_servers WHERE id = ?", (row["server_id"],)
    ).fetchone()
    if server_row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "MCP server not found.", "type": "not_found"},
        )
    if not bool(server_row["enabled"]):
        raise HTTPException(
            status_code=400,
            detail={"detail": "MCP server is disabled.", "type": "server_disabled"},
        )

    arguments = _parse_json(row["arguments"], {})

    return await _execute_tool_call(
        conn, call_id, server_row, row["tool_name"], arguments
    )


@router.post("/mcp/calls/{call_id}/deny", summary="Deny a pending MCP tool call")
def deny_call(call_id: int) -> dict[str, Any]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM mcp_tool_calls WHERE id = ?", (call_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "MCP tool call not found.", "type": "not_found"},
        )
    if row["status"] != "pending_approval":
        raise HTTPException(
            status_code=409,
            detail={
                "detail": f"Call is '{row['status']}', only pending_approval calls can be denied.",
                "type": "invalid_transition",
            },
        )

    now = _utc_now()
    arguments = _parse_json(row["arguments"], {})
    args_hash = hashlib.sha256(
        json.dumps(arguments, sort_keys=True).encode("utf-8")
    ).hexdigest()
    with transaction() as txn:
        txn.execute(
            "UPDATE mcp_tool_calls SET status = 'denied', updated_at = ? WHERE id = ?",
            (now, call_id),
        )
        txn.execute(
            """
            INSERT INTO guard_decisions
                (task_id, policy_id, actor, action_type, tool_name,
                 payload_summary, payload_hash, decision, reasons,
                 latency_ms, created_at)
            VALUES (NULL, NULL, 'mcp', 'mcp_call', ?, ?, ?, 'deny', ?, 0, ?)
            """,
            (
                row["tool_name"],
                str(arguments)[:200],
                args_hash,
                json.dumps(["Denied by user"]),
                now,
            ),
        )
    updated = conn.execute(
        "SELECT * FROM mcp_tool_calls WHERE id = ?", (call_id,)
    ).fetchone()
    return _call_from_row(updated)


@router.post("/mcp/calls/{call_id}/cancel", summary="Cancel a pending/approved MCP tool call")
def cancel_call(call_id: int) -> dict[str, Any]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM mcp_tool_calls WHERE id = ?", (call_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "MCP tool call not found.", "type": "not_found"},
        )
    if row["status"] not in ("pending_approval", "approved"):
        raise HTTPException(
            status_code=409,
            detail={
                "detail": f"Call is '{row['status']}', only pending_approval or approved calls can be cancelled.",
                "type": "invalid_transition",
            },
        )
    now = _utc_now()
    with transaction() as txn:
        txn.execute(
            "UPDATE mcp_tool_calls SET status = 'cancelled', updated_at = ? WHERE id = ?",
            (now, call_id),
        )
    updated = conn.execute(
        "SELECT * FROM mcp_tool_calls WHERE id = ?", (call_id,)
    ).fetchone()
    return _call_from_row(updated)
