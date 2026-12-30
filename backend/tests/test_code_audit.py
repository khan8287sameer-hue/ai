"""Tests for the Code Security Analysis (Code Audit) module.

No real security tools are executed and no network is used. Tool detection is
simulated by monkeypatching ``shutil.which``; terminal approval execution is
simulated by monkeypatching ``terminal_approvals`` so the service advances
deterministically through ``refresh_scan``.
"""

from __future__ import annotations

import json
import shutil
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db import repositories, session as db_session
from app.db.migrations import initialize_database
from app.db.session import close_connection
from app.services.code_audit import (
    CodeAuditError,
    SUPPORTED_TOOLS,
    build_tool_command,
    code_audit_service,
    detect_tools,
)
from app.services.code_audit_parsers import (
    parse_bandit_json,
    parse_gitleaks_json,
    parse_npm_audit_json,
    parse_pip_audit_json,
    parse_semgrep_json,
    parse_trivy_json,
    make_fingerprint,
)
from main import app


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    """Isolated SQLite database in a temp dir."""
    db_path = tmp_path / "code_audit_test.db"
    ws = tmp_path / "ws"
    ws.mkdir(parents=True)
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    monkeypatch.setattr(settings, "TERMINAL_WORKSPACE_ROOTS", str(ws))
    monkeypatch.setattr(settings, "TERMINAL_MAX_PENDING_APPROVALS", 10)
    close_connection()
    initialize_database()
    yield {"db": db_path, "ws": ws, "tmp": tmp_path}
    close_connection()


@pytest.fixture()
def client(isolated_db):
    with TestClient(app) as test_client:
        yield test_client


def make_local_project(tmp_path, name="audit-target"):
    """Create a real local project on disk with sample files and register it."""
    project_dir = tmp_path / name
    project_dir.mkdir(parents=True)
    (project_dir / "app.py").write_text(
        "import os\npassword = 'hunter2'\neval('1+1')\nos.system('echo hi')\n", encoding="utf-8"
    )
    (project_dir / "requirements.txt").write_text("requests==2.25.0\n", encoding="utf-8")
    (project_dir / "package-lock.json").write_text("{}", encoding="utf-8")
    return repositories.create_local_project(
        name=name,
        absolute_path=str(project_dir),
        detected_tech=["python"],
        package_manager="pip",
        git_repository=False,
    )


class FakeApprovals:
    """Simulates terminal_approvals.create_approval / get_approval.

    Approvals start pending. Call ``execute_all(outputs)`` to transition every
    pending approval to ``executed`` with the given per-tool output, then the
    service's ``refresh_scan`` will process them.
    """

    def __init__(self):
        self.records = {}  # id -> record dict
        self._next_id = 1
        self.outputs = {}  # tool -> output text

    def create(self, *, command, rationale, explanation, shell, session_id, workspace_root, source="manual"):
        aid = self._next_id
        self._next_id += 1
        record = {"id": aid, "status": "pending", "command": command}
        self.records[aid] = record
        return dict(record)

    def get(self, approval_id):
        record = self.records.get(int(approval_id))
        if record is None:
            from app.services.terminal_policy import TerminalError

            raise TerminalError("Approval request not found.", 404, "approval_not_found")
        return dict(record)

    def execute_all(self, outputs):
        self.outputs = outputs
        for record in self.records.values():
            # Infer tool from the command prefix.
            command = record["command"]
            tool = "bandit"
            for t in ("semgrep", "gitleaks", "pip-audit", "npm", "trivy"):
                if t in command:
                    tool = t
                    break
            record["status"] = "executed"
            record["exit_code"] = 0
            record["output"] = outputs.get(tool, "")
            record["error"] = None
            record["created_at"] = datetime.now(timezone.utc).isoformat()
            record["executed_at"] = datetime.now(timezone.utc).isoformat()


# ---------------------------------------------------------------------------
# Parser unit tests
# ---------------------------------------------------------------------------


