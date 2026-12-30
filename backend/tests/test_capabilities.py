"""Tests for the universal capability registry.

Isolated temporary database per test (same pattern as test_vpn.py). The
capabilities router is NOT yet registered in main.py (the lead owns that), so
these tests mount it on a throwaway FastAPI app under /api. No real network:
DNS, HTTP clients and subprocesses are monkeypatched. The only real
subprocess allowed is the git version probe during detection, which is fast.
"""

from __future__ import annotations

import socket
import sqlite3
import subprocess

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.capabilities import router as capabilities_router
from app.core.config import settings
from app.db.migrations import initialize_database
from app.db.session import close_connection, get_connection
from app.services import capability_service


@pytest.fixture()
def db(tmp_path, monkeypatch):
    db_path = tmp_path / "capability_test.db"
    workspace = tmp_path / "workspace"
    workspace.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    monkeypatch.setattr(settings, "TERMINAL_WORKSPACE_ROOTS", str(workspace))
    close_connection()
    initialize_database()
    yield {"db_path": db_path, "workspace": workspace}
    close_connection()


@pytest.fixture()
def client(db):
    app = FastAPI()
    app.include_router(capabilities_router, prefix="/api")
    with TestClient(app) as test_client:
        yield test_client


def _fake_getaddrinfo_public(host, port=None, *args, **kwargs):
    return [
        (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port or 0)),
        (socket.AF_INET6, socket.SOCK_STREAM, 6, "", ("2606:2800:220:1:248:1893:25c8:1946", port or 0, 0, 0)),
    ]


def _mock_http_client(monkeypatch, handler):
    def factory(*args, **kwargs):
        return httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=True)

    monkeypatch.setattr(capability_service, "_make_http_client", factory)


# ---------------------------------------------------------------------------
# Seeding / listing
# ---------------------------------------------------------------------------


def test_seed_counts(client):
    tools = client.get("/api/capabilities/tools").json()
    assert tools["total"] >= 40
    assert tools["total"] == 90
    skills = client.get("/api/capabilities/skills").json()
    assert skills["total"] == 100
    ids = {s["id"] for s in skills["skills"]}
    assert {"dns-intelligence", "file-analysis", "multi-step-workflow-execution"} <= ids
    # Seeding is idempotent.
    capability_service.ensure_seeded()
    capability_service.ensure_seeded()
    assert client.get("/api/capabilities/tools").json()["total"] == 90


def test_tool_and_skill_metadata_present(client):
    tools = client.get("/api/capabilities/tools").json()["tools"]
    allowed_test = {"passed", "partial", "not_tested", "not_applicable"}
    for tool in tools:
        assert isinstance(tool["permissions"], list)
        assert isinstance(tool["input_schema"], dict)
        assert "type" in tool["input_schema"]
        assert isinstance(tool["output_schema"], dict)
        assert "type" in tool["output_schema"]
        assert tool["docs"].strip()
        assert tool["test_status"] in allowed_test
        assert tool["timeout_seconds"] > 0
    dns = next(t for t in tools if t["id"] == "dns-lookup")
    assert dns["input_schema"]["required"] == ["host"]
    assert dns["permissions"] == ["network:dns"]
    assert dns["test_status"] == "passed"
    unsupported = next(t for t in tools if t["id"] == "spiderfoot")
    assert unsupported["test_status"] == "not_applicable"
    assert unsupported["permissions"] == []

    skills = client.get("/api/capabilities/skills").json()["skills"]
    for skill in skills:
        assert isinstance(skill["permissions"], list)
        assert isinstance(skill["input_schema"], dict)
        assert "type" in skill["input_schema"]
        assert isinstance(skill["output_schema"], dict)
        assert "type" in skill["output_schema"]
        assert skill["timeout_seconds"] >= 10
        assert skill["docs"].strip()
        assert skill["test_status"] in allowed_test
    dns_skill = next(s for s in skills if s["id"] == "dns-intelligence")
    assert dns_skill["input_schema"]["required"] == ["target"]
    assert dns_skill["test_status"] == "passed"
    unwired = next(s for s in skills if s["id"] == "vulnerability-triage")
    assert unwired["workflow"] == []
    assert unwired["test_status"] == "not_tested"
    assert "not wired" in unwired["docs"]


def test_first_line_strips_ansi_codes():
    raw = "\x1b[34mINF\x1b[0m subfinder version 2.6.6\nsecond"
    assert capability_service._first_line(raw) == "INF subfinder version 2.6.6"


