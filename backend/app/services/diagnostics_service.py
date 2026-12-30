"""Diagnostics and onboarding service.

Real environment checks with honest errors / unavailable states. All probes
catch exceptions and report ``fail``/``unavailable`` rather than raising.
Probe functions are module-level so tests can monkeypatch them.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import platform
import shutil
import sqlite3
import sys
import tempfile
from datetime import datetime, timezone
from typing import Any

import httpx
import psutil

from app.core.config import settings
from app.db.migrations import get_current_version
from app.db.session import get_connection

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _status_ok() -> str:
    return "ok"


def _status_warn() -> str:
    return "warn"


def _status_fail() -> str:
    return "fail"


def _status_unavailable() -> str:
    return "unavailable"


def _check(
    check_id: str,
    label: str,
    status: str,
    detail: str,
    remediation: str | None = None,
    data: dict | None = None,
) -> dict:
    return {
        "id": check_id,
        "label": label,
        "status": status,
        "detail": detail,
        "remediation": remediation,
        "data": data or {},
    }


def _truncate_models(models: list[str], cap: int = 10) -> list[str]:
    return models[:cap]


# ---------------------------------------------------------------------------
# Probes (monkeypatchable by tests)
# ---------------------------------------------------------------------------


async def _probe_ollama() -> dict[str, Any]:
    """Probe Ollama /api/tags. Returns dict with connected, models, error."""
    url = f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/tags"
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            response = await client.get(url)
        if response.status_code != 200:
            return {
                "connected": False,
                "url": settings.OLLAMA_BASE_URL,
                "models": [],
                "error": f"HTTP {response.status_code}",
            }
        payload = response.json()
        models = [
            m.get("name") for m in (payload.get("models") or []) if m.get("name")
        ]
        return {
            "connected": True,
            "url": settings.OLLAMA_BASE_URL,
            "models": models,
            "error": None,
        }
    except Exception as exc:  # noqa: BLE001 - honest unavailable
        return {
            "connected": False,
            "url": settings.OLLAMA_BASE_URL,
            "models": [],
            "error": str(exc) or "Ollama is not reachable",
        }


async def _probe_docker_cli() -> dict[str, Any]:
    """Detect Docker CLI and (optionally) daemon version."""
    docker_path = shutil.which("docker")
    if not docker_path:
        return {"cli": False, "daemon": False, "version": None, "error": None}
    try:
        proc = await asyncio.create_subprocess_exec(
            "docker",
            "info",
            "--format",
            "{{.ServerVersion}}",
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            stdout, stderr = await asyncio.wait_for(
                proc.communicate(), timeout=3.0
            )
        except asyncio.TimeoutError:
            try:
                proc.kill()
            except Exception:  # noqa: BLE001
                pass
            return {
                "cli": True,
                "daemon": False,
                "version": None,
                "error": "docker info timed out",
            }
        version = stdout.decode("utf-8", errors="replace").strip() if stdout else None
        if proc.returncode == 0 and version:
            return {"cli": True, "daemon": True, "version": version, "error": None}
        return {
            "cli": True,
            "daemon": False,
            "version": version or None,
            "error": (stderr.decode("utf-8", errors="replace").strip() if stderr else "daemon unreachable"),
        }
    except Exception as exc:  # noqa: BLE001
        return {"cli": True, "daemon": False, "version": None, "error": str(exc)}


def _probe_local_tools() -> dict[str, Any]:
    """shutil.which probe for common security/dev tools."""
    candidates = [
        "semgrep", "bandit", "pip-audit", "gitleaks", "trivy", "nmap", "nuclei",
        "git", "docker", "ollama", "node", "npm",
    ]
    installed: list[str] = []
    missing: list[str] = []
    for name in candidates:
        path = shutil.which(name)
        if path:
            installed.append(name)
        else:
            missing.append(name)
    return {"installed": installed, "missing": missing}


def _probe_winpty() -> dict[str, Any]:
    """Check whether a Windows PTY module is importable."""
    if sys.platform != "win32":
        return {"available": True, "note": "PTY not required on this platform"}
    try:
        import pywinpty  # noqa: F401
        return {"available": True}
    except Exception:  # noqa: BLE001
        try:
            import winpty  # noqa: F401
            return {"available": True}
        except Exception:  # noqa: BLE001
            return {"available": False}


def _get_shell_specs() -> dict[str, Any]:
    from app.services.terminal_policy import get_shell_specs

    specs = get_shell_specs()
    out: dict[str, Any] = {}
    for key, spec in specs.items():
        out[key] = {
            "id": spec.id,
            "label": spec.label,
            "executable": spec.executable,
        }
    return out


def _workspace_roots() -> list[str]:
    from app.services.terminal_policy import get_workspace_roots, get_primary_root

    try:
        roots = get_workspace_roots()
        primary = get_primary_root()
        return [str(r) for r in roots] + ([str(primary)] if primary not in roots else [])
    except Exception:  # noqa: BLE001
        return []


def _path_writable(path: str) -> bool:
    try:
        return os.access(path, os.W_OK)
    except Exception:  # noqa: BLE001
        return False


# ---------------------------------------------------------------------------
# Individual checks
# ---------------------------------------------------------------------------


def _check_backend() -> dict:
    return _check(
        "backend",
        "Backend API",
        "ok",
        f"elevyn.log API running ({settings.APP_ENV}, v{settings.APP_VERSION})",
        data={
            "app_version": settings.APP_VERSION,
            "app_env": settings.APP_ENV,
            "host": settings.BACKEND_HOST,
            "port": settings.BACKEND_PORT,
        },
    )


def _check_database() -> dict:
    db_path = settings.DATABASE_PATH
    exists = os.path.exists(db_path)
    size = 0
    writable = False
    schema_version = 0
    detail_parts: list[str] = []
    if exists:
        try:
            size = os.path.getsize(db_path)
        except OSError:
            size = 0
        try:
            writable = os.access(db_path, os.W_OK)
        except OSError:
            writable = False
    try:
        schema_version = get_current_version()
    except Exception:  # noqa: BLE001
        schema_version = 0

    if not exists:
        status = "fail"
        detail = f"Database file not found at {db_path}"
        remediation = "Run the backend once to initialize the database (schema migrations run on startup)."
    elif schema_version < 19:
        status = "fail"
        detail = f"Database schema v{schema_version} is behind expected v19"
        remediation = "Restart the backend to apply pending migrations."
    elif not writable:
        status = "fail"
        detail = f"Database at {db_path} is not writable"
        remediation = "Check file permissions on the data directory."
    else:
        status = "ok"
        detail = f"Database at {db_path} ({size} bytes), schema v{schema_version}"
        remediation = None

    # Lightweight counts without mutating anything.
    counts: dict[str, int] = {}
    if exists and writable:
        try:
            conn = get_connection()
            for table in ("conversations", "messages", "local_projects"):
                try:
                    row = conn.execute(
                        f"SELECT COUNT(*) FROM {table}"
                    ).fetchone()
                    counts[table] = int(row[0]) if row else 0
                except sqlite3.OperationalError:
                    counts[table] = -1
        except Exception:  # noqa: BLE001
            counts = {}

    return _check(
        "database",
        "Database",
        status,
        detail,
        remediation=remediation,
        data={
            "path": db_path,
            "exists": exists,
            "size_bytes": size,
            "writable": writable,
            "schema_version": schema_version,
            "counts": counts,
        },
    )


def _check_ollama(result: dict) -> dict:
    models = result.get("models") or []
    connected = bool(result.get("connected"))
    error = result.get("error")
    if not connected:
        return _check(
            "ollama",
            "Ollama",
            "unavailable",
            f"Ollama is not running at {settings.OLLAMA_BASE_URL} ({error or 'connection refused'})",
            remediation="Start Ollama (e.g. ``ollama serve``), then pull a model: ``ollama pull qwen3.5:4b``.",
            data={
                "url": settings.OLLAMA_BASE_URL,
                "connected": False,
                "models": [],
                "default_model_installed": False,
            },
        )
    default_model = settings.DEFAULT_MODEL
    default_installed = default_model in models
    if not models:
        return _check(
            "ollama",
            "Ollama",
            "warn",
            "Ollama reachable but no models installed",
            remediation=f"Pull a model: ``ollama pull {default_model}``.",
            data={
                "url": settings.OLLAMA_BASE_URL,
                "connected": True,
                "models": _truncate_models(models),
                "default_model_installed": False,
            },
        )
    return _check(
        "ollama",
        "Ollama",
        "ok",
        f"Ollama reachable with {len(models)} model(s)",
        data={
            "url": settings.OLLAMA_BASE_URL,
            "connected": True,
            "models": _truncate_models(models),
            "default_model_installed": default_installed,
        },
    )


def _check_embeddings(result: dict) -> dict:
    embedding_model = getattr(settings, "EMBEDDING_MODEL", "nomic-embed-text")
    models = result.get("models") or []
    connected = bool(result.get("connected"))
    if not connected:
        return _check(
            "embeddings",
            "Embedding model",
            "unavailable",
            "Ollama is not reachable, so embedding model status cannot be determined.",
            remediation="Start Ollama first, then pull the embedding model.",
            data={"model": embedding_model, "installed": False},
        )
    installed = embedding_model in models
    if installed:
        return _check(
            "embeddings",
            "Embedding model",
            "ok",
            f"Embedding model '{embedding_model}' installed.",
            data={"model": embedding_model, "installed": True},
        )
    return _check(
        "embeddings",
        "Embedding model",
        "warn",
        f"Embedding model '{embedding_model}' not installed.",
        remediation=f"Run: ``ollama pull {embedding_model}``.",
        data={"model": embedding_model, "installed": False},
    )


def _check_terminal() -> dict:
    winpty = _probe_winpty()
    specs = _get_shell_specs()
    roots = _workspace_roots()
    primary_writable = _path_writable(roots[0]) if roots else False
    primary_exists = bool(roots)

    issues: list[str] = []
    if sys.platform == "win32" and not winpty.get("available"):
        issues.append("pywinpty/winpty is not importable; PTY sessions unavailable")
    if not primary_exists:
        issues.append("No terminal workspace root found")
    elif not primary_writable:
        issues.append("Primary workspace root is not writable")

    if issues:
        status = "fail" if not primary_writable else "warn"
        detail = "; ".join(issues)
        remediation = "Create a writable workspace directory and install pywinpty for PTY support."
    else:
        status = "ok"
        detail = f"Terminal ready ({len(specs)} shell spec(s), workspace root writable)"
        remediation = None

    return _check(
        "terminal",
        "Integrated Terminal",
        status,
        detail,
        remediation=remediation,
        data={
            "winpty": winpty,
            "shells": specs,
            "workspace_roots": roots,
            "primary_writable": primary_writable,
        },
    )


def _check_ai_providers() -> dict:
    providers: list[dict] = []
    try:
        conn = get_connection()
        rows = conn.execute(
            "SELECT name, kind, enabled, has_api_key FROM ai_providers ORDER BY name"
        ).fetchall()
        for row in rows:
            providers.append(
                {
                    "name": row["name"],
                    "kind": row["kind"],
                    "enabled": bool(row["enabled"]),
                    "has_key": bool(row["has_api_key"]),
                }
            )
    except sqlite3.OperationalError:
        providers = []
    except Exception:  # noqa: BLE001
        providers = []

    configured = any(p["enabled"] and p["has_key"] for p in providers)
    if configured:
        status = "ok"
        detail = f"{sum(1 for p in providers if p['enabled'])} enabled provider(s) with key(s) configured"
    else:
        status = "warn"
        detail = "No hosted AI provider configured with an API key"
        remediation = "Add an OpenAI/Anthropic/Google/... API key in AI Providers (Ollama remains fully local)."

    return _check(
        "ai_providers",
        "AI Providers",
        status,
        detail,
        remediation=remediation,
        data={"providers": providers},
    )


def _check_secrets_vault() -> dict:
    from app.services import secrets_vault

    try:
        available = bool(secrets_vault.is_os_encryption_available())
    except Exception:  # noqa: BLE001
        available = False
    if available:
        return _check(
            "secrets_vault",
            "Secrets Vault Encryption",
            "ok",
            "OS-level encryption (Windows DPAPI) is available.",
            data={"mode": "dpapi"},
        )
    return _check(
        "secrets_vault",
        "Secrets Vault Encryption",
        "warn",
        "OS encryption unavailable; secrets fall back to base64 (not secure encryption).",
        remediation="Use a host with Windows DPAPI for encrypted-at-rest secrets, or treat stored secrets as obfuscated only.",
        data={"mode": "insecure_base64"},
    )


def _check_local_tools() -> dict:
    result = _probe_local_tools()
    installed = result.get("installed", [])
    security_tools = {"semgrep", "bandit", "pip-audit", "gitleaks", "trivy", "nmap", "nuclei"}
    found_security = sorted(set(installed) & security_tools)
    hints = {
        "semgrep": "pip install semgrep",
        "bandit": "pip install bandit",
        "pip-audit": "pip install pip-audit",
        "gitleaks": "Install gitleaks (https://github.com/gitleaks/gitleaks)",
        "trivy": "Install trivy (https://trivy.dev)",
        "nmap": "Install nmap (https://nmap.org)",
        "nuclei": "Install nuclei (https://nuclei.projectdiscovery.io)",
    }
    missing_hints = [hints[t] for t in sorted(security_tools - set(installed))]
    if found_security:
        status = "ok"
        detail = f"Security tools installed: {', '.join(found_security)}"
        remediation = None
    else:
        status = "warn"
        detail = "No security scanning tools detected on PATH"
        remediation = (
            "Install code audit tools manually (never auto-installed): "
            + "; ".join(missing_hints[:5])
        )

    return _check(
        "local_tools",
        "Local Security Tools",
        status,
        detail,
        remediation=remediation,
        data={
            "installed": installed,
            "missing": result.get("missing", []),
            "security_tools_found": found_security,
            "install_hints": missing_hints,
        },
    )


def _check_mcp() -> dict:
    conn = get_connection()
    try:
        total = conn.execute("SELECT COUNT(*) FROM mcp_servers").fetchone()[0]
        connected = conn.execute(
            "SELECT COUNT(*) FROM mcp_servers WHERE status = 'connected'"
        ).fetchone()[0]
        error = conn.execute(
            "SELECT COUNT(*) FROM mcp_servers WHERE status = 'error'"
        ).fetchone()[0]
        pending = conn.execute(
            "SELECT COUNT(*) FROM mcp_tool_calls WHERE status = 'pending_approval'"
        ).fetchone()[0]
    except sqlite3.OperationalError:
        total = connected = error = pending = 0
    except Exception:  # noqa: BLE001
        total = connected = error = pending = 0

    if error > 0:
        status = "warn"
        detail = f"{total} MCP server(s): {connected} connected, {error} in error state, {pending} call(s) pending approval"
        remediation = "Reconnect errored servers in Integrations > MCP Servers; check server command and secrets."
    elif total == 0:
        status = "ok"
        detail = "No MCP servers configured"
        remediation = None
    elif pending > 0:
        status = "ok"
        detail = f"{total} MCP server(s): {connected} connected, {pending} call(s) pending approval"
        remediation = None
    else:
        status = "ok"
        detail = f"{total} MCP server(s): {connected} connected"
        remediation = None

    return _check(
        "mcp",
        "MCP Servers",
        status,
        detail,
        remediation=remediation,
        data={
            "servers": total,
            "connected": connected,
            "error": error,
            "calls_pending_approval": pending,
        },
    )


def _check_local_origin_guard() -> dict:
    enabled = bool(getattr(settings, "LOCAL_ORIGIN_GUARD", False))
    if enabled:
        return _check(
            "local_api_guard",
            "Local API Guard",
            "ok",
            "Local origin guard is active (loopback Host/Origin only).",
        )
    return _check(
        "local_api_guard",
        "Local API Guard",
        "warn",
        "Local origin guard is disabled.",
        remediation="Enable LOCAL_ORIGIN_GUARD to block DNS rebinding and cross-site browser requests.",
    )


def _check_workspace_paths() -> dict:
    from app.services.terminal_policy import get_workspace_roots

    paths_to_check: list[tuple[str, str]] = []
    try:
        roots = get_workspace_roots()
        if roots:
            paths_to_check.append(("terminal_workspace_root", str(roots[0])))
    except Exception:  # noqa: BLE001
        pass
    data_dir = os.path.dirname(settings.DATABASE_PATH) or "."
    paths_to_check.append(("backend_data_dir", data_dir))
    backups_dir = os.path.join(os.path.dirname(settings.DATABASE_PATH) or ".", "workspace", "backups")
    paths_to_check.append(("workspace_backups", backups_dir))

    results: list[dict] = []
    all_writable = True
    primary_writable = False
    for label, path in paths_to_check:
        exists = os.path.exists(path)
        writable = _path_writable(path) if exists else False
        if not writable:
            all_writable = False
        if label == "terminal_workspace_root":
            primary_writable = writable
        results.append({"label": label, "path": path, "exists": exists, "writable": writable})

    if not primary_writable and any(r["label"] == "terminal_workspace_root" for r in results):
        status = "fail"
        detail = "Primary workspace root is not writable"
        remediation = "Grant write permission to the terminal workspace root directory."
    elif not all_writable:
        status = "warn"
        detail = "One or more workspace paths are not writable"
        remediation = "Ensure the backend can write to its data, workspace and backup directories."
    else:
        status = "ok"
        detail = "Workspace paths writable"
        remediation = None

    return _check(
        "workspace_paths",
        "Workspace Paths",
        status,
        detail,
        remediation=remediation,
        data={"paths": results},
    )


def _check_system() -> dict:
    try:
        cpu = psutil.cpu_percent(interval=None)
        mem = psutil.virtual_memory()
        disk = psutil.disk_usage(os.path.dirname(settings.DATABASE_PATH) or ".")
        return _check(
            "system",
            "System Resources",
            "ok",
            f"CPU {cpu}%, memory {mem.percent}%, disk {disk.percent}%",
            data={
                "cpu_percent": cpu,
                "cpu_count": psutil.cpu_count(logical=True),
                "memory_total_bytes": mem.total,
                "memory_available_bytes": mem.available,
                "memory_percent": mem.percent,
                "disk_total_bytes": disk.total,
                "disk_free_bytes": disk.free,
                "disk_percent": disk.percent,
            },
        )
    except Exception as exc:  # noqa: BLE001
        return _check(
            "system",
            "System Resources",
            "fail",
            f"Unable to read system metrics: {exc}",
            remediation="Install psutil or check host permissions.",
        )


def _check_sandbox(docker_result: dict) -> dict:
    """Evaluate Docker sandbox availability from a pre-probed result."""
    cli = bool(docker_result.get("cli"))
    daemon = bool(docker_result.get("daemon"))
    version = docker_result.get("version")
    error = docker_result.get("error")
    if not cli:
        return _check(
            "sandbox",
            "Sandbox (Docker)",
            "unavailable",
            "Docker not detected — sandboxed execution unavailable; commands run through the approval gateway with user privileges.",
            remediation="Install Docker Desktop/Engine to enable container sandboxing.",
            data={"docker_cli": False, "daemon": False},
        )
    if not daemon:
        return _check(
            "sandbox",
            "Sandbox (Docker)",
            "warn",
            f"Docker CLI present but daemon unreachable ({error or 'no response'})",
            remediation="Start the Docker daemon, then sandboxed execution becomes available.",
            data={"docker_cli": True, "daemon": False, "version": version},
        )
    return _check(
        "sandbox",
        "Sandbox (Docker)",
        "ok",
        f"Docker daemon reachable (server {version})",
        data={"docker_cli": True, "daemon": True, "version": version},
    )


# ---------------------------------------------------------------------------
# collect_diagnostics
# ---------------------------------------------------------------------------


async def collect_diagnostics() -> dict:
    """Run all environment probes and return a structured diagnostics report.

    Never raises: probe failures surface as honest check statuses.
    """
    generated_at = _utc_now_iso()

    ollama = await _probe_ollama()
    docker = await _probe_docker_cli()

    checks: list[dict] = []
    checks.append(_check_backend())
    checks.append(_check_database())
    checks.append(_check_ollama(ollama))
    checks.append(_check_embeddings(ollama))
    checks.append(_check_terminal())
    checks.append(_check_ai_providers())
    checks.append(_check_secrets_vault())
    checks.append(_check_local_tools())
    checks.append(_check_mcp())
    checks.append(_check_local_origin_guard())
    checks.append(_check_workspace_paths())
    checks.append(_check_system())
    checks.append(_check_sandbox(docker))

    summary = {"ok": 0, "warn": 0, "fail": 0, "unavailable": 0, "total": len(checks)}
    for check in checks:
        status = check["status"]
        if status in summary:
            summary[status] += 1

    environment = {
        "app_version": settings.APP_VERSION,
        "app_env": settings.APP_ENV,
        "python": platform.python_version(),
        "platform": platform.platform(),
        "database_path": settings.DATABASE_PATH,
        "backend_host": settings.BACKEND_HOST,
        "backend_port": settings.BACKEND_PORT,
        "frontend_origin": settings.FRONTEND_ORIGIN,
    }

    return {
        "generated_at": generated_at,
        "environment": environment,
        "summary": summary,
        "checks": checks,
    }


# ---------------------------------------------------------------------------
# collect_onboarding
# ---------------------------------------------------------------------------


async def collect_onboarding() -> dict:
    """Derive onboarding steps from diagnostics + DB state.

    A step is "done" when its condition is satisfied. Required steps must all
    be done for ``ready`` to be true.
    """
    diag = await collect_diagnostics()
    check_by_id = {c["id"]: c for c in diag["checks"]}

    ollama_ok = check_by_id.get("ollama", {}).get("status") == "ok"
    ollama_data = check_by_id.get("ollama", {}).get("data", {})
    default_model_installed = bool(ollama_data.get("default_model_installed"))

    providers_ok = check_by_id.get("ai_providers", {}).get("status") == "ok"

    db_check = check_by_id.get("database", {})
    db_ok = db_check.get("status") == "ok"

    try:
        conn = get_connection()
        project_count = conn.execute(
            "SELECT COUNT(*) FROM local_projects"
        ).fetchone()[0]
    except Exception:  # noqa: BLE001
        project_count = 0

    local_tools = check_by_id.get("local_tools", {}).get("data", {})
    security_found = local_tools.get("security_tools_found", [])

    vault = check_by_id.get("secrets_vault", {}).get("data", {})
    vault_ok = bool(vault.get("mode") == "dpapi")

    terminal = check_by_id.get("terminal", {}).get("data", {})
    terminal_ok = bool(terminal.get("primary_writable"))

    steps: list[dict] = []

    steps.append({
        "id": "backend_running",
        "title": "Backend running",
        "description": "elevyn.log API is up and serving loopback requests.",
        "done": True,  # if we got here, the backend is running
        "optional": False,
        "action_href": "/diagnostics",
        "action_label": "View diagnostics",
    })

    steps.append({
        "id": "database_ready",
        "title": "Database ready",
        "description": "Local SQLite database initialized at schema v19.",
        "done": db_ok,
        "optional": False,
        "action_href": "/diagnostics",
        "action_label": "Re-run diagnostics",
    })

    steps.append({
        "id": "local_model",
        "title": "Local model available",
        "description": "Ollama reachable with a default model installed (or a hosted provider configured).",
        "done": default_model_installed or providers_ok,
        "optional": False,
        "action_href": "/providers",
        "action_label": "Configure AI providers",
    })

    steps.append({
        "id": "project_registered",
        "title": "Project registered",
        "description": "Register at least one local project in Projects.",
        "done": project_count > 0,
        "optional": False,
        "action_href": "/projects",
        "action_label": "Register project",
    })

    steps.append({
        "id": "security_tools",
        "title": "Security tools (optional)",
        "description": "Install code audit tools (semgrep, bandit, pip-audit, gitleaks, …) for local scanning.",
        "done": len(security_found) > 0,
        "optional": True,
        "action_href": "/diagnostics",
        "action_label": "View tool hints",
    })

    steps.append({
        "id": "vault_encryption",
        "title": "Vault encryption",
        "description": "OS-level encryption (Windows DPAPI) available for at-rest secrets.",
        "done": vault_ok,
        "optional": False,
        "action_href": "/providers",
        "action_label": "Manage secrets vault",
    })

    steps.append({
        "id": "terminal_winpty",
        "title": "Terminal PTY support",
        "description": "Integrated terminal workspace writable with PTY support.",
        "done": terminal_ok,
        "optional": False,
        "action_href": "/diagnostics",
        "action_label": "Fix workspace paths",
    })

    required_done = all(s["done"] for s in steps if not s["optional"])
    return {
        "steps": steps,
        "completed": sum(1 for s in steps if s["done"]),
        "total": len(steps),
        "ready": required_done,
    }
