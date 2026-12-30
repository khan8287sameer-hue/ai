"""Tests for the multi-agent orchestration service and API.

These run on an isolated temporary SQLite database and monkeypatch the AI
provider gateway so no real network calls or model providers are required.
"""

import asyncio
import json
import time

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db import repositories
from app.db.migrations import initialize_database
from app.db.session import close_connection
from app.services import agent_orchestrator
from app.services.ai import provider_gateway
from app.services.terminal_approvals import TerminalError
from main import app


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    """Point settings.DATABASE_PATH at a fresh temporary database."""
    db_path = tmp_path / "elevyn_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield str(db_path)
    close_connection()


class FakeGateway:
    """Stand-in for provider_gateway: resolve_provider + queueable complete."""

    def __init__(self, complete_responses=None):
        self.complete_responses = list(complete_responses or [])
        self.complete_calls = []
        self.resolve_calls = []

    async def resolve_provider(self, provider_id=None):
        self.resolve_calls.append(provider_id)
        return {
            "id": 1,
            "name": "fake-provider",
            "kind": "ollama",
            "base_url": "http://127.0.0.1:11434",
            "default_model": "fake-model",
            "models": ["fake-model"],
            "api_key": None,
        }

    async def complete(self, *, provider_id=None, model, messages,
                       temperature=0.7, max_tokens=2048, timeout=180.0):
        self.complete_calls.append(
            (provider_id, model, list(messages), temperature, max_tokens, timeout)
        )
        if not self.complete_responses:
            raise provider_gateway.ProviderError(
                "no more fake responses", "no_response"
            )
        response = self.complete_responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response


PLAN_JSON = json.dumps({
    "tasks": [
        {"title": "Plan", "instruction": "Plan the work", "role": "planner",
         "tool": "none", "tool_input": {}},
        {"title": "Write file", "instruction": "Draft src/app.py",
         "role": "coder", "tool": "write_file",
         "tool_input": {"path": "src/app.py"}},
        {"title": "Report", "instruction": "Summarise the outcome",
         "role": "reviewer", "tool": "none", "tool_input": {}},
    ]
})


def _make_fake_complete(responses):
    gateway = FakeGateway(responses)
    return gateway.complete, gateway


async def _wait_for(job_id, statuses, timeout=5.0):
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        last = agent_orchestrator.get_job(job_id)
        if last["status"] in statuses:
            return last
        await asyncio.sleep(0.05)
    raise AssertionError(
        f"job {job_id} never reached {statuses}; last status={last['status'] if last else None}"
    )


def _run(coro):
    return asyncio.run(coro)


def _register_project(name="Test Project", absolute_path=None):
    if absolute_path is None:
        import tempfile
        absolute_path = tempfile.mkdtemp()
    return repositories.create_local_project(
        name=name, absolute_path=absolute_path
    )


# ---------------------------------------------------------------------------
# Service-level job flow tests
# ---------------------------------------------------------------------------


