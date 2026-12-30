"""Tests for the Learning Lab evaluation service and API.

Runs on an isolated temporary SQLite database and monkeypatches the AI
provider gateway so no real network calls or model providers are required.
"""

import asyncio
import time

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.migrations import initialize_database
from app.db.session import close_connection
from app.services.ai import provider_gateway
from app.services import learning_lab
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


class FakeComplete:
    """Queueable stand-in for provider_gateway.complete."""

    def __init__(self, responses=None):
        self.responses = list(responses or [])
        self.calls = []

    async def __call__(self, *, provider_id=None, model, messages,
                       temperature=0.7, max_tokens=1024, timeout=120.0):
        self.calls.append(
            (provider_id, model, list(messages), temperature, max_tokens, timeout)
        )
        if not self.responses:
            raise provider_gateway.ProviderError(
                "no more fake responses", "no_response"
            )
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response


async def _wait_run(run_id, statuses, timeout=5.0):
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        last = learning_lab.get_run(run_id)
        if last["status"] in statuses:
            return last
        await asyncio.sleep(0.05)
    raise AssertionError(
        f"run {run_id} never reached {statuses}; last={last['status'] if last else None}"
    )


def _run(coro):
    return asyncio.run(coro)


# ---------------------------------------------------------------------------
# Service-level eval run tests
# ---------------------------------------------------------------------------