def test_tool_and_skill_filters(client):
    osint = client.get("/api/capabilities/tools", params={"category": "osint"}).json()
    assert osint["total"] == 13
    assert all(t["category"] == "osint" for t in osint["tools"])

    dev_git = client.get(
        "/api/capabilities/tools", params={"category": "dev", "q": "git"}
    ).json()
    assert "git" in {t["id"] for t in dev_git["tools"]}

    # Health filter reads stored DB health.
    conn = get_connection()
    conn.execute("UPDATE capability_tools SET health_status = 'operational' WHERE id = 'curl'")
    conn.commit()
    operational = client.get(
        "/api/capabilities/tools", params={"health": "operational"}
    ).json()
    assert "curl" in {t["id"] for t in operational["tools"]}

    foundation = client.get(
        "/api/capabilities/skills", params={"category": "foundation"}
    ).json()
    assert foundation["total"] == 16
    assert all(s["category"] == "foundation" for s in foundation["skills"])


def test_v23_metadata_columns_migrate_existing_tables(tmp_path, monkeypatch):
    db_path = tmp_path / "v22_capability.db"
    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            "CREATE TABLE capability_tools ("
            "id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'utility', "
            "health_status TEXT NOT NULL DEFAULT 'unknown')"
        )
        conn.execute(
            "CREATE TABLE capability_skills ("
            "id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'foundation')"
        )
        conn.commit()
    finally:
        conn.close()
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    try:
        conn = get_connection()
        tool_columns = {
            row[1] for row in conn.execute("PRAGMA table_info(capability_tools)").fetchall()
        }
        skill_columns = {
            row[1] for row in conn.execute("PRAGMA table_info(capability_skills)").fetchall()
        }
        assert {
            "permissions", "input_schema", "output_schema", "docs", "test_status"
        } <= tool_columns
        assert {
            "input_schema", "output_schema", "timeout_seconds", "docs", "test_status"
        } <= skill_columns
    finally:
        close_connection()


def test_get_missing_tool_and_skill_404(client):
    assert client.get("/api/capabilities/tools/no-such-tool").status_code == 404
    assert client.get("/api/capabilities/skills/no-such-skill").status_code == 404


# ---------------------------------------------------------------------------
# Detection
# ---------------------------------------------------------------------------


def test_detect_real_git_operational(db):
    tool = capability_service.detect_tool("git")
    assert tool["health_status"] == "operational"
    assert tool["detected_version"].startswith("git version")


def test_detect_missing_binary_not_installed(db, monkeypatch):
    monkeypatch.setattr("shutil.which", lambda name: None)
    tool = capability_service.detect_tool("git")
    assert tool["health_status"] == "not_installed"


def test_detect_docker_tool_without_docker_missing_dependency(db, monkeypatch):
    monkeypatch.setattr("shutil.which", lambda name: None)
    tool = capability_service.detect_tool("subfinder")
    assert tool["health_status"] == "missing_dependency"


def test_detect_api_tool_operational(db):
    tool = capability_service.detect_tool("dns-lookup")
    assert tool["health_status"] == "operational"


def test_tool_health_endpoint(client):
    resp = client.post("/api/capabilities/tools/git/health")
    assert resp.status_code == 200, resp.text
    assert resp.json()["health_status"] == "operational"


# ---------------------------------------------------------------------------
# api adapters: dns / http-headers / rdap / ct
# ---------------------------------------------------------------------------


def test_dns_lookup_execute(client, monkeypatch):
    monkeypatch.setattr(capability_service.socket, "getaddrinfo", _fake_getaddrinfo_public)
    resp = client.post(
        "/api/capabilities/tools/dns-lookup/execute",
        json={"inputs": {"host": "example.com"}},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["status"] == "completed"
    assert data["output"]["host"] == "example.com"
    addrs = {a["addr"] for a in data["output"]["addresses"]}
    assert "93.184.216.34" in addrs


def test_http_headers_ssrf_blocked_for_loopback_and_private(client, monkeypatch):
    def fake_loopback(host, port=None, *args, **kwargs):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", port or 80))]

    monkeypatch.setattr(capability_service.socket, "getaddrinfo", fake_loopback)
    resp = client.post(
        "/api/capabilities/tools/http-headers/execute",
        json={"inputs": {"url": "http://localhost/admin"}},
    )
    assert resp.status_code == 403, resp.text
    assert resp.json()["detail"]["type"] == "ssrf_blocked"

    def fake_private(host, port=None, *args, **kwargs):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("192.168.1.10", port or 80))]

    monkeypatch.setattr(capability_service.socket, "getaddrinfo", fake_private)
    resp = client.post(
        "/api/capabilities/tools/http-headers/execute",
        json={"inputs": {"url": "http://router.local/"}},
    )
    assert resp.status_code == 403
    assert resp.json()["detail"]["type"] == "ssrf_blocked"


