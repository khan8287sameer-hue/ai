"""Ollama AI runtime service using HTTPX.

Communicates with a locally-running Ollama instance at 127.0.0.1:11434.
The base URL is fixed server-side — clients cannot override it, preventing
SSRF and arbitrary external endpoint access.
"""

import asyncio
import httpx
from typing import AsyncIterator, Optional, List, Dict, Any

from app.core.config import settings
from app.models.ai import ModelInfo, ModelsListResponse, RuntimeStatusResponse


class OllamaServiceError(Exception):
    """Base exception for Ollama service errors."""

    def __init__(self, message: str, code: Optional[int] = None):
        super().__init__(message)
        self.message = message
        self.code = code


class OllamaConnectionError(OllamaServiceError):
    """Raised when Ollama is unreachable."""


class OllamaModelNotFoundError(OllamaServiceError):
    """Raised when a requested model is not installed."""


def get_active_model() -> str:
    """Active model preference persisted in settings, with env fallback."""
    try:
        from app.db import repositories

        stored = repositories.get_setting("default_model")
        if stored and str(stored).strip():
            return str(stored).strip()
    except Exception:
        pass
    return settings.DEFAULT_MODEL


class OllamaService:
    """Client for the local Ollama API.

    All communication goes to 127.0.0.1:11434 only. The base URL is
    loaded from configuration and cannot be overridden by request data.
    """

    def __init__(
        self,
        base_url: str = "http://127.0.0.1:11434",
        timeout: float = 120.0,
    ):
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self._client: Optional[httpx.AsyncClient] = None
        # Track active stream responses by request id so stop_generation
        # can close only the affected stream without touching others.
        self._active_streams: Dict[str, httpx.Response] = {}
        self._lock = asyncio.Lock()

    async def _get_client(self) -> httpx.AsyncClient:
        """Get or create the shared HTTPX client."""
        if self._client is None:
            self._client = httpx.AsyncClient(
                base_url=self.base_url,
                timeout=httpx.Timeout(self.timeout),
                headers={"Content-Type": "application/json"},
            )
        return self._client

    async def close(self) -> None:
        """Close the shared HTTPX client (shutdown only)."""
        async with self._lock:
            # Close any active streams first
            for stream_id, response in list(self._active_streams.items()):
                try:
                    await response.aclose()
                except Exception:
                    pass
                del self._active_streams[stream_id]
            if self._client is not None:
                await self._client.aclose()
                self._client = None

    async def check_availability(self) -> bool:
        """Check if Ollama is reachable.

        Returns True if the /api/tags endpoint responds successfully.
        """
        try:
            client = await self._get_client()
            response = await client.get("/api/tags")
            return response.status_code == 200
        except (httpx.ConnectError, httpx.TimeoutException, httpx.RequestError):
            return False
        except Exception:
            return False

    async def list_models(self) -> ModelsListResponse:
        """Retrieve installed models from Ollama.

        Returns a ModelsListResponse with all installed models.
        Raises OllamaConnectionError if Ollama is unreachable.
        """
        try:
            client = await self._get_client()
            response = await client.get("/api/tags")
            response.raise_for_status()
            data = response.json()

            models: List[ModelInfo] = []
            for item in data.get("models", []):
                details = item.get("details", {}) or {}
                models.append(
                    ModelInfo(
                        name=item.get("name", "unknown"),
                        size=item.get("size"),
                        family=details.get("family"),
                        parameter_size=details.get("parameter_size"),
                        quantization=details.get("quantization_level"),
                        context_length=details.get("context_length"),
                        capabilities=list(item.get("capabilities") or []),
                        installed=True,
                    )
                )

            return ModelsListResponse(
                models=models,
                default_model=get_active_model(),
            )
        except httpx.ConnectError as exc:
            raise OllamaConnectionError(
                f"Cannot connect to Ollama at {self.base_url}"
            ) from exc
        except httpx.TimeoutException as exc:
            raise OllamaConnectionError(
                f"Ollama request timed out at {self.base_url}"
            ) from exc
        except httpx.HTTPStatusError as exc:
            raise OllamaServiceError(
                f"Ollama API error: {exc.response.status_code}",
                code=exc.response.status_code,
            ) from exc
        except Exception as exc:
            raise OllamaServiceError(
                f"Unexpected error listing models: {str(exc)}"
            ) from exc

    async def get_runtime_status(self) -> RuntimeStatusResponse:
        """Get runtime status including connected models.

        Combines availability check with running model info from /api/ps.
        """
        connected = await self.check_availability()
        active_models: List[str] = []

        if connected:
            try:
                client = await self._get_client()
                response = await client.get("/api/ps")
                response.raise_for_status()
                data = response.json()
                active_models = [
                    m.get("name", "unknown") for m in data.get("models", [])
                ]
            except Exception:
                # If /api/ps fails, we still know Ollama is up
                active_models = []

        return RuntimeStatusResponse(
            ollama_connected=connected,
            ollama_url=self.base_url,
            current_model=get_active_model(),
            active_models=active_models,
        )

    async def register_stream(self, request_id: str, response: httpx.Response) -> None:
        """Register an active stream response so it can be stopped individually."""
        async with self._lock:
            self._active_streams[request_id] = response

    async def unregister_stream(self, request_id: str) -> None:
        """Remove a stream from tracking when it completes or disconnects."""
        async with self._lock:
            self._active_streams.pop(request_id, None)

    async def stop_stream(self, request_id: str) -> bool:
        """Stop a specific stream by closing only its response.

        Other concurrent streams and the shared client are unaffected.
        """
        async with self._lock:
            response = self._active_streams.get(request_id)
            if response is None:
                return False
            try:
                await response.aclose()
            except Exception:
                pass
            del self._active_streams[request_id]
            return True

    async def chat(
        self,
        model: str,
        messages: List[Dict[str, str]],
        temperature: float = 0.7,
        context_length: int = 4096,
        max_tokens: int = 2048,
        stream: bool = True,
        request_id: Optional[str] = None,
        think: Optional[bool] = None,
    ) -> AsyncIterator[Dict[str, Any]]:
        """Send a chat request to Ollama.

        Yields chunks of the response. When stream=True, yields tokens
        as they arrive (Server-Sent Events compatible). When stream=False,
        yields the complete response as a single chunk.

        For thinking-capable models (e.g. qwen3.5) Ollama thinks by default
        and streams reasoning tokens under ``message.thinking`` instead of
        ``message.content``. That made chat appear frozen for minutes and
        could consume the whole output budget with no visible answer, so
        thinking is explicitly disabled unless the caller opts in via
        ``think=True``. Models without the ``thinking`` capability are sent
        without a ``think`` field at all (older Ollama rejects it).

        Raises:
            OllamaConnectionError: If Ollama is unreachable.
            OllamaModelNotFoundError: If the model is not installed.
            OllamaServiceError: For other API errors.
        """
        # Verify model is available
        try:
            models_response = await self.list_models()
            model_names = [m.name for m in models_response.models]
            if model not in model_names:
                raise OllamaModelNotFoundError(
                    f"Model '{model}' is not installed. "
                    f"Available: {', '.join(model_names) or 'none'}"
                )
            supports_thinking = any(
                m.name == model and "thinking" in (m.capabilities or [])
                for m in models_response.models
            )
        except OllamaModelNotFoundError:
            raise
        except OllamaConnectionError:
            raise

        payload: Dict[str, Any] = {
            "model": model,
            "messages": messages,
            "stream": stream,
            "options": {
                "temperature": temperature,
                "num_ctx": context_length,
                "num_predict": max_tokens,
            },
        }
        if supports_thinking:
            payload["think"] = bool(think)

        try:
            client = await self._get_client()

            if stream:
                async with client.stream(
                    "POST", "/api/chat", json=payload
                ) as response:
                    response.raise_for_status()
                    if request_id:
                        await self.register_stream(request_id, response)
                    try:
                        async for line in response.aiter_lines():
                            if line.strip():
                                try:
                                    import json
                                    chunk = json.loads(line)
                                    yield chunk
                                except json.JSONDecodeError:
                                    continue
                    finally:
                        if request_id:
                            await self.unregister_stream(request_id)
            else:
                response = await client.post("/api/chat", json=payload)
                response.raise_for_status()
                yield response.json()

        except httpx.ConnectError as exc:
            raise OllamaConnectionError(
                f"Cannot connect to Ollama at {self.base_url}"
            ) from exc
        except httpx.TimeoutException as exc:
            raise OllamaConnectionError(
                f"Ollama request timed out at {self.base_url}"
            ) from exc
        except httpx.HTTPStatusError as exc:
            detail = f"Ollama API error: {exc.response.status_code}"
            try:
                error_body = exc.response.json()
                detail = error_body.get("error", detail)
            except Exception:
                pass
            raise OllamaServiceError(detail, code=exc.response.status_code) from exc
        except OllamaModelNotFoundError:
            raise
        except Exception as exc:
            raise OllamaServiceError(
                f"Unexpected error during chat: {str(exc)}"
            ) from exc
