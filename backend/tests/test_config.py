"""Tests for application configuration."""

from app.core.config import settings


def test_settings_defaults():
    assert settings.APP_ENV == "development"
    assert settings.APP_VERSION == "0.1.0"
    assert settings.BACKEND_HOST == "127.0.0.1"
    assert settings.BACKEND_PORT == 8000
    assert settings.FRONTEND_BACKEND_URL == "http://127.0.0.1:8000"
    assert settings.DATABASE_PATH == "data/elevyn.db"
    assert settings.OLLAMA_BASE_URL == "http://127.0.0.1:11434"
    assert settings.DEFAULT_MODEL == "qwen3.5:4b"


def test_backend_is_loopback_only():
    """Security: backend must bind to loopback, not 0.0.0.0."""
    assert settings.BACKEND_HOST == "127.0.0.1"
    assert settings.BACKEND_HOST != "0.0.0.0"
