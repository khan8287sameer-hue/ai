"""Tests for the Guard Engine, Evidence Vault, and exploration graph.

All tests use an isolated temporary SQLite database. No real network calls or
subprocesses are made.
"""

from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.migrations import initialize_database
from app.db.session import close_connection, get_connection
from app.services import evidence_vault as vault
from app.services import guard
from app.services.evidence_vault import EvidenceError
from app.services.guard import GuardError
from main import app


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture()
def db(tmp_path, monkeypatch):
    db_path = tmp_path / "guard_evidence_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield {"path": str(db_path), "tmp": tmp_path}
    close_connection()


@pytest.fixture()
def client(db):
    with TestClient(app) as test_client:
        yield test_client
    close_connection()


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# ---------------------------------------------------------------------------
# Guard policies & evaluation
# ---------------------------------------------------------------------------


def test_policy_crud_and_evaluation_rules(db, tmp_path):
    allowed_dir = tmp_path / "allowed"
    outside_file = tmp_path / "outside" / "secret.txt"

    policy = guard.create_policy(
        {
            "name": "strict-global",
            "description": "Test policy",
            "scope": "global",
            "enabled": True,
            "allow_network": False,
            "allowed_tools": ["read_file", "write_file", "powershell"],
            "blocked_tools": ["nmap", "rm -rf"],
            "allowed_paths": [str(allowed_dir)],
            "require_approval": False,
            "max_runtime_seconds": 120,
            "max_turns": 5,
            "max_tokens": 5000,
            "max_requests_per_minute": 10,
            "rules": {"note": "unit-test"},
        }
    )
    assert policy["id"] > 0
    assert policy["enabled"] is True
    assert policy["allow_network"] is False
    assert policy["require_approval"] is False
    assert policy["allowed_tools"] == ["read_file", "write_file", "powershell"]
    assert policy["blocked_tools"] == ["nmap", "rm -rf"]
    assert policy["allowed_paths"] == [str(allowed_dir)]
    assert policy["rules"] == {"note": "unit-test"}

    # Duplicate name -> conflict GuardError
    with pytest.raises(GuardError) as excinfo:
        guard.create_policy({"name": "strict-global"})
    assert excinfo.value.status_code == 409

    # Allowed action inside allowed path
    result = guard.evaluate_action(
        "agent-1",
        "file_read",
        tool_name="read_file",
        payload={"path": str(allowed_dir / "report.txt")},
        policy_id=policy["id"],
    )
    assert result["decision"] == "allow"
    assert result["policy_id"] == policy["id"]
    assert isinstance(result["decision_id"], int)
    assert result["reasons"]

    # Decision logged with payload hash + summary
    decisions = guard.list_decisions()
    assert decisions
    logged = next(d for d in decisions if d["id"] == result["decision_id"])
    assert logged["decision"] == "allow"
    assert logged["actor"] == "agent-1"
    assert logged["action_type"] == "file_read"
    assert logged["payload_hash"] == _sha(
        json.dumps(
            {"path": str(allowed_dir / "report.txt")},
            sort_keys=True,
            separators=(",", ":"),
        )
    )
    assert "report.txt" in logged["payload_summary"]
    assert isinstance(logged["reasons"], list)
    assert logged["latency_ms"] >= 0

    # Blocked tool exact + substring
    blocked = guard.evaluate_action(
        "agent-1", "tool_call", tool_name="nmap", policy_id=policy["id"]
    )
    assert blocked["decision"] == "deny"
    assert any("blocked" in r.lower() for r in blocked["reasons"])

    blocked_substr = guard.evaluate_action(
        "agent-1", "tool_call", tool_name="nmap_runner", policy_id=policy["id"]
    )
    assert blocked_substr["decision"] == "deny"

    # Tool not in allowed_tools
    not_allowed = guard.evaluate_action(
        "agent-1", "tool_call", tool_name="curl", policy_id=policy["id"]
    )
    assert not_allowed["decision"] == "deny"
    assert any("allowed_tools" in r for r in not_allowed["reasons"])

    # Network denied when allow_network is False
    network = guard.evaluate_action(
        "agent-1",
        "network",
        tool_name="",
        payload="https://example.invalid",
        policy_id=policy["id"],
    )
    assert network["decision"] == "deny"
    assert any("network" in r.lower() for r in network["reasons"])

    # Path outside allowed_paths denied
    outside = guard.evaluate_action(
        "agent-1",
        "file_write",
        tool_name="write_file",
        payload={"path": str(outside_file)},
        policy_id=policy["id"],
    )
    assert outside["decision"] == "deny"
    assert any("outside allowed_paths" in r for r in outside["reasons"])

    # Prefix confusion is rejected (allowed dir sibling with same prefix)
    sibling = guard.evaluate_action(
        "agent-1",
        "file_delete",
        tool_name="",
        payload={"path": str(tmp_path / "allowed-evil" / "x")},
        policy_id=policy["id"],
    )
    assert sibling["decision"] == "deny"

    # Empty action_type is an invalid input GuardError
    with pytest.raises(GuardError):
        guard.evaluate_action("agent-1", "   ")
    # Missing policy is a 404-equivalent GuardError
    with pytest.raises(GuardError) as missing_policy:
        guard.evaluate_action("agent-1", "file_read", policy_id=99999)
    assert missing_policy.value.status_code == 404

    # "shell" always requires approval even when policy requires_approval=False
    shell = guard.evaluate_action(
        "agent-1", "shell", tool_name="", payload="whoami", policy_id=policy["id"]
    )
    assert shell["decision"] == "require_approval"
    assert any("approval" in r.lower() for r in shell["reasons"])

    # Policy-level require_approval: all non-read actions require approval
    approval_policy = guard.create_policy(
        {
            "name": "approval-policy",
            "scope": "scan",
            "require_approval": True,
            "allow_network": True,
        }
    )
    assert approval_policy["max_runtime_seconds"] == 300

    read_result = guard.evaluate_action(
        "agent-1", "file_read", payload="", policy_id=approval_policy["id"]
    )
    assert read_result["decision"] == "allow"

    write_result = guard.evaluate_action(
        "agent-1",
        "file_write",
        payload={"path": "anything"},
        policy_id=approval_policy["id"],
    )
    assert write_result["decision"] == "require_approval"

    network_allowed = guard.evaluate_action(
        "agent-1", "network", payload="https://example.invalid",
        policy_id=approval_policy["id"],
    )
    # Network is in the always-approval set
    assert network_allowed["decision"] == "require_approval"

    mcp_result = guard.evaluate_action(
        "agent-1", "mcp_call", tool_name="filesystem.read", policy_id=approval_policy["id"]
    )
    assert mcp_result["decision"] == "require_approval"

    # Invalid policy input
    with pytest.raises(GuardError):
        guard.create_policy({"name": "bad-scope", "scope": "universe"})
    with pytest.raises(GuardError):
        guard.create_policy({"name": ""})

    # Update policy
    updated = guard.update_policy(
        policy["id"], {"description": "Updated description", "allow_network": True}
    )
    assert updated["description"] == "Updated description"
    assert updated["allow_network"] is True
    assert updated["allowed_tools"] == ["read_file", "write_file", "powershell"]

    with pytest.raises(GuardError) as missing_update:
        guard.update_policy(99999, {"description": "nope"})
    assert missing_update.value.status_code == 404

    # List policies sorted with parsed fields
    policies = guard.list_policies()
    assert len(policies) >= 2
    assert guard.get_policy(policy["id"])["name"] == "strict-global"

    assert guard.delete_policy(policy["id"]) is True
    assert guard.delete_policy(policy["id"]) is False
    assert guard.get_policy(policy["id"]) is None


