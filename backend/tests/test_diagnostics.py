"""Tests for diagnostics and onboarding (probes monkeypatched, deterministic)."""

import asyncio
import shutil

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.session import close_connection, get_connection
from app.db.migrations import initialize_database
from app.services import diagnostics_service
from main import app


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    db_path = tmp_path / "elevyn_diag_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield str(db_path)
    close_connection()


@pytest.fixture()
def client(isolated_db):
    return TestClient(app)


# --- deterministic probe overrides ---

def _fake_ollama_connected(models):
    async def _probe():
        return {
            "connected": True,
            "url": settings.OLLAMA_BASE_URL,
            "models": models,
            "error": None,
        }
    return _probe


def _fake_ollama_unreachable():
    async def _probe():
        return {
            "connected": False,
            "url": settings.OLLAMA_BASE_URL,
            "models": [],
            "error": "connection refused",
        }
    return _probe


def _apply_probe_overrides(monkeypatch, ollama_connected=True, docker_cli=False):
    monkeypatch.setattr(
        diagnostics_service, "_probe_ollama",
        _fake_ollama_connected(["qwen3.5:4b"]) if ollama_connected
        else _fake_ollama_unreachable(),
    )
    async def _fake_docker():
        return {"cli": docker_cli, "daemon": docker_cli, "version": "25.0.0" if docker_cli else None, "error": None}
    monkeypatch.setattr(diagnostics_service, "_probe_docker_cli", _fake_docker)
    monkeypatch.setattr(diagnostics_service, "_probe_local_tools", lambda: {
        "installed": ["git", "python"], "missing": ["semgrep", "bandit"],
    })
    monkeypatch.setattr(diagnostics_service, "_probe_winpty", lambda: {"available": True})
    monkeypatch.setattr(diagnostics_service, "_get_shell_specs", lambda: {
        "powershell": {"id": "powershell", "label": "Windows PowerShell", "executable": "pwsh"},
    })
    monkeypatch.setattr(diagnostics_service, "_workspace_roots", lambda: ["C:/workspace"])


# --- collect_diagnostics tests ---

@pytest.mark.asyncio
async def test_collect_diagnostics_structure_and_summary(monkeypatch, isolated_db):
    _apply_probe_overrides(monkeypatch, ollama_connected=True, docker_cli=False)
    report = await diagnostics_service.collect_diagnostics()

    assert "generated_at" in report
    assert "environment" in report
    assert "summary" in report
    assert "checks" in report
    env = report["environment"]
    assert env["app_version"] == settings.APP_VERSION
    assert env["python"]
    assert env["platform"]
    assert env["database_path"] == settings.DATABASE_PATH

    summary = report["summary"]
    assert summary["total"] == len(report["checks"])
    assert summary["ok"] + summary["warn"] + summary["fail"] + summary["unavailable"] == summary["total"]

    check_ids = {c["id"] for c in report["checks"]}
    expected = {
        "backend", "database", "ollama", "embeddings", "terminal",
        "ai_providers", "secrets_vault", "local_tools", "mcp",
        "local_api_guard", "workspace_paths", "system", "sandbox",
    }
    assert expected <= check_ids

    for check in report["checks"]:
        assert check["status"] in ("ok", "warn", "fail", "unavailable")
        assert check["label"]
        assert check["detail"]
        assert "data" in check


@pytest.mark.asyncio
async def test_ollama_unreachable_is_unavailable_not_fail(monkeypatch, isolated_db):
    _apply_probe_overrides(monkeypatch, ollama_connected=False, docker_cli=False)
    report = await diagnostics_service.collect_diagnostics()
    checks = {c["id"]: c for c in report["checks"]}
    assert checks["ollama"]["status"] == "unavailable"
    assert "not running" in checks["ollama"]["detail"].lower()
    assert checks["ollama"]["remediation"]
    # embeddings also unavailable when ollama down
    assert checks["embeddings"]["status"] == "unavailable"


