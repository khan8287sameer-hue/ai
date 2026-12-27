"""Tests for the Ollama service using mocked HTTPX responses."""

import pytest
import httpx
from unittest.mock import AsyncMock, patch, MagicMock

from app.services.ai.ollama_service import (
    OllamaService,
    OllamaConnectionError,
    OllamaModelNotFoundError,
    OllamaServiceError,
)


@pytest.fixture
def service():
    return OllamaService(base_url="http://127.0.0.1:11434", timeout=5.0)


@pytest.mark.asyncio
async def test_check_availability_success(service):
    """Ollama is reachable when /api/tags returns 200."""
    mock_response = MagicMock()
    mock_response.status_code = 200

    mock_client = AsyncMock()
    mock_client.get = AsyncMock(return_value=mock_response)

    with patch.object(service, "_get_client", AsyncMock(return_value=mock_client)):
        result = await service.check_availability()
        assert result is True


@pytest.mark.asyncio
async def test_check_availability_failure(service):
    """Ollama is unreachable when connection is refused."""
    mock_client = AsyncMock()
    mock_client.get = AsyncMock(
        side_effect=httpx.ConnectError("Connection refused")
    )

    with patch.object(service, "_get_client", AsyncMock(return_value=mock_client)):
        result = await service.check_availability()
        assert result is False


@pytest.mark.asyncio
async def test_list_models_success(service):
    """Models are correctly parsed from /api/tags response."""
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json = MagicMock(
        return_value={
            "models": [
                {
                    "name": "qwen3.5:4b",
                    "size": 3324173934,
                    "details": {
                        "family": "qwen35",
                        "parameter_size": "4.2B",
                        "quantization_level": "Q4_K_M",
                        "context_length": 262144,
                    },
                }
            ]
        }
    )

    mock_client = AsyncMock()
    mock_client.get = AsyncMock(return_value=mock_response)

    with patch.object(service, "_get_client", AsyncMock(return_value=mock_client)):
        result = await service.list_models()

    assert len(result.models) == 1
    assert result.models[0].name == "qwen3.5:4b"
    assert result.models[0].size == 3324173934
    assert result.models[0].family == "qwen35"
    assert result.models[0].parameter_size == "4.2B"
    assert result.models[0].quantization == "Q4_K_M"
    assert result.models[0].context_length == 262144
    assert result.models[0].installed is True
    assert result.default_model == "qwen3.5:4b"


@pytest.mark.asyncio
async def test_list_models_connection_error(service):
    """Connection error raises OllamaConnectionError."""
    mock_client = AsyncMock()
    mock_client.get = AsyncMock(
        side_effect=httpx.ConnectError("Connection refused")
    )

    with patch.object(service, "_get_client", AsyncMock(return_value=mock_client)):
        with pytest.raises(OllamaConnectionError):
            await service.list_models()


@pytest.mark.asyncio
async def test_chat_model_not_found(service):
    """Requesting an uninstalled model raises OllamaModelNotFoundError."""
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json = MagicMock(return_value={"models": []})

    mock_client = AsyncMock()
    mock_client.get = AsyncMock(return_value=mock_response)

    with patch.object(service, "_get_client", AsyncMock(return_value=mock_client)):
        with pytest.raises(OllamaModelNotFoundError):
            async for _ in service.chat(
                model="nonexistent:7b",
                messages=[{"role": "user", "content": "hello"}],
            ):
                pass


@pytest.mark.asyncio
async def test_chat_success_stream(service):
    """Streaming chat yields content chunks."""
    mock_models_response = MagicMock()
    mock_models_response.status_code = 200
    mock_models_response.json = MagicMock(
        return_value={"models": [{"name": "qwen3.5:4b"}]}
    )

    # Mock streaming response with NDJSON lines
    class MockStreamResponse:
        def __init__(self):
            self.status_code = 200

        def raise_for_status(self):
            pass

        async def aiter_lines(self):
            lines = [
                '{"model":"qwen3.5:4b","message":{"role":"assistant","content":"Hello"},"done":false}',
                '{"model":"qwen3.5:4b","message":{"role":"assistant","content":" world"},"done":true}',
            ]
            for line in lines:
                yield line

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

    mock_client = AsyncMock()
    mock_client.get = AsyncMock(return_value=mock_models_response)
    mock_client.stream = MagicMock(return_value=MockStreamResponse())

    with patch.object(service, "_get_client", AsyncMock(return_value=mock_client)):
        chunks = []
        async for chunk in service.chat(
            model="qwen3.5:4b",
            messages=[{"role": "user", "content": "hi"}],
            stream=True,
        ):
            chunks.append(chunk)

    assert len(chunks) == 2
    assert chunks[0]["message"]["content"] == "Hello"
    assert chunks[0]["done"] is False
    assert chunks[1]["message"]["content"] == " world"
    assert chunks[1]["done"] is True


@pytest.mark.asyncio
async def test_get_runtime_status_connected(service):
    """Runtime status reports connected when Ollama responds."""
    mock_tags = MagicMock()
    mock_tags.status_code = 200
    mock_tags.json = MagicMock(return_value={"models": []})

    mock_ps = MagicMock()
    mock_ps.status_code = 200
    mock_ps.json = MagicMock(
        return_value={"models": [{"name": "qwen3.5:4b"}]}
    )

    mock_client = AsyncMock()
    mock_client.get = AsyncMock(side_effect=[mock_tags, mock_ps])

    with patch.object(service, "_get_client", AsyncMock(return_value=mock_client)):
        status = await service.get_runtime_status()

    assert status.ollama_connected is True
    assert status.ollama_url == "http://127.0.0.1:11434"
    assert "qwen3.5:4b" in status.active_models


@pytest.mark.asyncio
async def test_stop_stream(service):
    """Stop a specific stream by request id without closing shared client."""
    mock_response = AsyncMock()
    mock_response.aclose = AsyncMock()

    async with service._lock:
        service._active_streams["req-123"] = mock_response

    result = await service.stop_stream("req-123")
    assert result is True
    mock_response.aclose.assert_awaited_once()
    assert "req-123" not in service._active_streams


@pytest.mark.asyncio
async def test_stop_stream_not_found(service):
    """Stopping a non-existent stream returns False."""
    result = await service.stop_stream("nonexistent")
    assert result is False


@pytest.mark.asyncio
async def test_service_close(service):
    """Close shuts down the HTTPX client."""
    mock_client = AsyncMock()
    mock_client.aclose = AsyncMock()
    service._client = mock_client

    await service.close()
    mock_client.aclose.assert_awaited_once()
    assert service._client is None


@pytest.mark.asyncio
async def test_connection_error_includes_url(service):
    """Connection error message includes the Ollama base URL."""
    mock_client = AsyncMock()
    mock_client.get = AsyncMock(
        side_effect=httpx.ConnectError("Connection refused")
    )

    with patch.object(service, "_get_client", AsyncMock(return_value=mock_client)):
        # check_availability returns False on connection error (doesn't raise)
        result = await service.check_availability()
        assert result is False

        # list_models raises OllamaConnectionError with URL in message
        with pytest.raises(OllamaConnectionError) as exc_info:
            await service.list_models()
    assert "127.0.0.1:11434" in str(exc_info.value.message)
