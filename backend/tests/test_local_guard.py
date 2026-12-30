"""Tests for the local Origin/Host guard protecting the loopback API."""

from fastapi.testclient import TestClient

from app.core.config import settings
from main import app

client = TestClient(app)


def test_loopback_requests_are_allowed():
    response = client.get("/api/health")
    assert response.status_code == 200


def test_invalid_host_header_is_rejected():
    response = client.get("/api/health", headers={"host": "evil.example"})
    assert response.status_code == 400
    body = response.json()
    assert body["type"] == "invalid_host"


def test_loopback_host_headers_with_ports_are_allowed():
    for host in ("localhost:8000", "127.0.0.1:8000", "[::1]:8000"):
        response = client.get("/api/health", headers={"host": host})
        assert response.status_code == 200, host


def test_cross_origin_request_is_rejected():
    response = client.get(
        "/api/health", headers={"origin": "https://evil.example"}
    )
    assert response.status_code == 403
    assert response.json()["type"] == "origin_forbidden"


def test_null_origin_is_rejected():
    response = client.get("/api/health", headers={"origin": "null"})
    assert response.status_code == 403


def test_loopback_origins_are_allowed_on_any_port():
    for origin in (
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:4123",
        "http://[::1]:3000",
    ):
        response = client.get("/api/health", headers={"origin": origin})
        assert response.status_code == 200, origin


def test_cross_site_fetch_metadata_with_loopback_origin_is_allowed():
    # The Next.js frontend (localhost:3000) legitimately sends
    # sec-fetch-site: cross-site to the backend (127.0.0.1:8000) because
    # they are different loopback sites. Protection comes from the Origin
    # check: loopback origins pass (with CORS headers), non-loopback
    # origins are rejected even with cross-site fetch metadata.
    response = client.get(
        "/api/health",
        headers={
            "origin": "http://localhost:3000",
            "sec-fetch-site": "cross-site",
        },
    )
    assert response.status_code == 200
    assert (
        response.headers.get("access-control-allow-origin")
        == "http://localhost:3000"
    )

    rejected = client.get(
        "/api/health",
        headers={
            "origin": "https://evil.example",
            "sec-fetch-site": "cross-site",
        },
    )
    assert rejected.status_code == 403
    assert rejected.json()["type"] == "origin_forbidden"


def test_same_origin_fetch_metadata_is_allowed():
    for value in ("same-origin", "same-site", "none"):
        response = client.get(
            "/api/health", headers={"sec-fetch-site": value}
        )
        assert response.status_code == 200, value


def test_cors_preflight_allows_loopback_origin():
    response = client.options(
        "/api/health",
        headers={
            "origin": "http://localhost:3456",
            "access-control-request-method": "GET",
        },
    )
    assert response.status_code == 200
    assert (
        response.headers.get("access-control-allow-origin")
        == "http://localhost:3456"
    )


def test_cors_preflight_rejects_non_local_origin():
    response = client.options(
        "/api/health",
        headers={
            "origin": "https://evil.example",
            "access-control-request-method": "POST",
        },
    )
    assert response.status_code != 200
    assert "access-control-allow-origin" not in response.headers


def test_guard_can_be_disabled_for_local_debugging(monkeypatch):
    monkeypatch.setattr(settings, "LOCAL_ORIGIN_GUARD", False)
    response = client.get("/api/health", headers={"host": "evil.example"})
    assert response.status_code == 200
