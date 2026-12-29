"""Tests for the AI task orchestration engine (planner + executor + API).

Ollama is not required: the planner's Ollama call is mocked, and terminal
approval execution is mocked so no real subprocess is spawned.
"""

from __future__ import annotations

import asyncio
import time
from pathlib import Path
from typing import Any, Callable, Dict, Optional
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db import task_repo, terminal_repo
from app.db.migrations import initialize_database
from app.db.session import close_connection
from app.services import task_executor, task_planner
from main import app


def wait_until(
    predicate: Callable[[], Any], timeout: float = 10.0, interval: float = 0.12
) -> Any:
    deadline = time.time() + timeout
    value = None
    while time.time() < deadline:
        value = predicate()
        if value:
            return value
        time.sleep(interval)
    return value


@pytest.fixture()
def workspace(tmp_path, monkeypatch):
    ws = tmp_path / "ws"
    ws.mkdir(parents=True)
    monkeypatch.setattr(settings, "DATABASE_PATH", str(tmp_path / "tasks_test.db"))
    monkeypatch.setattr(settings, "TERMINAL_WORKSPACE_ROOTS", str(ws))
    monkeypatch.setattr(settings, "TERMINAL_MAX_SESSIONS", 6)
    monkeypatch.setattr(settings, "TERMINAL_IDLE_TIMEOUT_SECONDS", 1800)
    monkeypatch.setattr(settings, "TERMINAL_MAX_LIFETIME_SECONDS", 14400)
    monkeypatch.setattr(settings, "TERMINAL_COMMAND_TIMEOUT_SECONDS", 30)
    monkeypatch.setattr(settings, "TERMINAL_MAX_OUTPUT_BYTES", 262144)
    close_connection()
    initialize_database()
    yield {"ws": ws, "tmp": tmp_path}
    try:
        task_executor.executor  # noqa: ensure singleton exists
    except Exception:
        pass
    try:
        from app.services import terminal_approvals, terminal_sessions

        terminal_approvals.cancel_all_active("test cleanup")
        terminal_sessions.manager.shutdown()
    except Exception:
        pass
    close_connection()


@pytest.fixture()
def client(workspace):
    with TestClient(app) as test_client:
        yield test_client


_FAKE_PLAN = {
    "title": "List workspace files",
    "summary": "List files and show directory contents.",
    "domain": "system_administration",
    "subtasks": [
        {
            "title": "List files",
            "description": "List the files in the workspace.",
            "command": "Get-ChildItem .",
            "tool": "terminal",
            "rationale": "Inspect workspace contents.",
        },
        {
            "title": "Show current path",
            "description": "Print the current working directory.",
            "command": "Get-Location",
            "tool": "terminal",
            "rationale": "Confirm working directory.",
            "depends_on": ["step-1"],
        },
    ],
}


def _run(coro):
    return asyncio.run(coro)


def _mock_ollama_plan(plan: Optional[Dict[str, Any]] = None):
    plan = plan or _FAKE_PLAN

    async def _fake_call(system_prompt: str, user_prompt: str):
        return {"model": "test-model", "parsed": plan, "raw": "{}"}

    return patch("app.services.task_planner._ollama_json_call", _fake_call)


def _mock_gateway_executions():
    """Mock terminal approvals so execute_plan runs without real subprocesses."""

    def fake_get_approval(approval_id):
        return {
            "id": approval_id,
            "status": "pending",
            "command": "Get-ChildItem .",
            "workspace_root": str(Path("workspace").resolve()),
            "shell": "powershell",
        }

    def fake_decide(approval_id, action, *, note="", execute=True):
        return {
            "id": approval_id,
            "status": "executed",
            "exit_code": 0,
            "output": "Mode                 LastWriteTime         Length Name\n----                 -------------         ------ ----\nd----          1/1/2026     12:00                sub\n",
            "error": None,
        }

    def fake_execute(approval_id, note=""):
        return {
            "id": approval_id,
            "status": "executed",
            "exit_code": 0,
            "output": "executed output",
            "error": None,
        }

    def fake_cancel(approval_id, reason=""):
        return {"id": approval_id, "status": "cancelled", "command": "x"}

    return patch.multiple(
        "app.services.task_executor.terminal_approvals",
        get_approval=fake_get_approval,
        decide_approval=fake_decide,
        execute_approved=fake_execute,
        cancel_approval=fake_cancel,
    )