def test_global_policy_selection_uses_latest_enabled(db):
    first = guard.create_policy(
        {"name": "global-a", "scope": "global", "allowed_tools": ["read_file"], "require_approval": False}
    )
    time.sleep(0.01)
    second = guard.create_policy(
        {"name": "global-b", "scope": "global", "allowed_tools": ["write_file"], "require_approval": False}
    )

    # Latest enabled global policy wins
    res = guard.evaluate_action("agent", "tool_call", tool_name="write_file")
    assert res["policy_id"] == second["id"]
    assert res["decision"] == "allow"

    # Disabled policies are ignored
    time.sleep(0.01)
    disabled = guard.create_policy(
        {"name": "global-disabled", "scope": "global", "enabled": False}
    )
    res = guard.evaluate_action("agent", "tool_call", tool_name="write_file")
    assert res["policy_id"] == second["id"]
    assert res["policy_id"] != disabled["id"]

    # Updating the older policy makes it the most recently updated
    time.sleep(0.01)
    guard.update_policy(first["id"], {"description": "bumped"})
    res = guard.evaluate_action("agent", "tool_call", tool_name="read_file")
    assert res["policy_id"] == first["id"]
    assert res["decision"] == "allow"


def test_safe_defaults_when_no_policy(db):
    result = guard.evaluate_action("agent", "file_read", payload={"path": "x"})
    assert result["decision"] == "allow"
    assert result["policy_id"] is None
    assert result["decision_id"] is not None

    network = guard.evaluate_action("agent", "network", payload="http://x")
    assert network["decision"] == "deny"
    assert network["policy_id"] is None

    shell = guard.evaluate_action("agent", "shell", payload="ls")
    assert shell["decision"] == "require_approval"

    # log_decision accepts explicit decisions and validates them
    entry = guard.log_decision(
        "manual",
        "file_read",
        tool_name="reader",
        payload={"path": "a"},
        decision="require_approval",
        reasons=["manual check"],
    )
    assert entry["decision"] == "require_approval"
    assert entry["reasons"] == ["manual check"]
    assert entry["policy_id"] is None
    with pytest.raises(GuardError):
        guard.log_decision("manual", "file_read", decision="maybe")


# ---------------------------------------------------------------------------
# Guard tasks & budgets
# ---------------------------------------------------------------------------


def test_task_creation_defaults_and_updates(db):
    policy = guard.create_policy(
        {
            "name": "task-policy",
            "scope": "task",
            "max_turns": 7,
            "max_tokens": 2048,
            "max_runtime_seconds": 90,
            "max_requests_per_minute": 12,
        }
    )
    task = guard.create_task("Inherit limits", kind="scan", policy_id=policy["id"])
    assert task["status"] == "active"
    assert task["policy_id"] == policy["id"]
    assert task["max_turns"] == 7
    assert task["max_tokens"] == 2048
    assert task["max_runtime_seconds"] == 90
    assert task["max_requests_per_minute"] == 12
    assert task["used_turns"] == 0
    assert task["used_tokens"] == 0
    assert task["request_timestamps"] == []
    assert task["metadata"] == {}
    assert task["started_at"] is not None
    assert task["ended_at"] is None

    default_task = guard.create_task("Defaults")
    assert default_task["max_turns"] == 20
    assert default_task["max_tokens"] == 100000
    assert default_task["max_runtime_seconds"] == 300
    assert default_task["max_requests_per_minute"] == 30

    with pytest.raises(GuardError) as missing_policy:
        guard.create_task("Bad", policy_id=123456)
    assert missing_policy.value.status_code == 404
    with pytest.raises(GuardError):
        guard.create_task("Bad", max_turns=0)
    with pytest.raises(GuardError):
        guard.create_task("")

    assert guard.get_task(999999) is None

    listed = guard.list_tasks()
    assert {t["id"] for t in listed} >= {task["id"], default_task["id"]}
    assert guard.list_tasks(status="active")
    with pytest.raises(GuardError):
        guard.list_tasks(status="bogus")

    paused = guard.update_task(task["id"], status="paused")
    assert paused["status"] == "paused"
    assert paused["ended_at"] is None

    completed = guard.update_task(task["id"], status="completed")
    assert completed["status"] == "completed"
    assert completed["ended_at"] is not None

    reopened = guard.update_task(task["id"], status="active", name="Renamed")
    assert reopened["name"] == "Renamed"
    assert reopened["ended_at"] is None
    assert reopened["status"] == "active"

    with pytest.raises(GuardError):
        guard.update_task(task["id"], status="invalid-status")
    with pytest.raises(GuardError):
        guard.update_task(task["id"], bogus_field="x")
    with pytest.raises(GuardError):
        guard.update_task(999999, status="paused")