def test_create_job_completes_honestly(isolated_db, monkeypatch):
    gateway = FakeGateway([
        {"content": PLAN_JSON, "model": "fake-model", "tokens_in": 10, "tokens_out": 5},
        {"content": "draft output one", "model": "fake-model", "tokens_in": 4, "tokens_out": 3},
        {"content": "draft output two", "model": "fake-model", "tokens_in": 4, "tokens_out": 3},
        {"content": "final report", "model": "fake-model", "tokens_in": 4, "tokens_out": 3},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider", gateway.resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", gateway.complete)

    job, final = _run(_scenario_create_job(goal="Build a small thing", provider_id=None))
    assert final["status"] == "completed"
    assert final["result"] == "final report"
    tasks = final["tasks"]
    assert len(tasks) == 3
    assert all(t["status"] == "completed" for t in tasks)
    assert final["tokens_in"] > 0
    assert final["tokens_out"] > 0

    events = {e["event_type"] for e in final["events"]}
    assert "job_started" in events
    assert "job_completed" in events
    assert "task_completed" in events

    artifacts = final["artifacts"]
    file_patch = [a for a in artifacts if a["kind"] == "file_patch"]
    assert len(file_patch) == 1
    assert file_patch[0]["path"] == "src/app.py"
    assert file_patch[0]["metadata"].get("applied") is False

    nodes = final["exploration_nodes"]
    assert any(n["node_type"] == "intent" and n["title"] == "Job goal" for n in nodes)
    assert any(n["node_type"] == "artifact" for n in nodes)


async def _scenario_create_job(goal, provider_id=None, budget=None,
                               project_id=None):
    job = await agent_orchestrator.create_job(
        title="t", goal=goal, provider_id=provider_id,
        budget=budget, project_id=project_id,
    )
    final = await _wait_for(job["id"], {"completed", "failed", "cancelled"})
    return job, final


def test_invalid_planner_json_fails_job(isolated_db, monkeypatch):
    gateway = FakeGateway([
        {"content": "this is not json at all", "model": "fake-model"},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider", gateway.resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", gateway.complete)

    _, final = _run(_scenario_create_job(goal="x"))
    assert final["status"] == "failed"
    assert "Planner returned invalid JSON" in final["error"]
    events = {e["event_type"] for e in final["events"]}
    assert "job_failed" in events


def test_provider_error_on_planner_fails_honestly(isolated_db, monkeypatch):
    async def failing_resolve(provider_id=None):
        raise provider_gateway.ProviderError("model unreachable", "connection_error")

    monkeypatch.setattr(provider_gateway, "resolve_provider", failing_resolve)
    monkeypatch.setattr(provider_gateway, "complete", FakeGateway().complete)

    _, final = _run(_scenario_create_job(goal="x"))
    assert final["status"] == "failed"
    assert "model unreachable" in final["error"]


def test_provider_error_mid_task_keeps_first_output(isolated_db, monkeypatch):
    boom = provider_gateway.ProviderError("upstream died", "upstream_error")
    gateway = FakeGateway([
        {"content": PLAN_JSON, "model": "fake-model"},
        {"content": "first task done", "model": "fake-model"},
        boom,
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider", gateway.resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", gateway.complete)

    _, final = _run(_scenario_create_job(goal="x"))
    assert final["status"] == "failed"
    assert "1 task(s) failed" in final["error"] or "task(s) failed" in final["error"]
    # first completed task output preserved in result
    assert final["result"] == "first task done"
    statuses = {t["status"] for t in final["tasks"]}
    assert "completed" in statuses
    assert "failed" in statuses


def test_cancel_job_marks_cancelled(isolated_db, monkeypatch):
    event = asyncio.Event()

    async def blocking_complete(*a, **k):
        await event.wait()
        return {"content": "ok", "model": "fake-model", "tokens_in": 1, "tokens_out": 1}

    monkeypatch.setattr(provider_gateway, "resolve_provider", FakeGateway().resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", blocking_complete)

    async def main():
        job = await agent_orchestrator.create_job(goal="x", provider_id=None)
        for _ in range(200):
            j = agent_orchestrator.get_job(job["id"])
            if j["status"] == "running":
                break
            await asyncio.sleep(0.01)
        assert agent_orchestrator.get_job(job["id"])["status"] == "running"
        result = agent_orchestrator.cancel_job(job["id"])
        assert result["status"] == "cancelled"
        event.set()
        return job["id"]

    job_id = _run(main())
    final = agent_orchestrator.get_job(job_id)
    assert final["status"] == "cancelled"
    assert all(t["status"] == "cancelled" for t in final["tasks"])


def test_delete_only_terminal(isolated_db, monkeypatch):
    gateway = FakeGateway([
        {"content": PLAN_JSON, "model": "fake-model"},
        {"content": "done", "model": "fake-model"},
        {"content": "report", "model": "fake-model"},
        {"content": "final report", "model": "fake-model"},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider", gateway.resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", gateway.complete)

    _, final = _run(_scenario_create_job(goal="x"))
    assert final["status"] == "completed"

    # Can delete a terminal job.
    assert agent_orchestrator.delete_job(final["id"]) is True
    with pytest.raises(agent_orchestrator.OrchestrationError) as exc:
        agent_orchestrator.get_job(final["id"])
    assert exc.value.code == "job_not_found"


def test_read_file_tool(isolated_db, monkeypatch, tmp_path):
    project_dir = tmp_path / "proj"
    project_dir.mkdir()
    (project_dir / "README.md").write_text("# Hello\n")
    project = _register_project("Proj", str(project_dir))

    gateway = FakeGateway([
        {"content": PLAN_JSON, "model": "fake-model"},
        {"content": "I read the readme", "model": "fake-model"},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider", gateway.resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", gateway.complete)

    # Override the planned tasks to use read_file instead by monkeypatching
    # the planner response to request a read.
    read_plan = json.dumps({
        "tasks": [
            {"title": "Read file", "instruction": "Read README.md",
             "role": "worker", "tool": "read_file",
             "tool_input": {"path": "README.md"}},
            {"title": "Report", "instruction": "Summarise", "role": "reviewer",
             "tool": "none", "tool_input": {}},
        ]
    })
    gateway.complete_responses = [
        {"content": read_plan, "model": "fake-model"},
        {"content": "read synthesis", "model": "fake-model"},
        {"content": "report", "model": "fake-model"},
    ]

    _, final = _run(_scenario_create_job(goal="read", project_id=project["id"]))
    assert final["status"] == "completed"
    artifacts = {a["path"]: a for a in final["artifacts"]}
    assert "README.md" in artifacts
    assert artifacts["README.md"]["kind"] == "note"
    assert "# Hello" in artifacts["README.md"]["content"]


def test_read_file_path_traversal_rejected(isolated_db, monkeypatch, tmp_path):
    project_dir = tmp_path / "proj"
    project_dir.mkdir()
    project = _register_project("Proj", str(project_dir))

    bad_plan = json.dumps({
        "tasks": [
            {"title": "Read escape", "instruction": "read outside",
             "role": "worker", "tool": "read_file",
             "tool_input": {"path": "../../etc/passwd"}},
        ]
    })
    gateway = FakeGateway([
        {"content": bad_plan, "model": "fake-model"},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider", gateway.resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", gateway.complete)

    _, final = _run(_scenario_create_job(goal="x", project_id=project["id"]))
    assert final["status"] == "failed"
    assert any("escapes" in (t["error"] or "") or "not allowed" in (t["error"] or "")
               for t in final["tasks"])


def test_write_file_never_writes_to_disk(isolated_db, monkeypatch, tmp_path):
    project_dir = tmp_path / "proj"
    project_dir.mkdir()
    project = _register_project("Proj", str(project_dir))
    target = project_dir / "src" / "app.py"

    gateway = FakeGateway([
        {"content": PLAN_JSON, "model": "fake-model"},
        {"content": "plan done", "model": "fake-model"},
        {"content": "print('hi')", "model": "fake-model"},
        {"content": "final report", "model": "fake-model"},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider", gateway.resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", gateway.complete)

    _, final = _run(_scenario_create_job(goal="x", project_id=project["id"]))
    assert final["status"] == "completed"
    # The proposed file must never be written to disk.
    assert not target.exists()
    artifacts = {a["path"]: a for a in final["artifacts"]}
    assert "src/app.py" in artifacts
    assert artifacts["src/app.py"]["content"] == "print('hi')"


def test_knowledge_search(isolated_db, monkeypatch):
    from app.services import rag_service

    async def fake_search(query, top_k=5):
        return [{"content": "The sky is blue.", "source": "doc1", "score": 0.9}]

    monkeypatch.setattr(rag_service, "search", fake_search)

    gateway = FakeGateway([
        {"content": PLAN_JSON, "model": "fake-model"},
        {"content": "synthesis with citation [1]", "model": "fake-model"},
        {"content": "report", "model": "fake-model"},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider", gateway.resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", gateway.complete)

    search_plan = json.dumps({
        "tasks": [
            {"title": "Search", "instruction": "find sky facts",
             "role": "researcher", "tool": "knowledge_search",
             "tool_input": {"query": "sky color"}},
            {"title": "Report", "instruction": "summarise", "role": "reviewer",
             "tool": "none", "tool_input": {}},
        ]
    })
    gateway.complete_responses = [
        {"content": search_plan, "model": "fake-model"},
        {"content": "synthesis with citation [1]", "model": "fake-model"},
        {"content": "report", "model": "fake-model"},
    ]

    _, final = _run(_scenario_create_job(goal="research"))
    assert final["status"] == "completed"
    # The knowledge-search task should have been planned and completed.
    assert any(t["tool"] == "knowledge_search" for t in final["tasks"])


def test_terminal_approval_executed(isolated_db, monkeypatch):
    def fake_create_approval(*, command, rationale, shell, workspace_root,
                             source, explanation=None, session_id=None):
        return {"id": 42, "status": "pending", "command": command}

    def fake_get_approval(approval_id):
        return {"id": 42, "status": "executed", "output": "dir listing ok",
                "exit_code": 0, "error": None}

    monkeypatch.setattr(
        agent_orchestrator.terminal_approvals, "create_approval", fake_create_approval
    )
    monkeypatch.setattr(
        agent_orchestrator.terminal_approvals, "get_approval", fake_get_approval
    )
    # Speed up polling.
    monkeypatch.setattr(agent_orchestrator, "APPROVAL_POLL_INTERVAL", 0.01)

    gateway = FakeGateway([
        {"content": PLAN_JSON, "model": "fake-model"},
        {"content": "terminal summary", "model": "fake-model"},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider", gateway.resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", gateway.complete)

    terminal_plan = json.dumps({
        "tasks": [
            {"title": "Run dir", "instruction": "list files",
             "role": "worker", "tool": "terminal",
             "tool_input": {"command": "dir"}},
        ]
    })
    gateway.complete_responses = [
        {"content": terminal_plan, "model": "fake-model"},
        {"content": "terminal summary", "model": "fake-model"},
    ]

    _, final = _run(_scenario_create_job(goal="run a command"))
    assert final["status"] == "completed"
    events = {e["event_type"] for e in final["events"]}
    assert "approval_requested" in events


def test_terminal_approval_rejected_fails_task(isolated_db, monkeypatch):
    def fake_create_approval(*, command, rationale, shell, workspace_root,
                             source, explanation=None, session_id=None):
        return {"id": 43, "status": "pending", "command": command}

    def fake_get_approval(approval_id):
        return {"id": 43, "status": "rejected", "output": None,
                "exit_code": None, "error": "user said no",
                "decision_note": "not allowed"}

    monkeypatch.setattr(
        agent_orchestrator.terminal_approvals, "create_approval", fake_create_approval
    )
    monkeypatch.setattr(
        agent_orchestrator.terminal_approvals, "get_approval", fake_get_approval
    )
    monkeypatch.setattr(agent_orchestrator, "APPROVAL_POLL_INTERVAL", 0.01)

    gateway = FakeGateway([
        {"content": PLAN_JSON, "model": "fake-model"},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider", gateway.resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", gateway.complete)

    terminal_plan = json.dumps({
        "tasks": [
            {"title": "Run dir", "instruction": "list files",
             "role": "worker", "tool": "terminal",
             "tool_input": {"command": "dir"}},
        ]
    })
    gateway.complete_responses = [
        {"content": terminal_plan, "model": "fake-model"},
    ]

    _, final = _run(_scenario_create_job(goal="run a command"))
    assert final["status"] == "failed"
    assert any("Approval rejected" in (t["error"] or "") for t in final["tasks"])


def test_terminal_workspace_outside_roots_fails_honestly(isolated_db, monkeypatch):
    def fake_create_approval(*, command, rationale, shell, workspace_root,
                             source, explanation=None, session_id=None):
        raise TerminalError(
            "Path is outside allowed workspace roots.",
            403, "path_outside_workspace",
        )

    monkeypatch.setattr(
        agent_orchestrator.terminal_approvals, "create_approval", fake_create_approval
    )

    gateway = FakeGateway([
        {"content": PLAN_JSON, "model": "fake-model"},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider", gateway.resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", gateway.complete)

    terminal_plan = json.dumps({
        "tasks": [
            {"title": "Run dir", "instruction": "list files",
             "role": "worker", "tool": "terminal",
             "tool_input": {"command": "dir"}},
        ]
    })
    gateway.complete_responses = [
        {"content": terminal_plan, "model": "fake-model"},
    ]

    _, final = _run(_scenario_create_job(goal="run a command"))
    assert final["status"] == "failed"
    assert any(
        "workspace root inside TERMINAL_WORKSPACE_ROOTS" in (t["error"] or "")
        for t in final["tasks"]
    )


# ---------------------------------------------------------------------------
# Workflow CRUD tests
# ---------------------------------------------------------------------------


def test_workflows_seed_builtins(isolated_db):
    agent_orchestrator.ensure_builtin_workflows()
    wfs = agent_orchestrator.list_workflows()["workflows"]
    names = {w["name"] for w in wfs}
    assert {"Security review", "Feature implementation", "Research brief"} <= names
    assert all(w["is_builtin"] for w in wfs if w["name"] in names)


def test_workflow_crud(isolated_db):
    agent_orchestrator.ensure_builtin_workflows()
    created = agent_orchestrator.create_workflow(
        name="Custom wf", description="d", definition={"roles": ["worker"]}
    )
    assert created["name"] == "Custom wf"
    assert created["is_builtin"] is False

    fetched = agent_orchestrator.get_workflow(created["id"])
    assert fetched["id"] == created["id"]

    updated = agent_orchestrator.update_workflow(
        created["id"], name="Custom wf v2"
    )
    assert updated["name"] == "Custom wf v2"

    assert agent_orchestrator.delete_workflow(created["id"]) is True

    # Built-ins cannot be updated or deleted.
    builtins = [w for w in agent_orchestrator.list_workflows()["workflows"]
                if w["is_builtin"]]
    assert builtins, "expected seeded built-ins"
    b = builtins[0]
    with pytest.raises(agent_orchestrator.OrchestrationError) as exc:
        agent_orchestrator.update_workflow(b["id"], name="nope")
    assert exc.value.code == "builtin_workflow"
    with pytest.raises(agent_orchestrator.OrchestrationError) as exc:
        agent_orchestrator.delete_workflow(b["id"])
    assert exc.value.code == "builtin_workflow"


# ---------------------------------------------------------------------------
# API endpoint tests
# ---------------------------------------------------------------------------


def _api_wait_terminal(client, job_id, timeout=5.0):
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        last = client.get(f"/api/jobs/{job_id}").json()
        if last["status"] in ("completed", "failed", "cancelled"):
            return last
    raise AssertionError(f"job {job_id} did not terminate; last={last}")


def test_api_create_list_get_cancel_delete(isolated_db, monkeypatch):
    gateway = FakeGateway([
        {"content": PLAN_JSON, "model": "fake-model", "tokens_in": 2, "tokens_out": 1},
        {"content": "ok", "model": "fake-model", "tokens_in": 2, "tokens_out": 1},
        {"content": "report", "model": "fake-model", "tokens_in": 2, "tokens_out": 1},
        {"content": "final report", "model": "fake-model", "tokens_in": 2, "tokens_out": 1},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider", gateway.resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", gateway.complete)

    with TestClient(app) as client:
        r = client.post("/api/jobs", json={
            "title": "API job", "goal": "Do the thing", "provider_id": None,
            "budget": {"max_tasks": 3, "max_runtime_seconds": 60},
        })
        assert r.status_code == 201, r.text
        job = r.json()
        assert job["title"] == "API job"
        assert job["goal"] == "Do the thing"

        final = _api_wait_terminal(client, job["id"])
        assert final["status"] == "completed"

        # list
        r = client.get("/api/jobs")
        assert r.status_code == 200
        assert r.json()["total"] >= 1

        # get
        r = client.get(f"/api/jobs/{job['id']}")
        assert r.status_code == 200
        assert r.json()["id"] == job["id"]

        # delete terminal
        r = client.delete(f"/api/jobs/{job['id']}")
        assert r.status_code == 200
        assert r.json() == {"deleted": True}


def test_api_validation_errors(isolated_db, monkeypatch):
    monkeypatch.setattr(provider_gateway, "resolve_provider", FakeGateway().resolve_provider)
    monkeypatch.setattr(provider_gateway, "complete", FakeGateway().complete)

    with TestClient(app) as client:
        # missing goal
        r = client.post("/api/jobs", json={"title": "x"})
        assert r.status_code == 400
        # bad budget
        r = client.post("/api/jobs", json={"goal": "x", "budget": "not-a-dict"})
        assert r.status_code == 400
        # get missing
        r = client.get("/api/jobs/999999")
        assert r.status_code == 404


def test_api_workflows_crud(isolated_db, monkeypatch):
    agent_orchestrator.ensure_builtin_workflows()
    with TestClient(app) as client:
        r = client.get("/api/workflows")
        assert r.status_code == 200
        names = {w["name"] for w in r.json()["workflows"]}
        assert {"Security review", "Feature implementation", "Research brief"} <= names

        r = client.post("/api/workflows", json={
            "name": "Api custom", "definition": {"roles": ["worker"]},
        })
        assert r.status_code == 201
        wf = r.json()
        wf_id = wf["id"]

        r = client.patch(f"/api/workflows/{wf_id}", json={"name": "Api custom v2"})
        assert r.status_code == 200
        assert r.json()["name"] == "Api custom v2"

        r = client.delete(f"/api/workflows/{wf_id}")
        assert r.status_code == 200
        assert r.json() == {"deleted": True}

        # built-in delete rejected
        builtin = [w for w in client.get("/api/workflows").json()["workflows"]
                   if w["is_builtin"]][0]
        r = client.delete(f"/api/workflows/{builtin['id']}")
        assert r.status_code == 400
