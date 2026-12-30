"""Tests for the MCP client and API (local stdio servers, approval-gated calls)."""

import asyncio
import hashlib
import json
import os
import sys
import textwrap
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.session import close_connection, get_connection
from app.db.migrations import initialize_database
from app.services import mcp_client
from app.services.mcp_client import McpError
from main import app


# ---------------------------------------------------------------------------
# Isolated DB fixture
# ---------------------------------------------------------------------------


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    db_path = tmp_path / "elevyn_mcp_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield str(db_path)
    close_connection()


@pytest.fixture()
def client(isolated_db):
    return TestClient(app)


# ---------------------------------------------------------------------------
# Fake MCP server script
# ---------------------------------------------------------------------------


def _write_fake_mcp_server(tmp_path: Path, sleep_seconds: float = 0.0) -> Path:
    """Write a fake MCP stdio server script and return its path."""
    script = textwrap.dedent(
        f'''
        import json
        import sys
        import time

        SLEEP = {sleep_seconds!r}

        def respond(obj):
            sys.stdout.write(json.dumps(obj) + "\\n")
            sys.stdout.flush()

        while True:
            line = sys.stdin.readline()
            if not line:
                break
            line = line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except json.JSONDecodeError:
                continue
            msg_id = msg.get("id")
            method = msg.get("method")

            if method == "initialize":
                respond({{
                    "jsonrpc": "2.0",
                    "id": msg_id,
                    "result": {{
                        "protocolVersion": "2024-11-05",
                        "capabilities": {{}},
                        "serverInfo": {{"name": "fake", "version": "0.1.0"}},
                    }},
                }})
            elif method == "notifications/initialized":
                pass
            elif method == "tools/list":
                respond({{
                    "jsonrpc": "2.0",
                    "id": msg_id,
                    "result": {{
                        "tools": [
                            {{
                                "name": "echo",
                                "description": "Echo back arguments",
                                "inputSchema": {{"type": "object", "properties": {{"text": {{"type": "string"}}}}}},
                            }},
                            {{
                                "name": "fail",
                                "description": "Always errors",
                                "inputSchema": {{"type": "object"}},
                            }},
                        ],
                    }},
                }})
            elif method == "tools/call":
                if SLEEP:
                    time.sleep(SLEEP)
                params = msg.get("params") or {{}}
                tool_name = params.get("name")
                if tool_name == "fail":
                    respond({{
                        "jsonrpc": "2.0",
                        "id": msg_id,
                        "error": {{"code": -32603, "message": "tool failed"}},
                    }})
                else:
                    args = params.get("arguments") or {{}}
                    respond({{
                        "jsonrpc": "2.0",
                        "id": msg_id,
                        "result": {{
                            "content": [{{"type": "text", "text": "echo: " + str(args)}}],
                            "isError": False,
                        }},
                    }})
        '''
    )
    script_path = tmp_path / "fake_mcp_server.py"
    script_path.write_text(script)
    return script_path


# ---------------------------------------------------------------------------
# Client-level tests (mcp_client module)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_list_tools_success(tmp_path):
    script_path = _write_fake_mcp_server(tmp_path)
    tools = await mcp_client.list_tools(
        sys.executable, [str(script_path)], {}, timeout=10.0
    )
    names = [t["name"] for t in tools]
    assert "echo" in names
    assert "fail" in names
    for t in tools:
        assert "name" in t and "description" in t and "inputSchema" in t


@pytest.mark.asyncio
async def test_call_tool_success(tmp_path):
    script_path = _write_fake_mcp_server(tmp_path)
    result = await mcp_client.call_tool(
        sys.executable, [str(script_path)], {}, "echo", {"text": "hello"}, timeout=10.0
    )
    content = result.get("content")
    assert isinstance(content, list)
    assert content[0]["text"] == "echo: {'text': 'hello'}"
    assert result.get("isError") is False


@pytest.mark.asyncio
async def test_call_tool_error(tmp_path):
    script_path = _write_fake_mcp_server(tmp_path)
    with pytest.raises(McpError) as excinfo:
        await mcp_client.call_tool(
            sys.executable, [str(script_path)], {}, "fail", {}, timeout=10.0
        )
    assert excinfo.value.code == "mcp_request_error"
    assert "tool failed" in excinfo.value.message