def test_budget_turns_tokens_rate_runtime_and_status(db):
    task = guard.create_task(
        "Budgeted",
        max_turns=2,
        max_tokens=100,
        max_runtime_seconds=60,
        max_requests_per_minute=2,
    )

    budget = guard.check_budget(task["id"])
    assert budget["allowed"] is True
    assert budget["reasons"] == []
    assert budget["task"]["id"] == task["id"]

    # Turn consumption + evaluate_for_task increments turns/requests on allow
    first = guard.evaluate_for_task(task["id"], "agent", "knowledge_search", tool_name="kb")
    assert first["decision"] == "allow"
    assert first["budget"]["allowed"] is True
    after_first = guard.get_task(task["id"])
    assert after_first["used_turns"] == 1
    assert len(after_first["request_timestamps"]) == 1

    second = guard.evaluate_for_task(task["id"], "agent", "knowledge_search")
    assert second["decision"] == "allow"
    after_second = guard.get_task(task["id"])
    assert after_second["used_turns"] == 2

    # Third call is denied by the turn budget without consuming more turns
    third = guard.evaluate_for_task(task["id"], "agent", "knowledge_search")
    assert third["decision"] == "deny"
    assert any("Turn budget" in r for r in third["reasons"])
    assert guard.get_task(task["id"])["used_turns"] == 2
    # Deny decision was logged with the task id
    task_decisions = guard.list_decisions(task_id=task["id"])
    assert len(task_decisions) == 3
    assert task_decisions[0]["decision"] == "deny"

    # Token budget
    token_task = guard.create_task("Tokens", max_tokens=100)
    guard.record_usage(token_task["id"], turns=0, tokens=100)
    token_budget = guard.check_budget(token_task["id"])
    assert token_budget["allowed"] is False
    assert any("Token budget" in r for r in token_budget["reasons"])
    updated = guard.record_usage(token_task["id"], tokens=5)
    assert updated["used_tokens"] == 105
    with pytest.raises(GuardError):
        guard.record_usage(token_task["id"], turns=-1)
    with pytest.raises(GuardError):
        guard.record_usage(999999, tokens=1)

    # Rate limiting via consume_request and pruning of old timestamps
    rate_task = guard.create_task(
        "Rate", max_turns=10, max_requests_per_minute=2, max_tokens=1000
    )
    guard.consume_request(rate_task["id"])
    guard.consume_request(rate_task["id"])
    rate_budget = guard.check_budget(rate_task["id"])
    assert rate_budget["allowed"] is False
    assert any("Rate limit" in r for r in rate_budget["reasons"])

    # Request timestamps older than 60s are pruned when recording
    old = time.time() - 120
    with get_connection() as conn:
        conn.execute(
            "UPDATE guard_tasks SET request_timestamps = ? WHERE id = ?",
            (json.dumps([old, old, old]), rate_task["id"]),
        )
        conn.commit()
    assert guard.check_budget(rate_task["id"])["allowed"] is True
    pruned = guard.consume_request(rate_task["id"])
    assert len(pruned["request_timestamps"]) == 1

    # Runtime expiry
    runtime_task = guard.create_task("Runtime", max_runtime_seconds=60, max_turns=10)
    with get_connection() as conn:
        conn.execute(
            "UPDATE guard_tasks SET started_at = datetime('now', '-1 hour') WHERE id = ?",
            (runtime_task["id"],),
        )
        conn.commit()
    runtime_budget = guard.check_budget(runtime_task["id"])
    assert runtime_budget["allowed"] is False
    assert any("Runtime budget" in r for r in runtime_budget["reasons"])
    runtime_eval = guard.evaluate_for_task(runtime_task["id"], "agent", "file_read")
    assert runtime_eval["decision"] == "deny"
    assert guard.get_task(runtime_task["id"])["used_turns"] == 0

    # Paused / cancelled tasks cannot execute actions
    status_task = guard.create_task("Status gating", max_turns=5)
    guard.update_task(status_task["id"], status="paused")
    paused_eval = guard.evaluate_for_task(status_task["id"], "agent", "file_read")
    assert paused_eval["decision"] == "deny"
    assert any("paused" in r for r in paused_eval["reasons"])
    assert guard.get_task(status_task["id"])["used_turns"] == 0

    guard.update_task(status_task["id"], status="cancelled")
    cancelled_eval = guard.evaluate_for_task(status_task["id"], "agent", "file_read")
    assert cancelled_eval["decision"] == "deny"
    assert any("cancelled" in r for r in cancelled_eval["reasons"])
    assert guard.get_task(status_task["id"])["ended_at"] is not None

    with pytest.raises(GuardError) as missing_eval:
        guard.evaluate_for_task(999999, "agent", "file_read")
    assert missing_eval.value.status_code == 404


# ---------------------------------------------------------------------------
# Evidence vault: assets, findings, evidence
# ---------------------------------------------------------------------------


def test_asset_upsert_and_listing(db):
    asset = vault.create_or_update_asset(
        "host", "10.0.0.5", source="manual", metadata={"os": "linux"}
    )
    assert asset["id"] > 0
    assert asset["asset_type"] == "host"
    assert asset["value"] == "10.0.0.5"
    assert asset["metadata"] == {"os": "linux"}
    assert asset["finding_count"] == 0

    updated = vault.create_or_update_asset(
        "host", "10.0.0.5", source="nmap", metadata={"ports": [22, 80]}
    )
    assert updated["id"] == asset["id"]
    assert updated["source"] == "nmap"
    assert updated["metadata"] == {"os": "linux", "ports": [22, 80]}
    assert updated["first_seen"] == asset["first_seen"]

    domain = vault.create_or_update_asset("domain", "example.test", source="manual")
    assets = vault.list_assets()
    assert len(assets) == 2
    filtered = vault.list_assets(asset_type="domain")
    assert [a["value"] for a in filtered] == ["example.test"]
    searched = vault.list_assets(query="10.0.0")
    assert [a["value"] for a in searched] == ["10.0.0.5"]

    with pytest.raises(EvidenceError):
        vault.create_or_update_asset("spaceship", "x")
    with pytest.raises(EvidenceError):
        vault.create_or_update_asset("host", "   ")

    patched = vault.update_asset(domain["id"], metadata={"owner": "sec"})
    assert patched["metadata"] == {"owner": "sec"}
    with pytest.raises(EvidenceError) as missing:
        vault.update_asset(999999, metadata={"a": 1})
    assert missing.value.status_code == 404

    assert vault.delete_asset(domain["id"]) is True
    assert vault.delete_asset(domain["id"]) is False
    assert vault.get_asset(domain["id"]) is None


