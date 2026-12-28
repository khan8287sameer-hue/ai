"""Application settings API routes."""

from fastapi import APIRouter, HTTPException

from app.db import repositories
from app.models.database import SettingsResponse, SettingsUpdate

router = APIRouter()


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
    description="Update one or more application settings.",
)
async def update_settings(update: SettingsUpdate):
    """Update application settings."""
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
    }
    for key, value in defaults.items():
        repositories.set_setting(key, value)
    return {"settings": repositories.get_all_settings()}
