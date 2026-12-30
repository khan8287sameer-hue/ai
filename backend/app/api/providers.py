"""AI providers, hosted model routing and local secrets vault API."""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, HTTPException, Query, Response, status
from pydantic import BaseModel, Field

from app.core.config import settings
from app.db.session import get_connection, transaction
from app.services import secrets_vault
from app.services.ai import provider_gateway
from app.services.ai.ollama_service import get_active_model
from app.services.ai.provider_gateway import (
    DEFAULT_BASE_URLS,
    PROVIDER_PRESETS,
)

router = APIRouter()

_SECRET_NAME_RE = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")


# ---------------------------------------------------------------------------
# Pydantic request models
# ---------------------------------------------------------------------------

class VaultSecretPut(BaseModel):
    value: str = Field(..., description="Secret value to encrypt and store")
    kind: str = Field("generic", description="api_key, token, password or generic")
    hint: str = Field("", description="Optional non-sensitive hint")


class ProviderCreate(BaseModel):
    name: str = Field(..., description="Unique provider display name")
    kind: str = Field(..., description="Provider kind")
    base_url: Optional[str] = Field(None, description="Provider base URL")
    api_key: Optional[str] = Field(None, description="API key (stored in vault)")
    default_model: Optional[str] = Field("", description="Default model id")
    models: Optional[List[str]] = Field(None, description="Known model ids")
    enabled: bool = Field(True, description="Whether provider is enabled")
    extra_headers: Optional[Dict[str, str]] = Field(
        None, description="Extra HTTP headers"
    )


class ProviderUpdate(BaseModel):
    name: Optional[str] = None
    base_url: Optional[str] = None
    default_model: Optional[str] = None
    models: Optional[List[str]] = None
    enabled: Optional[bool] = None
    api_key: Optional[str] = None
    clear_api_key: Optional[bool] = False
    extra_headers: Optional[Dict[str, str]] = None


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _utc_now() -> str:
    from datetime import datetime, timezone

    return datetime.now(timezone.utc).isoformat()


def _http_error(status_code: int, detail: str, error_type: str) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={"detail": detail, "type": error_type},
    )


def _default_base_url(kind: str) -> str:
    if kind == "ollama":
        return (settings.OLLAMA_BASE_URL or "").rstrip("/")
    return DEFAULT_BASE_URLS.get(kind, "").rstrip("/")


def _presets_payload() -> Dict[str, Dict[str, Any]]:
    payload: Dict[str, Dict[str, Any]] = {}
    for kind, meta in PROVIDER_PRESETS.items():
        payload[kind] = {
            "label": meta["label"],
            "base_url": _default_base_url(kind),
            "requires_key": bool(meta["requires_key"]),
        }
    return payload


def _validate_base_url(value: str) -> str:
    url = (value or "").strip()
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise _http_error(
            400,
            "Base URL must be a valid http:// or https:// URL",
            "invalid_base_url",
        )
    return url.rstrip("/")


def _normalize_models(values: Any) -> List[str]:
    if not isinstance(values, list):
        return []
    seen = set()
    result: List[str] = []
    for value in values:
        item = str(value).strip()
        if item and item not in seen:
            seen.add(item)
            result.append(item)
    return result


def _normalize_headers(values: Any) -> Dict[str, str]:
    if not isinstance(values, dict):
        return {}
    result: Dict[str, str] = {}
    for key, value in values.items():
        key_text = str(key).strip()
        if key_text and value is not None:
            result[key_text] = str(value)
    return result


def _parse_models_json(raw: Any) -> List[str]:
    if isinstance(raw, list):
        return _normalize_models(raw)
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
        except (TypeError, ValueError):
            return []
        if isinstance(parsed, list):
            return _normalize_models(parsed)
    return []


def _parse_headers_json(raw: Any) -> Dict[str, str]:
    if isinstance(raw, dict):
        return _normalize_headers(raw)
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
        except (TypeError, ValueError):
            return {}
        if isinstance(parsed, dict):
            return _normalize_headers(parsed)
    return {}