# ---------------------------------------------------------------------------
# Schema
# ---------------------------------------------------------------------------


def test_schema_migration_creates_task_tables(workspace):
    from app.db.session import get_connection

    conn = get_connection()
    tables = {
        r[0]
        for r in conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table'"
        ).fetchall()
    }
    assert "task_plans" in tables
    assert "task_subtasks" in tables
    assert "task_execution_events" in tables
    version = conn.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]
    assert version >= 12
    conn.close()


# ---------------------------------------------------------------------------
# Planner: fallback (Ollama unavailable)
# ---------------------------------------------------------------------------


def test_create_plan_fallback_when_ollama_unavailable(workspace):
    with patch(
        "app.services.task_planner._ollama_json_call",
        side_effect=task_planner.TerminalError(
            "Ollama is not reachable", 503, "ollama_unavailable"
        ),
    ):
        plan = _run(
            task_planner.create_plan(
                request="list the files in the workspace",
                shell="powershell",
                source="ai",
            )
        )

    assert plan["id"] is not None
    assert plan["domain"] == "system_administration"
    assert plan["status"] == "pending"
    assert len(plan["subtasks"]) == 1
    st = plan["subtasks"][0]
    assert st["shell_command"] is None
    assert st["requires_approval"] == False
    assert st["approval_id"] is None
    assert st["tool"] == "terminal"

    # Persisted plan + subtask rows.
    got = task_planner.get_plan(plan["id"])
    assert got["id"] == plan["id"]
    assert got["domain"] == "system_administration"
    subtask_rows = task_repo.list_task_subtasks(plan["id"])
    assert len(subtask_rows) == 1
    assert subtask_rows[0]["status"] == "pending"

    status = task_planner.plan_status(plan["id"])
    assert status["plan_id"] == plan["id"]
    assert status["status"] == "pending"


# ---------------------------------------------------------------------------
# Planner: mocked Ollama decomposition
# ---------------------------------------------------------------------------


def test_create_plan_with_mocked_ollama(workspace):
    with _mock_ollama_plan():
        plan = _run(
            task_planner.create_plan(
                request="list the workspace files",
                shell="powershell",
                source="ai",
            )
        )

    assert plan["id"] is not None
    assert plan["domain"] == "system_administration"
    assert plan["status"] == "pending"
    assert plan["model"] == "test-model"
    assert len(plan["subtasks"]) == 2

    # First subtask carries a command and a linked terminal approval.
    first = plan["subtasks"][0]
    assert first["shell_command"] == "Get-ChildItem ."
    assert first["tool"] == "terminal"
    assert first["requires_approval"]
    assert first["risk_level"] in ("low", "medium", "high", "critical")
    assert first["approval_id"] is not None
    assert first["dependencies"] == []

    # Second subtask depends on the first.
    second = plan["subtasks"][1]
    assert second["shell_command"] == "Get-Location"
    assert second["dependencies"] == [first["id"]]

    # Persisted normalized subtask rows.
    rows = task_repo.list_task_subtasks(plan["id"])
    assert len(rows) == 2
    assert rows[0]["approval_id"] is not None
    assert rows[1]["dependencies"] == [rows[0]["id"]]

    # Approval records exist and are pending.
    from app.services import terminal_approvals

    approvals = terminal_approvals.list_approvals(status="pending")
    assert len(approvals) >= 1

    status = task_planner.plan_status(plan["id"])
    assert status["plan_id"] == plan["id"]
    assert status["subtask_count"] == 2
    assert status["subtask_statuses"].get("pending") == 2


