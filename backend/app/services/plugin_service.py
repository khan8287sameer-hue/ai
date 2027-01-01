"""Plugin registry service for elevyn.log.

Manages plugin packs: prompt packs, playbook packs, webhook presets, MCP presets.
"""

from __future__ import annotations

import json
import zipfile
import tempfile
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.db.session import get_connection, transaction
from app.services import prompt_service, playbook_service, webhook_service


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


VALID_KINDS = ("prompt_pack", "playbook_pack", "webhook_preset", "mcp_preset")


# ---------------------------------------------------------------------------
# Plugin Registry CRUD
# ---------------------------------------------------------------------------

def install_plugin(
    name: str,
    version: str,
    kind: str,
    manifest: Dict[str, Any],
    description: str = "",
    enabled: bool = True,
) -> Dict[str, Any]:
    """Register a new plugin."""
    if kind not in VALID_KINDS:
        raise ValueError(f"Invalid plugin kind: {kind}")

    # Check for duplicate name
    existing = get_plugin_by_name(name)
    if existing:
        raise ValueError(f"Plugin already exists: {name}")

    now = _utc_now()
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO plugin_registry (name, version, description, kind, manifest, enabled, installed_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (name, version, description, kind, json.dumps(manifest), 1 if enabled else 0, now, now),
        )
        plugin_id = cur.lastrowid

    return get_plugin(plugin_id)  # type: ignore[return-value]