def _secret_name_for(provider_name: str) -> str:
    # Vault secret names must match ^[A-Za-z0-9_.-]{1,64}$, so colons are
    # not allowed. Use underscores/dots only.
    safe = re.sub(r"[^A-Za-z0-9_.-]", "_", provider_name).strip("._-") or "provider"
    digest = hashlib.sha256(provider_name.encode("utf-8")).hexdigest()[:8]
    return f"provider_{safe[:38]}_{digest}_api_key"[:64]


def _get_provider_row(provider_id: int):
    return (
        get_connection()
        .execute("SELECT * FROM ai_providers WHERE id = ?", (provider_id,))
        .fetchone()
    )


def _masked_provider(row: Any) -> Dict[str, Any]:
    secret_name = row["secret_name"]
    has_api_key = False
    api_key_last4 = ""
    if secret_name:
        try:
            meta = secrets_vault.get_secret_meta(str(secret_name))
        except Exception:
            meta = None
        if meta is not None:
            has_api_key = True
            api_key_last4 = str(meta.get("last4") or "")
    return {
        "id": row["id"],
        "name": row["name"],
        "kind": row["kind"],
        "base_url": row["base_url"],
        "has_api_key": has_api_key,
        "api_key_last4": api_key_last4,
        "enabled": bool(row["enabled"]),
        "default_model": row["default_model"] or "",
        "models": _parse_models_json(row["models"]),
        "extra_headers": _parse_headers_json(row["extra_headers"]),
        "last_checked_at": row["last_checked_at"],
        "last_status": row["last_status"] or "unknown",
        "last_error": row["last_error"] or "",
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _sanitize_snippet(text: Any, api_key: Optional[str], limit: int = 300) -> str:
    snippet = str(text or "").strip().replace("\r", " ").replace("\n", " ")
    if api_key:
        snippet = snippet.replace(api_key, "[redacted]")
    if len(snippet) > limit:
        snippet = snippet[:limit]
    return snippet


def _get_ollama_service():
    return provider_gateway.get_ollama_service()


def _discover_models(kind: str, data: Any) -> List[str]:
    models: List[str] = []
    if isinstance(data, dict):
        if kind == "ollama":
            for item in data.get("models") or []:
                if isinstance(item, dict):
                    name = item.get("name") or item.get("model")
                    if name:
                        models.append(str(name))
                elif isinstance(item, str):
                    models.append(item)
        elif kind == "google":
            for item in data.get("models") or []:
                if isinstance(item, dict):
                    name = item.get("name") or item.get("id")
                    if name:
                        text = str(name)
                        if text.startswith("models/"):
                            text = text[7:]
                        models.append(text)
                elif isinstance(item, str):
                    text = item[7:] if item.startswith("models/") else item
                    models.append(text)
        else:
            data_list = data.get("data")
            if isinstance(data_list, list):
                for item in data_list:
                    if isinstance(item, dict):
                        model_id = item.get("id") or item.get("name")
                        if model_id:
                            models.append(str(model_id))
                    elif isinstance(item, str):
                        models.append(item)
            elif isinstance(data.get("models"), list):
                for item in data["models"]:
                    if isinstance(item, dict):
                        model_id = (
                            item.get("id")
                            or item.get("name")
                            or item.get("model")
                        )
                        if model_id:
                            models.append(str(model_id))
                    elif isinstance(item, str):
                        models.append(item)
    elif isinstance(data, list):
        for item in data:
            if isinstance(item, dict):
                model_id = item.get("id") or item.get("name") or item.get("model")
                if model_id:
                    models.append(str(model_id))
            elif isinstance(item, str):
                models.append(item)
    return _normalize_models(models)


# ---------------------------------------------------------------------------
# Secrets vault endpoints
# ---------------------------------------------------------------------------

@router.get("/vault/secrets", summary="List vault secrets (masked)")
async def list_vault_secrets():
    secrets = secrets_vault.list_secrets()
    os_available = bool(secrets_vault.is_os_encryption_available())
    return {
        "secrets": secrets,
        "encryption": {
            "os_encryption_available": os_available,
            "mode": "dpapi" if os_available else "insecure_base64",
        },
        "total": len(secrets),
    }


@router.put("/vault/secrets/{name}", summary="Create or update a vault secret")
async def put_vault_secret(name: str, payload: VaultSecretPut, response: Response):
    try:
        secrets_vault.validate_secret_name(name)
    except ValueError as exc:
        raise _http_error(400, str(exc), "invalid_secret")
    existing = secrets_vault.get_secret_meta(name)
    try:
        meta = secrets_vault.set_secret(
            name,
            payload.value,
            kind=payload.kind or "generic",
            hint=payload.hint or "",
        )
    except ValueError as exc:
        raise _http_error(400, str(exc), "invalid_secret")
    except Exception as exc:
        raise _http_error(
            500,
            f"Failed to store secret: {exc.__class__.__name__}",
            "vault_error",
        )
    response.status_code = 200 if existing is not None else 201
    return meta


@router.delete("/vault/secrets/{name}", summary="Delete a vault secret")
async def delete_vault_secret(name: str):
    try:
        deleted = secrets_vault.delete_secret(name)
    except Exception as exc:
        raise _http_error(
            500,
            f"Failed to delete secret: {exc.__class__.__name__}",
            "vault_error",
        )
    if not deleted:
        raise _http_error(404, "Secret not found", "not_found")
    return {"deleted": True}


@router.get("/vault/audit", summary="List vault audit events")
async def list_vault_audit(limit: int = Query(100, ge=1, le=500)):
    events = secrets_vault.list_audit_events(limit=limit)
    return {"events": events, "total": len(events)}


# ---------------------------------------------------------------------------
# Provider CRUD + connectivity
# ---------------------------------------------------------------------------

@router.get("/providers", summary="List configured AI providers (masked)")
async def list_providers():
    rows = (
        get_connection()
        .execute("SELECT * FROM ai_providers ORDER BY id ASC")
        .fetchall()
    )
    providers = [_masked_provider(row) for row in rows]
    return {
        "providers": providers,
        "total": len(providers),
        "presets": _presets_payload(),
    }


@router.get("/providers/chat-models", summary="List chat-selectable models")
async def chat_models():
    ollama_models: List[str] = []
    ollama_connected = False
    try:
        service = _get_ollama_service()
        result = await service.list_models()
        ollama_connected = True
        for item in getattr(result, "models", []) or []:
            name = getattr(item, "name", None)
            if name:
                ollama_models.append(str(name))
    except Exception:
        ollama_models = []
        ollama_connected = False

    options: List[Dict[str, Any]] = []
    for model_name in ollama_models:
        options.append(
            {
                "provider_id": None,
                "provider_name": "Ollama",
                "kind": "ollama",
                "model": model_name,
                "label": f"Ollama · {model_name}",
                "available": True,
            }
        )

    rows = (
        get_connection()
        .execute(
            "SELECT * FROM ai_providers WHERE enabled = 1 ORDER BY id ASC"
        )
        .fetchall()
    )
    for row in rows:
        kind = str(row["kind"] or "custom").lower()
        provider_name = str(row["name"] or "")
        models = _parse_models_json(row["models"])
        if not models:
            default = str(row["default_model"] or "").strip()
            if default:
                models = [default]
        if kind in ("ollama", "custom"):
            available = True
        else:
            available = False
            try:
                secret_name = row["secret_name"]
                if secret_name:
                    available = (
                        secrets_vault.get_secret_meta(str(secret_name)) is not None
                    )
            except Exception:
                available = False
        for model_name in models:
            options.append(
                {
                    "provider_id": row["id"],
                    "provider_name": provider_name,
                    "kind": kind,
                    "model": model_name,
                    "label": f"{provider_name} · {model_name}",
                    "available": available,
                }
            )

    try:
        default_model = get_active_model()
    except Exception:
        default_model = settings.DEFAULT_MODEL
    return {
        "models": options,
        "ollama_connected": ollama_connected,
        "default_model": default_model,
    }


@router.post(
    "/providers",
    status_code=status.HTTP_201_CREATED,
    summary="Create an AI provider",
)
async def create_provider(payload: ProviderCreate):
    kind = (payload.kind or "").strip().lower()
    if kind not in PROVIDER_PRESETS:
        raise _http_error(
            400, f"Unsupported provider kind: {payload.kind}", "invalid_kind"
        )
    name = (payload.name or "").strip()
    if not name:
        raise _http_error(400, "Provider name is required", "invalid_name")
    if len(name) > 120:
        raise _http_error(
            400, "Provider name must be 120 characters or fewer", "invalid_name"
        )

    conn = get_connection()
    duplicate = conn.execute(
        "SELECT id FROM ai_providers WHERE name = ?", (name,)
    ).fetchone()
    if duplicate is not None:
        raise _http_error(
            409, "Provider with this name already exists", "duplicate_name"
        )

    raw_base = (payload.base_url or "").strip()
    if raw_base:
        base_url = _validate_base_url(raw_base)
    else:
        base_url = _default_base_url(kind)
        if not base_url:
            raise _http_error(
                400,
                "Base URL is required for this provider",
                "missing_base_url",
            )

    api_key = (payload.api_key or "").strip() or None
    requires_key = bool(PROVIDER_PRESETS[kind]["requires_key"])
    if requires_key and not api_key:
        raise _http_error(
            400, "API key is required for this provider", "missing_api_key"
        )

    models = _normalize_models(payload.models or [])
    extra_headers = _normalize_headers(payload.extra_headers or {})
    secret_name = _secret_name_for(name) if api_key else None

    if api_key and secret_name:
        try:
            secrets_vault.set_secret(
                secret_name,
                api_key,
                kind="api_key",
                hint=f"API key for provider {name}",
            )
        except Exception as exc:
            raise _http_error(
                500,
                f"Failed to store API key in secrets vault: {exc.__class__.__name__}",
                "vault_error",
            )

    now = _utc_now()
    try:
        with transaction() as txn:
            cursor = txn.execute(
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
                    1 if payload.enabled else 0,
                    (payload.default_model or "").strip(),
                    json.dumps(models),
                    json.dumps(extra_headers),
                    "unknown",
                    "",
                    now,
                    now,
                ),
            )
            provider_id = int(cursor.lastrowid)
    except sqlite3.IntegrityError:
        if secret_name:
            try:
                secrets_vault.delete_secret(secret_name)
            except Exception:
                pass
        raise _http_error(
            409, "Provider with this name already exists", "duplicate_name"
        )
    except Exception:
        if secret_name:
            try:
                secrets_vault.delete_secret(secret_name)
            except Exception:
                pass
        raise

    row = _get_provider_row(provider_id)
    return _masked_provider(row)


