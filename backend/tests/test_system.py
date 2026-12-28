"""System telemetry, active-model switching and scoped Ollama control tests."""

import time

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db import repositories
from app.db.migrations import initialize_database
from app.db.session import close_connection
from app.services import system_service as system
from app.services.ai import ollama_service
from main import app


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    db_path = tmp_path / "elevyn_system_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield str(db_path)
    close_connection()


@pytest.fixture()
def client(isolated_db, monkeypatch):
    def fake_probe(timeout: float = 1.0):
        return {
            "connected": True,
            "url": "http://127.0.0.1:11434",
            "installed_models": 2,
            "running_models": [],
            "error": None,
            "checked_at": system._iso(system._utc_now()),
        }

    monkeypatch.setattr(system, "_probe_ollama", fake_probe)
    # The sampler caches Ollama probe results for a couple of seconds; clear
    # any state left by earlier tests so this fixture observes fake_probe.
    with system._sampler._lock:
        system._sampler._ollama_state = None
    return TestClient(app)


@pytest.fixture()
def reset_ollama_control(monkeypatch):
    monkeypatch.setattr(system, "_ollama_proc", None)
    yield
    monkeypatch.setattr(system, "_ollama_proc", None)


def test_telemetry_reports_real_measured_metrics(client):
    response = client.get("/api/system/telemetry")
    assert response.status_code == 200
    data = response.json()

    assert data["data_source"].startswith("psutil")
    assert 0.0 <= data["cpu"]["percent"] <= 100.0
    assert data["cpu"]["logical_cores"] >= 1
    assert 0.0 <= data["memory"]["percent"] <= 100.0
    assert data["memory"]["total_bytes"] > 0
    assert 0.0 <= data["disk"]["percent"] <= 100.0
    assert data["disk"]["total_bytes"] > 0
    assert data["process"]["pid"] > 0
    assert data["backend"]["status"] == "ok"
    assert data["backend"]["db_exists"] is True
    assert data["ollama"]["connected"] is True
    assert data["ollama"]["installed_models"] == 2
    assert data["ollama"]["active_model"]
    assert data["uptime"]["backend_seconds"] >= 0
    assert data["uptime"]["system_seconds"] >= 0

    service_ids = {item["id"] for item in data["services"]}
    assert {"backend", "database", "ollama", "model"} <= service_ids

    # GPU: either a real 0-100 reading with a source, or an explicit
    # unsupported state with null percent - never a fabricated number.
    gpu = data["gpu"]
    if gpu["supported"]:
        assert gpu["percent"] is None or 0.0 <= gpu["percent"] <= 100.0
        assert gpu["source"]
    else:
        assert gpu["percent"] is None
        assert gpu["reason"]


def test_pulse_returns_bounded_real_history_and_snapshot(client):
    response = client.get("/api/system/pulse?limit=10")
    assert response.status_code == 200
    data = response.json()

    assert data["interval_seconds"] == 5.0
    assert data["history_capacity"] == 720
    assert 1 <= len(data["samples"]) <= 10
    sample = data["samples"][-1]
    assert {"t", "cpu", "ram", "disk", "gpu", "ollama_connected"} <= set(sample)
    assert 0.0 <= sample["ram"] <= 100.0
    assert "snapshot" in data and data["snapshot"]["backend"]["status"] == "ok"

    # History grows across sampler ticks without exceeding the requested limit.
    time.sleep(0.1)
    assert len(client.get("/api/system/pulse?limit=720").json()["samples"]) >= 1
    assert client.get("/api/system/pulse?limit=9").status_code == 422
    assert client.get("/api/system/pulse?limit=721").status_code == 422


def test_model_switch_validates_installed_models_and_persists(client, monkeypatch):
    monkeypatch.setattr(
        system, "_installed_models", lambda: ["qwen3.5:4b", "llama3.2:3b"]
    )

    rejected = client.put("/api/system/model", json={"model": "not-installed:1b"})
    assert rejected.status_code == 400
    assert rejected.json()["detail"]["code"] == "model_not_installed"
    assert repositories.get_setting("default_model") == "qwen3.5:4b"

    assert client.put("/api/system/model", json={"model": ""}).status_code == 422

    accepted = client.put("/api/system/model", json={"model": "llama3.2:3b"})
    assert accepted.status_code == 200
    assert accepted.json()["model"] == "llama3.2:3b"
    assert accepted.json()["persisted"] is True
    assert repositories.get_setting("default_model") == "llama3.2:3b"

    # Active-model helper used by runtime status and chat picks up the DB value.
    assert ollama_service.get_active_model() == "llama3.2:3b"
    assert system.get_active_model() == "llama3.2:3b"


def test_model_switch_reports_ollama_unavailable(client, monkeypatch):
    def unavailable():
        raise system.SystemServiceError(
            "Ollama is not reachable; cannot verify installed models.",
            status_code=503,
            code="connection_error",
        )

    monkeypatch.setattr(system, "_installed_models", unavailable)
    response = client.put("/api/system/model", json={"model": "qwen3.5:4b"})
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "connection_error"


def test_ollama_stop_refuses_externally_managed_process(client, reset_ollama_control):
    response = client.post("/api/system/ollama/stop")
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "not_managed"


def test_ollama_start_is_noop_when_already_running(client, reset_ollama_control, monkeypatch):
    def fail_popen(*args, **kwargs):  # pragma: no cover - must not be called
        raise AssertionError("Popen must not be called when Ollama is reachable")

    monkeypatch.setattr(system.subprocess, "Popen", fail_popen)
    response = client.post("/api/system/ollama/start")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "already_running"
    assert payload["connected"] is True
    assert payload["managed"] is False


def test_ollama_start_reports_missing_executable(client, reset_ollama_control, monkeypatch):
    monkeypatch.setattr(
        system,
        "_probe_ollama",
        lambda timeout=1.0: {
            "connected": False,
            "url": "http://127.0.0.1:11434",
            "installed_models": 0,
            "running_models": [],
            "error": "offline",
            "checked_at": system._iso(system._utc_now()),
        },
    )
    monkeypatch.setattr(system.shutil, "which", lambda name: None)
    response = client.post("/api/system/ollama/start")
    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "ollama_not_found"
