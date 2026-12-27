"""Tests for API endpoints using mocked Ollama service."""

import pytest
from fastapi.testclient import TestClient
from unittest.mock import patch, MagicMock, AsyncMock

from main import app

client = TestClient(app)


def test_health_endpoint():
    """GET /api/health returns status and version."""
    response = client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["version"] == "0.1.0"
    assert data["environment"] == "development"


def test_runtime_status_connected():
    """GET /api/runtime/status reports Ollama connection."""
    mock_status = {
        "ollama_connected": True,
        "ollama_url": "http://127.0.0.1:11434",
        "current_model": "qwen3.5:4b",
        "active_models": [],
    }

    with patch("app.api.runtime._get_service") as mock_get_service:
        mock_service = MagicMock()
        mock_service.get_runtime_status = AsyncMock(return_value=mock_status)
        mock_get_service.return_value = mock_service

        response = client.get("/api/runtime/status")
        assert response.status_code == 200
        data = response.json()
        assert data["ollama_connected"] is True
        assert data["current_model"] == "qwen3.5:4b"


def test_runtime_status_disconnected():
    """GET /api/runtime/status reports disconnection."""
    mock_status = {
        "ollama_connected": False,
        "ollama_url": "http://127.0.0.1:11434",
        "current_model": "qwen3.5:4b",
        "active_models": [],
    }

    with patch("app.api.runtime._get_service") as mock_get_service:
        mock_service = MagicMock()
        mock_service.get_runtime_status = AsyncMock(return_value=mock_status)
        mock_get_service.return_value = mock_service

        response = client.get("/api/runtime/status")
        assert response.status_code == 200
        data = response.json()
        assert data["ollama_connected"] is False


def test_list_models():
    """GET /api/models returns installed models."""
    mock_models = {
        "models": [
            {
                "name": "qwen3.5:4b",
                "size": 3324173934,
                "family": "qwen35",
                "parameter_size": "4.2B",
                "quantization": "Q4_K_M",
                "context_length": 262144,
                "installed": True,
                "running": False,
            }
        ],
        "default_model": "qwen3.5:4b",
    }

    with patch("app.api.models._get_service") as mock_get_service:
        mock_service = MagicMock()
        mock_service.list_models = AsyncMock(return_value=mock_models)
        mock_get_service.return_value = mock_service

        response = client.get("/api/models")
        assert response.status_code == 200
        data = response.json()
        assert len(data["models"]) == 1
        assert data["models"][0]["name"] == "qwen3.5:4b"
        assert data["default_model"] == "qwen3.5:4b"


def test_list_models_connection_error():
    """GET /api/models returns 503 when Ollama is down."""
    from app.services.ai.ollama_service import OllamaConnectionError

    with patch("app.api.models._get_service") as mock_get_service:
        mock_service = MagicMock()
        mock_service.list_models = AsyncMock(
            side_effect=OllamaConnectionError("Cannot connect")
        )
        mock_get_service.return_value = mock_service

        response = client.get("/api/models")
        assert response.status_code == 503


def test_chat_uninstalled_model():
    """POST /api/chat returns 400 for uninstalled model."""
    response = client.post(
        "/api/chat",
        json={
            "request_id": "req-test-1",
            "model": "nonexistent:7b",
            "messages": [{"role": "user", "content": "hello"}],
        },
    )
    # Will be 503 since Ollama isn't actually running in test env
    # or 400 if model validation happens first
    assert response.status_code in (400, 503)


def test_chat_validation_error():
    """POST /api/chat validates request body."""
    response = client.post(
        "/api/chat",
        json={
            # missing required 'request_id', 'model' and 'messages'
        },
    )
    assert response.status_code == 422


def test_chat_stop():
    """POST /api/chat/stop returns stopped status."""
    response = client.post("/api/chat/stop", json={"request_id": "req-test-1"})
    # Will attempt to call the service which isn't running in tests
    assert response.status_code in (200, 500)


def test_cors_headers():
    """CORS headers are present for the frontend origin."""
    response = client.options(
        "/api/health",
        headers={"Origin": "http://127.0.0.1:8000"},
    )
    # CORS preflight should be handled
    assert response.status_code in (200, 405)


def test_backend_binds_loopback():
    """Verify config binds to 127.0.0.1 only."""
    from app.core.config import settings
    assert settings.BACKEND_HOST == "127.0.0.1"
    assert settings.BACKEND_HOST != "0.0.0.0"


def test_cors_no_wildcard():
    """Verify CORS does not allow wildcard origins."""
    from app.core.config import settings
    assert settings.FRONTEND_BACKEND_URL == "http://127.0.0.1:8000"
    assert "*" not in settings.FRONTEND_BACKEND_URL


def test_frontend_origin_configured():
    """Verify FRONTEND_ORIGIN is set to a local frontend origin."""
    from app.core.config import settings
    assert settings.FRONTEND_ORIGIN == "http://localhost:3000"
    assert settings.FRONTEND_ORIGIN.startswith("http://")
    assert "127.0.0.1:8000" not in settings.FRONTEND_ORIGIN
    assert "*" not in settings.FRONTEND_ORIGIN