def test_parse_bandit_json():
    payload = {
        "results": [
            {
                "test_id": "B605",
                "test_name": "os_system",
                "issue_severity": "High",
                "issue_confidence": "High",
                "issue_text": "os.system() call.",
                "filename": "/abs/project/app.py",
                "line_number": 3,
                "line_range": [3],
                "code": "os.system('echo hi')",
                "issue_cwe": {"id": 605},
            }
        ]
    }
    findings = parse_bandit_json(json.dumps(payload), project_root="/abs/project")
    assert len(findings) == 1
    f = findings[0]
    assert f["tool"] == "bandit"
    assert f["rule_id"] == "B605"
    assert f["category"] == "sast"
    assert f["severity"] == "high"
    assert f["file_path"] == "app.py"
    assert f["line_start"] == 3
    assert f["cwe"] == "CWE-605"
    assert len(f["fingerprint"]) == 24
    assert f["raw"]["test_id"] == "B605"


def test_parse_bandit_json_empty():
    assert parse_bandit_json(json.dumps({"results": []})) == []


def test_parse_semgrep_json():
    payload = {
        "results": [
            {
                "check_id": "python.eval.call",
                "path": "/abs/project/app.py",
                "start": {"line": 1, "col": 0},
                "end": {"line": 1, "col": 10},
                "extra": {
                    "message": "Use of eval() is dangerous.",
                    "severity": "ERROR",
                    "metadata": {"cwe": ["CWE-95"]},
                    "lines": "eval(x)",
                },
            }
        ]
    }
    findings = parse_semgrep_json(json.dumps(payload), project_root="/abs/project")
    assert len(findings) == 1
    f = findings[0]
    assert f["tool"] == "semgrep"
    assert f["rule_id"] == "python.eval.call"
    assert f["category"] == "sast"
    assert f["severity"] == "high"  # ERROR -> high
    assert f["file_path"] == "app.py"
    assert f["line_start"] == 1
    assert "CWE-95" in f["cwe"]


def test_parse_gitleaks_json_redacts_secrets():
    payload = [
        {
            "RuleID": "generic-api-key",
            "Description": "API key found",
            "File": "/abs/project/app.py",
            "SymlinkFile": "",
            "StartLine": 2,
            "EndLine": 2,
            "Secret": "sk_live_abcdef1234567890",
            "Match": "sk_live_abcdef1234567890",
            "Entropy": 4.5,
        }
    ]
    findings = parse_gitleaks_json(json.dumps(payload), project_root="/abs/project")
    assert len(findings) == 1
    f = findings[0]
    assert f["tool"] == "gitleaks"
    assert f["category"] == "secrets"
    assert f["severity"] == "high"
    assert f["rule_id"] == "generic-api-key"
    assert f["file_path"] == "app.py"
    assert f["line_start"] == 2
    assert f["cwe"] == "CWE-798"
    raw = json.dumps(f["raw"])
    assert "sk_live_abcdef1234567890" not in raw
    assert "sk_live_abcdef1234567890" not in f["description"]
    assert "sk_live_abcdef1234567890" not in f["title"]
    assert f["raw"]["Secret"] == "[REDACTED]"
    assert f["raw"]["Match"] == "[REDACTED]"


def test_parse_gitleaks_json_empty():
    assert parse_gitleaks_json("[]") == []
    assert parse_gitleaks_json("") == []


def test_parse_pip_audit_json():
    payload = [
        {
            "name": "requests",
            "version": "2.25.0",
            "vulns": [
                {
                    "id": "PYSEC-2021-123",
                    "aliases": ["CVE-2021-123456"],
                    "fix_versions": ["2.26.0"],
                    "description": "A vulnerability in requests.",
                }
            ],
        }
    ]
    findings = parse_pip_audit_json(json.dumps(payload))
    assert len(findings) == 1
    f = findings[0]
    assert f["tool"] == "pip-audit"
    assert f["category"] == "dependency"
    assert f["package_name"] == "requests"
    assert f["package_version"] == "2.25.0"
    assert f["fixed_version"] == "2.26.0"
    assert f["cve"] == "CVE-2021-123456"
    assert f["severity"] == "high"


