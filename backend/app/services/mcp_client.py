"""Local MCP (Model Context Protocol) stdio client.

Speaks JSON-RPC 2.0 over newline-delimited stdin/stdout to locally installed
MCP servers. Each session spawns a short-lived subprocess, performs one
initialize handshake plus a list of sequential requests, then tears the
process down. Servers are launched only on explicit connect/call - never at
create time - and all tool calls are approval-gated by the API layer.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
from typing import Any


class McpError(Exception):
    """Structured MCP client error.

    Attributes:
        message: Human-readable error message (never contains secret values).
        code: Machine-readable error code (e.g. ``timeout``, ``missing_secret``,
            ``protocol_error``, ``spawn_error``).
    """

    def __init__(self, message: str, code: str = "mcp_error") -> None:
        super().__init__(message)
        self.message = message
        self.code = code


_MAX_LINE_BYTES = 4 * 1024 * 1024
_INITIALIZE_TIMEOUT = 20.0


def _is_windows_batch(command: str) -> bool:
    lower = command.lower()
    return lower.endswith(".cmd") or lower.endswith(".bat")


def _build_argv(command: str, args: list[str]) -> list[str]:
    """Build the argv list for spawning the server command.

    On Windows, batch scripts (.cmd/.bat) are wrapped with ``cmd.exe /c`` so
    they execute correctly while still passing arguments positionally (argv
    list, never a shell string).
    """
    if sys.platform == "win32" and _is_windows_batch(command):
        return ["cmd.exe", "/c", command, *args]
    return [command, *args]


async def _read_line(
    reader: asyncio.StreamReader | None,
    deadline: float,
) -> str | None:
    """Read one newline-delimited line, enforcing the overall deadline and a
    4MB per-line cap. Skips empty/non-JSON log lines by returning them raw;
    callers decide what to do with non-JSON content."""
    if reader is None:
        return None
    remaining = deadline - asyncio.get_event_loop().time()
    if remaining <= 0:
        return None
    try:
        raw = await asyncio.wait_for(reader.readline(), timeout=remaining)
    except asyncio.TimeoutError:
        return None
    if not raw:
        return None
    if len(raw) > _MAX_LINE_BYTES:
        raise McpError(
            "MCP server output line exceeded 4MB guard", code="protocol_error"
        )
    return raw.decode("utf-8", errors="replace").rstrip("\r\n")


async def _perform_session(
    command: str,
    args: list[str],
    env: dict[str, str],
    requests: list[dict],
    timeout: float = 20.0,
) -> dict[int, dict]:
    """Spawn an MCP stdio server, handshake, run requests, return {id: response}.

    ``requests`` is a list of JSON-RPC request dicts (each must contain
    ``jsonrpc``, ``method`` and ``id``). They are sent sequentially after the
    initialize handshake, one response awaited before the next is sent.

    The subprocess is always cleaned up (stdin closed, terminate then kill
    after 2s grace, reaped) even when exceptions occur.
    """
    argv = _build_argv(command, args)
    env = _build_env(env)

    proc = None
    responses: dict[int, dict] = {}
    try:
        proc = await asyncio.create_subprocess_exec(
            *argv,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=env,
        )

        stdin = proc.stdin
        stdout = proc.stdout
        stderr = proc.stderr
        if stdin is None or stdout is None or stderr is None:
            raise McpError("Failed to open MCP server stdio pipes", code="spawn_error")

        loop = asyncio.get_event_loop()
        deadline = loop.time() + timeout

        # --- initialize handshake (id=1) -----------------------------------
        initialize = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": {"name": "elevyn.log", "version": "0.1.0"},
            },
        }
        await _send(stdin, initialize)
        init_response = await _await_response(stdout, 1, deadline)
        if init_response is None:
            stderr_tail = await _drain_stderr(stderr)
            if loop.time() >= deadline:
                raise McpError(
                    f"MCP server timed out after {timeout}s", code="timeout"
                )
            raise McpError(
                f"MCP server did not respond to initialize (stderr: {stderr_tail})",
                code="protocol_error",
            )
        if _is_error_response(init_response):
            err = init_response.get("error", {})
            message = err.get("message", "initialize failed") if isinstance(err, dict) else str(err)
            raise McpError(str(message), code="protocol_error")
        responses[1] = init_response

        # --- notifications/initialized -------------------------------------
        initialized = {
            "jsonrpc": "2.0",
            "method": "notifications/initialized",
        }
        await _send(stdin, initialized)

        # --- user requests (id = 2, 3, ...) --------------------------------
        next_id = 2
        for request in requests:
            request["jsonrpc"] = "2.0"
            request["id"] = next_id
            await _send(stdin, request)
            response = await _await_response(stdout, next_id, deadline)
            if response is None:
                stderr_tail = await _drain_stderr(stderr)
                if loop.time() >= deadline:
                    raise McpError(
                        f"MCP server timed out after {timeout}s", code="timeout"
                    )
                raise McpError(
                    f"MCP server did not respond to {request.get('method')} "
                    f"(stderr: {stderr_tail})",
                    code="protocol_error",
                )
            if _is_error_response(response):
                err = response.get("error", {})
                message = err.get("message", "request failed") if isinstance(err, dict) else str(err)
                raise McpError(str(message), code="mcp_request_error")
            responses[next_id] = response
            next_id += 1

        return responses
    except asyncio.TimeoutError:
        raise McpError(
            f"MCP server timed out after {timeout}s", code="timeout"
        ) from None
    except McpError:
        raise
    except OSError as exc:
        raise McpError(f"Failed to spawn MCP server '{command}': {exc}", code="spawn_error") from exc
    except Exception as exc:  # noqa: BLE001 - honest cleanup below
        raise McpError(f"MCP session failed: {exc}", code="mcp_error") from exc
    finally:
        if proc is not None:
            await _terminate_process(proc)


def _build_env(env_overrides: dict[str, str]) -> dict[str, str]:
    env = os.environ.copy()
    for key, value in (env_overrides or {}).items():
        env[key] = str(value)
    return env


async def _send(stdin: asyncio.streams.StreamWriter, message: dict) -> None:
    line = json.dumps(message, ensure_ascii=False) + "\n"
    stdin.write(line.encode("utf-8"))
    await stdin.drain()


async def _await_response(
    reader: asyncio.streams.StreamReader,
    wanted_id: int,
    deadline: float,
) -> dict | None:
    """Read lines until a JSON-RPC response with ``wanted_id`` arrives.

    Non-JSON stdout log lines are skipped. Notifications (no ``id`` or
    ``id`` that does not match) are ignored. Returns None on EOF or timeout.
    """
    while True:
        remaining = deadline - asyncio.get_event_loop().time()
        if remaining <= 0:
            return None
        try:
            line = await asyncio.wait_for(
                reader.readline(), timeout=min(remaining, 5.0)
            )
        except asyncio.TimeoutError:
            return None
        if not line:
            return None
        if len(line) > _MAX_LINE_BYTES:
            continue  # skip oversized log line
        text = line.decode("utf-8", errors="replace").strip()
        if not text:
            continue
        try:
            message = json.loads(text)
        except (ValueError, TypeError):
            # Non-JSON stdout line (server log output): skip.
            continue
        if not isinstance(message, dict):
            continue
        # Ignore notifications (no id) and unrelated responses.
        if message.get("id") != wanted_id:
            continue
        return message


async def _drain_stderr(stderr: asyncio.streams.StreamReader) -> str:
    """Best-effort tail of stderr for error diagnostics (non-blocking)."""
    chunks: list[str] = []
    try:
        while True:
            try:
                line = await asyncio.wait_for(stderr.readline(), timeout=0.5)
            except asyncio.TimeoutError:
                break
            if not line:
                break
            chunks.append(line.decode("utf-8", errors="replace").rstrip("\r\n"))
            if len(chunks) > 20:
                break
    except Exception:  # noqa: BLE001 - best effort only
        pass
    return " | ".join(chunks[-10:])[:1000]


async def _terminate_process(proc: asyncio.subprocess.Process) -> None:
    """Close stdin, terminate, wait 2s grace then kill; always reap."""
    try:
        if proc.stdin is not None:
            try:
                proc.stdin.close()
                await proc.stdin.wait_closed()
            except Exception:  # noqa: BLE001
                pass
    except Exception:  # noqa: BLE001
        pass
    try:
        proc.terminate()
    except Exception:  # noqa: BLE001
        pass
    try:
        await asyncio.wait_for(proc.wait(), timeout=2.0)
    except asyncio.TimeoutError:
        try:
            proc.kill()
        except Exception:  # noqa: BLE001
            pass
        try:
            await proc.wait()
        except Exception:  # noqa: BLE001
            pass


def _is_error_response(message: dict) -> bool:
    return "error" in message and isinstance(message.get("error"), dict)


# ---------------------------------------------------------------------------
# High-level helpers
# ---------------------------------------------------------------------------


async def list_tools(
    command: str,
    args: list[str],
    env: dict[str, str],
    timeout: float = 20.0,
) -> list[dict]:
    """Discover tools exposed by an MCP server.

    Performs initialize + tools/list (id=2). Returns a normalized list of
    ``{name, description, inputSchema}`` dicts.
    """
    requests = [
        {"method": "tools/list", "params": {}}
    ]
    responses = await _perform_session(command, args, env, requests, timeout=timeout)
    response = responses.get(2)
    if response is None:
        raise McpError("No tools/list response from MCP server", code="protocol_error")
    result = response.get("result")
    if not isinstance(result, dict):
        raise McpError("Invalid tools/list result from MCP server", code="protocol_error")
    tools_raw = result.get("tools")
    if not isinstance(tools_raw, list):
        return []
    tools: list[dict] = []
    for item in tools_raw:
        if not isinstance(item, dict):
            continue
        name = item.get("name")
        if not isinstance(name, str) or not name:
            continue
        input_schema = item.get("inputSchema")
        if input_schema is None:
            input_schema = {}
        if not isinstance(input_schema, dict):
            input_schema = {}
        tools.append(
            {
                "name": name,
                "description": item.get("description") or "",
                "inputSchema": input_schema,
            }
        )
    return tools


async def call_tool(
    command: str,
    args: list[str],
    env: dict[str, str],
    tool_name: str,
    arguments: dict,
    timeout: float = 60.0,
) -> dict:
    """Call a single MCP tool.

    Performs initialize + tools/call (id=2). Returns the raw result dict.
    """
    requests = [
        {
            "method": "tools/call",
            "params": {"name": tool_name, "arguments": arguments or {}},
        }
    ]
    responses = await _perform_session(
        command, args, env, requests, timeout=timeout
    )
    response = responses.get(2)
    if response is None:
        raise McpError("No tools/call response from MCP server", code="protocol_error")
    result = response.get("result")
    if not isinstance(result, dict):
        raise McpError("Invalid tools/call result from MCP server", code="protocol_error")
    return result


def format_tool_result(result: dict) -> str:
    """Produce a readable text summary of a tools/call result, truncated at 200KB.

    Content items of type ``text`` are emitted inline; image/resource items are
    emitted as JSON descriptors. ``isError`` is reflected in a leading marker.
    """
    if not isinstance(result, dict):
        return str(result)
    is_error = bool(result.get("isError", False))
    content = result.get("content")
    lines: list[str] = []
    if is_error:
        lines.append("[tool error]")
    if isinstance(content, list):
        for item in content:
            if not isinstance(item, dict):
                continue
            kind = item.get("type")
            if kind == "text":
                text = item.get("text")
                if isinstance(text, str):
                    lines.append(text)
            else:
                descriptor = {k: v for k, v in item.items() if k != "data"}
                lines.append(json.dumps(descriptor, ensure_ascii=False))
    if not lines:
        # Fallback: serialize the whole result (minus giant data fields).
        lines.append(json.dumps(result, ensure_ascii=False))
    text = "\n".join(lines)
    limit = 200_000
    if len(text) > limit:
        text = text[: max(0, limit - 24)] + "\n...[truncated]"
    return text


def resolve_env(
    env: dict[str, str],
    secret_refs: dict[str, str],
) -> dict[str, str]:
    """Resolve environment variables for an MCP server.

    Plain ``env`` values are string-cast and included as-is. For each entry in
    ``secret_refs`` (``ENV_VAR -> vault_secret_name``), the secret is fetched
    lazily from ``app.services.secrets_vault``. The resolved value is never
    included in errors or logs.
    """
    resolved: dict[str, str] = {}
    for key, value in (env or {}).items():
        resolved[str(key)] = str(value)

    from app.services import secrets_vault  # lazy import per vault contract

    if not hasattr(secrets_vault, "get_secret") or not hasattr(
        secrets_vault, "is_os_encryption_available"
    ):
        raise McpError("Secrets vault is unavailable", code="vault_unavailable")

    for env_var, secret_name in (secret_refs or {}).items():
        env_var = str(env_var)
        secret_name = str(secret_name)
        try:
            value = secrets_vault.get_secret(secret_name)
        except Exception as exc:  # noqa: BLE001 - vault backend failure
            raise McpError(
                f"Vault error reading secret for {env_var}: {exc}",
                code="vault_error",
            ) from exc
        if value is None:
            raise McpError(
                f"Vault secret '{secret_name}' for {env_var} was not found",
                code="missing_secret",
            )
        resolved[env_var] = value
    return resolved
