"""Application settings API routes."""

from __future__ import annotations

from typing import Callable, Dict, List

from fastapi import APIRouter, HTTPException

from app.db import repositories
from app.models.database import SettingsResponse, SettingsUpdate

router = APIRouter()


def _validate_bool(value: str) -> str | None:
    if value not in ("true", "false"):
        return "must be 'true' or 'false'"
    return None


def _number_validator(
    minimum: float, maximum: float, integer: bool = False
) -> Callable[[str], str | None]:
    def validate(value: str) -> str | None:
        try:
            parsed = int(value) if integer else float(value)
        except (TypeError, ValueError):
            return "must be a number"
        if isinstance(parsed, float) and (parsed != parsed):
            return "must be a number"
        if parsed < minimum or parsed > maximum:
            return f"must be between {minimum} and {maximum}"
        return None

    return validate


def _validate_model(value: str) -> str | None:
    if not value or not value.strip():
        return "must not be empty"
    if len(value) > 200:
        return "must be at most 200 characters"
    if any(ch in value for ch in ("\n", "\r", "\x00")):
        return "contains invalid characters"
    return None


# Canonical application setting keys and their validation rules.
SETTING_VALIDATORS: Dict[str, Callable[[str], str | None]] = {
    "default_model": _validate_model,
    "temperature": _number_validator(0.0, 2.0),
    "context_length": _number_validator(128, 131072, integer=True),
    "max_tokens": _number_validator(1, 131072, integer=True),
    "top_p": _number_validator(0.0, 1.0),
    "top_k": _number_validator(1, 200, integer=True),
    "repeat_penalty": _number_validator(0.5, 2.0),
    "streaming_enabled": _validate_bool,
    "memory_retrieval_enabled": _validate_bool,
    "thinking_enabled": _validate_bool,
    "beginner_mode": _validate_bool,
    "monitoring_enabled": _validate_bool,
}


def _validate_settings(settings: Dict[str, str]) -> List[str]:
    errors: List[str] = []
    for key, value in settings.items():
        validator = SETTING_VALIDATORS.get(key)
        if validator is None:
            errors.append(f"unknown setting '{key}'")
            continue
        if not isinstance(value, str):
            errors.append(f"setting '{key}' must be a string")
            continue
        problem = validator(value)
        if problem:
            errors.append(f"setting '{key}' {problem} (got {value!r})")
    return errors


@router.get(
    "/settings",
    response_model=SettingsResponse,
    summary="Get application settings",
    description="Retrieve all application settings.",
)
async def get_settings():
    """Get all application settings."""
    settings_dict = repositories.get_all_settings()
    return {"settings": settings_dict}


@router.patch(
    "/settings",
    response_model=SettingsResponse,
    summary="Update application settings",
    description="Update one or more known application settings. Unknown keys "
                "and out-of-range values are rejected with 422.",
)
async def update_settings(update: SettingsUpdate):
    """Validate and update application settings atomically."""
    errors = _validate_settings(update.settings)
    if errors:
        raise HTTPException(
            status_code=422,
            detail={
                "detail": "Invalid settings: " + "; ".join(errors),
                "type": "invalid_settings",
                "errors": errors,
            },
        )
    for key, value in update.settings.items():
        repositories.set_setting(key, value)
    return {"settings": repositories.get_all_settings()}


@router.post(
    "/settings/reset",
    response_model=SettingsResponse,
    summary="Reset settings to defaults",
    description="Reset all application settings to their default values.",
)
async def reset_settings():
    """Reset all settings to defaults."""
    defaults = {
        "default_model": "qwen3.5:4b",
        "temperature": "0.7",
        "context_length": "4096",
        "max_tokens": "2048",
        "top_p": "0.9",
        "top_k": "40",
        "repeat_penalty": "1.1",
        "streaming_enabled": "true",
        "memory_retrieval_enabled": "true",
        "thinking_enabled": "false",
        "beginner_mode": "true",
        "monitoring_enabled": "false",
    }
    for key, value in defaults.items():
        repositories.set_setting(key, value)
    return {"settings": repositories.get_all_settings()}
