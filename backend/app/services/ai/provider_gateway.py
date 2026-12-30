"""Unified AI provider gateway for elevyn.log.

Routes chat requests either to the local Ollama runtime or to a user-configured
hosted provider (OpenAI-compatible APIs, Anthropic, Google Gemini). Streaming
chunks are normalized to the same shape used by Ollama so the conversation
streaming and persistence layer does not need provider-specific logic.
"""

from __future__ import annotations

import asyncio
import json
from typing import Any, AsyncIterator, Dict, List, Optional, Tuple
from urllib.parse import quote

import httpx

from app.core.config import settings
from app.db.session import get_connection
from app.services import secrets_vault
from app.services.ai.ollama_service import OllamaService, OllamaServiceError


class ProviderError(Exception):
    """User-safe error raised by the provider gateway."""

    def __init__(self, message: str, code: Optional[str] = None):
        super().__init__(message)
        self.message = message
        self.code = code


# Default endpoints for hosted providers. The Ollama default is resolved from
# settings at call time so environment configuration is always respected.
DEFAULT_BASE_URLS: Dict[str, str] = {
    "openai": "https://api.openai.com/v1",
    "anthropic": "https://api.anthropic.com/v1",
    "google": "https://generativelanguage.googleapis.com",
    "openrouter": "https://openrouter.ai/api/v1",
    "groq": "https://api.groq.com/openai/v1",
    "mistral": "https://api.mistral.ai/v1",
    "deepseek": "https://api.deepseek.com/v1",
    "xai": "https://api.x.ai/v1",
    "custom": "",
}

PROVIDER_PRESETS: Dict[str, Dict[str, Any]] = {
    "ollama": {
        "label": "Ollama (local)",
        "base_url": "",
        "requires_key": False,
    },
    "openai": {
        "label": "OpenAI",
        "base_url": DEFAULT_BASE_URLS["openai"],
        "requires_key": True,
    },
    "anthropic": {
        "label": "Anthropic",
        "base_url": DEFAULT_BASE_URLS["anthropic"],
        "requires_key": True,
    },
    "google": {
        "label": "Google Gemini",
        "base_url": DEFAULT_BASE_URLS["google"],
        "requires_key": True,
    },
    "openrouter": {
        "label": "OpenRouter",
        "base_url": DEFAULT_BASE_URLS["openrouter"],
        "requires_key": True,
    },
    "groq": {
        "label": "Groq",
        "base_url": DEFAULT_BASE_URLS["groq"],
        "requires_key": True,
    },
    "mistral": {
        "label": "Mistral",
        "base_url": DEFAULT_BASE_URLS["mistral"],
        "requires_key": True,
    },
    "deepseek": {
        "label": "DeepSeek",
        "base_url": DEFAULT_BASE_URLS["deepseek"],
        "requires_key": True,
    },
    "xai": {
        "label": "xAI (Grok)",
        "base_url": DEFAULT_BASE_URLS["xai"],
        "requires_key": True,
    },
    "custom": {
        "label": "Custom (OpenAI-compatible)",
        "base_url": "",
        "requires_key": False,
    },
}

_OPENAI_COMPATIBLE_KINDS = {
    "openai",
    "openrouter",
    "groq",
    "mistral",
    "deepseek",
    "xai",
    "custom",
}

# Lazy OllamaService singletons keyed by normalized base URL.
_ollama_services: Dict[str, OllamaService] = {}

# Active hosted-provider streaming responses keyed by request id.
_active_streams: Dict[str, httpx.Response] = {}
_active_lock: Optional[asyncio.Lock] = None
_active_lock_loop: Optional[asyncio.AbstractEventLoop] = None


def _get_active_lock() -> asyncio.Lock:
    """Return an asyncio.Lock bound to the current running loop."""
    global _active_lock, _active_lock_loop
    try:
        loop: Optional[asyncio.AbstractEventLoop] = asyncio.get_running_loop()
    except RuntimeError:
        loop = None
    if _active_lock is None or _active_lock_loop is not loop:
        _active_lock = asyncio.Lock()
        _active_lock_loop = loop
    return _active_lock


def get_ollama_service(base_url: Optional[str] = None) -> OllamaService:
    """Return a shared OllamaService for the given base URL."""
    target = (
        base_url or settings.OLLAMA_BASE_URL or "http://127.0.0.1:11434"
    ).rstrip("/")
    service = _ollama_services.get(target)
    if service is None:
        service = OllamaService(base_url=target)
        _ollama_services[target] = service
    return service


