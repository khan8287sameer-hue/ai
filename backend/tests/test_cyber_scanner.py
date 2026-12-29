"""Unit tests for the cybersecurity scan orchestrator.

Tests use an isolated SQLite database and fake terminal approvals so no real
subprocess is executed. The scanner itself only creates approval requests;
commands run only after a human decision on the approval gateway.
"""

from typing import Any, Dict, Optional

import pytest

from app.core.config import settings
from app.db import repositories as repo
from app.db.session import close_connection, get_connection
from app.db.migrations import initialize_database
from app.services import cyber_scanner
from app.services.cyber_scanner import (
    CyberScanner,
    LOOPBACK_TARGETS,
    SUPPORTED_TOOLS,
    terminal_approvals,
)
from app.services.terminal_policy import TerminalError


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    """Point settings at a fresh temporary database and migrate it."""
    db_path = tmp_path / "scan_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield str(db_path)
    close_connection()


@pytest.fixture()
def fake_approvals(monkeypatch):
    """Replace create_approval/cancel_approval with in-memory fakes.

    Returns (create_calls, created_records, cancelled_ids).
    """
    create_calls: list[Dict[str, Any]] = []
    created: Dict[int, Dict[str, Any]] = {}
    cancelled: list[int] = []
    counter = {"n": 0}

    def _persist(
        aid: int,
        command: str,
        rationale: str,
        shell: Optional[str],
        workspace_root: Optional[str],
        source: str,
        status: str = "pending",
    ) -> None:
        conn = get_connection()
        conn.execute(
            """
            INSERT INTO terminal_approvals
            (id, workspace_root, shell, command, rationale, risk_level,
             risk_reasons, status, source, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
            """,
            (
                aid,
                workspace_root or "workspace",
                shell or "cmd",
                command,
                rationale,
                "medium",
                "[]",
                status,
                source,
            ),
        )
        conn.commit()

    def fake_create(
        *,
        command: str,
        rationale: str,
        explanation: Optional[str] = None,
        shell: Optional[str] = None,
        session_id: Optional[str] = None,
        workspace_root: Optional[str] = None,
        source: str = "ai",
    ) -> Dict[str, Any]:
        counter["n"] += 1
        aid = counter["n"]
        _persist(aid, command, rationale, shell, workspace_root, source)
        record = {
            "id": aid,
            "status": "pending",
            "command": command,
            "shell": shell,
            "rationale": rationale,
            "workspace_root": workspace_root,
        }
        created[aid] = record
        create_calls.append(
            {
                "command": command,
                "shell": shell,
                "rationale": rationale,
                "explanation": explanation,
                "source": source,
            }
        )
        return record

    def fake_cancel(approval_id: int, reason: str = "") -> Dict[str, Any]:
        cancelled.append(approval_id)
        conn = get_connection()
        row = conn.execute(
            "SELECT status FROM terminal_approvals WHERE id = ?", (approval_id,)
        ).fetchone()
        if row is None or row["status"] not in ("pending", "approved"):
            raise TerminalError(
                f"Approval #{approval_id} cannot be cancelled (status: {row['status'] if row else 'missing'}).",
                409,
                "approval_not_cancellable",
            )
        conn.execute(
            "UPDATE terminal_approvals SET status = 'cancelled', decision_note = ? WHERE id = ?",
            (reason, approval_id),
        )
        conn.commit()
        record = created.get(approval_id)
        if record is not None:
            record["status"] = "cancelled"
        return {"id": approval_id, "status": "cancelled", "reason": reason}

    monkeypatch.setattr(terminal_approvals, "create_approval", fake_create)
    monkeypatch.setattr(terminal_approvals, "cancel_approval", fake_cancel)
    return create_calls, created, cancelled


@pytest.fixture()
def tool_availability(monkeypatch):
    """Force deterministic tool availability."""
    availability = {
        "whoami": True,
        "ipconfig": True,
        "netstat": True,
        "nmap": False,
        "curl": True,
    }

    def fake_available(tool: str) -> bool:
        return availability.get(tool, False)

    monkeypatch.setattr(cyber_scanner, "_tool_available", fake_available)
    return availability


