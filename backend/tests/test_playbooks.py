"""Tests for the playbooks service and API."""

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.session import close_connection, get_connection
from app.db.migrations import initialize_database
from app.services import playbook_service
from main import app


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    db_path = tmp_path / "elevyn_playbooks_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield str(db_path)
    close_connection()


@pytest.fixture()
def client(isolated_db):
    return TestClient(app)


# --- service tests ---

def test_ensure_builtin_playbooks_inserts(isolated_db):
    playbook_service.ensure_builtin_playbooks()
    playbooks = playbook_service.list_playbooks(include_builtin=True)
    names = [p["name"] for p in playbooks]
    assert "Local Repository Security Review" in names
    assert "Dependency & Supply Chain Review" in names
    assert "Knowledge Base Digest" in names
    # all builtin
    for p in playbooks:
        assert p["is_builtin"] is True
    # idempotent
    playbook_service.ensure_builtin_playbooks()
    playbooks2 = playbook_service.list_playbooks(include_builtin=True)
    assert len(playbooks2) == len(playbooks)


def test_builtin_steps_and_inputs(isolated_db):
    playbook_service.ensure_builtin_playbooks()
    review = [p for p in playbook_service.list_playbooks() if p["name"] == "Local Repository Security Review"][0]
    assert review["category"] == "security"
    assert len(review["inputs"]) >= 1
    assert any(i["key"] == "project_path" for i in review["inputs"])
    assert len(review["steps"]) == 6
    assert review["steps"][0]["title"].startswith("Register")

    kb = [p for p in playbook_service.list_playbooks() if p["name"] == "Knowledge Base Digest"][0]
    assert kb["category"] == "research"
    assert len(kb["steps"]) == 4

    dep = [p for p in playbook_service.list_playbooks() if p["name"] == "Dependency & Supply Chain Review"][0]
    assert dep["category"] == "security"
    input_keys = {i["key"] for i in dep["inputs"]}
    assert "package_manager" in input_keys
    assert "allow_network" in input_keys


def test_create_custom_playbook(isolated_db):
    pb = playbook_service.create_playbook({
        "name": "My Custom Runbook",
        "description": "Custom description",
        "category": "general",
        "inputs": [{"key": "topic", "label": "Topic", "type": "text", "required": True}],
        "steps": [{"title": "Step one", "description": "Do {{topic}}", "optional": False}],
    })
    assert pb["id"] is not None
    assert pb["is_builtin"] is False
    assert pb["name"] == "My Custom Runbook"
    assert len(pb["steps"]) == 1


def test_create_playbook_requires_name_and_steps(isolated_db):
    with pytest.raises(ValueError, match="name is required"):
        playbook_service.create_playbook({"name": "", "steps": []})
    with pytest.raises(ValueError, match="step"):
        playbook_service.create_playbook({"name": "x", "steps": []})


def test_update_custom_playbook(isolated_db):
    pb = playbook_service.create_playbook({
        "name": "Before",
        "steps": [{"title": "Step", "description": "d"}],
    })
    updated = playbook_service.update_playbook(pb["id"], {"name": "After"})
    assert updated["name"] == "After"
    assert updated["id"] == pb["id"]


def test_update_builtin_rejected(isolated_db):
    playbook_service.ensure_builtin_playbooks()
    review = [p for p in playbook_service.list_playbooks() if p["name"] == "Local Repository Security Review"][0]
    with pytest.raises(ValueError, match="read-only"):
        playbook_service.update_playbook(review["id"], {"name": "Changed"})


def test_delete_custom_playbook(isolated_db):
    pb = playbook_service.create_playbook({
        "name": "To Delete",
        "steps": [{"title": "Step", "description": "d"}],
    })
    assert playbook_service.delete_playbook(pb["id"]) is True
    assert playbook_service.get_playbook(pb["id"]) is None


def test_delete_builtin_rejected(isolated_db):
    playbook_service.ensure_builtin_playbooks()
    review = [p for p in playbook_service.list_playbooks() if p["name"] == "Local Repository Security Review"][0]
    with pytest.raises(ValueError, match="read-only"):
        playbook_service.delete_playbook(review["id"])