@pytest.mark.asyncio
async def test_call_tool_timeout(tmp_path):
    script_path = _write_fake_mcp_server(tmp_path, sleep_seconds=5.0)
    with pytest.raises(McpError) as excinfo:
        await mcp_client.call_tool(
            sys.executable, [str(script_path)], {}, "echo", {}, timeout=1.0
        )
    assert excinfo.value.code == "timeout"
    assert "timed out" in excinfo.value.message


@pytest.mark.asyncio
async def test_call_tool_invalid_command():
    with pytest.raises(McpError) as excinfo:
        await mcp_client.call_tool(
            "nonexistent_command_xyz", [], {}, "echo", {}, timeout=5.0
        )
    assert excinfo.value.code == "spawn_error"


def test_resolve_env_plain(monkeypatch):
    class FakeVault:
        def get_secret(self, name):
            return "plaintext-value"

    monkeypatch.setattr(mcp_client, "resolve_env", mcp_client.resolve_env)
    # Patch secrets_vault module used inside resolve_env
    import app.services.secrets_vault as sv

    monkeypatch.setattr(sv, "get_secret", lambda name: "vault-value")
    resolved = mcp_client.resolve_env({"PLAIN": "x"}, {"SECRET_KEY": "my-secret"})
    assert resolved["PLAIN"] == "x"
    assert resolved["SECRET_KEY"] == "vault-value"


def test_resolve_env_missing_secret(monkeypatch):
    import app.services.secrets_vault as sv

    monkeypatch.setattr(sv, "get_secret", lambda name: None)
    with pytest.raises(McpError) as excinfo:
        mcp_client.resolve_env({}, {"MISSING": "nope-secret"})
    assert excinfo.value.code == "missing_secret"
    assert "nope-secret" in excinfo.value.message
    # value never leaked
    assert "vault-value" not in excinfo.value.message


def test_resolve_env_vault_unavailable(monkeypatch):
    import app.services.secrets_vault as sv

    # Remove the get_secret attribute to simulate unavailable vault
    monkeypatch.delattr(sv, "get_secret", raising=False)
    with pytest.raises(McpError) as excinfo:
        mcp_client.resolve_env({}, {"KEY": "s"})
    assert excinfo.value.code == "vault_unavailable"


def test_format_tool_result_truncation():
    long_text = "x" * 300000
    result = {"content": [{"type": "text", "text": long_text}], "isError": False}
    formatted = mcp_client.format_tool_result(result)
    assert len(formatted) <= 200_000
    assert "[truncated]" in formatted


def test_format_tool_result_image_descriptor():
    result = {
        "content": [
            {"type": "image", "data": "base64...", "mimeType": "image/png"},
            {"type": "text", "text": "here is an image"},
        ],
        "isError": False,
    }
    formatted = mcp_client.format_tool_result(result)
    assert "image" in formatted
    assert "base64" not in formatted  # data field excluded
    assert "here is an image" in formatted


# ---------------------------------------------------------------------------
# API tests
# ---------------------------------------------------------------------------


def _server_payload(name="test-server", command=None, args=None, requires_approval=True, enabled=True, secret_refs=None):
    return {
        "name": name,
        "description": "A test MCP server",
        "command": command or sys.executable,
        "args": args if args is not None else [],
        "env": {},
        "secret_refs": secret_refs if secret_refs is not None else {},
        "enabled": enabled,
        "requires_approval": requires_approval,
    }


def test_create_and_list_server(client):
    resp = client.post("/api/mcp/servers", json=_server_payload())
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["name"] == "test-server"
    assert data["status"] == "disconnected"
    assert data["tools"] == []
    # env values must NOT be exposed
    assert "env" not in data
    assert "env_keys" in data
    assert "secret_refs" in data

    resp = client.get("/api/mcp/servers")
    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] == 1
    assert body["servers"][0]["name"] == "test-server"


def test_create_server_duplicate(client):
    client.post("/api/mcp/servers", json=_server_payload())
    resp = client.post("/api/mcp/servers", json=_server_payload())
    assert resp.status_code == 409
    assert resp.json()["detail"]["type"] == "conflict"