@router.patch("/providers/{provider_id}", summary="Update an AI provider")
async def update_provider(provider_id: int, payload: ProviderUpdate):
    row = _get_provider_row(provider_id)
    if row is None:
        raise _http_error(404, "Provider not found", "not_found")

    data = payload.model_dump(exclude_unset=True)
    kind = str(row["kind"] or "custom").lower()
    updates: Dict[str, Any] = {}
    new_name = str(row["name"])

    if "name" in data and data["name"] is not None:
        candidate = str(data["name"]).strip()
        if not candidate:
            raise _http_error(400, "Provider name is required", "invalid_name")
        if len(candidate) > 120:
            raise _http_error(
                400,
                "Provider name must be 120 characters or fewer",
                "invalid_name",
            )
        if candidate != row["name"]:
            duplicate = get_connection().execute(
                "SELECT id FROM ai_providers WHERE name = ? AND id != ?",
                (candidate, provider_id),
            ).fetchone()
            if duplicate is not None:
                raise _http_error(
                    409,
                    "Provider with this name already exists",
                    "duplicate_name",
                )
            new_name = candidate
            updates["name"] = candidate

    if "base_url" in data and data["base_url"] is not None:
        raw_base = str(data["base_url"]).strip()
        if raw_base:
            updates["base_url"] = _validate_base_url(raw_base)
        else:
            default_url = _default_base_url(kind)
            if not default_url:
                raise _http_error(
                    400,
                    "Base URL is required for this provider",
                    "missing_base_url",
                )
            updates["base_url"] = default_url

    if "default_model" in data:
        updates["default_model"] = str(data["default_model"] or "").strip()

    if "models" in data and data["models"] is not None:
        updates["models"] = json.dumps(_normalize_models(data["models"]))

    if "enabled" in data and data["enabled"] is not None:
        updates["enabled"] = 1 if data["enabled"] else 0

    if "extra_headers" in data and data["extra_headers"] is not None:
        updates["extra_headers"] = json.dumps(
            _normalize_headers(data["extra_headers"])
        )

    clear_requested = bool(data.get("clear_api_key"))
    raw_api_key = data.get("api_key")
    api_key = (
        str(raw_api_key).strip() if isinstance(raw_api_key, str) else None
    )
    if api_key == "":
        api_key = None
    if clear_requested and api_key:
        raise _http_error(
            400,
            "Cannot set and clear the API key at the same time",
            "invalid_request",
        )

    old_secret_name = row["secret_name"]
    if clear_requested:
        if old_secret_name:
            try:
                secrets_vault.delete_secret(str(old_secret_name))
            except Exception as exc:
                raise _http_error(
                    500,
                    f"Failed to delete API key: {exc.__class__.__name__}",
                    "vault_error",
                )
        updates["secret_name"] = None
    elif api_key:
        target_secret = _secret_name_for(new_name)
        if old_secret_name and str(old_secret_name) != target_secret:
            try:
                secrets_vault.delete_secret(str(old_secret_name))
            except Exception:
                pass
        try:
            secrets_vault.set_secret(
                target_secret,
                api_key,
                kind="api_key",
                hint=f"API key for provider {new_name}",
            )
        except Exception as exc:
            raise _http_error(
                500,
                f"Failed to store API key in secrets vault: {exc.__class__.__name__}",
                "vault_error",
            )
        updates["secret_name"] = target_secret
    elif new_name != row["name"] and old_secret_name:
        target_secret = _secret_name_for(new_name)
        if target_secret != str(old_secret_name):
            try:
                existing_value = secrets_vault.get_secret(str(old_secret_name))
            except Exception as exc:
                raise _http_error(
                    503,
                    "Secrets vault unavailable: unable to migrate API key",
                    "vault_unavailable",
                ) from exc
            if existing_value is None:
                updates["secret_name"] = None
            else:
                old_hint = ""
                try:
                    meta = secrets_vault.get_secret_meta(str(old_secret_name))
                    if meta:
                        old_hint = str(meta.get("hint") or "")
                except Exception:
                    old_hint = ""
                try:
                    secrets_vault.set_secret(
                        target_secret,
                        existing_value,
                        kind="api_key",
                        hint=old_hint or f"API key for provider {new_name}",
                    )
                    secrets_vault.delete_secret(str(old_secret_name))
                except Exception as exc:
                    raise _http_error(
                        503,
                        "Secrets vault unavailable: unable to migrate API key",
                        "vault_unavailable",
                    ) from exc
                updates["secret_name"] = target_secret

    updates["updated_at"] = _utc_now()
    columns = ", ".join(f"{column} = ?" for column in updates)
    params: List[Any] = list(updates.values()) + [provider_id]
    try:
        with transaction() as txn:
            txn.execute(
                f"UPDATE ai_providers SET {columns} WHERE id = ?", params
            )
    except sqlite3.IntegrityError:
        raise _http_error(
            409, "Provider with this name already exists", "duplicate_name"
        )

    updated_row = _get_provider_row(provider_id)
    return _masked_provider(updated_row)


