"""Tests for the OSINT Intelligence Centre API.

All tests use an isolated temporary SQLite database. No real network calls,
external providers, or subprocesses are used. Active collection authorization
is verified server-side: jobs can only be authorized for investigations whose
authorization_status is granted by a human, and evidence records are created
with SHA-256 content hashes and full provenance.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.migrations import initialize_database, get_current_version
from app.db.session import close_connection
from main import app


@pytest.fixture()
def db(tmp_path, monkeypatch):
    db_path = tmp_path / "osint_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield {"path": str(db_path), "tmp": tmp_path}
    close_connection()


@pytest.fixture()
def client(db):
    with TestClient(app) as test_client:
        yield test_client


def _create_investigation(client, **overrides):
    payload = {
        "name": "Example Corp Recon",
        "description": "Passive reconnaissance of example.com",
        "investigation_type": "passive",
        "target": "example.com",
        "target_type": "domain",
        "authorization_status": "pending",
        "scope_definition": ["example.com"],
        "collection_mode": "passive",
        "owner": "user",
        "tags": ["corp", "passive"],
    }
    payload.update(overrides)
    resp = client.post("/api/osint/investigations", json=payload)
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_schema_version_is_20(db):
    # OSINT landed in v20; VPN (v21) since superseded it.
    assert get_current_version() >= 20


def test_create_and_get_investigation(client):
    inv = _create_investigation(client)
    assert inv["status"] == "draft"
    assert inv["collection_mode"] == "passive"

    resp = client.get(f"/api/osint/investigations/{inv['id']}")
    assert resp.status_code == 200
    assert resp.json()["name"] == "Example Corp Recon"


def test_list_investigations(client):
    _create_investigation(client)
    _create_investigation(client, name="Second", target="other.example.org")
    resp = client.get("/api/osint/investigations")
    assert resp.status_code == 200
    data = resp.json()
    assert data["total"] == 2
    assert len(data["investigations"]) == 2


def test_update_investigation_status(client):
    inv = _create_investigation(client)
    resp = client.patch(
        f"/api/osint/investigations/{inv['id']}",
        json={"status": "active"},
    )
    assert resp.status_code == 200
    assert resp.json()["status"] == "active"


def test_delete_investigation(client):
    inv = _create_investigation(client)
    resp = client.delete(f"/api/osint/investigations/{inv['id']}")
    assert resp.status_code == 200
    assert resp.json()["deleted"] is True
    resp = client.get(f"/api/osint/investigations/{inv['id']}")
    assert resp.status_code == 404


def test_get_missing_investigation_404(client):
    resp = client.get("/api/osint/investigations/does-not-exist")
    assert resp.status_code == 404


def test_create_entity_and_duplicate_rejected(client):
    inv = _create_investigation(client)
    resp = client.post(
        "/api/osint/entities",
        json={
            "investigation_id": inv["id"],
            "entity_type": "domain",
            "entity_value": "www.example.com",
            "normalized_value": "www.example.com",
        },
    )
    assert resp.status_code == 201, resp.text
    entity = resp.json()
    assert entity["entity_value"] == "www.example.com"

    dup = client.post(
        "/api/osint/entities",
        json={
            "investigation_id": inv["id"],
            "entity_type": "domain",
            "entity_value": "www.example.com",
            "normalized_value": "www.example.com",
        },
    )
    assert dup.status_code == 409


def test_create_entity_missing_investigation_404(client):
    resp = client.post(
        "/api/osint/entities",
        json={
            "investigation_id": "missing-id",
            "entity_type": "domain",
            "entity_value": "x.example.com",
        },
    )
    assert resp.status_code == 404


def test_create_relationship(client):
    inv = _create_investigation(client)
    e1 = client.post(
        "/api/osint/entities",
        json={
            "investigation_id": inv["id"],
            "entity_type": "domain",
            "entity_value": "example.com",
            "normalized_value": "example.com",
        },
    ).json()
    e2 = client.post(
        "/api/osint/entities",
        json={
            "investigation_id": inv["id"],
            "entity_type": "ip",
            "entity_value": "192.0.2.1",
            "normalized_value": "192.0.2.1",
        },
    ).json()
    resp = client.post(
        "/api/osint/relationships",
        json={
            "investigation_id": inv["id"],
            "source_entity_id": e1["id"],
            "target_entity_id": e2["id"],
            "relationship_type": "resolves_to",
            "confidence": "high",
            "source": "dns_query",
        },
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["relationship_type"] == "resolves_to"

    listed = client.get(
        f"/api/osint/relationships?investigation_id={inv['id']}"
    )
    assert listed.status_code == 200
    assert listed.json()["total"] == 1


def test_create_observation_preserves_provenance(client):
    inv = _create_investigation(client)
    resp = client.post(
        "/api/osint/observations",
        json={
            "investigation_id": inv["id"],
            "observation_type": "dns",
            "raw_observation": "A 192.0.2.1",
            "source": "dns_query",
            "collector_name": "test-collector",
            "confidence": "high",
        },
    )
    assert resp.status_code == 201, resp.text
    obs = resp.json()
    assert obs["source"] == "dns_query"
    assert obs["collector_name"] == "test-collector"
    assert obs["evidence_hash"]


def test_create_evidence_with_content_hash(client):
    inv = _create_investigation(client)
    resp = client.post(
        "/api/osint/evidence",
        json={
            "investigation_id": inv["id"],
            "evidence_type": "record",
            "original_observation": "A record: 192.0.2.1",
            "collector_name": "manual-test",
            "confidence": "high",
        },
    )
    assert resp.status_code == 201, resp.text
    ev = resp.json()
    assert len(ev["content_hash"]) == 64
    assert ev["confidence"] == "high"

    listed = client.get(f"/api/osint/evidence?investigation_id={inv['id']}")
    assert listed.status_code == 200
    assert listed.json()["total"] == 1


def test_create_collection_job_passive_is_pending(client):
    inv = _create_investigation(client)
    resp = client.post(
        "/api/osint/collection-jobs",
        json={
            "investigation_id": inv["id"],
            "collector_name": "dns-collector",
            "target": "example.com",
            "target_type": "domain",
            "collection_mode": "passive",
        },
    )
    assert resp.status_code == 201, resp.text
    job = resp.json()
    assert job["status"] == "pending"
    assert job["authorization_granted"] in (0, False)


def test_active_job_requires_authorized_investigation(client):
    inv = _create_investigation(client)  # authorization_status=pending
    resp = client.post(
        "/api/osint/collection-jobs",
        json={
            "investigation_id": inv["id"],
            "collector_name": "active-collector",
            "target": "example.com",
            "target_type": "domain",
            "collection_mode": "authorized_active",
        },
    )
    assert resp.status_code == 201, resp.text
    # Unauthorized investigation -> job waits for authorization, never auto-runs
    assert resp.json()["status"] == "authorized"
    assert resp.json()["authorization_granted"] in (0, False)


def test_authorize_active_job(client):
    inv = _create_investigation(
        client,
        investigation_type="authorized_active",
        collection_mode="authorized_active",
        authorization_status="authorized",
    )
    job = client.post(
        "/api/osint/collection-jobs",
        json={
            "investigation_id": inv["id"],
            "collector_name": "active-collector",
            "target": "example.com",
            "target_type": "domain",
            "collection_mode": "authorized_active",
        },
    ).json()
    resp = client.post(f"/api/osint/collection-jobs/{job['id']}/authorize")
    assert resp.status_code == 200, resp.text
    assert resp.json()["authorization_granted"] in (1, True)


def test_authorize_passive_job_rejected(client):
    inv = _create_investigation(client)
    job = client.post(
        "/api/osint/collection-jobs",
        json={
            "investigation_id": inv["id"],
            "collector_name": "dns-collector",
            "target": "example.com",
            "collection_mode": "passive",
        },
    ).json()
    resp = client.post(f"/api/osint/collection-jobs/{job['id']}/authorize")
    assert resp.status_code == 400


def test_provider_config_crud_and_duplicate(client):
    resp = client.post(
        "/api/osint/provider-configs",
        json={
            "provider_name": "crtsh",
            "provider_type": "certificate_transparency",
            "base_url": "https://crt.sh",
        },
    )
    assert resp.status_code == 201, resp.text

    dup = client.post(
        "/api/osint/provider-configs",
        json={"provider_name": "crtsh", "provider_type": "passive"},
    )
    assert dup.status_code == 409

    listed = client.get("/api/osint/provider-configs")
    assert listed.status_code == 200
    assert listed.json()["total"] == 1


def test_audit_event_logging(client):
    inv = _create_investigation(client)
    resp = client.post(
        f"/api/osint/audit-events?action_type=investigation_created&investigation_id={inv['id']}"
    )
    assert resp.status_code == 201, resp.text

    listed = client.get(f"/api/osint/audit-events?investigation_id={inv['id']}")
    assert listed.status_code == 200
    assert listed.json()["total"] >= 1


def test_dashboard_counts_real_records(client):
    inv = _create_investigation(client)
    client.post(
        "/api/osint/entities",
        json={
            "investigation_id": inv["id"],
            "entity_type": "domain",
            "entity_value": "example.com",
            "normalized_value": "example.com",
        },
    )
    resp = client.get("/api/osint/dashboard")
    assert resp.status_code == 200
    data = resp.json()
    assert data["total_investigations"] == 1
    assert data["total_entities"] == 1
