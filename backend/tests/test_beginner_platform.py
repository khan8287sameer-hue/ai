"""Beginner security platform tests: safe checks, monitoring, mission, tool setup."""

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.migrations import initialize_database
from app.db.session import close_connection
from app.services import capability_service, mission_service, safe_check_service, tool_setup_service
from main import app

client = TestClient(app)


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    db_path = tmp_path / "beginner_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield str(db_path)
    close_connection()


@pytest.fixture()
def workspace(tmp_path, monkeypatch):
    ws = tmp_path / "ws"
    ws.mkdir()
    monkeypatch.setattr(settings, "TERMINAL_WORKSPACE_ROOTS", str(ws))
    return ws


# ---------------------------------------------------------------------------
# Safe checks
# ---------------------------------------------------------------------------

def test_score_from_findings_deducts_by_severity():
    findings = [
        {"severity": "critical"},
        {"severity": "medium"},
        {"severity": "low"},
        {"severity": "info"},
    ]
    assert safe_check_service.score_from_findings(findings) == 100 - 25 - 10 - 3
    assert safe_check_service.score_from_findings([]) == 100
    assert safe_check_service.score_from_findings([{"severity": "high"}] * 10) == 0


def test_normalize_domain_accepts_url_and_rejects_junk():
    assert safe_check_service.normalize_domain("https://Example.com/path?x=1") == "example.com"
    with pytest.raises(ValueError):
        safe_check_service.normalize_domain("not a domain!!")
    with pytest.raises(ValueError):
        safe_check_service.normalize_domain("localhost")


def test_secret_scan_finds_keys_and_env_file(isolated_db, workspace):
    (workspace / "app.py").write_text('KEY = "AKIAIOSFODNN7EXAMPLE"\nprint("ok")\n', encoding="utf-8")
    (workspace / ".env").write_text("DATABASE_URL=postgres://x\n", encoding="utf-8")
    (workspace / "clean.py").write_text('print("hello")\n', encoding="utf-8")

    run = safe_check_service.run_check("secrets", str(workspace), create_case=True)

    assert run["status"] == "completed"
    assert run["score"] < 100
    ids = {f["id"] for f in run["findings"]}
    assert "secret_aws_key" in ids
    assert "env_file" in ids
    for finding in run["findings"]:
        assert finding["explanation"]
        assert finding["fix"]
        assert finding["mitre"]["technique"]
    assert run["case_id"] is not None
    assert run["report_id"] is not None


def test_secret_scan_rejects_paths_outside_workspace(isolated_db, workspace, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    with pytest.raises(ValueError):
        safe_check_service.run_check("secrets", str(outside), create_case=False)


def test_safe_checks_api_roundtrip(isolated_db, workspace):
    (workspace / "key.pem").write_text(
        "-----BEGIN PRIVATE KEY-----\nfake\n-----END PRIVATE KEY-----\n", encoding="utf-8"
    )
    resp = client.post("/api/safe-checks/run", json={"kind": "secrets", "target": str(workspace)})
    assert resp.status_code == 201
    body = resp.json()
    assert body["score"] < 100
    assert any(f["severity"] == "critical" for f in body["findings"])

    listed = client.get("/api/safe-checks/runs?kind=secrets").json()
    assert listed["total"] == 1

    score = client.get("/api/safe-checks/score/latest").json()
    assert score["score"] == body["score"]

    bad = client.post("/api/safe-checks/run", json={"kind": "domain", "target": "not a domain!!"})
    assert bad.status_code == 400


# ---------------------------------------------------------------------------
# Monitoring
# ---------------------------------------------------------------------------

def test_monitor_watch_crud_and_snapshot(isolated_db, workspace):
    (workspace / "a.py").write_text("x = 1\n", encoding="utf-8")
    resp = client.post("/api/monitoring/watches", json={"name": "ws", "kind": "path", "target": str(workspace)})
    assert resp.status_code == 201
    watch = resp.json()
    assert watch["enabled"] is True

    snap = client.post(f"/api/monitoring/watches/{watch['id']}/check").json()
    assert snap["status"] == "ok"
    assert snap["summary"]["files_scanned"] == 1

    snaps = client.get(f"/api/monitoring/watches/{watch['id']}/snapshots").json()
    assert len(snaps) == 1

    updated = client.patch(f"/api/monitoring/watches/{watch['id']}", json={"enabled": False}).json()
    assert updated["enabled"] is False

    assert client.delete(f"/api/monitoring/watches/{watch['id']}").status_code == 200


# ---------------------------------------------------------------------------
# Mission mode
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_mission_creates_case_and_job(isolated_db, monkeypatch):
    async def fake_create_job(**kwargs):
        return {"id": 42, "goal": kwargs.get("goal", ""), "status": "queued"}

    monkeypatch.setattr(mission_service.agent_orchestrator, "create_job", fake_create_job)
    result = await mission_service.start_mission(
        "Check my website security", "example.com", "passive_recon"
    )
    assert result["job"]["id"] == 42
    assert result["case"]["id"] is not None
    assert "Passive reconnaissance only" in result["job"]["goal"]


def test_mission_api_rejects_short_goal(isolated_db):
    resp = client.post("/api/mission/start", json={"goal": "hi", "target": "", "mode": "passive_recon"})
    assert resp.status_code == 422


# ---------------------------------------------------------------------------
# Tool setup center
# ---------------------------------------------------------------------------

def test_tool_setup_plan_and_install_request(isolated_db, monkeypatch):
    capability_service.ensure_seeded()
    tools = tool_setup_service.list_setup_tools()
    bandit = next((t for t in tools if t["id"] == "bandit"), None)
    assert bandit is not None
    assert bandit["install_plan"]["command"] == "pip install bandit"

    def fake_create_approval(**kwargs):
        return {"id": 99, "command": kwargs["command"], "status": "pending"}

    monkeypatch.setattr(tool_setup_service.terminal_approvals, "create_approval", fake_create_approval)
    result = tool_setup_service.request_install("bandit")
    assert result["approval"]["id"] == 99
    assert "pip install bandit" in result["command"]

    with pytest.raises(ValueError):
        tool_setup_service.request_install("definitely-not-a-tool")


def test_tool_setup_api(isolated_db):
    capability_service.ensure_seeded()
    resp = client.get("/api/tool-setup/tools")
    assert resp.status_code == 200
    assert any(t["id"] == "semgrep" and t["install_plan"] for t in resp.json())


# ---------------------------------------------------------------------------
# Settings: beginner mode
# ---------------------------------------------------------------------------

def test_beginner_mode_setting_validates(isolated_db):
    resp = client.patch("/api/settings", json={"settings": {"beginner_mode": "false"}})
    assert resp.status_code == 200
    assert resp.json()["settings"]["beginner_mode"] == "false"

    bad = client.patch("/api/settings", json={"settings": {"beginner_mode": "maybe"}})
    assert bad.status_code == 422