def test_findings_dedup_evidence_and_verification(db):
    asset = vault.create_or_update_asset("service", "10.0.0.5:443", source="nmap")
    no_evidence = vault.create_finding(
        title="No evidence yet",
        description="Hypothesis only",
        domain="web",
        source_tool="manual",
    )
    assert no_evidence["status"] == "hypothesis"
    assert no_evidence["evidence"] == []
    assert no_evidence["asset"] is None

    # Verification requires at least one evidence record
    with pytest.raises(EvidenceError) as verify_error:
        vault.verify_finding(no_evidence["id"])
    assert "at least one evidence record" in verify_error.value.message
    assert verify_error.value.message == (
        "A finding requires at least one evidence record before verification."
    )
    with pytest.raises(EvidenceError):
        vault.set_finding_status(no_evidence["id"], "verified")
    assert vault.get_finding(no_evidence["id"])["status"] == "hypothesis"

    output_text = "HTTP/1.1 200 OK\nServer: test\n<body>admin panel</body>"
    created = vault.create_finding(
        title="Exposed admin panel",
        description="Short note",
        severity="medium",
        domain="web",
        source_tool="nuclei",
        remediation="Require authentication.",
        confidence="low",
        asset_id=asset["id"],
        evidence=[
            {
                "command": "curl -i https://10.0.0.5/admin",
                "reproducible_command": "curl -sS -i https://10.0.0.5/admin",
                "tool_name": "curl",
                "tool_version": "8.5.0",
                "target": "https://10.0.0.5/admin",
                "exit_code": 0,
                "output": output_text,
                "observed_at": "2026-01-02T03:04:05+00:00",
            }
        ],
    )
    finding_id = created["id"]
    assert created["asset_id"] == asset["id"]
    assert created["asset"]["value"] == "10.0.0.5:443"
    assert created["evidence_count"] == 1
    evidence = created["evidence"][0]
    assert evidence["output_sha256"] == _sha(output_text)
    assert evidence["output_excerpt"] == output_text
    assert evidence["tool_name"] == "curl"

    # Dedup merge: same key returns same finding, richer description, higher severity
    merged = vault.create_finding(
        title="Exposed admin panel",
        description="A much longer description that explains the exposed admin panel in detail.",
        severity="high",
        domain="web",
        source_tool="nuclei",
        confidence="high",
        evidence=[
            {
                "command": "curl -sS https://10.0.0.5/admin",
                "output": "admin panel without auth",
                "tool_name": "curl",
            }
        ],
    )
    assert merged["id"] == finding_id
    assert merged["description"].startswith("A much longer description")
    assert merged["severity"] == "high"
    assert merged["confidence"] == "high"
    assert merged["evidence_count"] == 2
    # Newest evidence first
    assert merged["evidence"][0]["id"] > merged["evidence"][1]["id"]

    # Explicit deduplication key merges independent of title
    explicit = vault.create_finding(
        title="First title", deduplication_key="custom-key-1", domain="web"
    )
    explicit_merge = vault.create_finding(
        title="Different title", deduplication_key="custom-key-1", domain="web"
    )
    assert explicit_merge["id"] == explicit["id"]
    assert explicit_merge["title"] == "First title"

    # add_evidence: raw output hash + excerpt truncation + stderr truncation
    long_output = "A" * 5000
    long_evidence = vault.add_evidence(
        finding_id,
        {
            "command": "long-output-command",
            "output": long_output,
            "stderr": "ignored-key",
            "stderr_excerpt": "E" * 1500,
            "exit_code": 2,
            "tool_name": "custom",
            "tool_version": "1.0",
            "target": "10.0.0.5",
            "metadata": {"source": "test"},
        },
    )
    assert long_evidence["output_sha256"] == _sha(long_output)
    assert len(long_evidence["output_excerpt"]) <= 4000
    assert len(long_evidence["stderr_excerpt"]) <= 1000
    assert long_evidence["exit_code"] == 2
    assert long_evidence["metadata"] == {"source": "test"}

    # add_evidence without raw output hashes the provided excerpt; command-only hashes ""
    excerpt_ev = vault.add_evidence(
        no_evidence["id"], {"output_excerpt": "partial output", "command": "run"}
    )
    assert excerpt_ev["output_sha256"] == _sha("partial output")
    cmd_only = vault.add_evidence(no_evidence["id"], {"command": "whoami"})
    assert cmd_only["output_sha256"] == _sha("")
    assert cmd_only["output_excerpt"] == ""

    with pytest.raises(EvidenceError):
        vault.add_evidence(finding_id, {"command": "   ", "output": ""})
    with pytest.raises(EvidenceError) as missing_finding_ev:
        vault.add_evidence("does-not-exist", {"command": "x"})
    assert missing_finding_ev.value.status_code == 404

    # Verify now succeeds because evidence exists
    verified = vault.verify_finding(finding_id)
    assert verified["status"] == "verified"
    assert verified["verified_at"] is not None

    # Status transitions
    resolved = vault.set_finding_status(finding_id, "resolved")
    assert resolved["status"] == "resolved"
    assert resolved["resolved_at"] is not None
    false_positive = vault.update_finding(finding_id, status="false_positive")
    assert false_positive["status"] == "false_positive"
    assert false_positive["resolved_at"] is not None
    reopened = vault.set_finding_status(finding_id, "hypothesis")
    assert reopened["status"] == "hypothesis"
    assert reopened["resolved_at"] is None
    assert reopened["verified_at"] is None
    retest = vault.set_finding_status(finding_id, "retest")
    assert retest["status"] == "retest"
    assert retest["resolved_at"] is None

    # update_finding validations
    edited = vault.update_finding(
        finding_id, title="Renamed finding", severity="critical", remediation="Patch now."
    )
    assert edited["title"] == "Renamed finding"
    assert edited["severity"] == "critical"
    with pytest.raises(EvidenceError):
        vault.update_finding(finding_id, severity="extreme")
    with pytest.raises(EvidenceError):
        vault.update_finding(finding_id, unknown_field="x")
    with pytest.raises(EvidenceError) as missing_update:
        vault.update_finding("missing", title="x")
    assert missing_update.value.status_code == 404

    # list_findings filters + joined asset fields + evidence counts
    listed = vault.list_findings(severity="critical")
    assert [f["id"] for f in listed] == [finding_id]
    assert listed[0]["evidence_count"] == 3
    assert listed[0]["asset_value"] == "10.0.0.5:443"
    assert listed[0]["asset_type"] == "service"
    assert vault.list_findings(severity="low") == []
    assert vault.list_findings(status="hypothesis")
    assert vault.list_findings(status="retest")
    assert vault.list_findings(query="Renamed")
    assert vault.list_findings(query="nuclei")
    assert vault.list_findings(domain="web")
    with pytest.raises(EvidenceError):
        vault.list_findings(severity="nope")

    assets_after = vault.list_assets()
    host = next(a for a in assets_after if a["id"] == asset["id"])
    assert host["finding_count"] == 1

    # Delete cascades evidence
    assert vault.delete_finding(finding_id) is True
    assert vault.get_finding(finding_id) is None
    remaining_evidence = get_connection().execute(
        "SELECT COUNT(*) AS c FROM sec_evidence WHERE finding_id = ?", (finding_id,)
    ).fetchone()["c"]
    assert remaining_evidence == 0
    assert vault.delete_finding(finding_id) is False