def test_parse_npm_audit_json_v2():
    payload = {
        "auditReportVersion": 2,
        "vulnerabilities": {
            "lodash": {
                "name": "lodash",
                "severity": "high",
                "range": ">=4.17.20 <4.17.21",
                "fixAvailable": True,
                "via": [
                    {
                        "title": "Prototype Pollution",
                        "url": "https://github.com/advisories/GHSA-xxxx-xxxx-xxxx",
                        "source": "npm",
                        "severity": "high",
                    }
                ],
            }
        },
    }
    findings = parse_npm_audit_json(json.dumps(payload))
    assert len(findings) == 1
    f = findings[0]
    assert f["tool"] == "npm"
    assert f["category"] == "dependency"
    assert f["package_name"] == ""
    assert f["severity"] == "high"
    assert f["rule_id"] == "GHSA-XXXX-XXXX-XXXX"
    assert f["raw"]["name"] == "lodash"


def test_parse_trivy_json_vulnerability_and_secret():
    payload = {
        "Results": [
            {
                "Target": "/abs/project/requirements.txt",
                "Class": "lang-pkg",
                "Type": "python",
                "Vulnerabilities": [
                    {
                        "VulnerabilityID": "CVE-2021-99999",
                        "PkgName": "requests",
                        "InstalledVersion": "2.25.0",
                        "FixedVersion": "2.26.0",
                        "Severity": "HIGH",
                        "Title": "requests: vulnerability",
                        "Description": "desc",
                    }
                ],
                "Secrets": [
                    {
                        "RuleID": "trivy-secret-rule",
                        "Title": "Secret key",
                        "Match": "supersecret123",
                        "Severity": "HIGH",
                        "StartLine": 1,
                        "EndLine": 1,
                        "Code": {"Lines": [{"Number": 1, "Content": "KEY=supersecret123"}]},
                    }
                ],
            }
        ]
    }
    findings = parse_trivy_json(json.dumps(payload), project_root="/abs/project")
    assert len(findings) == 2
    vuln = [f for f in findings if f["category"] == "dependency"][0]
    assert vuln["tool"] == "trivy"
    assert vuln["package_name"] == "requests"
    assert vuln["cve"] == "CVE-2021-99999"
    secret = [f for f in findings if f["category"] == "secrets"][0]
    assert secret["tool"] == "trivy"
    raw = json.dumps(secret["raw"])
    assert "supersecret123" not in raw
    assert "supersecret123" not in secret["description"]
    assert secret["raw"]["Match"] == "[REDACTED]"


# ---------------------------------------------------------------------------
# Fingerprint determinism
# ---------------------------------------------------------------------------


def test_fingerprint_determinism_and_stability():
    a = make_fingerprint("bandit", "B605", file_path="app.py", line=3)
    b = make_fingerprint("bandit", "B605", file_path="app.py", line=3)
    assert a == b
    assert len(a) == 24
    c = make_fingerprint("bandit", "B605", file_path="app.py", line=4)
    assert c != a
    d = make_fingerprint("bandit", "B605", file_path="C:/abs/project/app.py", line=3)
    e = make_fingerprint("bandit", "B605", file_path="C:\\abs\\project\\app.py", line=3)
    assert d == e


# ---------------------------------------------------------------------------
# detect_tools / build_tool_command
# ---------------------------------------------------------------------------


def test_detect_tools_shape(monkeypatch):
    def fake_which(tool):
        return "/fake/bin/" + tool if tool in ("bandit", "semgrep") else None

    def fake_version(executable):
        return "1.2.3"

    monkeypatch.setattr(shutil, "which", fake_which)
    monkeypatch.setattr("app.services.code_audit._run_version", fake_version)

    tools = detect_tools()
    assert set(tools.keys()) == set(SUPPORTED_TOOLS)
    assert tools["bandit"]["installed"] is True
    assert tools["bandit"]["version"] == "1.2.3"
    assert tools["bandit"]["requires_network"] is False
    assert tools["bandit"]["install_hint"] is None
    assert tools["trivy"]["installed"] is False
    assert tools["trivy"]["requires_network"] is True
    assert tools["trivy"]["install_hint"] is not None