@router.delete(
    "/providers/{provider_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an AI provider and its stored API key",
)
async def delete_provider(provider_id: int):
    row = _get_provider_row(provider_id)
    if row is None:
        raise _http_error(404, "Provider not found", "not_found")
    secret_name = row["secret_name"]
    with transaction() as txn:
        txn.execute("DELETE FROM ai_providers WHERE id = ?", (provider_id,))
    if secret_name:
        try:
            secrets_vault.delete_secret(str(secret_name))
        except Exception:
            pass
    return None


@router.post(
    "/providers/{provider_id}/test",
    summary="Test provider connectivity and discover models",
)
async def test_provider(provider_id: int):
    row = _get_provider_row(provider_id)
    if row is None:
        raise _http_error(404, "Provider not found", "not_found")

    kind = str(row["kind"] or "custom").lower()
    base_url = (
        str(row["base_url"] or "").strip().rstrip("/")
        or _default_base_url(kind)
    )
    extra_headers = _parse_headers_json(row["extra_headers"])
    secret_name = row["secret_name"]
    api_key: Optional[str] = None
    error_message: Optional[str] = None

    if secret_name:
        try:
            api_key = secrets_vault.get_secret(str(secret_name))
        except Exception:
            error_message = (
                "Secrets vault unavailable: unable to decrypt API key"
            )

    requires_key = bool(
        PROVIDER_PRESETS.get(kind, {}).get("requires_key", False)
    )
    if error_message is None and not base_url:
        error_message = "Base URL is not configured for provider"
    if error_message is None and requires_key and not api_key:
        error_message = "API key not configured for provider"

    discovered: List[str] = []
    ok = False
    status_text = "error"

    if error_message is None:
        client = provider_gateway._make_client(15.0)
        try:
            headers = dict(extra_headers)
            if kind == "ollama":
                url = f"{base_url}/api/tags"
            elif kind == "anthropic":
                headers.setdefault("x-api-key", api_key or "")
                headers.setdefault("anthropic-version", "2023-06-01")
                url = f"{base_url}/models?limit=1000"
            elif kind == "google":
                headers.setdefault("x-goog-api-key", api_key or "")
                url = f"{base_url}/v1beta/models"
            else:
                if api_key:
                    headers.setdefault("Authorization", f"Bearer {api_key}")
                url = f"{base_url}/models"

            response = await client.get(url, headers=headers)
            if response.status_code >= 400:
                snippet = _sanitize_snippet(response.text, api_key)
                message = f"Provider returned HTTP {response.status_code}"
                if snippet:
                    message = f"{message}: {snippet}"
                error_message = message
            else:
                try:
                    data = response.json()
                except Exception:
                    data = None
                    error_message = (
                        "Provider returned an invalid JSON response"
                    )
                if error_message is None:
                    discovered = _discover_models(kind, data)
                    ok = True
                    status_text = "ok"
                    error_message = None
        except httpx.TimeoutException:
            error_message = "Connection timed out after 15 seconds"
        except (
            httpx.ConnectError,
            httpx.NetworkError,
            httpx.RequestError,
        ):
            error_message = f"Cannot connect to provider at {base_url}"
        except Exception as exc:
            error_message = (
                "Connection test failed: "
                + _sanitize_snippet(str(exc), api_key, 200)
            )
        finally:
            try:
                await client.aclose()
            except Exception:
                pass

    now = _utc_now()
    last_error = (error_message or "")[:500]
    try:
        with transaction() as txn:
            if ok and discovered:
                txn.execute(
                    """
                    UPDATE ai_providers
                    SET last_checked_at = ?, last_status = ?, last_error = ?,
                        models = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        now,
                        status_text,
                        last_error,
                        json.dumps(discovered),
                        now,
                        provider_id,
                    ),
                )
            else:
                txn.execute(
                    """
                    UPDATE ai_providers
                    SET last_checked_at = ?, last_status = ?, last_error = ?,
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        now,
                        status_text,
                        last_error,
                        now,
                        provider_id,
                    ),
                )
    except Exception:
        pass

    return {
        "ok": ok,
        "status": status_text,
        "error": error_message,
        "models": discovered,
    }