def _parse_json_list(raw: Any) -> List[str]:
    if isinstance(raw, list):
        return [str(item) for item in raw if str(item).strip()]
    if isinstance(raw, str):
        try:
            value = json.loads(raw)
        except (TypeError, ValueError):
            return []
        if isinstance(value, list):
            return [str(item) for item in value if str(item).strip()]
    return []


def _parse_json_dict(raw: Any) -> Dict[str, str]:
    if isinstance(raw, dict):
        source = raw
    elif isinstance(raw, str):
        try:
            value = json.loads(raw)
        except (TypeError, ValueError):
            return {}
        source = value if isinstance(value, dict) else {}
    else:
        return {}
    result: Dict[str, str] = {}
    for key, value in source.items():
        if key is None or value is None:
            continue
        key_text = str(key).strip()
        if not key_text:
            continue
        result[key_text] = str(value)
    return result


def _make_client(timeout: float) -> httpx.AsyncClient:
    """Create the HTTPX client used for hosted-provider calls.

    Kept as a module-level hook so tests can inject a mock transport/client.
    """
    return httpx.AsyncClient(timeout=httpx.Timeout(timeout))


async def resolve_provider(provider_id: Optional[int]) -> Dict[str, Any]:
    """Load and validate a configured AI provider, decrypting its API key."""
    if provider_id is None:
        raise ProviderError("Provider not found", "provider_not_found")

    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM ai_providers WHERE id = ?", (provider_id,)
    ).fetchone()
    if row is None:
        raise ProviderError("Provider not found", "provider_not_found")
    if not int(row["enabled"] or 0):
        raise ProviderError("Provider is disabled", "provider_disabled")

    kind = str(row["kind"] or "").strip().lower()
    base_url = str(row["base_url"] or "").strip().rstrip("/")
    if kind == "ollama":
        base_url = (
            base_url or settings.OLLAMA_BASE_URL or "http://127.0.0.1:11434"
        ).rstrip("/")
    elif not base_url:
        base_url = DEFAULT_BASE_URLS.get(kind, "").rstrip("/")
    if not base_url:
        raise ProviderError(
            "Base URL is not configured for provider", "missing_base_url"
        )

    api_key: Optional[str] = None
    secret_name = row["secret_name"]
    if secret_name:
        try:
            api_key = secrets_vault.get_secret(str(secret_name))
        except Exception as exc:
            raise ProviderError(
                "Secrets vault unavailable: unable to decrypt API key",
                "vault_unavailable",
            ) from exc

    if kind == "ollama":
        api_key = None
    elif kind not in ("custom",) and not api_key:
        raise ProviderError(
            "API key not configured for provider", "missing_api_key"
        )

    return {
        "id": row["id"],
        "name": row["name"],
        "kind": kind,
        "base_url": base_url,
        "default_model": row["default_model"] or "",
        "models": _parse_json_list(row["models"]),
        "extra_headers": _parse_json_dict(row["extra_headers"]),
        "api_key": api_key,
        "secret_name": secret_name,
        "enabled": bool(row["enabled"]),
    }


def _content_chunk(content: str, model: str, kind: str) -> Dict[str, Any]:
    return {
        "message": {"role": "assistant", "content": content},
        "done": False,
        "model": model,
        "provider": kind,
    }


def _final_chunk(
    model: str, kind: str, usage: Dict[str, Optional[int]]
) -> Dict[str, Any]:
    return {
        "message": {"role": "assistant", "content": ""},
        "done": True,
        "model": model,
        "provider": kind,
        "usage": {
            "input_tokens": usage.get("input_tokens"),
            "output_tokens": usage.get("output_tokens"),
        },
    }


def _safe_snippet(text: Any, api_key: Optional[str], limit: int = 300) -> str:
    snippet = str(text or "").strip().replace("\r", " ").replace("\n", " ")
    if api_key:
        snippet = snippet.replace(api_key, "[redacted]")
    if len(snippet) > limit:
        snippet = snippet[:limit]
    return snippet


async def _http_error_from_response(
    response: httpx.Response, label: str, api_key: Optional[str]
) -> None:
    try:
        raw = await response.aread()
        text = raw.decode("utf-8", errors="replace")
    except Exception:
        text = ""
    snippet = _safe_snippet(text, api_key)
    status_code = response.status_code
    message = f"{label} API error ({status_code})"
    if snippet:
        message = f"{message}: {snippet}"
    raise ProviderError(message, str(status_code))


async def _iter_sse_data(response: httpx.Response) -> AsyncIterator[str]:
    async for line in response.aiter_lines():
        stripped = (line or "").strip()
        if not stripped.startswith("data:"):
            continue
        data = stripped[5:].strip()
        if data:
            yield data


