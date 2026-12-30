"""Tests for AI providers, secrets vault, and chat routing (isolated DB).

No real external network calls are made: hosted-provider HTTP is driven
through a mock SSE transport injected via provider_gateway._make_client.
"""

import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.migrations import initialize_database
from app.db.session import close_connection, get_connection, transaction
from app.models.ai import ModelInfo, ModelsListResponse
from app.services import secrets_vault
from app.services.ai import provider_gateway
from app.services.ai.provider_gateway import ProviderError
from app.services.ai.ollama_service import OllamaConnectionError, OllamaServiceError
from main import app


# ---------------------------------------------------------------------------
# Mock SSE transport for provider_gateway (no real network)
# ---------------------------------------------------------------------------

class _SseResponse:
    def __init__(self, status_code, lines, text=""):
        self.status_code = status_code
        self._lines = list(lines)
        self._text = text

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def aread(self):
        return self._text.encode()

    def json(self):
        return json.loads(self._text or "{}")

    async def aiter_lines(self):
        for line in self._lines:
            yield line


class _SseClient:
    def __init__(self, response):
        self._response = response
        self.captured = None

    async def aclose(self):
        pass

    def stream(self, method, url, headers, json):
        self.captured = (method, url, dict(headers or {}), json)
        return self._response

    async def get(self, url, headers):
        self.captured = ("GET", url, dict(headers or {}), None)
        return self._response


def _make_sse_client(lines, status_code=200, text=""):
    return _SseClient(_SseResponse(status_code, lines, text))


class _BlockingResponse:
    """A stream response that never yields (used to exercise timeouts)."""

    status_code = 200

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def aread(self):
        return b""

    async def aiter_lines(self):
        import asyncio

        await asyncio.Event().wait()
        return
        yield  # pragma: no cover - unreachable


class _BlockingClient:
    def __init__(self):
        self.captured = None

    async def aclose(self):
        pass

    def stream(self, method, url, headers, json):
        self.captured = (method, url, dict(headers or {}), json)
        return _BlockingResponse()


# ---------------------------------------------------------------------------
# Fixture
# ---------------------------------------------------------------------------