def test_render_substitutes_inputs(isolated_db):
    pb = playbook_service.create_playbook({
        "name": "Render Test",
        "inputs": [
            {"key": "topic", "label": "Topic", "type": "text", "required": True, "default": ""},
            {"key": "path", "label": "Path", "type": "path", "required": True, "default": ""},
        ],
        "steps": [
            {"title": "Search {{topic}}", "description": "Look in {{path}} for {{topic}}", "optional": False},
            {"title": "Optional step", "description": "Only if needed", "optional": True},
        ],
    })
    rendered = playbook_service.render_playbook(pb["id"], {"topic": "ssl", "path": "/tmp/repo"})
    assert "Search ssl" in rendered["markdown"]
    assert "Look in /tmp/repo for ssl" in rendered["markdown"]
    assert "Runbook only" in rendered["markdown"]
    assert "not executed automatically" in rendered["markdown"]
    assert rendered["compiled_steps"][0]["title"] == "Search ssl"
    assert rendered["compiled_steps"][1]["optional"] is True
    assert rendered["playbook_id"] == pb["id"]


def test_render_missing_required(isolated_db):
    pb = playbook_service.create_playbook({
        "name": "Render Test 2",
        "inputs": [{"key": "topic", "label": "Topic", "type": "text", "required": True}],
        "steps": [{"title": "Step {{topic}}", "description": "d"}],
    })
    with pytest.raises(ValueError, match="Missing required"):
        playbook_service.render_playbook(pb["id"], {})


# --- API tests ---

def test_api_list_seeds_builtins(client):
    resp = client.get("/api/playbooks")
    assert resp.status_code == 200
    body = resp.json()
    names = [p["name"] for p in body["playbooks"]]
    assert "Local Repository Security Review" in names
    assert body["total"] == 3


def test_api_create_custom(client):
    resp = client.post("/api/playbooks", json={
        "name": "API Custom",
        "category": "research",
        "steps": [{"title": "Step A", "description": "do it"}],
    })
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["name"] == "API Custom"
    assert data["is_builtin"] is False


def test_api_get_playbook(client):
    resp = client.post("/api/playbooks", json={
        "name": "Get Me",
        "steps": [{"title": "Step", "description": "d"}],
    })
    pid = resp.json()["id"]
    resp = client.get(f"/api/playbooks/{pid}")
    assert resp.status_code == 200
    assert resp.json()["name"] == "Get Me"


def test_api_update_builtin_rejected(client):
    client.get("/api/playbooks")  # seed
    review = [p for p in client.get("/api/playbooks").json()["playbooks"]
              if p["name"] == "Local Repository Security Review"][0]
    resp = client.patch(f"/api/playbooks/{review['id']}", json={"name": "Nope"})
    assert resp.status_code == 400


def test_api_delete_builtin_rejected(client):
    client.get("/api/playbooks")  # seed
    review = [p for p in client.get("/api/playbooks").json()["playbooks"]
              if p["name"] == "Local Repository Security Review"][0]
    resp = client.delete(f"/api/playbooks/{review['id']}")
    assert resp.status_code == 400


def test_api_delete_custom(client):
    resp = client.post("/api/playbooks", json={
        "name": "Temp",
        "steps": [{"title": "Step", "description": "d"}],
    })
    pid = resp.json()["id"]
    resp = client.delete(f"/api/playbooks/{pid}")
    assert resp.status_code == 200
    assert resp.json() == {"deleted": True}


def test_api_render(client):
    resp = client.post("/api/playbooks", json={
        "name": "Render API",
        "inputs": [{"key": "topic", "label": "Topic", "type": "text", "required": True}],
        "steps": [{"title": "Digest {{topic}}", "description": "summarize"}],
    })
    pid = resp.json()["id"]
    resp = client.post(f"/api/playbooks/{pid}/render", json={"inputs": {"topic": "obfuscation"}})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "Digest obfuscation" in data["markdown"]
    assert "Runbook only" in data["markdown"]


def test_api_render_missing_required(client):
    resp = client.post("/api/playbooks", json={
        "name": "Render Missing",
        "inputs": [{"key": "topic", "label": "Topic", "type": "text", "required": True}],
        "steps": [{"title": "Step {{topic}}", "description": "d"}],
    })
    pid = resp.json()["id"]
    resp = client.post(f"/api/playbooks/{pid}/render", json={"inputs": {}})
    assert resp.status_code == 400
    assert "topic" in resp.json()["detail"]["detail"]