# ---------------------------------------------------------------------------
# Reports
# ---------------------------------------------------------------------------


def test_reports_markdown_and_json(db):
    asset = vault.create_or_update_asset("host", "192.168.1.10", source="nmap")
    output_text = "$ nmap -sV 192.168.1.10\n22/tcp open ssh OpenSSH 9.6"
    finding = vault.create_finding(
        title="Open SSH service",
        description="SSH is reachable on the target host.",
        severity="low",
        domain="network",
        source_tool="nmap",
        asset_id=asset["id"],
        remediation="Restrict SSH to management networks.",
        evidence=[
            {
                "command": "nmap -sV 192.168.1.10",
                "reproducible_command": "nmap -sV -p 22 192.168.1.10",
                "tool_name": "nmap",
                "tool_version": "7.95",
                "target": "192.168.1.10",
                "exit_code": 0,
                "output": output_text,
                "observed_at": "2026-02-03T04:05:06+00:00",
            }
        ],
    )
    digest = _sha(output_text)

    markdown = vault.export_finding_report(finding["id"], fmt="markdown")
    assert markdown.startswith("# ELEVYN.LOG Evidence Report")
    assert "Generated:" in markdown
    assert "| Severity | Status | Title | Source |" in markdown
    assert "Open SSH service" in markdown
    assert "SSH is reachable on the target host." in markdown
    assert "Restrict SSH to management networks." in markdown
    assert "host — 192.168.1.10" in markdown
    assert "nmap -sV 192.168.1.10" in markdown
    assert "nmap -sV -p 22 192.168.1.10" in markdown
    assert "nmap 7.95" in markdown
    assert "Exit code:** 0" in markdown
    assert "2026-02-03T04:05:06+00:00" in markdown
    assert f"`{digest}`" in markdown
    assert "22/tcp open ssh OpenSSH 9.6" in markdown
    assert "```" in markdown

    payload = json.loads(vault.export_finding_report(finding["id"], fmt="json"))
    assert "generated_at" in payload
    assert payload["findings"][0]["id"] == finding["id"]
    assert payload["findings"][0]["evidence"][0]["output_sha256"] == digest

    # Second finding without evidence or remediation
    second = vault.create_finding(
        title="Unverified lead",
        domain="web",
        severity="info",
        source_tool="manual",
    )
    report_md = vault.export_report(fmt="markdown")
    assert "Open SSH service" in report_md
    assert "Unverified lead" in report_md
    assert "Not provided." in report_md
    assert "_No evidence attached._" in report_md
    assert "Generated:" in report_md

    filtered_md = vault.export_report(fmt="markdown", severity="low")
    assert "Open SSH service" in filtered_md
    assert "Unverified lead" not in filtered_md

    report_json = json.loads(vault.export_report(fmt="json", severity="low"))
    assert len(report_json["findings"]) == 1
    assert report_json["findings"][0]["evidence"][0]["output_sha256"] == digest

    with pytest.raises(EvidenceError):
        vault.export_finding_report(finding["id"], fmt="pdf")
    with pytest.raises(EvidenceError) as missing_report:
        vault.export_finding_report("no-such-finding")
    assert missing_report.value.status_code == 404

    # Deleting the asset detaches it from the finding without deleting the finding
    vault.delete_asset(asset["id"])
    detached = vault.get_finding(finding["id"])
    assert detached["asset"] is None
    assert detached["asset_id"] is None
    assert second["id"] != finding["id"]


# ---------------------------------------------------------------------------
# Exploration graph
# ---------------------------------------------------------------------------