def test_create_run_completes_honestly(isolated_db, monkeypatch):
    complete = FakeComplete([
        {"content": "output A1", "model": "m1", "tokens_in": 5, "tokens_out": 4},
        {"content": "output A2", "model": "m2", "tokens_in": 5, "tokens_out": 4},
        {"content": "output B1", "model": "m1", "tokens_in": 5, "tokens_out": 4},
        {"content": "output B2", "model": "m2", "tokens_in": 5, "tokens_out": 4},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider",
                        lambda provider_id=None: {"id": 1, "name": "f", "kind": "ollama",
                                                  "default_model": "m", "models": [],
                                                  "api_key": None})
    monkeypatch.setattr(provider_gateway, "complete", complete)

    run, final = _run(_scenario_create_run(
        name="Eval 1",
        dataset=["prompt one", "prompt two"],
        models=[{"provider_id": None, "model": "m1"},
                {"provider_id": None, "model": "m2"}],
    ))
    assert final["status"] == "completed"
    assert final["error"] == ""
    results = final["results"]
    assert len(results) == 4  # 2 cases × 2 models
    outputs = {r["output"] for r in results}
    assert outputs == {"output A1", "output A2", "output B1", "output B2"}
    assert all(r["error"] == "" for r in results)

    metrics = final["metrics"]
    assert metrics["cases"] == 2
    assert metrics["models"] == 2
    assert metrics["total_calls"] == 4
    assert metrics["succeeded"] == 4
    assert metrics["failed"] == 0
    assert metrics["total_tokens_in"] == 20
    assert metrics["total_tokens_out"] == 16
    assert metrics["avg_latency_ms"] is not None


async def _scenario_create_run(name, dataset, models, temperature=0.7):
    run = await learning_lab.create_run(
        name=name, dataset=dataset, models=models, temperature=temperature
    )
    final = await _wait_run(run["id"], {"completed", "failed", "cancelled"})
    return run, final


def test_all_calls_failing_still_completes_honestly(isolated_db, monkeypatch):
    complete = FakeComplete([
        provider_gateway.ProviderError("down", "connection_error"),
        provider_gateway.ProviderError("down", "connection_error"),
        provider_gateway.ProviderError("down", "connection_error"),
        provider_gateway.ProviderError("down", "connection_error"),
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider",
                        lambda provider_id=None: {"id": 1, "name": "f", "kind": "ollama",
                                                  "default_model": "m", "models": [],
                                                  "api_key": None})
    monkeypatch.setattr(provider_gateway, "complete", complete)

    _, final = _run(_scenario_create_run(
        name="Failing",
        dataset=["p1"],
        models=[{"provider_id": None, "model": "m1"}, {"provider_id": None, "model": "m2"}],
    ))
    assert final["status"] == "completed"  # honest completion, failures recorded
    results = final["results"]
    assert len(results) == 2
    assert all(r["output"] == "" for r in results)
    assert all(r["error"] == "down" for r in results)
    metrics = final["metrics"]
    assert metrics["succeeded"] == 0
    assert metrics["failed"] == 2
    assert "down" in metrics["errors"]


def test_invalid_dataset_and_models_rejected(isolated_db, monkeypatch):
    with pytest.raises(ValueError, match="at least one case"):
        _run(learning_lab.create_run(name="x", dataset=[], models=[{"provider_id": None, "model": "m"}]))

    with pytest.raises(ValueError, match="empty prompt"):
        _run(learning_lab.create_run(
            name="x", dataset=[""], models=[{"provider_id": None, "model": "m"}]
        ))

    with pytest.raises(ValueError, match="at least one model"):
        _run(learning_lab.create_run(name="x", dataset=["p"], models=[]))

    with pytest.raises(ValueError, match="empty model"):
        _run(learning_lab.create_run(
            name="x", dataset=["p"], models=[{"provider_id": None, "model": ""}]
        ))


def test_cancel_run_marks_cancelled(isolated_db, monkeypatch):
    event = asyncio.Event()

    async def blocking_complete(*a, **k):
        await event.wait()
        return {"content": "ok", "model": "m", "tokens_in": 1, "tokens_out": 1}

    monkeypatch.setattr(provider_gateway, "resolve_provider",
                        lambda provider_id=None: {"id": 1, "name": "f", "kind": "ollama",
                                                  "default_model": "m", "models": [],
                                                  "api_key": None})
    monkeypatch.setattr(provider_gateway, "complete", blocking_complete)

    async def main():
        run = await learning_lab.create_run(
            name="Cancel", dataset=["p1", "p2"],
            models=[{"provider_id": None, "model": "m1"}],
        )
        for _ in range(200):
            r = learning_lab.get_run(run["id"])
            if r["status"] == "running":
                break
            await asyncio.sleep(0.01)
        assert learning_lab.get_run(run["id"])["status"] == "running"
        result = learning_lab.cancel_run(run["id"])
        assert result["status"] == "cancelled"
        event.set()
        return run["id"]

    run_id = _run(main())
    final = learning_lab.get_run(run_id)
    assert final["status"] == "cancelled"


def test_delete_only_terminal(isolated_db, monkeypatch):
    complete = FakeComplete([
        {"content": "done", "model": "m1", "tokens_in": 1, "tokens_out": 1},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider",
                        lambda provider_id=None: {"id": 1, "name": "f", "kind": "ollama",
                                                  "default_model": "m", "models": [],
                                                  "api_key": None})
    monkeypatch.setattr(provider_gateway, "complete", complete)

    _, final = _run(_scenario_create_run(
        name="Del",
        dataset=["p1"],
        models=[{"provider_id": None, "model": "m1"}],
    ))
    assert final["status"] == "completed"

    assert learning_lab.delete_run(final["id"]) is True
    with pytest.raises(ValueError, match="not found"):
        learning_lab.get_run(final["id"])


def test_recover_stale_runs(isolated_db):
    # Mark a run as running with no active background task -> stale.
    from app.db.session import get_connection, transaction
    now = "2026-01-01T00:00:00+00:00"
    with transaction() as conn:
        cur = conn.execute(
            "INSERT INTO eval_runs (name, description, dataset, models, status, metrics, error, created_at, started_at) "
            "VALUES (?, 'd', '[]', '[]', 'running', '{}', '', ?, ?)",
            ("Stale", now, now),
        )
        run_id = int(cur.lastrowid)

    count = learning_lab.recover_stale_runs()
    assert count == 1
    run = learning_lab.get_run(run_id)
    assert run["status"] == "failed"
    assert "Interrupted by server restart." in run["error"]


# ---------------------------------------------------------------------------
# API endpoint tests
# ---------------------------------------------------------------------------


def _api_wait_terminal(client, run_id, timeout=5.0):
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        last = client.get(f"/api/learning/runs/{run_id}").json()
        if last["status"] in ("completed", "failed", "cancelled"):
            return last
    raise AssertionError(f"run {run_id} did not terminate; last={last}")


def test_api_create_list_get_cancel_delete(isolated_db, monkeypatch):
    complete = FakeComplete([
        {"content": "o1", "model": "m1", "tokens_in": 1, "tokens_out": 1},
        {"content": "o2", "model": "m2", "tokens_in": 1, "tokens_out": 1},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider",
                        lambda provider_id=None: {"id": 1, "name": "f", "kind": "ollama",
                                                  "default_model": "m", "models": [],
                                                  "api_key": None})
    monkeypatch.setattr(provider_gateway, "complete", complete)

    with TestClient(app) as client:
        r = client.post("/api/learning/runs", json={
            "name": "API eval",
            "dataset": ["p1", "p2"],
            "models": [{"provider_id": None, "model": "m1"},
                       {"provider_id": None, "model": "m2"}],
        })
        assert r.status_code == 201, r.text
        run = r.json()
        assert run["name"] == "API eval"

        final = _api_wait_terminal(client, run["id"])
        assert final["status"] == "completed"
        assert len(final["results"]) == 4

        # list
        r = client.get("/api/learning/runs")
        assert r.status_code == 200
        assert r.json()["total"] >= 1

        # delete terminal
        r = client.delete(f"/api/learning/runs/{run['id']}")
        assert r.status_code == 200
        assert r.json() == {"deleted": True}


def test_api_validation_and_not_found(isolated_db, monkeypatch):
    complete = FakeComplete([
        {"content": "o", "model": "m", "tokens_in": 1, "tokens_out": 1},
    ])
    monkeypatch.setattr(provider_gateway, "resolve_provider",
                        lambda provider_id=None: {"id": 1, "name": "f", "kind": "ollama",
                                                  "default_model": "m", "models": [],
                                                  "api_key": None})
    monkeypatch.setattr(provider_gateway, "complete", complete)

    with TestClient(app) as client:
        # missing name
        r = client.post("/api/learning/runs", json={"dataset": ["p"],
                                                    "models": [{"provider_id": None, "model": "m"}]})
        assert r.status_code == 400
        # empty dataset
        r = client.post("/api/learning/runs", json={"name": "x", "dataset": [],
                                                    "models": [{"provider_id": None, "model": "m"}]})
        assert r.status_code == 400
        # get missing
        r = client.get("/api/learning/runs/999999")
        assert r.status_code == 404
        # delete after terminal -> 200
        r = client.post("/api/learning/runs", json={
            "name": "x", "dataset": ["p"],
            "models": [{"provider_id": None, "model": "m"}],
        })
        assert r.status_code == 201
        run_id = r.json()["id"]
        deadline = time.monotonic() + 5.0
        while time.monotonic() < deadline:
            st = client.get(f"/api/learning/runs/{run_id}").json()["status"]
            if st in ("completed", "failed", "cancelled"):
                break
        r = client.delete(f"/api/learning/runs/{run_id}")
        assert r.status_code == 200
        assert r.json() == {"deleted": True}