def test_list_plans_filters(workspace):
    with _mock_ollama_plan():
        p1 = _run(
            task_planner.create_plan(
                request="list workspace files", shell="powershell", domain_hint="system_administration"
            )
        )
    with _mock_ollama_plan(
        {"title": "Security scan", "summary": "s", "domain": "cybersecurity", "subtasks": []}
    ):
        p2 = _run(
            task_planner.create_plan(
                request="run a security scan", shell="powershell", domain_hint="cybersecurity"
            )
        )

    all_plans = task_planner.list_plans()
    assert all_plans["total"] >= 2

    sys_plans = task_planner.list_plans(domain="system_administration")
    assert all(p["domain"] == "system_administration" for p in sys_plans["plans"])
    assert any(p["id"] == p1["id"] for p in sys_plans["plans"])

    cyber_plans = task_planner.list_plans(domain="cybersecurity")
    assert any(p["id"] == p2["id"] for p in cyber_plans["plans"])

    pending = task_planner.list_plans(status="pending")
    assert all(p["status"] == "pending" for p in pending["plans"])


# ---------------------------------------------------------------------------
# Executor: plan execution through mocked approval gateway
# ---------------------------------------------------------------------------


def test_execute_plan_runs_subtasks_and_records_events(workspace):
    with _mock_ollama_plan():
        plan = _run(
            task_planner.create_plan(
                request="list workspace files", shell="powershell", source="ai"
            )
        )

    with _mock_gateway_executions():
        result = task_executor.executor.execute_plan(plan["id"])

    assert result["status"] == "executed"
    assert result["subtask_count"] == 2
    assert result["subtask_statuses"].get("completed") == 2

    # Subtasks are marked completed with captured output.
    rows = task_repo.list_task_subtasks(plan["id"])
    assert all(r["status"] == "completed" for r in rows)
    assert rows[0]["output"] is not None

    # Execution events were recorded.
    events = task_repo.list_task_execution_events(plan["id"])
    event_types = {e["event_type"] for e in events}
    assert "plan_started" in event_types
    assert "plan_completed" in event_types
    assert any(e["event_type"] == "subtask_completed" for e in events)

    status = task_executor.executor.get_execution_status(plan["id"])
    assert status["status"] == "executed"


def test_execute_plan_respects_dependencies_and_stops_on_failure(workspace):
    plan = {
        "title": "Two steps",
        "summary": "s",
        "domain": "system_administration",
        "subtasks": [
            {
                "title": "Step one",
                "description": "d",
                "command": "Get-ChildItem .",
                "tool": "terminal",
                "rationale": "r",
            },
            {
                "title": "Step two",
                "description": "d",
                "command": "Get-Location",
                "tool": "terminal",
                "rationale": "r",
                "depends_on": ["step-1"],
            },
        ],
    }
    with _mock_ollama_plan(plan):
        created = _run(
            task_planner.create_plan(
                request="do two things", shell="powershell", source="ai"
            )
        )

    # First approval fails; second depends on first so it is skipped.
    def fake_decide_fail(approval_id, action, *, note="", execute=True):
        return {
            "id": approval_id,
            "status": "failed",
            "exit_code": 1,
            "output": "",
            "error": "Command failed.",
        }

    with patch(
        "app.services.task_executor.terminal_approvals.decide_approval",
        fake_decide_fail,
    ), patch(
        "app.services.task_executor.terminal_approvals.get_approval",
        lambda aid: {"id": aid, "status": "pending", "command": "x", "workspace_root": str(Path("workspace").resolve()), "shell": "powershell"},
    ), patch(
        "app.services.task_executor.terminal_approvals.execute_approved",
        lambda aid, note="": {"id": aid, "status": "executed", "exit_code": 0, "output": "", "error": None},
    ):
        result = task_executor.executor.execute_plan(created["id"])

    assert result["status"] == "failed"
    rows = task_repo.list_task_subtasks(created["id"])
    statuses = {r["id"]: r["status"] for r in rows}
    # The second subtask depends on the first, which failed -> skipped.
    assert any(s == "skipped" for s in statuses.values())

    events = task_repo.list_task_execution_events(created["id"])
    assert any(e["event_type"] == "subtask_failed" for e in events)


# ---------------------------------------------------------------------------
# Executor: cancellation
# ---------------------------------------------------------------------------