@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    """Point settings.DATABASE_PATH at a fresh temporary database."""
    db_path = tmp_path / "elevyn_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield str(db_path)
    close_connection()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _add_provider(
    kind="openai",
    name="Prov",
    api_key="sk-key1234567890",
    enabled=True,
    base_url=None,
    default_model="gpt-4o",
    models=None,
):
    """Insert a provider directly (with its key in the vault) and return id."""
    from app.api.providers import _secret_name_for

    # Store the vault key first (it commits its own transaction), then insert
    # the provider row inside a single transaction so we never nest BEGIN.
    secret_name = None
    if api_key:
        secret_name = _secret_name_for(name)
        secrets_vault.set_secret(secret_name, api_key, kind="api_key")
    if base_url is None:
        base_url = provider_gateway.DEFAULT_BASE_URLS.get(kind, "")
    models = models or []
    now = _utc_now()
    with transaction() as txn:
        txn.execute(
            """
            INSERT INTO ai_providers
                (name, kind, base_url, secret_name, enabled, default_model,
                 models, extra_headers, last_status, last_error,
                 created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                name,
                kind,
                base_url,
                secret_name,
                1 if enabled else 0,
                default_model,
                json.dumps(models),
                json.dumps({}),
                "unknown",
                "",
                now,
                now,
            ),
        )
        return int(txn.execute("SELECT last_insert_rowid()").fetchone()[0])


def _create_provider_api(client, kind="openai", name="Acme OpenAI",
                         api_key="sk-live1234567890abcdef", models=None,
                         default_model="gpt-4o"):
    payload = {
        "name": name,
        "kind": kind,
        "api_key": api_key,
        "default_model": default_model,
        "models": models or ["gpt-4o", "gpt-4o-mini"],
        "enabled": True,
    }
    if kind == "custom":
        payload["base_url"] = "https://example.local/v1"
    resp = client.post("/api/providers", json=payload)
    assert resp.status_code == 201, resp.text
    return resp.json()


# ===========================================================================
# ProviderError
# ===========================================================================

def test_provider_error_attributes():
    exc = ProviderError("boom", "custom_code")
    assert exc.message == "boom"
    assert exc.code == "custom_code"
    assert str(exc) == "boom"


# ===========================================================================
# Secrets vault
# ===========================================================================

def test_is_os_encryption_available_returns_bool():
    assert isinstance(secrets_vault.is_os_encryption_available(), bool)


def test_validate_secret_name():
    for good in ["my-key", "my.key", "my_key", "key123", "A", "a.b-c_9"]:
        secrets_vault.validate_secret_name(good)
    for bad in ["", "a/b", "a b", "a!b", "x" * 65]:
        with pytest.raises(ValueError):
            secrets_vault.validate_secret_name(bad)


def test_vault_roundtrip_and_masking(isolated_db):
    meta = secrets_vault.set_secret(
        "my.api.key", "sk-0123456789abcdef0123456789ab",
        kind="api_key", hint="test hint",
    )
    assert meta["name"] == "my.api.key"
    assert meta["kind"] == "api_key"
    assert meta["last4"] == "89ab"
    assert meta["hint"] == "test hint"
    assert "ciphertext" not in meta

    value = secrets_vault.get_secret("my.api.key")
    assert value == "sk-0123456789abcdef0123456789ab"

    meta2 = secrets_vault.get_secret_meta("my.api.key")
    assert meta2 is not None
    assert meta2["last4"] == "89ab"
    assert "ciphertext" not in meta2

    secrets = secrets_vault.list_secrets()
    assert len(secrets) == 1
    assert all("ciphertext" not in s for s in secrets)
    assert secrets[0]["last4"] == "89ab"

    # update preserves created_at and refreshes updated_at
    first = secrets_vault.get_secret_meta("my.api.key")
    created_at = first["created_at"]
    import time

    time.sleep(0.05)
    second = secrets_vault.set_secret(
        "my.api.key", "sk-NEWVALUE00000000000000000000", kind="api_key",
    )
    assert second["created_at"] == created_at
    assert second["updated_at"] > created_at
    assert secrets_vault.get_secret("my.api.key") == "sk-NEWVALUE00000000000000000000"
    assert secrets_vault.get_secret_meta("my.api.key")["last4"] == "0000"

    assert secrets_vault.delete_secret("my.api.key") is True
    assert secrets_vault.get_secret_meta("my.api.key") is None
    assert secrets_vault.delete_secret("my.api.key") is False


def test_vault_audit_chain(isolated_db):
    secrets_vault.set_secret("a", "v1", kind="generic")
    secrets_vault.set_secret("b", "v2", kind="token")
    secrets_vault.get_secret("a")
    secrets_vault.delete_secret("b")

    events = secrets_vault.list_audit_events()
    assert len(events) == 4  # created, created, accessed, deleted

    # list_audit_events returns newest first; verify the chain oldest-first.
    ordered = sorted(events, key=lambda e: e["id"])
    prev_hash = ""
    for event in ordered:
        assert event["prev_hash"] == prev_hash
        metadata_json = json.dumps(
            event["metadata"], sort_keys=True, separators=(",", ":"), ensure_ascii=False
        )
        material = (
            prev_hash + event["secret_name"] + event["action"]
            + metadata_json + event["created_at"]
        )
        expected = hashlib.sha256(material.encode("utf-8")).hexdigest()
        assert event["entry_hash"] == expected
        prev_hash = event["entry_hash"]


# ===========================================================================
# Provider gateway: resolve_provider
# ===========================================================================

@pytest.mark.asyncio
async def test_resolve_provider_decrypts_key(isolated_db):
    pid = _add_provider(kind="openai", name="OpenAI Prov",
                        api_key="sk-1234567890abcdef")
    prov = await provider_gateway.resolve_provider(pid)
    assert prov["id"] == pid
    assert prov["name"] == "OpenAI Prov"
    assert prov["kind"] == "openai"
    assert prov["api_key"] == "sk-1234567890abcdef"
    assert prov["base_url"] == "https://api.openai.com/v1"
    assert prov["default_model"] == "gpt-4o"
    assert prov["models"] == []
    assert prov["extra_headers"] == {}


@pytest.mark.asyncio
async def test_resolve_provider_not_found(isolated_db):
    with pytest.raises(ProviderError) as exc:
        await provider_gateway.resolve_provider(99999)
    assert exc.value.code == "provider_not_found"
    assert exc.value.message == "Provider not found"


@pytest.mark.asyncio
async def test_resolve_provider_disabled(isolated_db):
    pid = _add_provider(kind="openai", name="Disabled", api_key="sk-key",
                        enabled=False)
    with pytest.raises(ProviderError) as exc:
        await provider_gateway.resolve_provider(pid)
    assert exc.value.code == "provider_disabled"


@pytest.mark.asyncio
async def test_resolve_provider_missing_key(isolated_db):
    pid = _add_provider(kind="openai", name="NoKey", api_key=None)
    with pytest.raises(ProviderError) as exc:
        await provider_gateway.resolve_provider(pid)
    assert exc.value.code == "missing_api_key"


@pytest.mark.asyncio
async def test_resolve_provider_vault_unavailable(monkeypatch, isolated_db):
    pid = _add_provider(kind="openai", name="VaultFail", api_key="sk-key")

    def _boom(*args, **kwargs):
        raise RuntimeError("vault down")

    monkeypatch.setattr(secrets_vault, "get_secret", _boom)
    with pytest.raises(ProviderError) as exc:
        await provider_gateway.resolve_provider(pid)
    assert exc.value.code == "vault_unavailable"


@pytest.mark.asyncio
async def test_resolve_provider_ollama_no_key(isolated_db):
    pid = _add_provider(kind="ollama", name="Local Ollama", api_key=None)
    prov = await provider_gateway.resolve_provider(pid)
    assert prov["kind"] == "ollama"
    assert prov["api_key"] is None
    assert prov["base_url"] == (settings.OLLAMA_BASE_URL or "").rstrip("/")


# ===========================================================================
# Provider gateway: stream parsers (mock transport)
# ===========================================================================

@pytest.mark.asyncio
async def test_parse_openai_stream():
    lines = [
        'data: {"choices":[{"delta":{"content":"Hello"}}]}',
        'data: {"choices":[{"delta":{"content":" world"}}]}',
        'data: {"usage":{"prompt_tokens":7,"completion_tokens":2}}',
        "data: [DONE]",
    ]
    resp = _SseResponse(200, lines)
    chunks = []
    async for chunk in provider_gateway._parse_openai_stream(
        resp, "gpt-4o", "openai", "OpenAI", "sk-key"
    ):
        chunks.append(chunk)
    assert [c["message"]["content"] for c in chunks if c["message"].get("content")] == [
        "Hello", " world",
    ]
    final = chunks[-1]
    assert final["done"] is True
    assert final["message"]["content"] == ""
    assert final["usage"] == {"input_tokens": 7, "output_tokens": 2}
    assert final["provider"] == "openai"


@pytest.mark.asyncio
async def test_parse_anthropic_stream():
    lines = [
        'data: {"type":"message_start","message":{"usage":{"input_tokens":4,"output_tokens":0}}}',
        'data: {"type":"content_block_delta","delta":{"text":"Anthropic"}}',
        'data: {"type":"message_delta","usage":{"output_tokens":2}}',
        'data: {"type":"message_stop"}',
    ]
    resp = _SseResponse(200, lines)
    chunks = []
    async for chunk in provider_gateway._parse_anthropic_stream(
        resp, "claude-3", "anthropic", "Anthropic", "sk-key"
    ):
        chunks.append(chunk)
    assert [c["message"]["content"] for c in chunks if c["message"].get("content")] == [
        "Anthropic",
    ]
    final = chunks[-1]
    assert final["done"] is True
    assert final["usage"] == {"input_tokens": 4, "output_tokens": 2}


@pytest.mark.asyncio
async def test_parse_google_stream():
    lines = [
        'data: {"candidates":[{"content":{"parts":[{"text":"Google"}]}}]}',
        'data: {"usageMetadata":{"promptTokenCount":3,"candidatesTokenCount":1}}',
    ]
    resp = _SseResponse(200, lines)
    chunks = []
    async for chunk in provider_gateway._parse_google_stream(
        resp, "gemini-pro", "google", "Google", "key"
    ):
        chunks.append(chunk)
    assert [c["message"]["content"] for c in chunks if c["message"].get("content")] == [
        "Google",
    ]
    final = chunks[-1]
    assert final["done"] is True
    assert final["usage"] == {"input_tokens": 3, "output_tokens": 1}


@pytest.mark.asyncio
async def test_stream_openai_end_to_end(monkeypatch, isolated_db):
    key = "sk-1234567890abcdef"
    pid = _add_provider(kind="openai", name="OpenAI Prov", api_key=key)
    lines = [
        'data: {"choices":[{"delta":{"content":"Hello"}}]}',
        'data: {"choices":[{"delta":{"content":" world"}}]}',
        "data: [DONE]",
    ]
    client = _make_sse_client(lines)
    monkeypatch.setattr(provider_gateway, "_make_client", lambda timeout: client)

    chunks = []
    async for chunk in provider_gateway.stream_chat(
        provider_id=pid, model="gpt-4o",
        messages=[{"role": "user", "content": "Hi"}],
        request_id="req-stream-1",
    ):
        chunks.append(chunk)

    assert [c["message"]["content"] for c in chunks if c["message"].get("content")] == [
        "Hello", " world",
    ]
    assert chunks[-1]["done"] is True
    assert chunks[-1]["provider"] == "openai"
    # Authorization header sent with the key
    assert client.captured is not None
    assert client.captured[2].get("Authorization") == f"Bearer {key}"
    assert client.captured[0] == "POST"
    assert "/chat/completions" in client.captured[1]


@pytest.mark.asyncio
async def test_stream_error_redacts_key_and_status(monkeypatch, isolated_db):
    key = "sk-secret1234567890"
    pid = _add_provider(kind="openai", name="P", api_key=key)
    resp = _SseResponse(
        401, [], text='{"error":{"message":"Invalid API key: sk-secret1234567890"}}'
    )
    client = _SseClient(resp)
    monkeypatch.setattr(provider_gateway, "_make_client", lambda timeout: client)

    with pytest.raises(ProviderError) as exc:
        async for _chunk in provider_gateway.stream_chat(
            provider_id=pid, model="gpt-4o",
            messages=[{"role": "user", "content": "Hi"}],
        ):
            pass
    assert exc.value.code == "401"
    assert key not in exc.value.message
    assert "Invalid API key" in exc.value.message


@pytest.mark.asyncio
async def test_complete_aggregates(monkeypatch, isolated_db):
    key = "sk-key"
    pid = _add_provider(kind="openai", name="P", api_key=key)
    lines = ['data: {"choices":[{"delta":{"content":"Hi"}}]}', "data: [DONE]"]
    client = _make_sse_client(lines)
    monkeypatch.setattr(provider_gateway, "_make_client", lambda timeout: client)

    result = await provider_gateway.complete(
        provider_id=pid, model="gpt-4o",
        messages=[{"role": "user", "content": "Hi"}],
    )
    assert result["content"] == "Hi"
    assert result["model"] == "gpt-4o"
    assert result["tokens_in"] is None
    assert result["tokens_out"] is None


@pytest.mark.asyncio
async def test_complete_times_out(monkeypatch, isolated_db):
    pid = _add_provider(kind="openai", name="P", api_key="sk-key")
    monkeypatch.setattr(
        provider_gateway, "_make_client", lambda timeout: _BlockingClient()
    )
    with pytest.raises(ProviderError) as exc:
        await provider_gateway.complete(
            provider_id=pid, model="gpt-4o",
            messages=[{"role": "user", "content": "Hi"}], timeout=0.1,
        )
    assert exc.value.code == "timeout"
    assert exc.value.message == "Request timed out"


@pytest.mark.asyncio
async def test_stop_stream_closes_registered_response(monkeypatch, isolated_db):
    closed = []

    class _Resp:
        status_code = 200

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def aread(self):
            return b""

        async def aiter_lines(self):
            return
            yield

        async def aclose(self):
            closed.append(True)

    provider_gateway._active_streams["req-x"] = _Resp()
    assert await provider_gateway.stop_stream("req-x") is True
    assert closed == [True]
    assert "req-x" not in provider_gateway._active_streams


# ===========================================================================
# Provider CRUD via API
# ===========================================================================

def _provider_from_db(isolated_db, provider_id):
    conn = sqlite3.connect(isolated_db)
    conn.row_factory = sqlite3.Row
    try:
        return conn.execute(
            "SELECT * FROM ai_providers WHERE id = ?", (provider_id,)
        ).fetchone()
    finally:
        conn.close()


def _vault_secret_for(isolated_db, secret_name):
    conn = sqlite3.connect(isolated_db)
    conn.row_factory = sqlite3.Row
    try:
        return conn.execute(
            "SELECT ciphertext FROM vault_secrets WHERE name = ?", (secret_name,)
        ).fetchone()
    finally:
        conn.close()


def test_provider_crud_key_never_leaked(isolated_db):
    with TestClient(app) as client:
        created = _create_provider_api(client)
        pid = created["id"]

        resp = client.get("/api/providers")
        assert resp.status_code == 200
        data = resp.json()
        assert any(p["id"] == pid for p in data["providers"])
        p = [p for p in data["providers"] if p["id"] == pid][0]
        assert p["name"] == "Acme OpenAI"
        assert p["kind"] == "openai"
        assert p["has_api_key"] is True
        assert p["api_key_last4"] == "cdef"
        assert p["models"] == ["gpt-4o", "gpt-4o-mini"]
        assert "sk-live" not in resp.text
        assert "sk-live1234567890abcdef" not in resp.text

        # Presets included
        assert "openai" in data["presets"]
        assert data["presets"]["openai"]["requires_key"] is True

        # DB: provider row has no plaintext key column; vault ciphertext != plaintext
        row = _provider_from_db(isolated_db, pid)
        assert row is not None
        assert row["secret_name"] is not None
        vrow = _vault_secret_for(isolated_db, row["secret_name"])
        assert vrow is not None
        assert vrow["ciphertext"] != "sk-live1234567890abcdef"


def test_provider_duplicate_name_conflict(isolated_db):
    with TestClient(app) as client:
        _create_provider_api(client, name="Dup")
        resp = client.post("/api/providers", json={
            "name": "Dup", "kind": "openai", "api_key": "sk-key1234567890",
        })
        assert resp.status_code == 409, resp.text


def test_provider_update_key_and_clear(isolated_db):
    with TestClient(app) as client:
        created = _create_provider_api(client, name="Upd", api_key="sk-old00000000000000000")
        pid = created["id"]
        old_secret = _provider_from_db(isolated_db, pid)["secret_name"]

        # Rotate key (name unchanged -> same secret upserted in place)
        resp = client.patch(f"/api/providers/{pid}", json={"api_key": "sk-new11111111111111111"})
        assert resp.status_code == 200, resp.text
        p = resp.json()
        assert p["api_key_last4"] == "1111"
        new_secret = _provider_from_db(isolated_db, pid)["secret_name"]
        assert new_secret == old_secret
        assert secrets_vault.get_secret(new_secret) == "sk-new11111111111111111"

        # Clear key
        resp = client.patch(f"/api/providers/{pid}", json={"clear_api_key": True})
        assert resp.status_code == 200, resp.text
        p = resp.json()
        assert p["has_api_key"] is False
        assert p["api_key_last4"] == ""
        assert _provider_from_db(isolated_db, pid)["secret_name"] is None
        assert _vault_secret_for(isolated_db, new_secret) is None


def test_provider_delete_removes_vault_secret(isolated_db):
    with TestClient(app) as client:
        created = _create_provider_api(client, name="Del", api_key="sk-del00000000000000000")
        pid = created["id"]
        secret_name = _provider_from_db(isolated_db, pid)["secret_name"]

        resp = client.delete(f"/api/providers/{pid}")
        assert resp.status_code == 204, resp.text
        assert _provider_from_db(isolated_db, pid) is None
        assert _vault_secret_for(isolated_db, secret_name) is None


def test_provider_test_endpoint(isolated_db, monkeypatch):
    with TestClient(app) as client:
        created = _create_provider_api(client, kind="openai", name="T", api_key="sk-key1234567890")
        pid = created["id"]
        mock_client = _SseClient(_SseResponse(
            200, [], text='{"data":[{"id":"gpt-4o"},{"id":"gpt-4o-mini"}]}'
        ))
        monkeypatch.setattr(provider_gateway, "_make_client", lambda timeout: mock_client)

        resp = client.post(f"/api/providers/{pid}/test")
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data["ok"] is True
        assert data["status"] == "ok"
        assert data["error"] in (None, "")
        assert data["models"] == ["gpt-4o", "gpt-4o-mini"]

        # Bearer header sent, key captured but not leaked into response
        assert mock_client.captured is not None
        assert mock_client.captured[2].get("Authorization") == "Bearer sk-key1234567890"
        assert "sk-key1234567890" not in resp.text


def test_provider_test_endpoint_connection_error(isolated_db, monkeypatch):
    with TestClient(app) as client:
        created = _create_provider_api(client, kind="openai", name="T", api_key="sk-key1234567890")
        pid = created["id"]

        class _FailClient:
            async def aclose(self):
                pass

            def stream(self, *args, **kwargs):
                raise self  # not used for GET

            async def get(self, url, headers):
                raise httpx.ConnectError("Connection refused")

        monkeypatch.setattr(provider_gateway, "_make_client", lambda timeout: _FailClient())

        resp = client.post(f"/api/providers/{pid}/test")
        assert resp.status_code == 200
        data = resp.json()
        assert data["ok"] is False
        assert data["status"] == "error"
        assert "Cannot connect" in data["error"]


# ===========================================================================
# Chat models endpoint
# ===========================================================================

class _FakeOllamaModel:
    def __init__(self, name):
        self.name = name


class _FakeOllamaConnected:
    async def list_models(self):
        return ModelsListResponse(models=[ModelInfo(name="llama3", installed=True)])


class _FakeOllamaUnreachable:
    async def list_models(self):
        raise OllamaConnectionError("down")


def test_chat_models_endpoint(isolated_db, monkeypatch):
    monkeypatch.setattr(
        "app.api.providers._get_ollama_service", lambda: _FakeOllamaConnected()
    )
    with TestClient(app) as client:
        _create_provider_api(client, kind="openai", name="OAI", api_key="sk-key1234567890",
                             models=["gpt-4o"])
        resp = client.get("/api/providers/chat-models")
        assert resp.status_code == 200, resp.text
        data = resp.json()
        models = data["models"]
        assert data["ollama_connected"] is True
        oai = [m for m in models if m["provider_name"] == "OAI"]
        assert len(oai) == 1
        assert oai[0]["provider_id"] is not None
        assert oai[0]["kind"] == "openai"
        assert oai[0]["model"] == "gpt-4o"
        assert oai[0]["label"] == "OAI · gpt-4o"
        assert oai[0]["available"] is True
        assert any(m["kind"] == "ollama" and m["model"] == "llama3"
                   and m["provider_id"] is None for m in models)
        assert "default_model" in data


def test_chat_models_endpoint_ollama_unreachable(isolated_db, monkeypatch):
    monkeypatch.setattr(
        "app.api.providers._get_ollama_service", lambda: _FakeOllamaUnreachable()
    )
    with TestClient(app) as client:
        resp = client.get("/api/providers/chat-models")
        assert resp.status_code == 200
        data = resp.json()
        assert data["ollama_connected"] is False
        ollama_models = [m for m in data["models"] if m["kind"] == "ollama"]
        assert ollama_models == []


# ===========================================================================
# Conversations routing
# ===========================================================================

def test_send_message_provider_none_bad_model(isolated_db):
    class _FakeService:
        async def list_models(self):
            return ModelsListResponse(models=[])

    with patch("app.api.conversations._get_service", return_value=_FakeService()):
        with TestClient(app) as client:
            conv = client.post("/api/conversations", json={"title": "x"}).json()
            resp = client.post(
                f"/api/conversations/{conv['id']}/messages",
                json={"request_id": "req-regress", "model": "not-installed",
                      "messages": [{"role": "user", "content": "hi"}]},
            )
            assert resp.status_code == 400, resp.text
            assert "not installed" in resp.text


def test_send_message_provider_none_ollama_down(isolated_db):
    class _FakeService:
        async def list_models(self):
            raise OllamaConnectionError("Ollama is down")

    with patch("app.api.conversations._get_service", return_value=_FakeService()):
        with TestClient(app) as client:
            conv = client.post("/api/conversations", json={"title": "x"}).json()
            resp = client.post(
                f"/api/conversations/{conv['id']}/messages",
                json={"request_id": "req-down", "model": "qwen3.5:4b",
                      "messages": [{"role": "user", "content": "hi"}]},
            )
            assert resp.status_code == 503, resp.text
            assert "Ollama is not available" in resp.text


def test_stream_with_provider_persists_assistant(isolated_db, monkeypatch):
    async def _fake_stream(*, provider_id, model, messages, temperature,
                           max_tokens, request_id, think):
        yield {"message": {"role": "assistant", "content": "Hello"},
               "done": False, "model": model, "provider": "openai"}
        yield {"message": {"role": "assistant", "content": ""},
               "done": True, "model": model, "provider": "openai",
               "usage": {"input_tokens": 1, "output_tokens": 1}}

    async def _fake_resolve(pid):
        return {"id": pid, "name": "OAI", "kind": "openai"}

    monkeypatch.setattr(
        "app.api.conversations.provider_gateway.resolve_provider", _fake_resolve,
    )
    monkeypatch.setattr(
        "app.api.conversations.provider_gateway.stream_chat", _fake_stream,
    )

    with TestClient(app) as client:
        created = _create_provider_api(client, kind="openai", name="OAI",
                                       api_key="sk-key1234567890", default_model="gpt-4o")
        pid = created["id"]
        conv = client.post("/api/conversations", json={"title": "x"}).json()
        conv_id = conv["id"]

        resp = client.post(
            f"/api/conversations/{conv_id}/messages/stream",
            json={"request_id": "req-prov", "model": "gpt-4o", "provider_id": pid,
                  "messages": [{"role": "user", "content": "hi"}]},
        )
        assert resp.status_code == 200, resp.text
        assert "Hello" in resp.text

        messages = client.get(
            f"/api/conversations/{conv_id}/messages"
        ).json()["messages"]
        roles = [m["role"] for m in messages]
        assert roles == ["user", "assistant"]
        assistant = [m for m in messages if m["role"] == "assistant"][0]
        assert assistant["content"] == "Hello"
        assert assistant["status"] == "completed"
        assert assistant["request_id"] == "req-prov-assistant"


def test_stream_with_provider_error_persists_error(isolated_db, monkeypatch):
    async def _fake_stream(*, provider_id, model, messages, temperature,
                           max_tokens, request_id, think):
        yield {"message": {"role": "assistant", "content": "Partial"},
               "done": False, "model": model, "provider": "openai"}
        raise ProviderError("upstream exploded", "upstream_error")

    async def _fake_resolve(pid):
        return {"id": pid, "name": "OAI", "kind": "openai"}

    monkeypatch.setattr(
        "app.api.conversations.provider_gateway.resolve_provider", _fake_resolve,
    )
    monkeypatch.setattr(
        "app.api.conversations.provider_gateway.stream_chat", _fake_stream,
    )

    with TestClient(app) as client:
        created = _create_provider_api(client, kind="openai", name="OAI",
                                       api_key="sk-key1234567890")
        pid = created["id"]
        conv = client.post("/api/conversations", json={"title": "x"}).json()
        conv_id = conv["id"]

        resp = client.post(
            f"/api/conversations/{conv_id}/messages/stream",
            json={"request_id": "req-err", "model": "gpt-4o", "provider_id": pid,
                  "messages": [{"role": "user", "content": "hi"}]},
        )
        assert resp.status_code == 200
        assert "upstream exploded" in resp.text

        messages = client.get(
            f"/api/conversations/{conv_id}/messages"
        ).json()["messages"]
        assistant = [m for m in messages if m["role"] == "assistant"][0]
        assert assistant["content"] == "Partial"
        assert assistant["status"] == "error"


def test_stop_message_calls_both_stops(isolated_db, monkeypatch):
    calls = []

    class _FakeService:
        async def stop_stream(self, request_id):
            calls.append("ollama")
            return True

    monkeypatch.setattr("app.api.conversations._get_service", lambda: _FakeService())

    async def _fake_pg_stop(request_id):
        calls.append("provider")
        return True

    monkeypatch.setattr(
        "app.api.conversations.provider_gateway.stop_stream", _fake_pg_stop,
    )

    with TestClient(app) as client:
        conv = client.post("/api/conversations", json={"title": "x"}).json()
        resp = client.post(
            f"/api/conversations/{conv['id']}/messages/stop",
            json={"request_id": "req-stop"},
        )
        assert resp.status_code == 200, resp.text

    assert "ollama" in calls
    assert "provider" in calls
