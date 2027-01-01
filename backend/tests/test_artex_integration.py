"""Tests for the ARTEX integration layer.

Covers loopback config validation, health probing against a mock transport,
permission mapping, payload adapters, idempotent sync planning, and the
/artex API routes. No real network calls and no live ARTEX service required.
"""

from __future__ import annotations

import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.migrations import initialize_database
from app.db.session import close_connection
from app.integrations.artex.adapter import map_artex_asset_to_entity, map_artex_finding_to_evidence
from app.integrations.artex.client import ArtexClient
from app.integrations.artex.compatibility import classification_counts, list_capabilities
from app.integrations.artex.config import ArtexConfig
from app.integrations.artex.permissions import can_dispatch, map_role, requires_authorization
from app.integrations.artex.synchronization import plan_sync
from main import app


@pytest.fixture()
def db(tmp_path, monkeypatch):
    db_path = tmp_path / "artex_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield
    close_connection()


@pytest.fixture()
def client(db):
    with TestClient(app) as test_client:
        yield test_client


def test_config_defaults_loopback():
    cfg = ArtexConfig()
    cfg.validate()
    assert cfg.base_url == "http://127.0.0.1:8787"


def test_config_rejects_non_loopback_by_default():
    cfg = ArtexConfig(base_url="https://artex.example.com")
    with pytest.raises(ValueError):
        cfg.validate()


def test_health_probe_reachable():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"status": "ok"})

    client = ArtexClient(ArtexConfig(), transport=httpx.MockTransport(handler))
    result = asyncio.run(client.health())
    assert result["reachable"] is True
    assert result["status_code"] == 200


def test_health_probe_unreachable_is_honest():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    client = ArtexClient(ArtexConfig(), transport=httpx.MockTransport(handler))
    result = asyncio.run(client.health())
    assert result["reachable"] is False
    assert result["error"]


def test_permissions_passive_and_active():
    assert requires_authorization("passive") is False
    assert requires_authorization("authorized_active") is True

    ok, reasons = can_dispatch(
        collection_mode="passive",
        investigation_authorization_status="pending",
        authorization_granted=False,
    )
    assert ok is True and reasons == []

    ok, reasons = can_dispatch(
        collection_mode="authorized_active",
        investigation_authorization_status="pending",
        authorization_granted=False,
    )
    assert ok is False and len(reasons) == 2

    ok, _ = can_dispatch(
        collection_mode="authorized_active",
        investigation_authorization_status="authorized",
        authorization_granted=True,
    )
    assert ok is True


def test_role_mapping():
    assert map_role("planner") == "planner"
    assert map_role("explorer") == "security_researcher"
    assert map_role("verifier") == "reviewer"
    assert map_role("unknown") == "worker"


def test_capability_matrix_complete():
    caps = list_capabilities()
    assert len(caps) >= 20
    counts = classification_counts()
    assert sum(counts.values()) == len(caps)
    for cap in caps:
        assert cap["classification"] in {"A", "B", "C", "D", "E", "F", "G"}


def test_sync_plan_idempotent():
    plan = plan_sync(["a", "b"], ["b", "c", "c", "a", "d"])
    assert plan == {"create": ["c", "d"], "skip": ["b", "a"]}


def test_adapter_finding_preserves_provenance():
    ev = map_artex_finding_to_evidence(
        {"id": "f1", "task_id": "t1", "title": "Open redirect", "url": "https://example.com/x"},
        "inv-1",
    )
    assert ev["investigation_id"] == "inv-1"
    assert ev["metadata"]["artex_finding_id"] == "f1"
    assert len(ev["metadata"]["content_sha256"]) == 64


def test_adapter_asset_normalizes():
    ent = map_artex_asset_to_entity(
        {"id": "a1", "type": "domain", "value": "EXAMPLE.com"}, "inv-1"
    )
    assert ent["entity_value"] == "EXAMPLE.com"
    assert ent["normalized_value"] == "example.com"


def test_api_status_endpoint(client, monkeypatch):
    async def fake_probe(*args, **kwargs):
        return {"reachable": False, "status_code": None, "health": None, "ready": None, "error": "unreachable (test)"}

    monkeypatch.setattr("app.api.artex.probe_artex", fake_probe)
    resp = client.get("/api/artex/status")
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["enabled"] is True
    assert data["service"]["reachable"] is False
    assert data["source_commit"]


def test_api_capabilities_endpoint(client):
    resp = client.get("/api/artex/capabilities")
    assert resp.status_code == 200
    data = resp.json()
    assert data["total"] >= 20
    assert "B" in data["classification_counts"]


def test_api_sync_plan_endpoint(client):
    resp = client.post(
        "/api/artex/sync-plan",
        json={"existing_ids": ["a"], "incoming_ids": ["a", "b"]},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"create": ["b"], "skip": ["a"]}


def test_proxy_root_redirects_to_login(client):
    resp = client.get("/artex-app", follow_redirects=False)
    assert resp.status_code == 307
    assert resp.headers["location"] == "/artex-app/login"


def test_proxy_returns_honest_502_when_artex_down(client, monkeypatch):
    monkeypatch.setenv("ARTEX_BASE_URL", "http://127.0.0.1:9")
    resp = client.get("/artex-app/login", follow_redirects=False)
    assert resp.status_code == 502
    assert resp.json()["type"] == "artex_unavailable"


def test_proxy_strips_framing_and_corp_headers():
    from app.integrations.artex.proxy import _filtered_response_headers

    upstream = httpx.Response(
        200,
        headers={
            "content-type": "text/html",
            "x-frame-options": "SAMEORIGIN",
            "content-security-policy": "frame-ancestors 'self'",
            "cross-origin-resource-policy": "same-origin",
            "cross-origin-opener-policy": "same-origin",
            "cross-origin-embedder-policy": "require-corp",
            "cache-control": "no-cache",
        },
    )
    filtered = {k.lower() for k in _filtered_response_headers(upstream)}
    assert "x-frame-options" not in filtered
    assert "content-security-policy" not in filtered
    assert "cross-origin-resource-policy" not in filtered
    assert "cross-origin-opener-policy" not in filtered
    assert "cross-origin-embedder-policy" not in filtered
    assert "cache-control" in filtered


def test_proxy_does_not_swallow_elevyn_api(client):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"
    resp = client.get("/api/artex/status")
    assert resp.status_code == 200


def test_proxy_root_still_elevyn(client):
    resp = client.get("/")
    assert resp.status_code == 200
    assert resp.json()["name"] == "elevyn.log"


def test_js_rewrite_prefixes():
    from app.integrations.artex.proxy import _JS_REWRITES

    sample = b'fetch(`/api${p}`); fetch("/api/tasks"); const u="/api/x/y";'
    out = sample
    for old, new in _JS_REWRITES:
        out = out.replace(old, new)
    assert b"/artex-api" in out
    assert b"`/api$" not in out
    assert b'"/api/' not in out