def test_cancel_plan_aborts_pending_approvals(workspace):
    with _mock_ollama_plan():
        plan = _run(
            task_planner.create_plan(
                request="list workspace files", shell="powershell", source="ai"
            )
        )

    cancelled = {"called": False}

    def fake_cancel(approval_id, reason=""):
        cancelled["called"] = True
        return {"id": approval_id, "status": "cancelled", "command": "x"}

    with patch(
        "app.services.task_executor.terminal_approvals.cancel_approval", fake_cancel
    ):
        result = task_executor.executor.cancel_plan(plan["id"], reason="user cancelled")

    assert result["status"] == "cancelled"
    assert cancelled["called"] is True
    rows = task_repo.list_task_subtasks(plan["id"])
    assert all(r["status"] == "cancelled" for r in rows)
    events = task_repo.list_task_execution_events(plan["id"])
    assert any(e["event_type"] == "plan_cancelled" for e in events)


# ---------------------------------------------------------------------------
# API routes
# ---------------------------------------------------------------------------


def test_api_create_task(workspace, client):
    with _mock_ollama_plan():
        response = client.post(
            "/api/tasks",
            json={"request": "list workspace files", "shell": "powershell"},
        )
    assert response.status_code == 201, response.text
    data = response.json()
    assert data["id"] is not None
    assert data["domain"] == "system_administration"
    assert len(data["subtasks"]) == 2
    assert data["subtasks"][0]["shell_command"] == "Get-ChildItem ."
    assert data["subtasks"][0]["requires_approval"]


def test_api_list_and_get_task(workspace, client):
    with _mock_ollama_plan():
        create_resp = client.post(
            "/api/tasks", json={"request": "list workspace files", "shell": "powershell"}
        )
    task_id = create_resp.json()["id"]

    list_resp = client.get("/api/tasks", params={"status": "pending"})
    assert list_resp.status_code == 200
    assert list_resp.json()["total"] >= 1

    domain_resp = client.get(
        "/api/tasks", params={"domain": "system_administration"}
    )
    assert domain_resp.status_code == 200
    assert all(p["domain"] == "system_administration" for p in domain_resp.json()["plans"])

    get_resp = client.get(f"/api/tasks/{task_id}")
    assert get_resp.status_code == 200
    got = get_resp.json()
    assert got["id"] == task_id
    assert len(got["subtasks"]) == 2
    assert got["subtasks"][0]["approval_id"] is not None


def test_api_approve_and_cancel(workspace, client):
    with _mock_ollama_plan():
        create_resp = client.post(
            "/api/tasks", json={"request": "list workspace files", "shell": "powershell"}
        )
    task_id = create_resp.json()["id"]

    with _mock_gateway_executions():
        approve_resp = client.post(f"/api/tasks/{task_id}/approve")
    assert approve_resp.status_code == 200, approve_resp.text
    assert approve_resp.json()["status"] == "executed"

    status_resp = client.get(f"/api/tasks/{task_id}/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["status"] == "executed"

    # Create another plan and cancel it before execution.
    with _mock_ollama_plan():
        create_resp2 = client.post(
            "/api/tasks", json={"request": "list workspace files", "shell": "powershell"}
        )
    task_id2 = create_resp2.json()["id"]

    cancel_resp = client.post(
        f"/api/tasks/{task_id2}/cancel", json={"reason": "test cancel"}
    )
    assert cancel_resp.status_code == 200, cancel_resp.text
    assert cancel_resp.json()["status"] == "cancelled"

    status_resp2 = client.get(f"/api/tasks/{task_id2}/status")
    assert status_resp2.json()["status"] == "cancelled"


def test_api_create_task_invalid(workspace, client):
    response = client.post("/api/tasks", json={"request": ""})
    assert response.status_code == 400  # empty request rejected

    response = client.post(
        "/api/tasks",
        json={"request": "x", "domain_hint": "not_a_domain"},
    )
    assert response.status_code == 400


def test_api_get_nonexistent_task(workspace, client):
    response = client.get("/api/tasks/999999")
    assert response.status_code == 404
