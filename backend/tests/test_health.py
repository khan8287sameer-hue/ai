"""Tests for the health endpoint."""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_returns_ok():
    response = client.get("/api/health")
    assert response.status_code == 200

    data = response.json()
    assert data["status"] == "ok"
    assert data["version"] == "0.1.0"
    assert data["environment"] == "development"


def test_health_shape():
    """The health response contains exactly the expected fields."""
    response = client.get("/api/health")
    data = response.json()
    assert set(data.keys()) == {"status", "version", "environment"}