def test_exploration_graph_nodes_and_edges(db):
    root = vault.upsert_node(
        "run-1", "intent", "Assess 10.0.0.5", key="root", summary="Root intent"
    )
    assert root["run_id"] == "run-1"
    assert root["data"] == {}
    assert root["parent_id"] is None
    assert root["status"] == "open"

    host = vault.upsert_node(
        "run-1",
        "asset",
        "Host 10.0.0.5",
        key="host:10.0.0.5",
        parent_id=root["id"],
        data={"ip": "10.0.0.5"},
    )
    fact = vault.upsert_node(
        "run-1",
        "fact",
        "Port 22 open",
        key="fact:22",
        parent_id=host["id"],
        data={"port": 22},
    )
    hint = vault.upsert_node(
        "run-1",
        "hint",
        "Check SSH config",
        parent_id=host["id"],
    )

    # Upsert by (run_id, node_type, key) updates in place
    updated = vault.upsert_node(
        "run-1",
        "fact",
        "Port 22 open (verified)",
        key="fact:22",
        summary="Banner captured",
        data={"port": 22, "banner": "SSH-2.0"},
        status="confirmed",
    )
    assert updated["id"] == fact["id"]
    assert updated["title"] == "Port 22 open (verified)"
    assert updated["summary"] == "Banner captured"
    assert updated["data"] == {"port": 22, "banner": "SSH-2.0"}
    assert updated["status"] == "confirmed"
    assert updated["parent_id"] == host["id"]

    nodes = vault.list_nodes("run-1")
    assert [n["id"] for n in nodes] == sorted(n["id"] for n in nodes)
    assert len(nodes) == 4
    facts = vault.list_nodes("run-1", node_type="fact")
    assert [n["id"] for n in facts] == [fact["id"]]

    graph = vault.get_graph("run-1")
    assert graph["run_id"] == "run-1"
    assert len(graph["nodes"]) == 4
    assert graph["counts"]["fact"] == 1
    assert graph["counts"]["asset"] == 1
    assert graph["counts"]["intent"] == 1
    assert graph["counts"]["hint"] == 1
    assert graph["counts"]["finding"] == 0
    edges = {(e["source"], e["target"]) for e in graph["edges"]}
    assert (root["id"], host["id"]) in edges
    assert (host["id"], fact["id"]) in edges
    assert (host["id"], hint["id"]) in edges

    # Validation
    with pytest.raises(EvidenceError):
        vault.upsert_node("run-1", "unknown-type", "Bad")
    with pytest.raises(EvidenceError) as bad_parent:
        vault.upsert_node("run-1", "fact", "Orphan", parent_id=999999)
    assert bad_parent.value.status_code == 404

    other_run_root = vault.upsert_node("run-2", "intent", "Other run root")
    with pytest.raises(EvidenceError):
        vault.upsert_node("run-1", "fact", "Cross-run", parent_id=other_run_root["id"])

    empty = vault.get_graph("run-missing")
    assert empty["nodes"] == []
    assert empty["edges"] == []
    assert empty["counts"]["fact"] == 0


# ---------------------------------------------------------------------------
# Guard API
# ---------------------------------------------------------------------------


def test_guard_api_endpoints(client):
    # Create policy
    resp = client.post(
        "/api/guard/policies",
        json={
            "name": "api-policy",
            "description": "API test",
            "scope": "global",
            "allow_network": False,
            "allowed_tools": ["read_file"],
            "blocked_tools": ["nmap"],
            "allowed_paths": [],
            "require_approval": True,
            "max_turns": 4,
            "max_tokens": 1000,
            "max_runtime_seconds": 120,
            "max_requests_per_minute": 5,
        },
    )
    assert resp.status_code == 201, resp.text
    policy = resp.json()
    assert policy["name"] == "api-policy"
    assert policy["allowed_tools"] == ["read_file"]
    assert policy["require_approval"] is True

    # Duplicate -> 409 with structured detail
    dup = client.post("/api/guard/policies", json={"name": "api-policy"})
    assert dup.status_code == 409
    assert dup.json()["detail"]["type"] == "conflict"

    # Invalid scope -> 400
    invalid = client.post(
        "/api/guard/policies", json={"name": "bad", "scope": "galaxy"}
    )
    assert invalid.status_code == 400
    assert set(invalid.json()["detail"].keys()) == {"detail", "type"}

    listed = client.get("/api/guard/policies")
    assert listed.status_code == 200
    body = listed.json()
    assert body["total"] == 1
    assert body["policies"][0]["id"] == policy["id"]

    single = client.get(f"/api/guard/policies/{policy['id']}")
    assert single.status_code == 200
    assert client.get("/api/guard/policies/99999").status_code == 404

    patched = client.patch(
        f"/api/guard/policies/{policy['id']}",
        json={"description": "Updated via API", "require_approval": False},
    )
    assert patched.status_code == 200
    assert patched.json()["require_approval"] is False
    assert patched.json()["description"] == "Updated via API"
    assert client.patch("/api/guard/policies/99999", json={"name": "x"}).status_code == 404

    # Tasks
    task_resp = client.post(
        "/api/guard/tasks",
        json={
            "name": "API task",
            "kind": "scan",
            "policy_id": policy["id"],
            "max_turns": 2,
            "max_tokens": 500,
            "max_runtime_seconds": 60,
            "max_requests_per_minute": 10,
        },
    )
    assert task_resp.status_code == 201, task_resp.text
    task = task_resp.json()
    assert task["max_turns"] == 2
    assert task["policy_id"] == policy["id"]
    assert task["request_timestamps"] == []

    tasks = client.get("/api/guard/tasks")
    assert tasks.status_code == 200
    assert tasks.json()["total"] == 1
    assert client.get(f"/api/guard/tasks/{task['id']}").json()["id"] == task["id"]
    assert client.get("/api/guard/tasks/99999").status_code == 404

    budget = client.get(f"/api/guard/tasks/{task['id']}/budget")
    assert budget.status_code == 200
    assert budget.json()["allowed"] is True

    usage = client.post(
        f"/api/guard/tasks/{task['id']}/usage", json={"turns": 1, "tokens": 25}
    )
    assert usage.status_code == 200
    assert usage.json()["used_turns"] == 1
    assert usage.json()["used_tokens"] == 25

    bad_usage = client.post(
        f"/api/guard/tasks/{task['id']}/usage", json={"turns": -1}
    )
    assert bad_usage.status_code == 400

    # Evaluate without task (explicit policy)
    ev = client.post(
        "/api/guard/evaluate",
        json={
            "actor": "tester",
            "action_type": "tool_call",
            "tool_name": "nmap",
            "payload": "scan",
            "policy_id": policy["id"],
        },
    )
    assert ev.status_code == 200
    ev_body = ev.json()
    assert ev_body["decision"] == "deny"
    assert ev_body["policy_id"] == policy["id"]
    assert ev_body["decision_id"]

    # Empty action_type -> 400 structured error
    bad_eval = client.post(
        "/api/guard/evaluate", json={"actor": "tester", "action_type": ""}
    )
    assert bad_eval.status_code == 400
    assert "detail" in bad_eval.json()["detail"]

    # Evaluate for task increments turn + request timestamp
    ev_task = client.post(
        "/api/guard/evaluate",
        json={
            "actor": "tester",
            "action_type": "file_read",
            "tool_name": "read_file",
            "payload": {"path": "notes.txt"},
            "task_id": task["id"],
        },
    )
    assert ev_task.status_code == 200
    ev_task_body = ev_task.json()
    assert ev_task_body["decision"] == "allow"
    assert ev_task_body["budget"]["allowed"] is True
    refreshed = client.get(f"/api/guard/tasks/{task['id']}").json()
    assert refreshed["used_turns"] == 2
    assert len(refreshed["request_timestamps"]) == 1

    # Now turns are exhausted (max_turns=2) -> deny
    exhausted = client.post(
        "/api/guard/evaluate",
        json={
            "actor": "tester",
            "action_type": "file_read",
            "task_id": task["id"],
        },
    )
    assert exhausted.status_code == 200
    assert exhausted.json()["decision"] == "deny"
    assert any("Turn budget" in r for r in exhausted.json()["reasons"])

    # Pause/resume/cancel via PATCH
    paused = client.patch(
        f"/api/guard/tasks/{task['id']}", json={"status": "paused"}
    )
    assert paused.status_code == 200
    assert paused.json()["status"] == "paused"
    paused_budget = client.get(f"/api/guard/tasks/{task['id']}/budget").json()
    assert paused_budget["allowed"] is False
    invalid_status = client.patch(
        f"/api/guard/tasks/{task['id']}", json={"status": "nonsense"}
    )
    assert invalid_status.status_code == 400
    assert client.patch("/api/guard/tasks/99999", json={"status": "paused"}).status_code == 404

    cancelled = client.patch(
        f"/api/guard/tasks/{task['id']}", json={"status": "cancelled"}
    )
    assert cancelled.status_code == 200
    assert cancelled.json()["ended_at"] is not None

    # Decisions list + filters
    decisions = client.get("/api/guard/decisions").json()
    assert decisions["total"] >= 3
    deny_only = client.get("/api/guard/decisions?decision=deny").json()
    assert deny_only["total"] >= 2
    assert all(d["decision"] == "deny" for d in deny_only["decisions"])
    by_task = client.get(f"/api/guard/decisions?task_id={task['id']}").json()
    assert all(d["task_id"] == task["id"] for d in by_task["decisions"])
    bad_filter = client.get("/api/guard/decisions?decision=maybe")
    assert bad_filter.status_code == 400

    # Delete policy
    deleted = client.delete(f"/api/guard/policies/{policy['id']}")
    assert deleted.status_code == 200
    assert deleted.json() == {"deleted": True}
    assert client.delete(f"/api/guard/policies/{policy['id']}").status_code == 404