def _set_usage(
    usage: Dict[str, Optional[int]],
    input_value: Any = None,
    output_value: Any = None,
) -> None:
    if input_value is not None:
        try:
            usage["input_tokens"] = int(input_value)
        except (TypeError, ValueError):
            pass
    if output_value is not None:
        try:
            usage["output_tokens"] = int(output_value)
        except (TypeError, ValueError):
            pass


def _split_anthropic_messages(
    messages: List[Dict[str, Any]]
) -> Tuple[List[str], List[Dict[str, str]]]:
    system_parts: List[str] = []
    converted: List[Dict[str, str]] = []
    for message in messages:
        role = str(message.get("role") or "user")
        content = message.get("content")
        if content is None:
            content = ""
        elif not isinstance(content, str):
            content = str(content)
        if role == "system":
            if content:
                system_parts.append(content)
            continue
        if role not in ("user", "assistant"):
            role = "user"
        converted.append({"role": role, "content": content})
    return system_parts, converted


def _build_google_body(
    messages: List[Dict[str, Any]], temperature: float, max_tokens: int
) -> Dict[str, Any]:
    system_parts: List[str] = []
    contents: List[Dict[str, Any]] = []
    for message in messages:
        role = str(message.get("role") or "user")
        content = message.get("content")
        if content is None:
            content = ""
        elif not isinstance(content, str):
            content = str(content)
        if role == "system":
            if content:
                system_parts.append(content)
            continue
        google_role = "model" if role == "assistant" else "user"
        contents.append({"role": google_role, "parts": [{"text": content}]})
    body: Dict[str, Any] = {
        "contents": contents,
        "generationConfig": {
            "temperature": temperature,
            "maxOutputTokens": max_tokens,
        },
    }
    if system_parts:
        body["systemInstruction"] = {
            "parts": [{"text": "\n\n".join(system_parts)}]
        }
    return body


async def _parse_openai_stream(
    response: httpx.Response,
    model: str,
    kind: str,
    label: str,
    api_key: Optional[str],
) -> AsyncIterator[Dict[str, Any]]:
    usage: Dict[str, Optional[int]] = {"input_tokens": None, "output_tokens": None}
    async for data in _iter_sse_data(response):
        if data == "[DONE]":
            break
        try:
            obj = json.loads(data)
        except (TypeError, ValueError):
            continue
        if not isinstance(obj, dict):
            continue
        if obj.get("error") is not None:
            err = obj.get("error")
            if isinstance(err, dict):
                err = err.get("message") or err
            raise ProviderError(
                f"{label} stream error: {_safe_snippet(err, api_key)}",
                "upstream_error",
            )
        raw_usage = obj.get("usage")
        if isinstance(raw_usage, dict):
            _set_usage(
                usage,
                raw_usage.get("prompt_tokens"),
                raw_usage.get("completion_tokens"),
            )
        choices = obj.get("choices")
        if isinstance(choices, list) and choices:
            choice = choices[0]
            if isinstance(choice, dict):
                delta = choice.get("delta")
                if isinstance(delta, dict):
                    content = delta.get("content")
                    if isinstance(content, str) and content:
                        yield _content_chunk(content, model, kind)
    yield _final_chunk(model, kind, usage)


async def _parse_anthropic_stream(
    response: httpx.Response,
    model: str,
    kind: str,
    label: str,
    api_key: Optional[str],
) -> AsyncIterator[Dict[str, Any]]:
    usage: Dict[str, Optional[int]] = {"input_tokens": None, "output_tokens": None}
    async for data in _iter_sse_data(response):
        try:
            obj = json.loads(data)
        except (TypeError, ValueError):
            continue
        if not isinstance(obj, dict):
            continue
        event_type = obj.get("type")
        if event_type == "error":
            err = obj.get("error")
            if isinstance(err, dict):
                err = err.get("message") or err
            raise ProviderError(
                f"{label} stream error: {_safe_snippet(err, api_key)}",
                "upstream_error",
            )
        if event_type == "message_start":
            message = obj.get("message")
            raw_usage = message.get("usage") if isinstance(message, dict) else {}
            if isinstance(raw_usage, dict):
                _set_usage(
                    usage,
                    raw_usage.get("input_tokens"),
                    raw_usage.get("output_tokens"),
                )
        elif event_type == "content_block_delta":
            delta = obj.get("delta")
            if isinstance(delta, dict):
                text = delta.get("text")
                if isinstance(text, str) and text:
                    yield _content_chunk(text, model, kind)
        elif event_type == "message_delta":
            raw_usage = obj.get("usage")
            if isinstance(raw_usage, dict):
                _set_usage(usage, None, raw_usage.get("output_tokens"))
        elif event_type == "message_stop":
            break
    yield _final_chunk(model, kind, usage)