def test_http_headers_redirect_to_private_blocked(client, monkeypatch):
    def resolver(host, port=None, *args, **kwargs):
        ip = "127.0.0.1" if "internal" in str(host) else "93.184.216.34"
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port or 80))]

    monkeypatch.setattr(capability_service.socket, "getaddrinfo", resolver)
    requested: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        return httpx.Response(302, headers={"Location": "http://internal.test/secret"})

    _mock_http_client(monkeypatch, handler)
    resp = client.post(
        "/api/capabilities/tools/http-headers/execute",
        json={"inputs": {"url": "https://example.com/start"}},
    )
    assert resp.status_code == 403, resp.text
    assert resp.json()["detail"]["type"] == "ssrf_blocked"
    # The private redirect target must never be requested.
    assert requested == ["https://example.com/start"]


def test_http_headers_follows_public_redirect_manually(client, monkeypatch):
    monkeypatch.setattr(capability_service.socket, "getaddrinfo", _fake_getaddrinfo_public)

    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == "https://example.com/start":
            return httpx.Response(301, headers={"Location": "https://example.org/final"})
        return httpx.Response(200, headers={"Server": "edge"}, text="ok")

    _mock_http_client(monkeypatch, handler)
    resp = client.post(
        "/api/capabilities/tools/http-headers/execute",
        json={"inputs": {"url": "https://example.com/start"}},
    )
    assert resp.status_code == 200, resp.text
    output = resp.json()["output"]
    assert output["status"] == 200
    assert output["url"] == "https://example.com/start"
    assert output["final_url"] == "https://example.org/final"
    assert output["headers"]["server"] == "edge"


def test_http_headers_success_with_mock_transport(client, monkeypatch):
    monkeypatch.setattr(capability_service.socket, "getaddrinfo", _fake_getaddrinfo_public)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            headers={
                "Server": "nginx",
                "Content-Type": "text/html; charset=utf-8",
                "Set-Cookie": "session=supersecretvalue; Path=/; HttpOnly",
            },
            text="<html>ok</html>",
        )

    _mock_http_client(monkeypatch, handler)
    resp = client.post(
        "/api/capabilities/tools/http-headers/execute",
        json={"inputs": {"url": "https://example.com/"}},
    )
    assert resp.status_code == 200, resp.text
    output = resp.json()["output"]
    assert output["status"] == 200
    assert output["headers"]["server"] == "nginx"
    assert output["set_cookie_names"] == ["session"]
    # Cookie values must never leak.
    assert "supersecretvalue" not in str(output)