# ---------------------------------------------------------------------------
# Evidence API
# ---------------------------------------------------------------------------


def test_evidence_and_graph_api_endpoints(client):
    # Assets
    asset_resp = client.post(
        "/api/evidence/assets",
        json={
            "asset_type": "host",
            "value": "10.1.1.9",
            "source": "manual",
            "metadata": {"env": "lab"},
        },
    )
    assert asset_resp.status_code == 201, asset_resp.text
    asset = asset_resp.json()
    assert asset["finding_count"] == 0

    bad_asset = client.post(
        "/api/evidence/assets", json={"asset_type": "planet", "value": "mars"}
    )
    assert bad_asset.status_code == 400
    assert bad_asset.json()["detail"]["type"] == "invalid_input"

    assets = client.get("/api/evidence/assets").json()
    assert assets["total"] == 1

    patched_asset = client.patch(
        f"/api/evidence/assets/{asset['id']}",
        json={"metadata": {"os": "linux"}},
    )
    assert patched_asset.status_code == 200
    assert patched_asset.json()["metadata"] == {"env": "lab", "os": "linux"}
    assert client.patch("/api/evidence/assets/99999", json={"metadata": {}}).status_code == 404

    # Findings with initial evidence
    output = "banner: OpenSSH_9.6"
    finding_resp = client.post(
        "/api/evidence/findings",
        json={
            "title": "SSH banner exposed",
            "description": "Banner disclosure on 10.1.1.9",
            "severity": "low",
            "domain": "network",
            "source_tool": "nmap",
            "asset_id": asset["id"],
            "remediation": "Hide the banner.",
            "confidence": "high",
            "evidence": [
                {
                    "command": "nc 10.1.1.9 22",
                    "reproducible_command": "printf '' | nc 10.1.1.9 22",
                    "tool_name": "nc",
                    "tool_version": "1.0",
                    "target": "10.1.1.9:22",
                    "exit_code": 0,
                    "output": output,
                }
            ],
        },
    )
    assert finding_resp.status_code == 201, finding_resp.text
    finding = finding_resp.json()
    assert finding["evidence_count"] == 1
    assert finding["evidence"][0]["output_sha256"] == _sha(output)
    assert finding["asset"]["value"] == "10.1.1.9"

    # Duplicate create merges (same dedup key) and attaches evidence
    dup_resp = client.post(
        "/api/evidence/findings",
        json={
            "title": "SSH banner exposed",
            "description": "Longer description of the SSH banner exposure on the lab host.",
            "severity": "medium",
            "domain": "network",
            "source_tool": "nmap",
            "evidence": [{"command": "nmap -sV 10.1.1.9", "output": "22/tcp open ssh"}],
        },
    )
    assert dup_resp.status_code == 201
    merged = dup_resp.json()
    assert merged["id"] == finding["id"]
    assert merged["severity"] == "medium"
    assert merged["evidence_count"] == 2

    listing = client.get("/api/evidence/findings").json()
    assert listing["total"] == 1
    assert listing["findings"][0]["evidence_count"] == 2
    assert listing["findings"][0]["asset_value"] == "10.1.1.9"

    filtered = client.get("/api/evidence/findings?severity=medium&query=SSH").json()
    assert filtered["total"] == 1
    empty_filtered = client.get("/api/evidence/findings?severity=critical").json()
    assert empty_filtered["total"] == 0

    detail = client.get(f"/api/evidence/findings/{finding['id']}")
    assert detail.status_code == 200
    assert len(detail.json()["evidence"]) == 2
    assert client.get("/api/evidence/findings/does-not-exist").status_code == 404

    # Add evidence endpoint returns the evidence record
    ev_resp = client.post(
        f"/api/evidence/findings/{finding['id']}/evidence",
        json={"command": "echo test", "output": "test\n", "tool_name": "shell"},
    )
    assert ev_resp.status_code == 201
    ev_record = ev_resp.json()
    assert ev_record["finding_id"] == finding["id"]
    assert ev_record["output_sha256"] == _sha("test\n")
    bad_ev = client.post(
        f"/api/evidence/findings/{finding['id']}/evidence", json={"command": ""}
    )
    assert bad_ev.status_code == 400
    assert client.post(
        "/api/evidence/findings/missing/evidence", json={"command": "x"}
    ).status_code == 404

    # Verification
    verified = client.post(f"/api/evidence/findings/{finding['id']}/verify")
    assert verified.status_code == 200
    assert verified.json()["status"] == "verified"
    assert verified.json()["verified_at"] is not None

    # Finding without evidence cannot be verified via API
    bare = client.post(
        "/api/evidence/findings",
        json={"title": "Bare hypothesis", "domain": "web", "source_tool": "manual"},
    ).json()
    verify_bare = client.post(f"/api/evidence/findings/{bare['id']}/verify")
    assert verify_bare.status_code == 400
    assert "at least one evidence record" in verify_bare.json()["detail"]["detail"]

    # Status endpoint
    resolved = client.post(
        f"/api/evidence/findings/{bare['id']}/status", json={"status": "resolved"}
    )
    assert resolved.status_code == 200
    assert resolved.json()["status"] == "resolved"
    assert resolved.json()["resolved_at"] is not None
    bad_status = client.post(
        f"/api/evidence/findings/{bare['id']}/status", json={"status": "unknown"}
    )
    assert bad_status.status_code == 400
    missing_status = client.post(
        "/api/evidence/findings/missing/status", json={"status": "resolved"}
    )
    assert missing_status.status_code == 404

    # PATCH finding
    patched = client.patch(
        f"/api/evidence/findings/{finding['id']}",
        json={"title": "SSH banner disclosure", "severity": "high"},
    )
    assert patched.status_code == 200
    assert patched.json()["title"] == "SSH banner disclosure"
    assert patched.json()["severity"] == "high"
    assert client.patch(
        "/api/evidence/findings/missing", json={"title": "x"}
    ).status_code == 404
    assert client.patch(
        f"/api/evidence/findings/{finding['id']}", json={"severity": "bad"}
    ).status_code == 400

    # Reports
    report_md = client.get(f"/api/evidence/findings/{finding['id']}/report")
    assert report_md.status_code == 200
    assert report_md.headers["content-type"].startswith("text/markdown")
    assert "attachment" in report_md.headers["content-disposition"]
    assert "# ELEVYN.LOG Evidence Report" in report_md.text
    assert _sha(output) in report_md.text

    report_json = client.get(
        f"/api/evidence/findings/{finding['id']}/report?format=json"
    )
    assert report_json.status_code == 200
    assert report_json.headers["content-type"].startswith("application/json")
    parsed = report_json.json()
    assert parsed["findings"][0]["id"] == finding["id"]
    assert _sha(output) in [e["output_sha256"] for e in parsed["findings"][0]["evidence"]]

    all_md = client.get("/api/evidence/report?format=markdown")
    assert all_md.status_code == 200
    assert "SSH banner disclosure" in all_md.text
    assert "Bare hypothesis" in all_md.text

    all_json = client.get("/api/evidence/report?format=json&severity=high")
    assert all_json.status_code == 200
    parsed_all = all_json.json()
    assert len(parsed_all["findings"]) == 1
    assert parsed_all["findings"][0]["id"] == finding["id"]

    assert client.get("/api/evidence/report?format=pdf").status_code == 400
    assert client.get("/api/evidence/findings/missing/report").status_code == 404

    # Graph API
    root_resp = client.post(
        "/api/graph/run-api/nodes",
        json={"node_type": "intent", "title": "Map network", "key": "root"},
    )
    assert root_resp.status_code == 201
    root = root_resp.json()
    child_resp = client.post(
        "/api/graph/run-api/nodes",
        json={
            "node_type": "asset",
            "title": "Host 10.1.1.9",
            "key": "host:10.1.1.9",
            "parent_id": root["id"],
            "data": {"ip": "10.1.1.9"},
        },
    )
    assert child_resp.status_code == 201
    child = child_resp.json()
    assert child["parent_id"] == root["id"]

    bad_node = client.post(
        "/api/graph/run-api/nodes",
        json={"node_type": "asset", "title": "Orphan", "parent_id": 99999},
    )
    assert bad_node.status_code == 404
    bad_type = client.post(
        "/api/graph/run-api/nodes",
        json={"node_type": "nonsense", "title": "Bad type"},
    )
    assert bad_type.status_code == 400

    graph = client.get("/api/graph/run-api").json()
    assert graph["run_id"] == "run-api"
    assert len(graph["nodes"]) == 2
    assert graph["edges"] == [{"source": root["id"], "target": child["id"]}]
    assert graph["counts"]["asset"] == 1
    assert graph["counts"]["intent"] == 1

    nodes_list = client.get("/api/graph/run-api/nodes")
    assert nodes_list.status_code == 200
    assert isinstance(nodes_list.json(), list)
    assert len(nodes_list.json()) == 2
    only_assets = client.get("/api/graph/run-api/nodes?node_type=asset").json()
    assert [n["id"] for n in only_assets] == [child["id"]]
    assert client.get("/api/graph/run-api/nodes?node_type=bad").status_code == 400
    empty_graph = client.get("/api/graph/unknown-run").json()
    assert empty_graph["nodes"] == []

    # Delete finding + asset
    assert client.delete(f"/api/evidence/findings/{finding['id']}").json() == {
        "deleted": True
    }
    assert client.delete(f"/api/evidence/findings/{finding['id']}").status_code == 404
    assert client.delete(f"/api/evidence/assets/{asset['id']}").json() == {
        "deleted": True
    }
    assert client.delete(f"/api/evidence/assets/{asset['id']}").status_code == 404