def test_build_tool_command_offline_network_gating(tmp_path, monkeypatch):
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/" + tool)
    project = str(tmp_path / "proj")
    Path(project).mkdir()

    for tool in ("pip-audit", "npm", "trivy"):
        step = build_tool_command(tool, project, allow_network=False, workspace_temp_dir=str(tmp_path / "tmp"))
        assert step["skipped"] is True
        assert step["command"] is None
        assert step["requires_network"] is True

    for tool in ("bandit", "semgrep", "gitleaks"):
        step = build_tool_command(tool, project, allow_network=False, workspace_temp_dir=str(tmp_path / "tmp"))
        assert step["skipped"] is False, tool
        assert step["command"] is not None
        assert step["requires_network"] is False


def test_build_tool_command_network_requires_manifest(tmp_path, monkeypatch):
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/" + tool)
    project = str(tmp_path / "proj")
    Path(project).mkdir()

    step = build_tool_command("pip-audit", project, allow_network=True, workspace_temp_dir=str(tmp_path / "tmp"))
    assert step["skipped"] is True
    assert "requirements.txt" in step["reason"]

    step = build_tool_command("npm", project, allow_network=True, workspace_temp_dir=str(tmp_path / "tmp"))
    assert step["skipped"] is True
    assert "package-lock.json" in step["reason"]

    (Path(project) / "requirements.txt").write_text("requests==1.0\n", encoding="utf-8")
    (Path(project) / "package-lock.json").write_text("{}", encoding="utf-8")
    step = build_tool_command("pip-audit", project, allow_network=True, workspace_temp_dir=str(tmp_path / "tmp"))
    assert step["skipped"] is False
    assert step["command"] is not None
    step = build_tool_command("npm", project, allow_network=True, workspace_temp_dir=str(tmp_path / "tmp"))
    assert step["skipped"] is False
    assert step["command"] is not None


def test_build_tool_command_trivy_network_gated(tmp_path, monkeypatch):
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/" + tool)
    project = str(tmp_path / "proj")
    Path(project).mkdir()
    step = build_tool_command("trivy", project, allow_network=False, workspace_temp_dir=str(tmp_path / "tmp"))
    assert step["skipped"] is True
    step = build_tool_command("trivy", project, allow_network=True, workspace_temp_dir=str(tmp_path / "tmp"))
    assert step["skipped"] is False
    assert step["command"] is not None


# ---------------------------------------------------------------------------
# Service: scan flow with simulated approvals
# ---------------------------------------------------------------------------


def _patch_approvals(monkeypatch, fake: FakeApprovals):
    monkeypatch.setattr(
        "app.services.code_audit.terminal_approvals.create_approval", fake.create
    )
    monkeypatch.setattr("app.services.code_audit.terminal_approvals.get_approval", fake.get)


def test_create_scan_awaiting_approval(isolated_db, monkeypatch):
    project = make_local_project(isolated_db["tmp"])
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/" + tool)
    monkeypatch.setattr("app.services.code_audit._run_version", lambda exe: "1.0.0")

    fake = FakeApprovals()
    _patch_approvals(monkeypatch, fake)

    outputs = {
        "bandit": json.dumps({"results": []}),
        "semgrep": json.dumps({"results": []}),
        "gitleaks": json.dumps([]),
    }

    result = code_audit_service.create_scan(
        name="My Audit",
        local_project_id=int(project["id"]),
        tools=["bandit", "semgrep", "gitleaks"],
        allow_network=False,
    )
    assert result["status"] == "awaiting_approval"
    scan = result["scan"]
    assert scan["status"] == "awaiting_approval"
    assert scan["approval_id"] is not None
    assert len(scan["steps"]) == 3
    assert all(s["status"] == "pending_approval" for s in scan["steps"])
    assert len(fake.records) == 3

    # First refresh: still pending -> running.
    refreshed = code_audit_service.refresh_scan(scan["id"])
    assert refreshed["status"] == "running"

    # Execute approvals and refresh again -> completed.
    fake.execute_all(outputs)
    completed = code_audit_service.refresh_scan(scan["id"])
    assert completed["status"] == "completed"
    assert completed["summary"]["total_findings"] == 0
    assert len(completed["summary"]["tools_used"]) == 3


