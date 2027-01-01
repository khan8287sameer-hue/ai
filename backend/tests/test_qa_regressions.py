"""Regression tests for QA-discovered defects.

Covers settings validation, duplicate local-project registration, OSINT
JSON response/repository parsing, and schema/ARTEX doc redirects.
"""

from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def test_settings_rejects_unknown_keys_without_partial_write():
    before = client.get("/api/settings").json()["settings"]
    resp = client.patch(
        "/api/settings",
        json={"settings": {"bogus_key": "x", "temperature": "0.5"}},
    )
    assert resp.status_code == 422
    detail = resp.json()["detail"]
    assert detail["type"] == "invalid_settings"
    assert any("bogus_key" in err for err in detail["errors"])

    after = client.get("/api/settings").json()["settings"]
    assert "bogus_key" not in after
    # Valid keys in the same rejected request must not be applied.
    assert after.get("temperature") == before.get("temperature")


def test_settings_rejects_out_of_range_and_non_boolean_values():
    resp = client.patch("/api/settings", json={"settings": {"temperature": "9.9"}})
    assert resp.status_code == 422
    assert "temperature" in resp.json()["detail"]["detail"]

    resp = client.patch(
        "/api/settings", json={"settings": {"streaming_enabled": "maybe"}}
    )
    assert resp.status_code == 422

    resp = client.patch("/api/settings", json={"settings": {"top_k": "abc"}})
    assert resp.status_code == 422


def test_settings_accepts_valid_values_and_resets():
    try:
        resp = client.patch(
            "/api/settings",
            json={"settings": {"temperature": "0.3", "thinking_enabled": "true"}},
        )
        assert resp.status_code == 200
        updated = resp.json()["settings"]
        assert updated["temperature"] == "0.3"
        assert updated["thinking_enabled"] == "true"
    finally:
        reset = client.post("/api/settings/reset")
        assert reset.status_code == 200
        restored = reset.json()["settings"]
        assert restored["temperature"] == "0.7"
        assert restored["thinking_enabled"] == "false"


def test_duplicate_local_project_returns_409(tmp_path):
    project_dir = tmp_path / "qa-duplicate-project"
    project_dir.mkdir()
    (project_dir / "README.md").write_text("qa", encoding="utf-8")

    payload = {"name": "QA Duplicate Project", "absolute_path": str(project_dir)}
    created = client.post("/api/local-projects", json=payload)
    assert created.status_code == 201, created.text
    project_id = created.json()["id"]
    try:
        duplicate = client.post("/api/local-projects", json=payload)
        assert duplicate.status_code == 409, duplicate.text
        detail = duplicate.json()["detail"]
        assert detail["type"] == "duplicate_path"
        assert detail["existing_project_id"] == project_id
    finally:
        deleted = client.delete(f"/api/local-projects/{project_id}")
        assert deleted.status_code in (200, 204), deleted.text


def test_osint_observation_and_evidence_json_roundtrip():
    inv = client.post(
        "/api/osint/investigations",
        json={"name": "QA JSON roundtrip", "target": "example.invalid"},
    )
    assert inv.status_code == 201, inv.text
    investigation_id = inv.json()["id"]
    try:
        obs = client.post(
            "/api/osint/observations",
            json={
                "investigation_id": investigation_id,
                "observation_type": "raw",
                "raw_observation": "qa observation",
                "source": "manual",
                "collector_name": "pytest",
                "confidence": "medium",
            },
        )
        assert obs.status_code == 201, obs.text
        assert isinstance(obs.json(), dict)

        ev = client.post(
            "/api/osint/evidence",
            json={
                "investigation_id": investigation_id,
                "evidence_type": "note",
                "original_observation": "qa evidence",
                "collector_name": "pytest",
                "confidence": "high",
            },
        )
        assert ev.status_code == 201, ev.text
        evidence = ev.json()
        assert isinstance(evidence.get("metadata"), dict)
        assert isinstance(evidence.get("tags"), list)
    finally:
        deleted = client.delete(f"/api/osint/investigations/{investigation_id}")
        assert deleted.status_code in (200, 204), deleted.text


def test_schema_root_paths_redirect_to_api_docs():
    docs = client.get("/docs", follow_redirects=False)
    assert docs.status_code == 307
    assert docs.headers["location"] == "/api/docs"

    schema = client.get("/openapi.json", follow_redirects=False)
    assert schema.status_code == 307
    assert schema.headers["location"] == "/api/openapi.json"

    redoc = client.get("/redoc", follow_redirects=False)
    assert redoc.status_code == 307
    assert redoc.headers["location"] == "/api/redoc"