@pytest.mark.asyncio
async def test_ollama_no_models_is_warn(monkeypatch, isolated_db):
    _apply_probe_overrides(monkeypatch, ollama_connected=True, docker_cli=False)

    async def no_models():
        return {"connected": True, "url": settings.OLLAMA_BASE_URL, "models": [], "error": None}
    monkeypatch.setattr(diagnostics_service, "_probe_ollama", no_models)
    report = await diagnostics_service.collect_diagnostics()
    checks = {c["id"]: c for c in report["checks"]}
    assert checks["ollama"]["status"] == "warn"
    assert "no models" in checks["ollama"]["detail"].lower()


@pytest.mark.asyncio
async def test_docker_cli_missing_is_unavailable(monkeypatch, isolated_db):
    _apply_probe_overrides(monkeypatch, ollama_connected=True, docker_cli=False)

    async def docker_missing():
        return {"cli": False, "daemon": False, "version": None, "error": None}
    monkeypatch.setattr(diagnostics_service, "_probe_docker_cli", docker_missing)
    monkeypatch.setattr("shutil.which", lambda name: None if name == "docker" else shutil.which(name))
    report = await diagnostics_service.collect_diagnostics()
    checks = {c["id"]: c for c in report["checks"]}
    assert checks["sandbox"]["status"] == "unavailable"
    assert "Docker not detected" in checks["sandbox"]["detail"]


# --- collect_onboarding tests ---

@pytest.mark.asyncio
async def test_onboarding_steps_shape(monkeypatch, isolated_db):
    _apply_probe_overrides(monkeypatch, ollama_connected=True, docker_cli=False)
    # ensure DB has no projects
    conn = get_connection()
    conn.execute("DELETE FROM local_projects")
    conn.commit()

    result = await diagnostics_service.collect_onboarding()
    assert "steps" in result
    assert "completed" in result
    assert "total" in result
    assert "ready" in result
    assert result["total"] == len(result["steps"])
    assert isinstance(result["ready"], bool)

    step_ids = {s["id"] for s in result["steps"]}
    expected = {
        "backend_running", "database_ready", "local_model", "project_registered",
        "security_tools", "vault_encryption", "terminal_winpty",
    }
    assert expected <= step_ids

    for step in result["steps"]:
        assert step["id"]
        assert step["title"]
        assert step["description"]
        assert isinstance(step["done"], bool)
        assert isinstance(step["optional"], bool)
        assert step["action_href"]
        assert step["action_label"]

    # No project registered → project_registered not done → not ready
    assert result["ready"] is False
    project_step = [s for s in result["steps"] if s["id"] == "project_registered"][0]
    assert project_step["done"] is False
    assert project_step["optional"] is False


@pytest.mark.asyncio
async def test_onboarding_ready_when_project_registered(monkeypatch, isolated_db, tmp_path):
    _apply_probe_overrides(monkeypatch, ollama_connected=True, docker_cli=False)
    # Make the terminal workspace root a writable tmp dir so terminal check passes.
    monkeypatch.setattr(diagnostics_service, "_workspace_roots", lambda: [str(tmp_path)])
    conn = get_connection()
    conn.execute(
        "INSERT INTO local_projects (name, absolute_path, status) VALUES (?, ?, 'active')",
        ("demo", "/tmp/demo"),
    )
    conn.commit()

    result = await diagnostics_service.collect_onboarding()
    project_step = [s for s in result["steps"] if s["id"] == "project_registered"][0]
    assert project_step["done"] is True
    # local_model done via ollama; required steps all done
    assert result["ready"] is True


# --- API tests ---

def test_api_diagnostics_endpoint(monkeypatch, client):
    _apply_probe_overrides(monkeypatch, ollama_connected=True, docker_cli=False)
    resp = client.get("/api/diagnostics")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert "summary" in body
    assert "checks" in body


def test_api_onboarding_endpoint(monkeypatch, client):
    _apply_probe_overrides(monkeypatch, ollama_connected=True, docker_cli=False)
    conn = get_connection()
    conn.execute(
        "INSERT INTO local_projects (name, absolute_path, status) VALUES (?, ?, 'active')",
        ("demo", "/tmp/demo"),
    )
    conn.commit()
    resp = client.get("/api/diagnostics/onboarding")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert "steps" in body
    assert "ready" in body