async def _parse_google_stream(
    response: httpx.Response,
    model: str,
    kind: str,
    label: str,
    api_key: Optional[str],
) -> AsyncIterator[Dict[str, Any]]:
    usage: Dict[str, Optional[int]] = {"input_tokens": None, "output_tokens": None}
    async for data in _iter_sse_data(response):
        try:
            obj = json.loads(data)
        except (TypeError, ValueError):
            continue
        if not isinstance(obj, dict):
            continue
        if obj.get("error") is not None:
            err = obj.get("error")
            if isinstance(err, dict):
                err = err.get("message") or err
            raise ProviderError(
                f"{label} stream error: {_safe_snippet(err, api_key)}",
                "upstream_error",
            )
        raw_usage = obj.get("usageMetadata")
        if isinstance(raw_usage, dict):
            _set_usage(
                usage,
                raw_usage.get("promptTokenCount"),
                raw_usage.get("candidatesTokenCount"),
            )
        candidates = obj.get("candidates")
        if isinstance(candidates, list) and candidates:
            candidate = candidates[0]
            if isinstance(candidate, dict):
                content = candidate.get("content")
                parts = (
                    content.get("parts")
                    if isinstance(content, dict)
                    else None
                )
                if isinstance(parts, list):
                    for part in parts:
                        if isinstance(part, dict):
                            text = part.get("text")
                            if isinstance(text, str) and text:
                                yield _content_chunk(text, model, kind)
    yield _final_chunk(model, kind, usage)


async def _stream_ollama_service(
    provider: Optional[Dict[str, Any]],
    *,
    model: str,
    messages: List[Dict[str, Any]],
    temperature: float,
    max_tokens: int,
    request_id: Optional[str],
    think: Optional[bool],
) -> AsyncIterator[Dict[str, Any]]:
    base_url = provider["base_url"] if provider else settings.OLLAMA_BASE_URL
    service = get_ollama_service(base_url)
    try:
        async for chunk in service.chat(
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            stream=True,
            request_id=request_id,
            think=bool(think) if think is not None else False,
        ):
            yield chunk
    except OllamaServiceError as exc:
        raise ProviderError(getattr(exc, "message", str(exc)), "ollama_error") from exc


async def _stream_hosted(
    provider: Dict[str, Any],
    *,
    model: str,
    messages: List[Dict[str, Any]],
    temperature: float,
    max_tokens: int,
    request_id: Optional[str],
) -> AsyncIterator[Dict[str, Any]]:
    kind = str(provider.get("kind") or "custom")
    label = PROVIDER_PRESETS.get(kind, {}).get("label", kind.title())
    base_url = str(provider.get("base_url") or "").rstrip("/")
    api_key: Optional[str] = provider.get("api_key")
    extra_headers: Dict[str, str] = provider.get("extra_headers") or {}

    parser: Any
    if kind == "anthropic":
        url = f"{base_url}/messages"
        headers: Dict[str, str] = {
            "x-api-key": api_key or "",
            "anthropic-version": "2023-06-01",
            "Content-Type": "application/json",
        }
        system_parts, converted = _split_anthropic_messages(messages)
        body: Dict[str, Any] = {
            "model": model,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "messages": converted,
            "stream": True,
        }
        if system_parts:
            body["system"] = "\n\n".join(system_parts)
        parser = _parse_anthropic_stream
    elif kind == "google":
        model_id = model[7:] if model.startswith("models/") else model
        quoted_model = quote(model_id, safe="-._")
        url = (
            f"{base_url}/v1beta/models/{quoted_model}"
            ":streamGenerateContent?alt=sse"
        )
        headers = {
            "x-goog-api-key": api_key or "",
            "Content-Type": "application/json",
        }
        body = _build_google_body(messages, temperature, max_tokens)
        parser = _parse_google_stream
    else:
        # OpenAI-compatible kinds POST to the configured base_url plus
        # /chat/completions. Presets already include /v1; custom providers use
        # the base URL exactly as entered.
        url = f"{base_url}/chat/completions"
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        body = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "stream": True,
        }
        parser = _parse_openai_stream

    for header_key, header_value in extra_headers.items():
        if header_key and header_value is not None:
            headers[str(header_key)] = str(header_value)

    timeout = float(getattr(settings, "AI_REQUEST_TIMEOUT_SECONDS", 180.0) or 180.0)
    client = _make_client(timeout)
    try:
        try:
            async with client.stream(
                "POST", url, headers=headers, json=body
            ) as response:
                if response.status_code >= 400:
                    await _http_error_from_response(response, label, api_key)
                if request_id:
                    async with _get_active_lock():
                        _active_streams[request_id] = response
                try:
                    async for chunk in parser(
                        response, model, kind, label, api_key
                    ):
                        yield chunk
                finally:
                    if request_id:
                        async with _get_active_lock():
                            if _active_streams.get(request_id) is response:
                                _active_streams.pop(request_id, None)
        except ProviderError:
            raise
        except httpx.TimeoutException as exc:
            raise ProviderError(f"{label} request timed out", "timeout") from exc
        except (
            httpx.ConnectError,
            httpx.NetworkError,
            httpx.RemoteProtocolError,
        ) as exc:
            raise ProviderError(
                f"Cannot connect to {label} at {provider.get('base_url')}",
                "connection_error",
            ) from exc
        except httpx.HTTPError as exc:
            raise ProviderError(
                f"{label} request failed ({exc.__class__.__name__})",
                "http_error",
            ) from exc
        except (RuntimeError, ValueError) as exc:
            # Typically the response was closed by stop_stream or the upstream
            # sent a malformed stream.
            raise ProviderError(f"{label} stream interrupted", "stream_error") from exc
    finally:
        try:
            await client.aclose()
        except Exception:
            pass