def test_create_scan_no_installed_tools(isolated_db, monkeypatch):
    project = make_local_project(isolated_db["tmp"])
    monkeypatch.setattr(shutil, "which", lambda tool: None)
    with pytest.raises(CodeAuditError) as exc:
        code_audit_service.create_scan(
            name="x", local_project_id=int(project["id"]), tools=["bandit"], allow_network=False
        )
    assert exc.value.code == "no_tools"
    assert exc.value.status_code == 400


def test_create_scan_project_not_found(isolated_db, monkeypatch):
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/" + tool)
    monkeypatch.setattr("app.services.code_audit._run_version", lambda exe: "1.0.0")
    with pytest.raises(CodeAuditError) as exc:
        code_audit_service.create_scan(name="x", local_project_id=99999, allow_network=False)
    assert exc.value.code == "project_not_found"
    assert exc.value.status_code == 404


# ---------------------------------------------------------------------------
# API tests
# ---------------------------------------------------------------------------


def test_api_get_tools(client, monkeypatch):
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/" + tool if tool == "bandit" else None)
    monkeypatch.setattr("app.services.code_audit._run_version", lambda exe: "1.2.3")
    response = client.get("/api/code-audit/tools")
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["installed_count"] == 1
    assert data["any_installed"] is True
    ids = [t["id"] for t in data["tools"]]
    assert set(ids) == set(SUPPORTED_TOOLS)
    bandit = next(t for t in data["tools"] if t["id"] == "bandit")
    assert bandit["installed"] is True
    assert bandit["version"] == "1.2.3"


def test_api_create_scan_flow(client, isolated_db, monkeypatch):
    project = make_local_project(isolated_db["tmp"])
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/" + tool)
    monkeypatch.setattr("app.services.code_audit._run_version", lambda exe: "1.0.0")

    fake = FakeApprovals()
    _patch_approvals(monkeypatch, fake)

    response = client.post(
        "/api/code-audit/scans",
        json={"name": "API Audit", "project_id": int(project["id"]), "tools": ["bandit"], "allow_network": False},
    )
    assert response.status_code == 201, response.text
    data = response.json()
    assert data["status"] == "awaiting_approval"
    scan = data["scan"]
    assert scan["status"] == "awaiting_approval"
    assert len(fake.records) == 1
    assert scan["approval_id"] == next(iter(fake.records))

    # List scans.
    response = client.get("/api/code-audit/scans")
    assert response.status_code == 200
    assert response.json()["total"] == 1

    # Execute approval and refresh via GET detail.
    fake.execute_all({"bandit": json.dumps({"results": []})})
    response = client.get(f"/api/code-audit/scans/{scan['id']}")
    assert response.status_code == 200
    scan2 = response.json()["scan"]
    assert scan2["status"] == "completed"


def test_api_create_scan_404_project(client, isolated_db, monkeypatch):
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/" + tool)
    monkeypatch.setattr("app.services.code_audit._run_version", lambda exe: "1.0.0")
    response = client.post(
        "/api/code-audit/scans",
        json={"name": "x", "project_id": 99999, "allow_network": False},
    )
    assert response.status_code == 404
    assert response.json()["detail"]["type"] == "project_not_found"


def test_api_create_scan_400_no_tools(client, isolated_db, monkeypatch):
    project = make_local_project(isolated_db["tmp"])
    monkeypatch.setattr(shutil, "which", lambda tool: None)
    response = client.post(
        "/api/code-audit/scans",
        json={"name": "x", "project_id": int(project["id"]), "tools": ["bandit"], "allow_network": False},
    )
    assert response.status_code == 400
    assert response.json()["detail"]["type"] == "no_tools"