def _insert_approval(approval_id: int, status: str, output: str = "") -> None:
    """Mark an existing terminal approval as decided/executed."""
    conn = get_connection()
    conn.execute(
        """
        UPDATE terminal_approvals
        SET status = ?, output = ?, executed_at = datetime('now'),
            exit_code = 0
        WHERE id = ?
        """,
        (status, output, approval_id),
    )
    conn.commit()


def test_supported_tools_and_loopback_targets():
    assert "whoami" in SUPPORTED_TOOLS and "curl" in SUPPORTED_TOOLS
    assert "127.0.0.1" in LOOPBACK_TARGETS and "localhost" in LOOPBACK_TARGETS
    assert "::1" in LOOPBACK_TARGETS


def test_create_scan_creates_pending_approvals(
    isolated_db, fake_approvals, tool_availability
):
    create_calls, created, _cancelled = fake_approvals
    result = CyberScanner().create_scan(
        name="lab recon",
        target="127.0.0.1",
        tools=["whoami", "ipconfig", "nmap"],
        description="read-only loopback recon",
    )

    scan = result["scan"]
    assert scan["name"] == "lab recon"
    assert scan["target"] == "127.0.0.1"
    assert scan["status"] == "pending"
    assert scan["tools"] == ["whoami", "ipconfig", "nmap"]

    steps = result["steps"]
    assert len(steps) == 3
    by_tool = {s["tool"]: s for s in steps}

    # nmap is not installed: failed step, no approval created.
    assert by_tool["nmap"]["tool_available"] is False
    assert by_tool["nmap"]["status"] == "failed"
    assert by_tool["nmap"]["approval_id"] is None
    assert "nmap -sn 127.0.0.1" in by_tool["nmap"]["command"]

    # Available tools get a real pending approval through the gateway.
    for tool in ("whoami", "ipconfig"):
        step = by_tool[tool]
        assert step["tool_available"] is True
        assert step["status"] == "pending"
        assert step["approval_id"] is not None
        assert step["command"] == (tool if tool == "whoami" else "ipconfig")
        assert step["approval_id"] in created
        assert created[step["approval_id"]]["status"] == "pending"

    assert len(create_calls) == 2
    assert all(call["shell"] == "cmd" for call in create_calls)
    assert all("loopback" in call["rationale"].lower() for call in create_calls)
    assert result["status"] == "running"  # approvals still pending


def test_create_scan_rejects_external_target(
    isolated_db, fake_approvals, tool_availability
):
    for bad in ("example.com", "192.168.1.1", "::ffff:127.0.0.1", ""):
        with pytest.raises(TerminalError) as exc:
            CyberScanner().create_scan(name="bad", target=bad)
        assert exc.value.code in ("invalid_target", "unauthorized_target")
        assert exc.value.status_code in (400, 403)
    # No approvals were created for rejected targets.
    assert not fake_approvals[1]


def test_create_scan_rejects_unsupported_tool(
    isolated_db, fake_approvals, tool_availability
):
    with pytest.raises(TerminalError) as exc:
        CyberScanner().create_scan(
            name="bad", target="127.0.0.1", tools=["metasploit"]
        )
    assert exc.value.code == "unsupported_tool"
    assert not fake_approvals[1]


def test_default_tools_covers_all_five(isolated_db, fake_approvals, tool_availability):
    result = CyberScanner().create_scan(name="defaults", target="localhost")
    assert result["scan"]["tools"] == list(SUPPORTED_TOOLS)
    steps = result["steps"]
    assert len(steps) == 5
    # curl targets the local backend health endpoint on loopback.
    curl_step = next(s for s in steps if s["tool"] == "curl")
    assert "/api/health" in curl_step["command"]
    assert "127.0.0.1" in curl_step["command"]
    assert "--max-time" in curl_step["command"]


