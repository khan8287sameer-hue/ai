"""Plugins API: plugin registry and package management."""

from __future__ import annotations

import base64
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, File, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field

from app.services import plugin_service

router = APIRouter(prefix="/plugins", tags=["Plugins"])


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------

class PluginCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    version: str = Field(..., min_length=1, max_length=50)
    kind: str = Field(..., pattern="^(prompt_pack|playbook_pack|webhook_preset|mcp_preset)$")
    manifest: Dict[str, Any] = Field(default_factory=dict)
    description: str = Field("", max_length=2000)
    enabled: bool = True


class PluginUpdate(BaseModel):
    version: Optional[str] = Field(None, min_length=1, max_length=50)
    description: Optional[str] = Field(None, max_length=2000)
    manifest: Optional[Dict[str, Any]] = None
    enabled: Optional[bool] = None


# ---------------------------------------------------------------------------
# Plugin Registry CRUD
# ---------------------------------------------------------------------------

@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="Register a plugin",
)
def create_plugin(payload: PluginCreate) -> Dict[str, Any]:
    try:
        return plugin_service.install_plugin(
            name=payload.name,
            version=payload.version,
            kind=payload.kind,
            manifest=payload.manifest,
            description=payload.description,
            enabled=payload.enabled,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.get("", summary="List plugins")
def list_plugins(
    kind: Optional[str] = Query(None, pattern="^(prompt_pack|playbook_pack|webhook_preset|mcp_preset)$"),
    enabled: Optional[bool] = None,
) -> List[Dict[str, Any]]:
    return plugin_service.list_plugins(kind=kind, enabled=enabled)


@router.get("/{plugin_id}", summary="Get a plugin")
def get_plugin(plugin_id: int) -> Dict[str, Any]:
    plugin = plugin_service.get_plugin(plugin_id)
    if plugin is None:
        raise HTTPException(status_code=404, detail={"detail": "Plugin not found", "type": "not_found"})
    return plugin


@router.patch("/{plugin_id}", summary="Update a plugin")
def update_plugin(plugin_id: int, payload: PluginUpdate) -> Dict[str, Any]:
    try:
        data = {k: v for k, v in payload.model_dump().items() if v is not None}
        updated = plugin_service.update_plugin(plugin_id, data)
        if updated is None:
            raise HTTPException(status_code=404, detail={"detail": "Plugin not found", "type": "not_found"})
        return updated
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.delete("/{plugin_id}", summary="Uninstall a plugin")
def uninstall_plugin(plugin_id: int) -> Dict[str, Any]:
    if not plugin_service.uninstall_plugin(plugin_id):
        raise HTTPException(status_code=404, detail={"detail": "Plugin not found", "type": "not_found"})
    return {"uninstalled": True}


# ---------------------------------------------------------------------------
# Plugin Application
# ---------------------------------------------------------------------------

@router.post("/{plugin_id}/apply", summary="Apply a plugin's manifest")
def apply_plugin(plugin_id: int) -> Dict[str, Any]:
    try:
        return plugin_service.apply_plugin(plugin_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


# ---------------------------------------------------------------------------
# Import/Export
# ---------------------------------------------------------------------------

@router.get("/{plugin_id}/export", summary="Export a plugin as ZIP")
def export_plugin(plugin_id: int) -> Dict[str, Any]:
    try:
        zip_data = plugin_service.export_plugin(plugin_id)
        b64 = base64.b64encode(zip_data).decode()
        return {"plugin_id": plugin_id, "zip_base64": b64, "size_bytes": len(zip_data)}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc


@router.post("/import", summary="Import a plugin from ZIP")
async def import_plugin(file: UploadFile = File(...)) -> Dict[str, Any]:
    if not file.filename or not file.filename.endswith(".zip"):
        raise HTTPException(status_code=400, detail={"detail": "File must be a ZIP archive", "type": "invalid_input"})

    zip_data = await file.read()
    try:
        plugin = plugin_service.import_plugin(zip_data)
        return plugin
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"detail": str(exc), "type": "invalid_input"}) from exc