def test_rdap_and_ct_lookups_with_mock_transport(client, monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "crt.sh" in url:
            return httpx.Response(200, json=[
                {"name_value": "www.example.com\napi.example.com"},
                {"name_value": "example.com"},
                {"name_value": "www.example.com"},
            ])
        return httpx.Response(200, json={
            "handle": "EXAMPLE.COM",
            "objectClassName": "domain",
            "status": ["active"],
            "events": [{"eventAction": "registration", "eventDate": "1995-08-14T04:00:00Z"}],
            "entities": [{"roles": ["registrar"], "handle": "REG-1"}],
            "nameservers": [{"ldhName": "NS1.EXAMPLE.COM"}],
        })

    _mock_http_client(monkeypatch, handler)

    rdap = client.post(
        "/api/capabilities/tools/rdap-lookup/execute",
        json={"inputs": {"domain": "example.com"}},
    )
    assert rdap.status_code == 200, rdap.text
    assert rdap.json()["output"]["handle"] == "EXAMPLE.COM"
    assert rdap.json()["output"]["events"][0]["action"] == "registration"

    ct = client.post(
        "/api/capabilities/tools/ct-lookup/execute",
        json={"inputs": {"domain": "example.com"}},
    )
    assert ct.status_code == 200, ct.text
    output = ct.json()["output"]
    assert output["count"] == 3
    assert set(output["names"]) == {"www.example.com", "api.example.com", "example.com"}


# ---------------------------------------------------------------------------
# internal adapters: file-info / vpn-status
# ---------------------------------------------------------------------------


def test_file_info_inside_and_outside_workspace(client, db):
    inside = db["workspace"] / "notes.txt"
    inside.write_text("one\ntwo\nthree\n", encoding="utf-8")
    resp = client.post(
        "/api/capabilities/tools/file-info/execute",
        json={"inputs": {"path": str(inside)}},
    )
    assert resp.status_code == 200, resp.text
    output = resp.json()["output"]
    assert output["line_count"] == 3
    assert output["size"] > 0
    assert len(output["sha256"]) == 64

    outside = db["db_path"].parent / "outside.txt"
    outside.write_text("secret\n", encoding="utf-8")
    blocked = client.post(
        "/api/capabilities/tools/file-info/execute",
        json={"inputs": {"path": str(outside)}},
    )
    assert blocked.status_code == 403, blocked.text
    assert blocked.json()["detail"]["type"] == "path_outside_workspace"


def test_vpn_status_internal(client, monkeypatch):
    monkeypatch.setattr(
        capability_service.vpn_service,
        "get_status",
        lambda: {"wireguard_installed": False, "tunnel_running": False, "interface": "elevyn"},
    )
    resp = client.post("/api/capabilities/tools/vpn-status/execute", json={"inputs": {}})
    assert resp.status_code == 200, resp.text
    assert resp.json()["output"]["wireguard_installed"] is False


# ---------------------------------------------------------------------------
# binary execution + approval gateway
# ---------------------------------------------------------------------------


def _fake_git_run(cmd, **kwargs):
    return subprocess.CompletedProcess(cmd, 0, stdout="git version 2.44.0.windows.1\n", stderr="")


def test_binary_execute_requires_approval_then_runs(client, monkeypatch):
    capability_service.ensure_seeded()
    capability_service.detect_tool("git")

    monkeypatch.setattr(
        capability_service.terminal_approvals,
        "create_approval",
        lambda **kw: {"id": 4242, "status": "pending", "command": kw.get("command", "")},
    )
    first = client.post(
        "/api/capabilities/tools/git/execute",
        json={"inputs": {"args": ["--version"]}},
    )
    assert first.status_code == 202, first.text
    body = first.json()
    assert body["status"] == "awaiting_approval"
    assert body["approval_id"] == 4242

    # Still pending -> 409.
    monkeypatch.setattr(
        capability_service.terminal_approvals,
        "get_approval",
        lambda approval_id: {"id": approval_id, "status": "pending"},
    )
    pending = client.post(
        "/api/capabilities/tools/git/execute",
        json={"inputs": {"args": ["--version"]}, "approval_id": 4242},
    )
    assert pending.status_code == 409, pending.text
    assert pending.json()["detail"]["type"] == "approval_pending"

    # Approved/executed + mocked subprocess -> completed.
    monkeypatch.setattr(
        capability_service.terminal_approvals,
        "get_approval",
        lambda approval_id: {"id": approval_id, "status": "executed"},
    )
    monkeypatch.setattr(capability_service.subprocess, "run", _fake_git_run)
    done = client.post(
        "/api/capabilities/tools/git/execute",
        json={"inputs": {"args": ["--version"]}, "approval_id": 4242},
    )
    assert done.status_code == 200, done.text
    assert done.json()["status"] == "completed"
    assert "git version" in done.json()["output"]


def test_binary_execute_without_approval_when_not_required(client, monkeypatch):
    capability_service.ensure_seeded()
    conn = get_connection()
    conn.execute("UPDATE capability_tools SET requires_approval = 0 WHERE id = 'git'")
    conn.commit()
    monkeypatch.setattr(capability_service.subprocess, "run", _fake_git_run)
    resp = client.post(
        "/api/capabilities/tools/git/execute",
        json={"inputs": {"args": ["--version"]}},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "completed"
    assert "git version" in resp.json()["output"]


def test_binary_execute_rejects_shell_metacharacters(client, monkeypatch):
    capability_service.ensure_seeded()
    conn = get_connection()
    conn.execute("UPDATE capability_tools SET requires_approval = 0 WHERE id = 'git'")
    conn.commit()
    monkeypatch.setattr(capability_service.subprocess, "run", _fake_git_run)
    resp = client.post(
        "/api/capabilities/tools/git/execute",
        json={"inputs": {"args": ["--version; rm -rf /"]}},
    )
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"]["type"] == "invalid_args"


def test_execute_not_operational_tool_409(client, monkeypatch):
    monkeypatch.setattr("shutil.which", lambda name: None)
    capability_service.ensure_seeded()
    resp = client.post(
        "/api/capabilities/tools/git/execute",
        json={"inputs": {"args": ["--version"]}},
    )
    assert resp.status_code == 409, resp.text
    detail = resp.json()["detail"]
    assert detail["type"] == "tool_not_operational"
    assert detail["health_status"] == "not_installed"


# ---------------------------------------------------------------------------
# Skills engine
# ---------------------------------------------------------------------------


def test_skill_execute_dns_intelligence(client, monkeypatch):
    monkeypatch.setattr(capability_service.socket, "getaddrinfo", _fake_getaddrinfo_public)
    resp = client.post(
        "/api/capabilities/skills/dns-intelligence/execute",
        json={"inputs": {"target": "example.com"}},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["status"] == "completed"
    assert body["kind"] == "skill"
    steps = body["output"]["steps"]
    assert steps[0]["tool"] == "dns-lookup"
    assert steps[0]["status"] == "completed"


def test_skill_missing_tools_409_listing(client):
    capability_service.ensure_seeded()
    conn = get_connection()
    conn.execute(
        "UPDATE capability_tools SET health_status = 'not_installed' WHERE id = 'dns-lookup'"
    )
    conn.commit()
    resp = client.post(
        "/api/capabilities/skills/dns-intelligence/execute",
        json={"inputs": {"target": "example.com"}},
    )
    assert resp.status_code == 409, resp.text
    detail = resp.json()["detail"]
    assert detail["type"] == "missing_tools"
    assert "dns-lookup" in detail["missing_tools"]


def test_skill_blocked_when_declared_required_tool_missing(client):
    capability_service.ensure_seeded()
    conn = get_connection()
    conn.execute(
        "UPDATE capability_tools SET health_status = 'not_installed' WHERE id = 'exiftool'"
    )
    conn.commit()
    resp = client.post(
        "/api/capabilities/skills/document-metadata-analysis/execute",
        json={"inputs": {"path": "workspace"}},
    )
    assert resp.status_code == 409, resp.text
    detail = resp.json()["detail"]
    assert detail["type"] == "missing_tools"
    assert "exiftool" in detail["missing_tools"]


def test_skill_not_wired_for_empty_workflow(client):
    resp = client.post(
        "/api/capabilities/skills/python-scripting/execute",
        json={"inputs": {}},
    )
    assert resp.status_code == 409, resp.text
    detail = resp.json()["detail"]
    assert detail["type"] == "skill_not_wired"
    assert "python" in detail["required_tools"]


def test_skill_operational_flag(client, monkeypatch):
    monkeypatch.setattr(capability_service.socket, "getaddrinfo", _fake_getaddrinfo_public)
    assert capability_service.skill_operational("dns-intelligence") is True
    assert capability_service.skill_operational("python-scripting") is False


# ---------------------------------------------------------------------------
# Agents / summary / executions audit
# ---------------------------------------------------------------------------


def test_agents_endpoint_seeds_twelve_agents(client):
    resp = client.get("/api/capabilities/agents")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == 12
    roles = {a["role"] for a in body["agents"]}
    assert "osint-analyst" in roles
    assert "security-orchestrator" in roles
    db_ids = [a["agent_db_id"] for a in body["agents"]]
    assert all(db_ids)
    assert len(set(db_ids)) == 12
    osint = next(a for a in body["agents"] if a["role"] == "osint-analyst")
    assert "subfinder" in osint["tools"]
    assert "dns-intelligence" in osint["skills"]

    # Idempotent: a second call reuses the same agent rows.
    again = client.get("/api/capabilities/agents").json()
    assert {a["agent_db_id"] for a in again["agents"]} == set(db_ids)


def test_summary_counts(client):
    capability_service.detect_tool("dns-lookup")
    resp = client.get("/api/capabilities/summary")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["tools"]["total"] == 90
    assert body["tools"]["by_category"]["osint"] == 13
    assert body["skills"]["total"] == 100
    assert body["agents"]["mapped_roles"] == 12


def test_executions_are_audited(client, monkeypatch):
    monkeypatch.setattr(capability_service.socket, "getaddrinfo", _fake_getaddrinfo_public)
    client.post(
        "/api/capabilities/tools/dns-lookup/execute",
        json={"inputs": {"host": "example.com"}},
    )
    listed = client.get(
        "/api/capabilities/executions", params={"tool_id": "dns-lookup"}
    ).json()
    assert listed["total"] >= 1
    assert listed["executions"][0]["status"] == "completed"
    assert listed["executions"][0]["kind"] == "tool"