def test_create_scan_links_to_assessment(
    isolated_db, fake_approvals, tool_availability
):
    assessment = repo.create_assessment(
        name="lab assessment",
        domain="reconnaissance",
        target="127.0.0.1",
        authorized_scope="local_lab",
        network_permission=False,
    )
    result = CyberScanner().create_scan(
        name="linked scan",
        target="127.0.0.1",
        tools=["whoami"],
        assessment_id=assessment["id"],
    )
    assert result["scan"]["assessment_id"] == assessment["id"]


def test_get_scan_syncs_step_status_from_approval(
    isolated_db, fake_approvals, tool_availability
):
    result = CyberScanner().create_scan(
        name="sync", target="127.0.0.1", tools=["whoami"]
    )
    step = result["steps"][0]
    assert step["status"] == "pending"

    # The gateway marks the approval executed with real output.
    _insert_approval(step["approval_id"], "executed", output="NT AUTHORITY\\SYSTEM")

    fetched = CyberScanner().get_scan(result["scan"]["id"])
    synced = next(s for s in fetched["steps"] if s["tool"] == "whoami")
    assert synced["status"] == "executed"
    assert synced["output"] == "NT AUTHORITY\\SYSTEM"
    assert synced["exit_code"] == 0
    assert fetched["status"] == "completed"


def test_list_scans(isolated_db, fake_approvals, tool_availability):
    CyberScanner().create_scan(name="first", target="127.0.0.1", tools=["whoami"])
    CyberScanner().create_scan(name="second", target="::1", tools=["ipconfig"])

    data = CyberScanner().list_scans()
    assert data["total"] == 2
    names = {s["name"] for s in data["scans"]}
    assert names == {"first", "second"}
    for entry in data["scans"]:
        assert "step_count" in entry
        assert entry["status"] == "running"

    data = CyberScanner().list_scans(status="running")
    assert data["total"] == 2
    data = CyberScanner().list_scans(status="pending")
    assert data["total"] == 0


def test_cancel_scan_revokes_pending_approvals(
    isolated_db, fake_approvals, tool_availability
):
    _create_calls, _created, cancelled = fake_approvals
    result = CyberScanner().create_scan(
        name="to cancel", target="127.0.0.1", tools=["whoami", "ipconfig"]
    )
    approval_ids = [s["approval_id"] for s in result["steps"]]
    assert all(aid is not None for aid in approval_ids)

    updated = CyberScanner().cancel_scan(result["scan"]["id"])
    assert updated["status"] == "cancelled"
    assert set(cancelled) == set(approval_ids)

    # Steps reflect the cancelled approvals.
    fetched = CyberScanner().get_scan(result["scan"]["id"])
    assert fetched["status"] == "cancelled"
    assert all(s["status"] == "cancelled" for s in fetched["steps"])


def test_cancel_scan_unknown_is_noop():
    assert CyberScanner().cancel_scan("scan-does-not-exist") is None


def test_cancel_scan_leaves_decided_steps_alone(
    isolated_db, fake_approvals, tool_availability
):
    result = CyberScanner().create_scan(
        name="mixed", target="127.0.0.1", tools=["whoami"]
    )
    step = result["steps"][0]
    _insert_approval(step["approval_id"], "executed", output="done")

    updated = CyberScanner().cancel_scan(result["scan"]["id"])
    assert updated["status"] == "cancelled"

    fetched = CyberScanner().get_scan(result["scan"]["id"])
    # Executed step keeps its result; the scan is cancelled overall.
    executed = next(s for s in fetched["steps"] if s["tool"] == "whoami")
    assert executed["status"] == "executed"
    assert executed["output"] == "done"


def test_api_endpoints_registered():
    from fastapi.testclient import TestClient

    from main import app

    client = TestClient(app)
    openapi_paths = app.openapi()["paths"]
    assert "/api/cybersecurity/scans" in openapi_paths
    assert "/api/cybersecurity/scans/{scan_id}" in openapi_paths
    resp = client.get("/api/cybersecurity/scans")
    assert resp.status_code == 200
    assert resp.json()["scans"] == []