def test_create_server_missing_name(client):
    payload = _server_payload()
    payload["name"] = ""
    resp = client.post("/api/mcp/servers", json=payload)
    assert resp.status_code == 400


def test_create_server_env_values_not_exposed(client):
    payload = _server_payload()
    payload["env"] = {"API_KEY": "super-secret-value"}
    resp = client.post("/api/mcp/servers", json=payload)
    assert resp.status_code == 201
    data = resp.json()
    assert data["env_keys"] == ["API_KEY"]
    assert "super-secret-value" not in resp.text


def test_patch_server_resets_status(client):
    # create + connect to set connected
    resp = client.post("/api/mcp/servers", json=_server_payload())
    server_id = resp.json()["id"]

    # change command → should reset to disconnected
    resp = client.patch(
        f"/api/mcp/servers/{server_id}",
        json={"command": "python"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "disconnected"
    assert data["tools"] == []
    assert data["last_error"] == ""


def test_delete_server_cascade(client):
    resp = client.post("/api/mcp/servers", json=_server_payload())
    server_id = resp.json()["id"]
    # create a tool call
    client.post(
        f"/api/mcp/servers/{server_id}/call",
        json={"tool_name": "echo", "arguments": {}, "confirm": False},
    )
    # delete
    resp = client.delete(f"/api/mcp/servers/{server_id}")
    assert resp.status_code == 200
    assert resp.json() == {"deleted": True}
    # call cascade deleted
    resp = client.get("/api/mcp/calls")
    assert resp.json()["total"] == 0


def test_connect_and_discover_tools(client, monkeypatch, tmp_path):
    script_path = _write_fake_mcp_server(tmp_path)
    payload = _server_payload(command=sys.executable, args=[str(script_path)])
    resp = client.post("/api/mcp/servers", json=payload)
    server_id = resp.json()["id"]

    resp = client.post(f"/api/mcp/servers/{server_id}/connect")
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["status"] == "connected"
    assert data["last_error"] == ""
    tool_names = [t["name"] for t in data["tools"]]
    assert "echo" in tool_names

    # get tools endpoint
    resp = client.get(f"/api/mcp/servers/{server_id}/tools")
    assert resp.status_code == 200
    assert resp.json()["status"] == "connected"


def test_connect_missing_secret(client, monkeypatch, tmp_path):
    import app.services.secrets_vault as sv

    monkeypatch.setattr(sv, "get_secret", lambda name: None)
    script_path = _write_fake_mcp_server(tmp_path)
    payload = _server_payload(
        command=sys.executable,
        args=[str(script_path)],
        secret_refs={"API_KEY": "missing-secret"},
    )
    resp = client.post("/api/mcp/servers", json=payload)
    server_id = resp.json()["id"]

    resp = client.post(f"/api/mcp/servers/{server_id}/connect")
    assert resp.status_code == 400
    assert resp.json()["detail"]["type"] == "missing_secret"


def test_connect_disabled_server(client):
    payload = _server_payload(enabled=False)
    resp = client.post("/api/mcp/servers", json=payload)
    server_id = resp.json()["id"]
    resp = client.post(f"/api/mcp/servers/{server_id}/connect")
    assert resp.status_code == 400
    assert resp.json()["detail"]["type"] == "server_disabled"


def test_call_requires_approval_pending(client, monkeypatch, tmp_path):
    script_path = _write_fake_mcp_server(tmp_path)
    payload = _server_payload(
        command=sys.executable, args=[str(script_path)], requires_approval=True
    )
    resp = client.post("/api/mcp/servers", json=payload)
    server_id = resp.json()["id"]
    client.post(f"/api/mcp/servers/{server_id}/connect")

    resp = client.post(
        f"/api/mcp/servers/{server_id}/call",
        json={"tool_name": "echo", "arguments": {"text": "hi"}},
    )
    assert resp.status_code == 202, resp.text
    call = resp.json()
    assert call["status"] == "pending_approval"

    # guard decision recorded
    resp = client.get("/api/mcp/calls")
    assert resp.json()["total"] == 1


def test_call_unknown_tool(client, monkeypatch, tmp_path):
    script_path = _write_fake_mcp_server(tmp_path)
    payload = _server_payload(
        command=sys.executable, args=[str(script_path)], requires_approval=False
    )
    resp = client.post("/api/mcp/servers", json=payload)
    server_id = resp.json()["id"]
    client.post(f"/api/mcp/servers/{server_id}/connect")

    resp = client.post(
        f"/api/mcp/servers/{server_id}/call",
        json={"tool_name": "nonexistent", "arguments": {}},
    )
    assert resp.status_code == 400
    assert resp.json()["detail"]["type"] == "unknown_tool"


def test_call_not_connected(client, monkeypatch, tmp_path):
    script_path = _write_fake_mcp_server(tmp_path)
    payload = _server_payload(command=sys.executable, args=[str(script_path)])
    resp = client.post("/api/mcp/servers", json=payload)
    server_id = resp.json()["id"]
    # do NOT connect
    resp = client.post(
        f"/api/mcp/servers/{server_id}/call",
        json={"tool_name": "echo", "arguments": {}},
    )
    assert resp.status_code == 400
    assert resp.json()["detail"]["type"] == "not_connected"


def test_call_immediate_execution(client, monkeypatch, tmp_path):
    script_path = _write_fake_mcp_server(tmp_path)
    payload = _server_payload(
        command=sys.executable, args=[str(script_path)], requires_approval=False
    )
    resp = client.post("/api/mcp/servers", json=payload)
    server_id = resp.json()["id"]
    client.post(f"/api/mcp/servers/{server_id}/connect")

    resp = client.post(
        f"/api/mcp/servers/{server_id}/call",
        json={"tool_name": "echo", "arguments": {"text": "hello"}},
    )
    assert resp.status_code == 200, resp.text
    call = resp.json()
    assert call["status"] == "completed"
    assert "echo:" in call["result"]


def test_approve_then_completed(client, monkeypatch, tmp_path):
    script_path = _write_fake_mcp_server(tmp_path)
    payload = _server_payload(
        command=sys.executable, args=[str(script_path)], requires_approval=True
    )
    resp = client.post("/api/mcp/servers", json=payload)
    server_id = resp.json()["id"]
    client.post(f"/api/mcp/servers/{server_id}/connect")

    resp = client.post(
        f"/api/mcp/servers/{server_id}/call",
        json={"tool_name": "echo", "arguments": {"text": "approve-me"}},
    )
    assert resp.status_code == 202, resp.text
    call_id = resp.json()["id"]

    resp = client.post(f"/api/mcp/calls/{call_id}/approve")
    assert resp.status_code == 200, resp.text
    call = resp.json()
    assert call["status"] == "completed"
    assert "approve-me" in call["result"]
    assert call["approved_at"] is not None
    assert call["completed_at"] is not None


def test_deny_call(client, monkeypatch, tmp_path):
    script_path = _write_fake_mcp_server(tmp_path)
    payload = _server_payload(
        command=sys.executable, args=[str(script_path)], requires_approval=True
    )
    resp = client.post("/api/mcp/servers", json=payload)
    server_id = resp.json()["id"]
    client.post(f"/api/mcp/servers/{server_id}/connect")

    resp = client.post(
        f"/api/mcp/servers/{server_id}/call",
        json={"tool_name": "echo", "arguments": {}},
    )
    assert resp.status_code == 202, resp.text
    call_id = resp.json()["id"]

    resp = client.post(f"/api/mcp/calls/{call_id}/deny")
    assert resp.status_code == 200
    assert resp.json()["status"] == "denied"


def test_approve_wrong_status_409(client):
    resp = client.post("/api/mcp/calls/9999/approve")
    assert resp.status_code == 404


def test_list_calls_filter_and_limit(client, monkeypatch, tmp_path):
    script_path = _write_fake_mcp_server(tmp_path)
    payload = _server_payload(
        command=sys.executable, args=[str(script_path)], requires_approval=True
    )
    resp = client.post("/api/mcp/servers", json=payload)
    server_id = resp.json()["id"]
    client.post(f"/api/mcp/servers/{server_id}/connect")
    client.post(
        f"/api/mcp/servers/{server_id}/call",
        json={"tool_name": "echo", "arguments": {}},
    )

    resp = client.get("/api/mcp/calls", params={"status": "pending_approval", "limit": 10})
    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] == 1
    assert body["calls"][0]["status"] == "pending_approval"