def test_api_findings_and_status_patch(client, isolated_db, monkeypatch):
    project = make_local_project(isolated_db["tmp"])
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/" + tool)
    monkeypatch.setattr("app.services.code_audit._run_version", lambda exe: "1.0.0")

    fake = FakeApprovals()
    _patch_approvals(monkeypatch, fake)

    bandit_output = json.dumps({
        "results": [{
            "test_id": "B105",
            "test_name": "hardcoded_password_string",
            "issue_severity": "High",
            "issue_text": "Possible hardcoded password.",
            "filename": str(project["absolute_path"]) + "/app.py",
            "line_number": 2,
            "line_range": [2],
            "code": "password = 'hunter2'",
        }]
    })

    response = client.post(
        "/api/code-audit/scans",
        json={"name": "Findings Audit", "project_id": int(project["id"]), "tools": ["bandit"], "allow_network": False},
    )
    assert response.status_code == 201
    scan_id = response.json()["scan"]["id"]

    fake.execute_all({"bandit": bandit_output})
    client.get(f"/api/code-audit/scans/{scan_id}")  # refresh -> insert findings

    response = client.get(f"/api/code-audit/scans/{scan_id}/findings")
    assert response.status_code == 200
    findings = response.json()["findings"]
    assert len(findings) == 1
    f = findings[0]
    assert f["tool"] == "bandit"
    assert f["severity"] == "high"
    assert "hunter2" not in json.dumps(f["raw"])
    assert f["status"] == "open"

    finding_id = f["id"]
    response = client.patch(
        f"/api/code-audit/findings/{finding_id}", json={"status": "resolved"}
    )
    assert response.status_code == 200
    assert response.json()["finding"]["status"] == "resolved"

    response = client.patch(
        f"/api/code-audit/findings/{finding_id}", json={"status": "bogus"}
    )
    assert response.status_code == 400


def test_api_cancel_scan(client, isolated_db, monkeypatch):
    project = make_local_project(isolated_db["tmp"])
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/" + tool)
    monkeypatch.setattr("app.services.code_audit._run_version", lambda exe: "1.0.0")

    cancelled = []

    def fake_create(*, command, rationale, explanation, shell, session_id, workspace_root, source="manual"):
        return {"id": len(cancelled) + 1, "status": "pending", "command": command}

    def fake_cancel(approval_id, reason=""):
        cancelled.append(approval_id)
        return {"id": approval_id, "status": "cancelled", "command": ""}

    def fake_get(approval_id):
        return {"id": approval_id, "status": "pending", "command": "", "exit_code": None, "output": None, "error": None}

    monkeypatch.setattr(
        "app.services.code_audit.terminal_approvals.create_approval", fake_create
    )
    monkeypatch.setattr(
        "app.services.code_audit.terminal_approvals.cancel_approval", fake_cancel
    )
    monkeypatch.setattr(
        "app.services.code_audit.terminal_approvals.get_approval", fake_get
    )

    response = client.post(
        "/api/code-audit/scans",
        json={"name": "Cancel Audit", "project_id": int(project["id"]), "tools": ["bandit"], "allow_network": False},
    )
    assert response.status_code == 201
    scan_id = response.json()["scan"]["id"]

    response = client.post(f"/api/code-audit/scans/{scan_id}/cancel")
    assert response.status_code == 200
    assert response.json()["scan"]["status"] == "cancelled"
    assert len(cancelled) == 1


def test_api_delete_scan_terminal_only(client, isolated_db, monkeypatch):
    project = make_local_project(isolated_db["tmp"])
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/" + tool)
    monkeypatch.setattr("app.services.code_audit._run_version", lambda exe: "1.0.0")

    fake = FakeApprovals()
    _patch_approvals(monkeypatch, fake)

    response = client.post(
        "/api/code-audit/scans",
        json={"name": "Delete Audit", "project_id": int(project["id"]), "tools": ["bandit"], "allow_network": False},
    )
    assert response.status_code == 201
    scan_id = response.json()["scan"]["id"]

    # Cannot delete while awaiting_approval.
    response = client.delete(f"/api/code-audit/scans/{scan_id}")
    assert response.status_code == 409

    # Cancel then delete.
    client.post(f"/api/code-audit/scans/{scan_id}/cancel")
    response = client.delete(f"/api/code-audit/scans/{scan_id}")
    assert response.status_code == 200
    assert response.json()["deleted"] is True

    response = client.get(f"/api/code-audit/scans/{scan_id}")
    assert response.status_code == 404