async def stream_chat(
    *,
    provider_id: Optional[int] = None,
    model: str,
    messages: List[Dict[str, str]],
    temperature: float = 0.7,
    max_tokens: int = 2048,
    request_id: Optional[str] = None,
    think: Optional[bool] = None,
) -> AsyncIterator[Dict[str, Any]]:
    """Stream normalized chat chunks from Ollama or a configured provider."""
    if provider_id is None:
        async for chunk in _stream_ollama_service(
            None,
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            request_id=request_id,
            think=think,
        ):
            yield chunk
        return

    provider = await resolve_provider(provider_id)
    if provider["kind"] == "ollama":
        async for chunk in _stream_ollama_service(
            provider,
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            request_id=request_id,
            think=think,
        ):
            yield chunk
        return

    async for chunk in _stream_hosted(
        provider,
        model=model,
        messages=messages,
        temperature=temperature,
        max_tokens=max_tokens,
        request_id=request_id,
    ):
        yield chunk


async def complete(
    *,
    provider_id: Optional[int] = None,
    model: str,
    messages: List[Dict[str, str]],
    temperature: float = 0.7,
    max_tokens: int = 2048,
    timeout: float = 180.0,
) -> Dict[str, Any]:
    """Aggregate a streamed response into a single completion dict."""
    content_parts: List[str] = []
    tokens_in: Optional[int] = None
    tokens_out: Optional[int] = None

    async def _collect() -> Dict[str, Any]:
        nonlocal tokens_in, tokens_out
        async for chunk in stream_chat(
            provider_id=provider_id,
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            request_id=None,
        ):
            message = chunk.get("message") if isinstance(chunk, dict) else None
            if isinstance(message, dict):
                piece = message.get("content")
                if isinstance(piece, str) and piece:
                    content_parts.append(piece)
            usage = chunk.get("usage") if isinstance(chunk, dict) else None
            if isinstance(usage, dict):
                if usage.get("input_tokens") is not None:
                    tokens_in = usage.get("input_tokens")
                if usage.get("output_tokens") is not None:
                    tokens_out = usage.get("output_tokens")
            if isinstance(chunk, dict) and chunk.get("done"):
                # Ollama reports token counts on its final chunk.
                if chunk.get("prompt_eval_count") is not None:
                    tokens_in = chunk.get("prompt_eval_count")
                if chunk.get("eval_count") is not None:
                    tokens_out = chunk.get("eval_count")
        return {
            "content": "".join(content_parts),
            "model": model,
            "tokens_in": tokens_in,
            "tokens_out": tokens_out,
        }

    try:
        return await asyncio.wait_for(_collect(), timeout=timeout)
    except asyncio.TimeoutError as exc:
        raise ProviderError("Request timed out", "timeout") from exc
    except ProviderError:
        raise
    except OllamaServiceError as exc:
        raise ProviderError(
            getattr(exc, "message", str(exc)), "ollama_error"
        ) from exc


async def stop_stream(request_id: str) -> bool:
    """Stop an active stream (hosted response and/or Ollama stream)."""
    stopped = False
    async with _get_active_lock():
        response = _active_streams.pop(request_id, None)
    if response is not None:
        try:
            await response.aclose()
        except Exception:
            pass
        stopped = True

    for service in list(_ollama_services.values()):
        try:
            if await service.stop_stream(request_id):
                stopped = True
        except Exception:
            continue
    return stopped