def get_plugin(plugin_id: int) -> Optional[Dict[str, Any]]:
    """Get a plugin by ID."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM plugin_registry WHERE id = ?", (plugin_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["manifest"] = json.loads(result["manifest"] or "{}")
    result["enabled"] = bool(result["enabled"])
    return result


def get_plugin_by_name(name: str) -> Optional[Dict[str, Any]]:
    """Get a plugin by name."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM plugin_registry WHERE name = ?", (name,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["manifest"] = json.loads(result["manifest"] or "{}")
    result["enabled"] = bool(result["enabled"])
    return result


def list_plugins(
    kind: Optional[str] = None,
    enabled: Optional[bool] = None,
) -> List[Dict[str, Any]]:
    """List plugins with filters."""
    conn = get_connection()
    where = []
    params: List[Any] = []
    if kind:
        where.append("kind = ?")
        params.append(kind)
    if enabled is not None:
        where.append("enabled = ?")
        params.append(1 if enabled else 0)
    where_sql = f"WHERE {' AND '.join(where)}" if where else ""
    rows = conn.execute(
        f"SELECT * FROM plugin_registry {where_sql} ORDER BY installed_at DESC", params
    ).fetchall()
    result = [dict(r) for r in rows]
    for r in result:
        r["manifest"] = json.loads(r["manifest"] or "{}")
        r["enabled"] = bool(r["enabled"])
    return result


def update_plugin(plugin_id: int, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Update a plugin."""
    existing = get_plugin(plugin_id)
    if existing is None:
        return None

    fields = []
    params: List[Any] = []
    for key in ("version", "description", "manifest", "enabled"):
        if key in payload:
            if key == "manifest":
                fields.append("manifest = ?")
                params.append(json.dumps(payload[key]))
            elif key == "enabled":
                fields.append("enabled = ?")
                params.append(1 if payload[key] else 0)
            else:
                fields.append(f"{key} = ?")
                params.append(payload[key])

    if not fields:
        return existing

    fields.append("updated_at = ?")
    params.append(_utc_now())
    params.append(plugin_id)

    with transaction() as conn:
        conn.execute(f"UPDATE plugin_registry SET {', '.join(fields)} WHERE id = ?", params)

    return get_plugin(plugin_id)


def uninstall_plugin(plugin_id: int) -> bool:
    """Uninstall a plugin."""
    with transaction() as conn:
        cur = conn.execute("DELETE FROM plugin_registry WHERE id = ?", (plugin_id,))
    return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Plugin Application (apply manifest contents)
# ---------------------------------------------------------------------------

def apply_plugin(plugin_id: int) -> Dict[str, Any]:
    """Apply a plugin's manifest to create its resources."""
    plugin = get_plugin(plugin_id)
    if plugin is None:
        raise ValueError("Plugin not found")

    manifest = plugin["manifest"]
    kind = plugin["kind"]
    results = {"created": [], "errors": []}

    if kind == "prompt_pack":
        for tmpl in manifest.get("templates", []):
            try:
                created = prompt_service.create_prompt_template(
                    name=tmpl["name"],
                    content=tmpl["content"],
                    category=tmpl.get("category", "general"),
                    description=tmpl.get("description", ""),
                    variables=tmpl.get("variables", []),
                    tags=tmpl.get("tags", []),
                    is_builtin=False,
                )
                results["created"].append({"type": "prompt_template", "id": created["id"], "name": created["name"]})
            except Exception as e:
                results["errors"].append({"type": "prompt_template", "name": tmpl.get("name"), "error": str(e)})

    elif kind == "playbook_pack":
        for pb in manifest.get("playbooks", []):
            try:
                created = playbook_service.create_playbook({
                    "name": pb["name"],
                    "description": pb.get("description", ""),
                    "category": pb.get("category", "general"),
                    "inputs": pb.get("inputs", []),
                    "steps": pb.get("steps", []),
                })
                results["created"].append({"type": "playbook", "id": created["id"], "name": created["name"]})
            except Exception as e:
                results["errors"].append({"type": "playbook", "name": pb.get("name"), "error": str(e)})

    elif kind == "webhook_preset":
        for wh in manifest.get("webhooks", []):
            try:
                created = webhook_service.create_webhook_endpoint(
                    name=wh["name"],
                    url=wh["url"],
                    event_types=wh.get("event_types", ["*"]),
                    secret=wh.get("secret", ""),
                    enabled=wh.get("enabled", True),
                )
                results["created"].append({"type": "webhook", "id": created["id"], "name": created["name"]})
            except Exception as e:
                results["errors"].append({"type": "webhook", "name": wh.get("name"), "error": str(e)})

    elif kind == "mcp_preset":
        # MCP servers are managed separately via mcp_service
        results["errors"].append({"type": "mcp_preset", "error": "MCP presets not yet implemented"})

    return results


# ---------------------------------------------------------------------------
# Plugin Package Import/Export
# ---------------------------------------------------------------------------

def export_plugin(plugin_id: int) -> bytes:
    """Export a plugin as a ZIP package."""
    plugin = get_plugin(plugin_id)
    if plugin is None:
        raise ValueError("Plugin not found")

    with tempfile.TemporaryDirectory() as tmpdir:
        pkg_dir = Path(tmpdir) / plugin["name"]
        pkg_dir.mkdir()

        # Write manifest.json
        manifest = {
            "name": plugin["name"],
            "version": plugin["version"],
            "kind": plugin["kind"],
            "description": plugin["description"],
            "manifest": plugin["manifest"],
        }
        (pkg_dir / "manifest.json").write_text(json.dumps(manifest, indent=2))

        # Create ZIP
        zip_path = Path(tmpdir) / f"{plugin['name']}-{plugin['version']}.zip"
        with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
            for file in pkg_dir.rglob("*"):
                if file.is_file():
                    zf.write(file, file.relative_to(pkg_dir.parent))

        return zip_path.read_bytes()


def import_plugin(zip_data: bytes) -> Dict[str, Any]:
    """Import a plugin from a ZIP package."""
    with tempfile.TemporaryDirectory() as tmpdir:
        zip_path = Path(tmpdir) / "plugin.zip"
        zip_path.write_bytes(zip_data)

        with zipfile.ZipFile(zip_path, "r") as zf:
            zf.extractall(tmpdir)

        # Find manifest.json
        manifest_files = list(Path(tmpdir).rglob("manifest.json"))
        if not manifest_files:
            raise ValueError("No manifest.json found in package")

        manifest_data = json.loads(manifest_files[0].read_text())

        # Check if already installed
        existing = get_plugin_by_name(manifest_data["name"])
        if existing:
            raise ValueError(f"Plugin already installed: {manifest_data['name']}")

        # Install
        plugin = install_plugin(
            name=manifest_data["name"],
            version=manifest_data["version"],
            kind=manifest_data["kind"],
            manifest=manifest_data["manifest"],
            description=manifest_data.get("description", ""),
        )

        return plugin