def test_api_report(client, isolated_db, monkeypatch):
    project = make_local_project(isolated_db["tmp"])
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/" + tool)
    monkeypatch.setattr("app.services.code_audit._run_version", lambda exe: "1.0.0")

    fake = FakeApprovals()
    _patch_approvals(monkeypatch, fake)

    bandit_output = json.dumps({
        "results": [{
            "test_id": "B605",
            "test_name": "os_system",
            "issue_severity": "High",
            "issue_text": "os.system() call.",
            "filename": str(project["absolute_path"]) + "/app.py",
            "line_number": 3,
            "line_range": [3],
        }]
    })

    response = client.post(
        "/api/code-audit/scans",
        json={"name": "Report Audit", "project_id": int(project["id"]), "tools": ["bandit"], "allow_network": False},
    )
    assert response.status_code == 201
    scan_id = response.json()["scan"]["id"]

    fake.execute_all({"bandit": bandit_output})
    client.get(f"/api/code-audit/scans/{scan_id}")

    response = client.get(f"/api/code-audit/scans/{scan_id}/report?format=markdown")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/markdown")
    body = response.text
    assert "os.system() call" in body or "os_system" in body
    assert "attachment" in response.headers.get("content-disposition", "")

    response = client.get(f"/api/code-audit/scans/{scan_id}/report?format=json")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/json")
    data = response.json()
    assert len(data["findings"]) == 1


def test_api_report_invalid_format(client, isolated_db, monkeypatch):
    project = make_local_project(isolated_db["tmp"])
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/bandit")
    monkeypatch.setattr("app.services.code_audit._run_version", lambda exe: "1.0.0")

    fake = FakeApprovals()
    _patch_approvals(monkeypatch, fake)

    response = client.post(
        "/api/code-audit/scans",
        json={"name": "x", "project_id": int(project["id"]), "tools": ["bandit"], "allow_network": False},
    )
    scan_id = response.json()["scan"]["id"]
    response = client.get(f"/api/code-audit/scans/{scan_id}/report?format=xml")
    assert response.status_code == 400


# ---------------------------------------------------------------------------
# Evidence vault promotion (direct SQL) sanity
# ---------------------------------------------------------------------------


def test_evidence_vault_promoted(isolated_db, monkeypatch):
    project = make_local_project(isolated_db["tmp"])
    monkeypatch.setattr(shutil, "which", lambda tool: "/fake/bin/" + tool)
    monkeypatch.setattr("app.services.code_audit._run_version", lambda exe: "1.0.0")

    fake = FakeApprovals()
    _patch_approvals(monkeypatch, fake)

    bandit_output = json.dumps({
        "results": [{
            "test_id": "B307",
            "test_name": "eval",
            "issue_severity": "High",
            "issue_text": "eval() usage.",
            "filename": str(project["absolute_path"]) + "/app.py",
            "line_number": 1,
            "line_range": [1],
        }]
    })

    scan = code_audit_service.create_scan(
        name="Evidence Audit", local_project_id=int(project["id"]), tools=["bandit"], allow_network=False
    )["scan"]
    fake.execute_all({"bandit": bandit_output})
    code_audit_service.refresh_scan(scan["id"])

    conn = db_session.get_connection()
    asset = conn.execute(
        "SELECT * FROM sec_assets WHERE asset_type = 'repo' AND value = ?",
        (str(project["absolute_path"]),),
    ).fetchone()
    assert asset is not None
    findings = conn.execute(
        "SELECT * FROM sec_findings WHERE deduplication_key LIKE 'code_audit:bandit:%'"
    ).fetchall()
    assert len(findings) == 1
    evidence = conn.execute(
        "SELECT * FROM sec_evidence WHERE finding_id = ?", (findings[0]["id"],)
    ).fetchall()
    assert len(evidence) == 1
    assert evidence[0]["tool_name"] == "bandit"
    assert "hunter2" not in (evidence[0]["output_excerpt"] or "")
