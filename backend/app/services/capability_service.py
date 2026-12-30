"""Universal capability registry service.

Seeds the static catalogue (``capability_catalog``) into SQLite, detects which
tools actually work on this machine, executes tools (in-process api/internal
adapters, approval-gated host binaries, and binaries inside the ``artex:local``
Docker image) and runs the wired skill workflows. Every attempt -- success,
failure or approval wait -- is audited in ``capability_executions``.

Honesty rules enforced here:
- a tool is only ``operational`` when its adapter can really run;
- missing binaries/images produce ``missing_dependency`` / ``not_installed``
  instead of simulated success;
- binary/docker execution without prior approval only *queues* an approval;
- SSRF-ish targets (private/loopback/link-local/reserved IPs) are refused by
  the http-headers adapter, and file access is confined to configured
  workspace roots.
"""

from __future__ import annotations

import hashlib
import ipaddress
import json
import mimetypes
import re
import shlex
import shutil
import socket
import subprocess
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote, urljoin, urlparse

import httpx

from app.core.config import settings
from app.db import repositories
from app.services import terminal_approvals, vpn_service
from app.services.capability_catalog import SKILLS, TOOLS
from app.services.terminal_policy import TerminalError

ARTEX_IMAGE = "artex:local"
_OUTPUT_LIMIT = 200_000
_HOST_RE = re.compile(r"^[A-Za-z0-9._-]{1,253}$")
_FORBIDDEN_ARG_CHARS = set(";&|<>`$")


class CapabilityError(Exception):
    """Structured capability-registry error mapped to HTTP by the API layer."""

    def __init__(
        self,
        message: str,
        status: int = 400,
        code: str = "capability_error",
        details: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status = status
        self.status_code = status
        self.code = code
        self.type = code
        self.details = details or {}


# ---------------------------------------------------------------------------
# Row parsing helpers
# ---------------------------------------------------------------------------


def _conn():
    return repositories.get_connection()


def _parse_json_value(raw: Any, default: Any) -> Any:
    if isinstance(raw, (dict, list)):
        return raw
    if isinstance(raw, str) and raw:
        try:
            return json.loads(raw)
        except (TypeError, ValueError):
            return default
    return default


def _parse_tool_row(row: Any) -> Optional[Dict[str, Any]]:
    if row is None:
        return None
    data = {k: row[k] for k in row.keys()} if not isinstance(row, dict) else dict(row)
    for field in ("version_args", "permissions"):
        value = _parse_json_value(data.get(field), [])
        data[field] = value if isinstance(value, list) else []
    for field in ("input_schema", "output_schema"):
        value = _parse_json_value(data.get(field), {})
        data[field] = value if isinstance(value, dict) else {}
    for field in ("requires_network", "requires_approval", "enabled"):
        data[field] = bool(data.get(field))
    return data


def _parse_skill_row(row: Any) -> Optional[Dict[str, Any]]:
    if row is None:
        return None
    data = {k: row[k] for k in row.keys()} if not isinstance(row, dict) else dict(row)
    for field in ("required_tools", "permissions", "workflow"):
        value = _parse_json_value(data.get(field), [])
        data[field] = value if isinstance(value, list) else []
    for field in ("input_schema", "output_schema"):
        value = _parse_json_value(data.get(field), {})
        data[field] = value if isinstance(value, dict) else {}
    return data


def _parse_execution_row(row: Any) -> Optional[Dict[str, Any]]:
    if row is None:
        return None
    data = {k: row[k] for k in row.keys()} if not isinstance(row, dict) else dict(row)
    data["inputs"] = _parse_json_value(data.get("inputs"), {})
    output = data.get("output") or ""
    if isinstance(output, str) and output.strip()[:1] in ("{", "["):
        parsed = _parse_json_value(output, output)
        data["output"] = parsed
    return data


def _fetch_tool(tool_id: str) -> Optional[Dict[str, Any]]:
    row = _conn().execute(
        "SELECT * FROM capability_tools WHERE id = ?", (tool_id,)
    ).fetchone()
    return _parse_tool_row(row)


def _fetch_skill(skill_id: str) -> Optional[Dict[str, Any]]:
    row = _conn().execute(
        "SELECT * FROM capability_skills WHERE id = ?", (skill_id,)
    ).fetchone()
    return _parse_skill_row(row)


def _fetch_execution(exec_id: int) -> Optional[Dict[str, Any]]:
    row = _conn().execute(
        "SELECT * FROM capability_executions WHERE id = ?", (exec_id,)
    ).fetchone()
    return _parse_execution_row(row)


# ---------------------------------------------------------------------------
# Seeding
# ---------------------------------------------------------------------------


def ensure_seeded() -> None:
    """Upsert catalogue metadata while preserving runtime/user state.

    Catalogue metadata (including schema/docs/test_status) is refreshed on
    every call, while runtime detection fields (binary_path, detected_version,
    health_status, last_checked_at) and user controls (enabled,
    requires_approval) are never overwritten.
    """
    conn = _conn()
    for t in TOOLS:
        conn.execute(
            """
            INSERT INTO capability_tools
            (id, name, category, vendor, license, description, adapter_kind,
             binary_name, version_args, install_hint, requires_network,
             requires_approval, risk, timeout_seconds, permissions,
             input_schema, output_schema, docs, test_status, enabled)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                category = excluded.category,
                vendor = excluded.vendor,
                license = excluded.license,
                description = excluded.description,
                adapter_kind = excluded.adapter_kind,
                binary_name = excluded.binary_name,
                version_args = excluded.version_args,
                install_hint = excluded.install_hint,
                requires_network = excluded.requires_network,
                risk = excluded.risk,
                timeout_seconds = excluded.timeout_seconds,
                permissions = excluded.permissions,
                input_schema = excluded.input_schema,
                output_schema = excluded.output_schema,
                docs = excluded.docs,
                test_status = excluded.test_status,
                updated_at = datetime('now')
            """,
            (
                t["id"], t["name"], t["category"], t["vendor"], t["license"],
                t["description"], t["adapter_kind"], t["binary_name"],
                json.dumps(t["version_args"]), t["install_hint"],
                1 if t["requires_network"] else 0,
                1 if t["requires_approval"] else 0,
                t["risk"], int(t["timeout_seconds"]),
                json.dumps(t.get("permissions", [])),
                json.dumps(t.get("input_schema", {})),
                json.dumps(t.get("output_schema", {})),
                t.get("docs", ""),
                t.get("test_status", "not_tested"),
            ),
        )
    for s in SKILLS:
        conn.execute(
            """
            INSERT INTO capability_skills
            (id, name, category, difficulty, version, description, instructions,
             required_tools, permissions, risk, workflow, input_schema,
             output_schema, timeout_seconds, docs, test_status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                category = excluded.category,
                difficulty = excluded.difficulty,
                version = excluded.version,
                description = excluded.description,
                instructions = excluded.instructions,
                required_tools = excluded.required_tools,
                permissions = excluded.permissions,
                risk = excluded.risk,
                workflow = excluded.workflow,
                input_schema = excluded.input_schema,
                output_schema = excluded.output_schema,
                timeout_seconds = excluded.timeout_seconds,
                docs = excluded.docs,
                test_status = excluded.test_status,
                updated_at = datetime('now')
            """,
            (
                s["id"], s["name"], s["category"], s["difficulty"], s["version"],
                s["description"], s["instructions"],
                json.dumps(s["required_tools"]), json.dumps(s["permissions"]),
                s["risk"], json.dumps(s["workflow"]),
                json.dumps(s.get("input_schema", {})),
                json.dumps(s.get("output_schema", {})),
                int(s.get("timeout_seconds", 60)),
                s.get("docs", ""),
                s.get("test_status", "not_tested"),
            ),
        )
    conn.commit()


# ---------------------------------------------------------------------------
# Detection
# ---------------------------------------------------------------------------


_ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")


def _first_line(text: str, limit: int = 120) -> str:
    for line in (text or "").splitlines():
        stripped = _ANSI_RE.sub("", line).strip()
        if stripped:
            return stripped[:limit]
    return ""


_VERSION_LINE_RE = re.compile(r"(?i)(version|v?\d+\.\d+)")


def _extract_version(*texts: str) -> str:
    combined = "\n".join(text for text in texts if text)
    for line in combined.splitlines():
        stripped = _ANSI_RE.sub("", line).strip()
        # Skip ASCII-art banners from tools like ProjectDiscovery httpx/nuclei.
        if stripped and _VERSION_LINE_RE.search(stripped):
            return stripped[:120]
    return _first_line(combined)


def _probe_version(binary_path: str, args: List[str], timeout: float = 5) -> str:
    if not args:
        return ""
    try:
        result = subprocess.run(
            [binary_path, *args],
            capture_output=True, text=True, timeout=timeout, shell=False,
        )
    except Exception:
        return ""
    return _extract_version(result.stdout or "", result.stderr or "")


def _docker_image_exists(docker_path: str) -> bool:
    try:
        result = subprocess.run(
            [docker_path, "images", "-q", ARTEX_IMAGE],
            capture_output=True, text=True, timeout=10, shell=False,
        )
    except Exception:
        return False
    return bool((result.stdout or "").strip()) and result.returncode == 0


def _detect_docker(tool: Dict[str, Any]) -> Tuple[str, str, str]:
    docker_path = shutil.which("docker") or ""
    if not docker_path:
        return "", "", "missing_dependency"
    if not _docker_image_exists(docker_path):
        return docker_path, "", "missing_dependency"
    binary_name = tool.get("binary_name") or tool["id"]
    try:
        result = subprocess.run(
            [docker_path, "run", "--rm", "--entrypoint", binary_name, ARTEX_IMAGE,
             *(tool.get("version_args") or [])],
            capture_output=True, text=True, timeout=30, shell=False,
        )
    except Exception:
        return docker_path, "", "failed_health_check"
    if result.returncode != 0:
        # e.g. the image does not actually contain this entrypoint (dnsx).
        return docker_path, "", "missing_dependency"
    version = _extract_version(result.stdout or "", result.stderr or "")
    return docker_path, version, "operational"


def _persist_detection(tool_id: str, binary_path: str, version: str, health: str) -> None:
    conn = _conn()
    conn.execute(
        """
        UPDATE capability_tools
        SET binary_path = ?, detected_version = ?, health_status = ?,
            last_checked_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?
        """,
        (binary_path, version, health, tool_id),
    )
    conn.commit()


def _detect_tool_row(tool: Dict[str, Any]) -> Dict[str, Any]:
    tool_id = tool["id"]
    if not tool.get("enabled"):
        _persist_detection(tool_id, tool.get("binary_path") or "", tool.get("detected_version") or "", "disabled")
        return _fetch_tool(tool_id)  # type: ignore[return-value]

    adapter = tool.get("adapter_kind") or "none"
    binary_name = tool.get("binary_name") or ""
    version_args = tool.get("version_args") or []

    if adapter == "binary":
        path = shutil.which(binary_name) if binary_name else None
        if not path:
            _persist_detection(tool_id, "", "", "not_installed")
        else:
            version = _probe_version(path, list(version_args))
            _persist_detection(tool_id, path, version, "operational")
    elif adapter in ("api", "internal"):
        _persist_detection(tool_id, "", "", "operational")
    elif adapter == "docker_artex":
        binary_path, version, health = _detect_docker(tool)
        _persist_detection(tool_id, binary_path, version, health)
    else:  # none
        if binary_name:
            path = shutil.which(binary_name) or ""
            health = "installed_misconfigured" if path else "not_installed"
            _persist_detection(tool_id, path, "", health)
        else:
            _persist_detection(tool_id, "", "", "unsupported")
    return _fetch_tool(tool_id)  # type: ignore[return-value]


def detect_tool(tool_or_id: Any) -> Dict[str, Any]:
    """Refresh detection for one tool (accepts a row dict or a tool id)."""
    if isinstance(tool_or_id, str):
        ensure_seeded()
        tool = _fetch_tool(tool_or_id)
        if tool is None:
            raise CapabilityError(
                f"Capability tool '{tool_or_id}' not found.", 404, "tool_not_found",
                {"tool_id": tool_or_id},
            )
    else:
        tool = _parse_tool_row(tool_or_id)
        if tool is None:
            raise CapabilityError("Invalid tool row.", 400, "invalid_tool")
    return _detect_tool_row(tool)


def refresh_all() -> Dict[str, Any]:
    """Detect every enabled tool; return health counts."""
    ensure_seeded()
    conn = _conn()
    rows = conn.execute(
        "SELECT * FROM capability_tools WHERE enabled = 1 ORDER BY category, name"
    ).fetchall()
    tools = [_parse_tool_row(r) for r in rows]
    for tool in tools:
        _detect_tool_row(tool)  # type: ignore[arg-type]
    counts = Counter()
    total = 0
    for tool in tools:
        fresh = _fetch_tool(tool["id"])  # type: ignore[index]
        counts[fresh["health_status"] if fresh else "unknown"] += 1
        total += 1
    return {
        "total": total,
        "by_health": dict(counts),
        "operational": counts.get("operational", 0),
    }


# ---------------------------------------------------------------------------
# Listing / fetching
# ---------------------------------------------------------------------------


def list_tools(
    category: Optional[str] = None,
    health: Optional[str] = None,
    query: Optional[str] = None,
) -> List[Dict[str, Any]]:
    ensure_seeded()
    clauses: List[str] = []
    params: List[Any] = []
    if category:
        clauses.append("category = ?")
        params.append(category)
    if health:
        clauses.append("health_status = ?")
        params.append(health)
    if query:
        clauses.append("(id LIKE ? OR name LIKE ? OR description LIKE ? OR vendor LIKE ?)")
        like = f"%{query}%"
        params.extend([like, like, like, like])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = _conn().execute(
        f"SELECT * FROM capability_tools {where} ORDER BY category, name", params
    ).fetchall()
    return [_parse_tool_row(r) for r in rows]  # type: ignore[misc]


def get_tool(tool_id: str) -> Dict[str, Any]:
    ensure_seeded()
    tool = _fetch_tool(tool_id)
    if tool is None:
        raise CapabilityError(
            f"Capability tool '{tool_id}' not found.", 404, "tool_not_found",
            {"tool_id": tool_id},
        )
    return tool


def _health_map() -> Dict[str, str]:
    rows = _conn().execute("SELECT id, health_status FROM capability_tools").fetchall()
    return {r["id"]: r["health_status"] for r in rows}


def _skill_missing_and_operational(
    skill: Dict[str, Any], health_map: Dict[str, str]
) -> Tuple[List[str], bool]:
    required = skill.get("required_tools") or []
    workflow_tools = [step.get("tool") for step in (skill.get("workflow") or []) if step.get("tool")]
    check_ids = list(dict.fromkeys([*required, *workflow_tools]))
    missing = [tid for tid in check_ids if health_map.get(tid) != "operational"]
    operational = bool(skill.get("workflow")) and not missing
    return missing, operational


def list_skills(
    category: Optional[str] = None, query: Optional[str] = None
) -> List[Dict[str, Any]]:
    ensure_seeded()
    clauses: List[str] = []
    params: List[Any] = []
    if category:
        clauses.append("category = ?")
        params.append(category)
    if query:
        clauses.append("(id LIKE ? OR name LIKE ? OR description LIKE ? OR instructions LIKE ?)")
        like = f"%{query}%"
        params.extend([like, like, like, like])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = _conn().execute(
        f"SELECT * FROM capability_skills {where} ORDER BY category, name", params
    ).fetchall()
    health_map = _health_map()
    result: List[Dict[str, Any]] = []
    for row in rows:
        skill = _parse_skill_row(row)
        assert skill is not None
        missing, operational = _skill_missing_and_operational(skill, health_map)
        skill["missing_tools"] = missing
        skill["operational"] = operational
        result.append(skill)
    return result


def get_skill(skill_id: str) -> Dict[str, Any]:
    ensure_seeded()
    skill = _fetch_skill(skill_id)
    if skill is None:
        raise CapabilityError(
            f"Capability skill '{skill_id}' not found.", 404, "skill_not_found",
            {"skill_id": skill_id},
        )
    missing, operational = _skill_missing_and_operational(skill, _health_map())
    skill["missing_tools"] = missing
    skill["operational"] = operational
    return skill


def skill_operational(skill: Any) -> bool:
    """True when the skill workflow is wired and all required tools are up.

    Unknown-health tools are detection-refreshed first (api/internal tools
    become operational without any subprocess work).
    """
    ensure_seeded()
    if isinstance(skill, str):
        parsed = get_skill(skill)
    else:
        parsed = _parse_skill_row(skill)
        if parsed is None:
            return False
    if not parsed.get("workflow"):
        return False
    check_ids = list(
        dict.fromkeys(
            [*(parsed.get("required_tools") or []),
             *[s.get("tool") for s in parsed["workflow"] if s.get("tool")]]
        )
    )
    for tool_id in check_ids:
        tool = _fetch_tool(tool_id)
        if tool is None:
            return False
        if tool.get("health_status") == "unknown":
            tool = _detect_tool_row(tool)
        if tool.get("health_status") != "operational":
            return False
    return True


# ---------------------------------------------------------------------------
# Execution audit records
# ---------------------------------------------------------------------------


def _output_text(output: Any) -> str:
    if output is None:
        return ""
    if isinstance(output, (dict, list)):
        return json.dumps(output)
    return str(output)


def _create_execution(
    kind: str,
    tool_id: str = "",
    skill_id: str = "",
    inputs: Optional[Dict[str, Any]] = None,
    status: str = "pending",
    error: str = "",
    output: Any = "",
    approval_id: Optional[int] = None,
) -> int:
    conn = _conn()
    cur = conn.execute(
        """
        INSERT INTO capability_executions
        (kind, tool_id, skill_id, inputs, status, output, error, approval_id,
         created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
        """,
        (
            kind, tool_id or "", skill_id or "", json.dumps(inputs or {}),
            status, _output_text(output), error or "", approval_id,
        ),
    )
    conn.commit()
    return int(cur.lastrowid)


def _update_execution(
    exec_id: int,
    status: Optional[str] = None,
    output: Any = None,
    error: Optional[str] = None,
    approval_id: Optional[int] = None,
    duration_ms: Optional[int] = None,
) -> None:
    sets: List[str] = ["updated_at = datetime('now')"]
    params: List[Any] = []
    if status is not None:
        sets.append("status = ?")
        params.append(status)
        if status in ("completed", "failed", "cancelled"):
            sets.append("completed_at = datetime('now')")
    if output is not None:
        sets.append("output = ?")
        params.append(_output_text(output)[:_OUTPUT_LIMIT] if isinstance(output, str) else _output_text(output))
    if error is not None:
        sets.append("error = ?")
        params.append(str(error)[:4000])
    if approval_id is not None:
        sets.append("approval_id = ?")
        params.append(approval_id)
    if duration_ms is not None:
        sets.append("duration_ms = ?")
        params.append(int(duration_ms))
    params.append(exec_id)
    conn = _conn()
    conn.execute(f"UPDATE capability_executions SET {', '.join(sets)} WHERE id = ?", params)
    conn.commit()


def list_executions(
    kind: Optional[str] = None,
    tool_id: Optional[str] = None,
    skill_id: Optional[str] = None,
    limit: int = 50,
) -> List[Dict[str, Any]]:
    ensure_seeded()
    clauses: List[str] = []
    params: List[Any] = []
    if kind:
        clauses.append("kind = ?")
        params.append(kind)
    if tool_id:
        clauses.append("tool_id = ?")
        params.append(tool_id)
    if skill_id:
        clauses.append("skill_id = ?")
        params.append(skill_id)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    safe_limit = max(1, min(int(limit or 50), 200))
    rows = _conn().execute(
        f"SELECT * FROM capability_executions {where} ORDER BY id DESC LIMIT ?",
        [*params, safe_limit],
    ).fetchall()
    return [_parse_execution_row(r) for r in rows]  # type: ignore[misc]


# ---------------------------------------------------------------------------
# In-process adapters (api / internal)
# ---------------------------------------------------------------------------


def _make_http_client() -> httpx.Client:
    """Module-level HTTP client factory (monkeypatchable in tests)."""
    return httpx.Client(timeout=15.0, follow_redirects=True)


def _http_get(url: str, timeout: float = 15.0, follow_redirects: bool = True):
    client = _make_http_client()
    try:
        return client.get(
            url, timeout=timeout, follow_redirects=follow_redirects,
            headers={"User-Agent": "elevyn.log capability registry"},
        )
    except CapabilityError:
        raise
    except Exception as exc:
        raise CapabilityError(
            f"Upstream request failed for {url}: {exc}", 502, "upstream_failed"
        ) from exc
    finally:
        try:
            client.close()
        except Exception:
            pass


def _validate_host(value: Any, field: str = "host") -> str:
    if not isinstance(value, str) or not value.strip():
        raise CapabilityError(f"Input '{field}' is required.", 400, "invalid_host")
    host = value.strip().strip(".")
    if not _HOST_RE.match(host):
        raise CapabilityError(f"Invalid {field} value: {value!r}.", 400, "invalid_host")
    return host


def _is_blocked_ip(value: str) -> bool:
    try:
        ip = ipaddress.ip_address(value)
    except ValueError:
        return True
    return bool(
        ip.is_private or ip.is_loopback or ip.is_link_local
        or ip.is_reserved or ip.is_multicast or ip.is_unspecified
    )


def _exec_dns_lookup(inputs: Dict[str, Any]) -> Dict[str, Any]:
    host = _validate_host(
        inputs.get("host") or inputs.get("target") or inputs.get("domain"), "host"
    )
    try:
        infos = socket.getaddrinfo(host, None)
    except Exception as exc:
        raise CapabilityError(
            f"DNS resolution failed for '{host}': {exc}", 502, "dns_resolution_failed"
        ) from exc
    addresses: List[Dict[str, Any]] = []
    seen = set()
    for family, socktype, _proto, _canon, sockaddr in infos:
        addr = str(sockaddr[0]) if sockaddr else ""
        if not addr or (addr, int(socktype)) in seen:
            continue
        seen.add((addr, int(socktype)))
        try:
            family_name = socket.AddressFamily(family).name
        except Exception:
            family_name = str(family)
        type_name = {socket.SOCK_STREAM: "tcp", socket.SOCK_DGRAM: "udp"}.get(socktype, str(socktype))
        addresses.append({"family": family_name, "type": type_name, "addr": addr})
    if not addresses:
        raise CapabilityError(
            f"DNS resolution for '{host}' returned no addresses.", 502, "dns_resolution_failed"
        )
    return {"host": host, "addresses": addresses}


def _assert_public_http_url(raw_url: Any) -> Tuple[str, str]:
    """Validate an http(s) URL and refuse any non-public resolved address.

    Called for the initial URL and before every redirect hop so a public host
    cannot redirect the fetcher into loopback/LAN/cloud-metadata addresses.
    """
    if not isinstance(raw_url, str) or not raw_url.strip() or len(raw_url) > 2048:
        raise CapabilityError("Input 'url' is required (max 2048 chars).", 400, "invalid_url")
    url = raw_url.strip()
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise CapabilityError(
            "Input 'url' must be an http(s) URL with a hostname.", 400, "invalid_url"
        )
    hostname = parsed.hostname
    try:
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
    except ValueError as exc:
        raise CapabilityError(f"Invalid URL port: {exc}", 400, "invalid_url") from exc
    try:
        infos = socket.getaddrinfo(hostname, port, proto=socket.IPPROTO_TCP)
    except Exception as exc:
        raise CapabilityError(
            f"DNS resolution failed for '{hostname}': {exc}", 502, "dns_resolution_failed"
        ) from exc
    ips = sorted({str(info[4][0]) for info in infos if info[4]})
    blocked = [ip for ip in ips if _is_blocked_ip(ip)]
    if blocked:
        raise CapabilityError(
            f"Refusing to fetch '{hostname}': it resolves to non-public address(es) {blocked}.",
            403, "ssrf_blocked", {"host": hostname, "blocked_ips": blocked},
        )
    if not ips:
        raise CapabilityError(
            f"DNS resolution for '{hostname}' returned no addresses.", 502, "dns_resolution_failed"
        )
    return url, hostname


def _exec_http_headers(inputs: Dict[str, Any]) -> Dict[str, Any]:
    raw_url = inputs.get("url") or inputs.get("target")
    url, _hostname = _assert_public_http_url(raw_url)
    current_url = url
    response = None
    redirect_statuses = {301, 302, 303, 307, 308}
    for _hop in range(6):
        # Re-validate every hop BEFORE issuing the request.
        if _hop > 0:
            current_url, _ = _assert_public_http_url(current_url)
        response = _http_get(current_url, timeout=15.0, follow_redirects=False)
        if response.status_code not in redirect_statuses:
            break
        location = response.headers.get("location")
        if not location:
            break
        current_url = urljoin(current_url, location)
    if response is None:
        raise CapabilityError("No response received from upstream.", 502, "upstream_failed")
    if response.status_code in redirect_statuses:
        if response.headers.get("location"):
            raise CapabilityError(
                "Too many redirects (limit 5).", 502, "too_many_redirects"
            )
    wanted = (
        "server", "content-type", "content-length", "date", "cache-control",
        "strict-transport-security", "x-content-type-options", "x-frame-options",
        "referrer-policy", "content-security-policy",
    )
    headers: Dict[str, str] = {}
    for key in wanted:
        value = response.headers.get(key)
        if value:
            headers[key] = str(value)[:500]
    cookie_names: List[str] = []
    try:
        raw_cookies = response.headers.get_list("set-cookie")  # type: ignore[attr-defined]
    except Exception:
        single = response.headers.get("set-cookie")
        raw_cookies = [single] if single else []
    for raw in raw_cookies or []:
        name = str(raw).split(";")[0].split("=")[0].strip()
        if name and name not in cookie_names:
            cookie_names.append(name[:100])
    if cookie_names:
        headers["set-cookie-names"] = ", ".join(cookie_names[:20])  # type: ignore[assignment]
    return {
        "url": url,
        "status": response.status_code,
        "headers": headers,
        "final_url": str(response.url),
        "set_cookie_names": cookie_names[:20],
    }


def _exec_rdap_lookup(inputs: Dict[str, Any]) -> Dict[str, Any]:
    raw = (
        inputs.get("domain") or inputs.get("target") or inputs.get("host")
        or inputs.get("ip") or inputs.get("query")
    )
    if not isinstance(raw, str) or not raw.strip():
        raise CapabilityError("Input 'domain' is required.", 400, "invalid_host")
    value = raw.strip()
    try:
        ipaddress.ip_address(value)
        kind, url = "ip", f"https://rdap.org/ip/{value}"
    except ValueError:
        value = _validate_host(value, "domain")
        kind, url = "domain", f"https://rdap.org/domain/{value}"
    response = _http_get(url, timeout=15.0)
    if response.status_code != 200:
        raise CapabilityError(
            f"RDAP lookup failed with HTTP {response.status_code} for '{value}'.",
            502, "upstream_failed", {"upstream_status": response.status_code, "query": value},
        )
    try:
        data = response.json()
    except Exception as exc:
        raise CapabilityError(
            "RDAP service did not return valid JSON.", 502, "invalid_upstream_response"
        ) from exc
    if not isinstance(data, dict):
        raise CapabilityError(
            "RDAP service returned an unexpected payload.", 502, "invalid_upstream_response"
        )
    events: List[Dict[str, Any]] = []
    for event in (data.get("events") or [])[:20]:
        if isinstance(event, dict):
            events.append({
                "action": event.get("eventAction") or event.get("action"),
                "date": event.get("eventDate") or event.get("date"),
            })
    entities: List[Dict[str, Any]] = []
    for entity in (data.get("entities") or [])[:20]:
        if isinstance(entity, dict):
            entities.append({
                "roles": entity.get("roles") or [],
                "handle": entity.get("handle"),
                "objectClassName": entity.get("objectClassName"),
            })
    nameservers = [
        ns.get("ldhName") or ns.get("unicodeName")
        for ns in (data.get("nameservers") or [])[:20]
        if isinstance(ns, dict)
    ]
    return {
        "query": value,
        "kind": kind,
        "handle": data.get("handle"),
        "objectClassName": data.get("objectClassName"),
        "status": data.get("status") or [],
        "events": events,
        "entities": entities,
        "nameservers": nameservers,
        "country": data.get("country"),
        "name": data.get("name"),
        "startAddress": data.get("startAddress"),
        "endAddress": data.get("endAddress"),
        "source_url": url,
    }


def _exec_ct_lookup(inputs: Dict[str, Any]) -> Dict[str, Any]:
    raw = inputs.get("domain") or inputs.get("target") or inputs.get("host")
    if isinstance(raw, str) and raw.strip().startswith("*."):
        raw = raw.strip()[2:]
    domain = _validate_host(raw, "domain") if isinstance(raw, str) else _validate_host("", "domain")
    # crt.sh expects q=%.domain; %25 is the URL-encoded leading '%'.
    url = f"https://crt.sh/?q={quote('%', safe='')}.{domain}&output=json"
    response = _http_get(url, timeout=20.0)
    if response.status_code != 200:
        raise CapabilityError(
            f"Certificate Transparency lookup failed with HTTP {response.status_code} for '{domain}'.",
            502, "upstream_failed", {"upstream_status": response.status_code, "domain": domain},
        )
    try:
        data = response.json()
    except Exception as exc:
        raise CapabilityError(
            "crt.sh did not return valid JSON.", 502, "invalid_upstream_response"
        ) from exc
    if not isinstance(data, list):
        raise CapabilityError(
            "crt.sh returned an unexpected payload.", 502, "invalid_upstream_response"
        )
    unique: List[str] = []
    seen = set()
    for entry in data:
        if not isinstance(entry, dict):
            continue
        raw_names = entry.get("name_value") or ""
        for piece in re.split(r"[\n,]+", str(raw_names)):
            name = piece.strip().lower().lstrip("*.").rstrip(".")
            if name and name not in seen:
                seen.add(name)
                unique.append(name)
    return {
        "domain": domain,
        "certificate_count": len(data),
        "count": len(unique),
        "names": unique[:200],
        "truncated": len(unique) > 200,
    }


def _workspace_roots() -> List[Path]:
    raw = (settings.TERMINAL_WORKSPACE_ROOTS or "workspace").strip()
    parts = [p.strip() for p in raw.split(";") if p.strip()] or ["workspace"]
    roots: List[Path] = []
    for part in parts:
        candidate = Path(part)
        if not candidate.is_absolute():
            candidate = Path.cwd() / candidate
        roots.append(candidate.resolve())
    return roots


def _exec_file_info(inputs: Dict[str, Any]) -> Dict[str, Any]:
    raw = inputs.get("path") or inputs.get("target")
    if not isinstance(raw, str) or not raw.strip():
        raise CapabilityError("Input 'path' is required.", 400, "invalid_path")
    if "\x00" in raw or len(raw) > 1024:
        raise CapabilityError("Invalid path.", 400, "invalid_path")
    candidate = Path(raw.strip()).expanduser()
    if not candidate.is_absolute():
        candidate = Path.cwd() / candidate
    resolved = candidate.resolve()
    roots = _workspace_roots()
    if not any(resolved == root or resolved.is_relative_to(root) for root in roots):
        raise CapabilityError(
            f"Path is outside the approved workspace roots: {resolved}",
            403, "path_outside_workspace", {"path": str(resolved)},
        )
    if not resolved.exists():
        raise CapabilityError(
            f"Path does not exist: {resolved}", 404, "file_not_found",
            {"path": str(resolved)},
        )
    if resolved.is_dir():
        try:
            children = sorted(resolved.iterdir(), key=lambda p: p.name.lower())
        except OSError as exc:
            raise CapabilityError(f"Cannot list directory: {exc}", 502, "file_read_failed") from exc
        entries = [
            {"name": child.name, "is_dir": child.is_dir()}
            for child in children[:100]
        ]
        return {
            "path": str(resolved),
            "is_dir": True,
            "entry_count": len(children),
            "entries": entries,
            "truncated": len(children) > 100,
        }
    stat = resolved.stat()
    digest = hashlib.sha256()
    try:
        with resolved.open("rb") as handle:
            for chunk in iter(lambda: handle.read(65536), b""):
                digest.update(chunk)
    except OSError as exc:
        raise CapabilityError(f"Cannot read file: {exc}", 502, "file_read_failed") from exc
    result: Dict[str, Any] = {
        "path": str(resolved),
        "is_dir": False,
        "size": stat.st_size,
        "mime": mimetypes.guess_type(resolved.name)[0] or "application/octet-stream",
        "sha256": digest.hexdigest(),
        "modified_at": datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
    }
    if stat.st_size <= 1_000_000:
        try:
            data = resolved.read_bytes()
        except OSError:
            data = b""
        if b"\x00" not in data[:8192]:
            text = data.decode("utf-8", errors="replace")
            lines = text.splitlines()
            result["line_count"] = len(lines)
            result["sample_lines"] = [line[:300] for line in lines[:20]]
    return result


def _exec_internal(tool_id: str, inputs: Dict[str, Any]) -> Dict[str, Any]:
    if tool_id == "file-info":
        return _exec_file_info(inputs)
    if tool_id == "vpn-status":
        return vpn_service.get_status()
    if tool_id == "mcp-manager":
        counts: Dict[str, int] = {"total_servers": 0, "enabled_servers": 0}
        try:
            row = _conn().execute(
                "SELECT COUNT(*) AS total, COALESCE(SUM(enabled), 0) AS enabled FROM mcp_servers"
            ).fetchone()
            counts["total_servers"] = int(row["total"])
            counts["enabled_servers"] = int(row["enabled"] or 0)
        except Exception:
            pass
        return {
            **counts,
            "endpoint": "/api/mcp/servers",
            "note": "Manage MCP servers on the MCP page; this internal tool reports registry status only.",
        }
    if tool_id == "embedding":
        by_status: Dict[str, int] = {}
        total = 0
        try:
            rows = _conn().execute(
                "SELECT embedding_status, COUNT(*) AS n FROM knowledge_chunks GROUP BY embedding_status"
            ).fetchall()
            by_status = {r["embedding_status"]: int(r["n"]) for r in rows}
            total = sum(by_status.values())
        except Exception:
            pass
        return {
            "knowledge_chunks": total,
            "by_status": by_status,
            "note": "Embeddings run through the Knowledge/RAG pipeline; see /api/rag and /api/knowledge endpoints.",
        }
    raise CapabilityError(
        f"No in-process adapter is implemented for '{tool_id}'.", 409, "unsupported_adapter"
    )


def _dispatch_api_internal(tool_id: str, inputs: Dict[str, Any]) -> Any:
    if tool_id == "dns-lookup":
        return _exec_dns_lookup(inputs)
    if tool_id == "http-headers":
        return _exec_http_headers(inputs)
    if tool_id in ("rdap-lookup", "whois-rdap"):
        return _exec_rdap_lookup(inputs)
    if tool_id in ("ct-lookup", "crtsh"):
        return _exec_ct_lookup(inputs)
    return _exec_internal(tool_id, inputs)


# ---------------------------------------------------------------------------
# Tool execution
# ---------------------------------------------------------------------------


def _validate_binary_args(raw: Any, fallback: List[str]) -> List[str]:
    args = raw if raw else list(fallback or [])
    if not isinstance(args, (list, tuple)):
        raise CapabilityError("Input 'args' must be a list of strings.", 400, "invalid_args")
    validated: List[str] = []
    for arg in args:
        if not isinstance(arg, str):
            raise CapabilityError("Every argument must be a string.", 400, "invalid_args")
        if len(arg) > 500:
            raise CapabilityError("Argument exceeds 500 characters.", 400, "invalid_args")
        if "\n" in arg or "\r" in arg or "\x00" in arg or any(c in _FORBIDDEN_ARG_CHARS for c in arg):
            raise CapabilityError(
                f"Argument contains forbidden shell metacharacters: {arg!r}",
                400, "invalid_args",
            )
        validated.append(arg)
    return validated


def execute_tool(
    tool_id: str,
    inputs: Optional[Dict[str, Any]] = None,
    approval_id: Optional[int] = None,
) -> Tuple[Dict[str, Any], int]:
    """Execute one capability tool; returns (record, http_status_hint)."""
    started = time.monotonic()
    inputs = dict(inputs or {})
    ensure_seeded()
    tool = _fetch_tool(tool_id)

    def _duration() -> int:
        return int((time.monotonic() - started) * 1000)

    if tool is None:
        message = f"Capability tool '{tool_id}' not found."
        exec_id = _create_execution(
            "tool", tool_id=tool_id, inputs=inputs, status="failed", error=message
        )
        _update_execution(exec_id, duration_ms=_duration())
        raise CapabilityError(message, 409, "tool_not_found", {"execution_id": exec_id, "tool_id": tool_id})

    if not tool.get("enabled"):
        message = f"Capability tool '{tool_id}' is disabled."
        exec_id = _create_execution(
            "tool", tool_id=tool_id, inputs=inputs, status="failed", error=message
        )
        _update_execution(exec_id, duration_ms=_duration())
        raise CapabilityError(message, 409, "tool_disabled", {"execution_id": exec_id, "tool_id": tool_id})

    tool = _detect_tool_row(tool)
    if tool.get("health_status") != "operational":
        health = tool.get("health_status")
        message = (
            f"Capability tool '{tool_id}' is not operational (health: {health}). "
            f"Install hint: {tool.get('install_hint') or 'see the tool entry'}"
        )
        exec_id = _create_execution(
            "tool", tool_id=tool_id, inputs=inputs, status="failed", error=message
        )
        _update_execution(exec_id, duration_ms=_duration())
        raise CapabilityError(
            message, 409, "tool_not_operational",
            {"execution_id": exec_id, "tool_id": tool_id, "health_status": health},
        )

    adapter = tool.get("adapter_kind")
    if adapter in ("binary", "docker_artex"):
        try:
            args = _validate_binary_args(inputs.get("args"), list(tool.get("version_args") or []))
        except CapabilityError as exc:
            exec_id = _create_execution(
                "tool", tool_id=tool_id, inputs=inputs, status="failed", error=exc.message
            )
            _update_execution(exec_id, duration_ms=_duration())
            exc.details = {**exc.details, "execution_id": exec_id}
            raise

        binary_name = tool.get("binary_name") or tool_id
        if adapter == "docker_artex":
            display = ["docker", "run", "--rm", "--entrypoint", binary_name, ARTEX_IMAGE]
        else:
            display = [binary_name]

        if tool.get("requires_approval") and not approval_id:
            command = shlex.join([*display, *args])
            try:
                approval = terminal_approvals.create_approval(
                    command=command,
                    rationale=f"Capability tool {tool_id}",
                    source="ai",
                )
            except TerminalError as exc:
                message = f"Approval gateway refused the request: {exc.message}"
                exec_id = _create_execution(
                    "tool", tool_id=tool_id, inputs=inputs, status="failed", error=message
                )
                _update_execution(exec_id, duration_ms=_duration())
                raise CapabilityError(
                    message, 502, "approval_gateway_error",
                    {"execution_id": exec_id, "gateway_code": exc.code},
                ) from exc
            except Exception as exc:
                message = f"Approval gateway error: {exc}"
                exec_id = _create_execution(
                    "tool", tool_id=tool_id, inputs=inputs, status="failed", error=message
                )
                _update_execution(exec_id, duration_ms=_duration())
                raise CapabilityError(
                    message, 502, "approval_gateway_error", {"execution_id": exec_id}
                ) from exc
            new_approval_id = approval.get("id") if isinstance(approval, dict) else getattr(approval, "id", None)
            exec_id = _create_execution(
                "tool", tool_id=tool_id, inputs=inputs, status="awaiting_approval",
                output={"command": command, "approval_id": new_approval_id},
                approval_id=int(new_approval_id) if new_approval_id is not None else None,
            )
            _update_execution(exec_id, duration_ms=_duration())
            return _fetch_execution(exec_id), 202  # type: ignore[return-value]

        if approval_id is not None:
            try:
                approval = terminal_approvals.get_approval(approval_id)
            except TerminalError as exc:
                message = f"Approval lookup failed: {exc.message}"
                exec_id = _create_execution(
                    "tool", tool_id=tool_id, inputs=inputs, status="failed",
                    error=message, approval_id=approval_id,
                )
                _update_execution(exec_id, duration_ms=_duration())
                status = exc.status_code if 400 <= int(exc.status_code or 0) <= 599 else 502
                raise CapabilityError(
                    message, status, "approval_lookup_failed",
                    {"execution_id": exec_id, "approval_id": approval_id, "gateway_code": exc.code},
                ) from exc
            except Exception as exc:
                message = f"Approval lookup failed: {exc}"
                exec_id = _create_execution(
                    "tool", tool_id=tool_id, inputs=inputs, status="failed",
                    error=message, approval_id=approval_id,
                )
                _update_execution(exec_id, duration_ms=_duration())
                raise CapabilityError(
                    message, 502, "approval_lookup_failed",
                    {"execution_id": exec_id, "approval_id": approval_id},
                ) from exc
            approval_status = approval.get("status") if isinstance(approval, dict) else getattr(approval, "status", None)
            if approval_status not in ("executed", "approved"):
                message = (
                    f"Approval {approval_id} is '{approval_status}'; execution is still awaiting approval."
                )
                exec_id = _create_execution(
                    "tool", tool_id=tool_id, inputs=inputs, status="failed",
                    error=message, approval_id=approval_id,
                )
                _update_execution(exec_id, duration_ms=_duration())
                raise CapabilityError(
                    message, 409, "approval_pending",
                    {"execution_id": exec_id, "approval_id": approval_id, "approval_status": approval_status},
                )

        exec_id = _create_execution(
            "tool", tool_id=tool_id, inputs=inputs, status="running", approval_id=approval_id
        )
        timeout = int(tool.get("timeout_seconds") or 60)
        if adapter == "docker_artex":
            cmd = ["docker", "run", "--rm", "--entrypoint", binary_name, ARTEX_IMAGE, *args]
        else:
            cmd = [tool.get("binary_path") or binary_name, *args]
        try:
            result = subprocess.run(
                cmd, capture_output=True, text=True, timeout=timeout, shell=False
            )
        except subprocess.TimeoutExpired as exc:
            out = (exc.stdout or "") if isinstance(exc.stdout, str) else ""
            message = f"Tool timed out after {timeout} seconds."
            _update_execution(
                exec_id, status="failed", output=out[:_OUTPUT_LIMIT],
                error=message, duration_ms=_duration(),
            )
            return _fetch_execution(exec_id), 200  # type: ignore[return-value]
        except OSError as exc:
            message = f"Failed to start tool process: {exc}"
            _update_execution(
                exec_id, status="failed", output="", error=message, duration_ms=_duration()
            )
            return _fetch_execution(exec_id), 200  # type: ignore[return-value]
        output_text = (result.stdout or "")[:_OUTPUT_LIMIT]
        error_text = (result.stderr or "")[:_OUTPUT_LIMIT]
        status = "completed" if result.returncode == 0 else "failed"
        _update_execution(
            exec_id, status=status, output=output_text,
            error="" if status == "completed" else (error_text or f"Exited with code {result.returncode}."),
            duration_ms=_duration(),
        )
        return _fetch_execution(exec_id), 200  # type: ignore[return-value]

    if adapter in ("api", "internal"):
        exec_id = _create_execution(
            "tool", tool_id=tool_id, inputs=inputs, status="running", approval_id=approval_id
        )
        try:
            output_obj = _dispatch_api_internal(tool_id, inputs)
        except CapabilityError as exc:
            _update_execution(
                exec_id, status="failed", output="", error=exc.message, duration_ms=_duration()
            )
            exc.details = {**exc.details, "execution_id": exec_id, "tool_id": tool_id}
            raise
        except Exception as exc:
            message = f"Capability execution failed: {exc}"
            _update_execution(
                exec_id, status="failed", output="", error=message, duration_ms=_duration()
            )
            raise CapabilityError(
                message, 502, "execution_failed", {"execution_id": exec_id, "tool_id": tool_id}
            ) from exc
        _update_execution(
            exec_id, status="completed", output=output_obj, error="", duration_ms=_duration()
        )
        return _fetch_execution(exec_id), 200  # type: ignore[return-value]

    message = f"Capability tool '{tool_id}' has no executable adapter (kind: {adapter})."
    exec_id = _create_execution(
        "tool", tool_id=tool_id, inputs=inputs, status="failed", error=message
    )
    _update_execution(exec_id, duration_ms=_duration())
    raise CapabilityError(message, 409, "unsupported_adapter", {"execution_id": exec_id})


# ---------------------------------------------------------------------------
# Skill execution
# ---------------------------------------------------------------------------


def execute_skill(
    skill_id: str, inputs: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """Run a wired skill workflow; returns the skill execution record."""
    started = time.monotonic()
    inputs = dict(inputs or {})
    ensure_seeded()
    skill = _fetch_skill(skill_id)

    def _duration() -> int:
        return int((time.monotonic() - started) * 1000)

    if skill is None:
        message = f"Capability skill '{skill_id}' not found."
        exec_id = _create_execution(
            "skill", skill_id=skill_id, inputs=inputs, status="failed", error=message
        )
        _update_execution(exec_id, duration_ms=_duration())
        raise CapabilityError(message, 404, "skill_not_found", {"execution_id": exec_id, "skill_id": skill_id})

    workflow = skill.get("workflow") or []
    required_tools = skill.get("required_tools") or []
    exec_id = _create_execution(
        "skill", skill_id=skill_id, inputs=inputs, status="running"
    )

    def _fail_precondition(message: str, code: str, details: Dict[str, Any]) -> CapabilityError:
        _update_execution(
            exec_id, status="failed",
            output={"required_tools": required_tools, **details},
            error=message, duration_ms=_duration(),
        )
        return CapabilityError(
            message, 409, code, {**details, "execution_id": exec_id, "skill_id": skill_id}
        )

    if not workflow:
        listing = ", ".join(required_tools) if required_tools else "none declared"
        raise _fail_precondition(
            f"Skill '{skill_id}' is not wired to any executable workflow. Required tools: {listing}.",
            "skill_not_wired", {"required_tools": list(required_tools)},
        )

    step_tool_ids = [step.get("tool") for step in workflow if step.get("tool")]
    approval_required: List[str] = []
    missing: List[str] = []
    # Every declared required tool plus every workflow step tool must be
    # operational; otherwise the skill is not fully executable (e.g.
    # document-metadata-analysis needs exiftool even though only file-info
    # is wired as a step).
    check_ids = list(dict.fromkeys([*required_tools, *step_tool_ids]))
    for tool_id in check_ids:
        tool = _fetch_tool(tool_id)
        if tool is None:
            missing.append(tool_id)
            continue
        if tool.get("health_status") == "unknown":
            tool = _detect_tool_row(tool)
        if (
            tool_id in step_tool_ids
            and tool.get("requires_approval")
            and (tool.get("adapter_kind") in ("binary", "docker_artex"))
        ):
            approval_required.append(tool_id)
        if tool.get("health_status") != "operational":
            missing.append(tool_id)

    if approval_required:
        raise _fail_precondition(
            "Skill execution cannot run approval-gated binary tools without approval. "
            f"Approval-required tools: {', '.join(approval_required)}.",
            "approval_required",
            {"approval_required_tools": approval_required, "required_tools": list(required_tools)},
        )
    if missing:
        raise _fail_precondition(
            f"Skill '{skill_id}' is missing operational tools: {', '.join(missing)}.",
            "missing_tools",
            {"missing_tools": missing, "required_tools": list(required_tools)},
        )

    steps_out: List[Dict[str, Any]] = []
    any_ok = False
    any_failed = False
    for step in workflow:
        step_tool = step.get("tool")
        step_input = step.get("input") or "target"
        value = (
            inputs.get(step_input)
            or inputs.get("target")
            or inputs.get("path")
            or inputs.get("host")
            or inputs.get("url")
            or inputs.get("domain")
        )
        tool_inputs = dict(inputs)
        if value is not None:
            tool_inputs.setdefault(step_input, value)
            for alias in ("target", "host", "url", "domain", "path"):
                tool_inputs.setdefault(alias, value)
        try:
            record, _hint = execute_tool(step_tool, tool_inputs, approval_id=None)
            step_status = record.get("status") or "failed"
            steps_out.append({
                "tool": step_tool,
                "input": step_input,
                "status": step_status,
                "output": record.get("output"),
                "error": record.get("error") or "",
            })
            if step_status == "completed":
                any_ok = True
            else:
                any_failed = True
        except CapabilityError as exc:
            any_failed = True
            steps_out.append({
                "tool": step_tool,
                "input": step_input,
                "status": "failed",
                "output": None,
                "error": exc.message,
                "code": exc.code,
            })

    if not any_failed:
        final_status = "completed"
    elif any_ok:
        final_status = "partial"
    else:
        final_status = "failed"
    # capability_executions.status has no 'partial' value in the CHECK list:
    # map partial runs to 'failed' is wrong, so use 'completed' only for full
    # success and keep the detail in output; partial is recorded as failed
    # with the per-step outputs preserved for inspection.
    stored_status = "completed" if final_status == "completed" else "failed"
    error_text = ""
    if final_status != "completed":
        error_text = "; ".join(
            str(s.get("error") or s.get("status")) for s in steps_out if s.get("status") != "completed"
        )[:2000]
    _update_execution(
        exec_id, status=stored_status,
        output={"steps": steps_out, "inputs": inputs, "result": final_status},
        error=error_text, duration_ms=_duration(),
    )
    record = _fetch_execution(exec_id)
    assert record is not None
    record["result"] = final_status
    return record


# ---------------------------------------------------------------------------
# Capability agents
# ---------------------------------------------------------------------------

ROLE_MAP: Dict[str, Dict[str, Any]] = {
    "osint-analyst": {
        "name": "OSINT Analyst",
        "description": "Passive OSINT collection and enrichment from public sources.",
        "instructions": "Collect public-source evidence only. Cite sources and timestamps, and report unknowns honestly.",
        "tool_categories": ["osint"],
        "extra_tools": ["dns-lookup", "http-headers"],
        "skill_categories": ["osint"],
        "extra_skills": [],
    },
    "network-investigator": {
        "name": "Network Investigator",
        "description": "Network inventory, DNS and traffic investigation.",
        "instructions": "Work from DNS/routing evidence outward. Never scan beyond the authorised scope.",
        "tool_categories": ["network"],
        "extra_tools": [],
        "skill_categories": ["network"],
        "extra_skills": ["dns-intelligence", "dns-troubleshooting"],
    },
    "web-security-analyst": {
        "name": "Web Security Analyst",
        "description": "Web configuration and header/TLS security review.",
        "instructions": "Assess public responses and configurations; active testing needs authorisation and approval.",
        "tool_categories": ["web"],
        "extra_tools": [],
        "skill_categories": ["web-security"],
        "extra_skills": [],
    },
    "code-security-auditor": {
        "name": "Code Security Auditor",
        "description": "Static analysis, secrets and dependency auditing.",
        "instructions": "Report only tool-produced findings with file/line evidence; never print secret values.",
        "tool_categories": ["code", "cloud"],
        "extra_tools": [],
        "skill_categories": ["code-security"],
        "extra_skills": [],
    },
    "threat-intelligence-analyst": {
        "name": "Threat Intelligence Analyst",
        "description": "IOC enrichment and threat-intelligence correlation.",
        "instructions": "Record provider, verdict and confidence per IOC; separate observation from inference.",
        "tool_categories": ["threat", "osint"],
        "extra_tools": [],
        "skill_categories": ["threat-forensics"],
        "extra_skills": ["ioc-correlation", "threat-intelligence-enrichment"],
    },
    "forensics-analyst": {
        "name": "Forensics Analyst",
        "description": "File, log and timeline forensic triage.",
        "instructions": "Work on copies, hash originals, and never execute unknown samples on the host.",
        "tool_categories": ["forensics"],
        "extra_tools": ["file-info"],
        "skill_categories": ["threat-forensics"],
        "extra_skills": ["file-metadata-analysis", "timeline-reconstruction", "log-correlation"],
    },
    "developer": {
        "name": "Developer",
        "description": "Day-to-day coding, debugging and testing in the workspace.",
        "instructions": "Read the codebase before editing, make the smallest change, and run the real tests.",
        "tool_categories": ["dev"],
        "extra_tools": ["file-info"],
        "skill_categories": ["development", "foundation"],
        "extra_skills": [],
    },
    "devops-engineer": {
        "name": "DevOps Engineer",
        "description": "Cloud, container and infrastructure configuration work.",
        "instructions": "Review IaC/container configs read-only first; infrastructure changes need approval.",
        "tool_categories": ["cloud", "dev"],
        "extra_tools": [],
        "skill_categories": ["development"],
        "extra_skills": ["infrastructure-configuration-audit", "container-security-review"],
    },
    "qa-engineer": {
        "name": "QA Engineer",
        "description": "Test execution, regression checks and defect reporting.",
        "instructions": "Report real test output verbatim; a suite that did not run is never reported as passing.",
        "tool_categories": ["testing"],
        "extra_tools": ["pytest"],
        "skill_categories": ["development"],
        "extra_skills": ["test-execution", "regression-testing", "automated-test-generation"],
    },
    "ai-engineer": {
        "name": "AI Engineer",
        "description": "Model/provider configuration and RAG/embedding operations.",
        "instructions": "Use configured AI providers and the internal embedding pipeline; state model trade-offs explicitly.",
        "tool_categories": ["ai"],
        "extra_tools": ["ollama"],
        "skill_categories": ["advanced-ai"],
        "extra_skills": ["model-selection", "python-scripting"],
    },
    "general-assistant": {
        "name": "General Assistant",
        "description": "Foundation tasks: files, git, logs and documents.",
        "instructions": "Stay inside approved workspace roots, cite evidence, and ask before destructive actions.",
        "tool_categories": ["utility"],
        "extra_tools": ["dns-lookup", "http-headers", "rdap-lookup", "ct-lookup", "vpn-status"],
        "skill_categories": ["foundation"],
        "extra_skills": [],
    },
    "security-orchestrator": {
        "name": "Security Orchestrator",
        "description": "Cross-domain security investigation planning and verification.",
        "instructions": "Decompose investigations into verifiable steps, prefer operational built-in tools, and verify results independently.",
        "tool_categories": [],
        "extra_tools": ["dns-lookup", "http-headers", "rdap-lookup", "ct-lookup", "file-info", "vpn-status"],
        "skill_categories": ["advanced-ai"],
        "extra_skills": ["evidence-based-reasoning", "result-verification", "vulnerability-triage"],
    },
}

CAPABILITY_AGENT_MODEL = "qwen3.5:4b"


def _role_tools_and_skills(config: Dict[str, Any]) -> Tuple[List[str], List[str]]:
    tool_ids = {
        t["id"] for t in TOOLS if t["category"] in (config.get("tool_categories") or [])
    }
    tool_ids.update(config.get("extra_tools") or [])
    known_tools = {t["id"] for t in TOOLS}
    skill_ids = {
        s["id"] for s in SKILLS if s["category"] in (config.get("skill_categories") or [])
    }
    skill_ids.update(config.get("extra_skills") or [])
    known_skills = {s["id"] for s in SKILLS}
    return sorted(tool_ids & known_tools), sorted(skill_ids & known_skills)


def ensure_capability_agents() -> Dict[str, int]:
    """Seed one row per ROLE_MAP entry in the existing agents table."""
    ensure_seeded()
    conn = _conn()
    mapping: Dict[str, int] = {}
    for role, config in ROLE_MAP.items():
        tools, _skills = _role_tools_and_skills(config)
        name = config["name"]
        row = conn.execute("SELECT id FROM agents WHERE name = ? ORDER BY id LIMIT 1", (name,)).fetchone()
        if row is not None:
            agent_id = int(row["id"])
            conn.execute(
                "UPDATE agents SET allowed_tools = ?, is_enabled = 1, updated_at = datetime('now') WHERE id = ?",
                (json.dumps(tools), agent_id),
            )
        else:
            cur = conn.execute(
                """
                INSERT INTO agents
                (name, description, instructions, model, system_prompt, allowed_tools,
                 is_enabled, is_active, permission_profile, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, 1, 0, 'restricted', datetime('now'), datetime('now'))
                """,
                (
                    name, config["description"], config["instructions"],
                    CAPABILITY_AGENT_MODEL, config["instructions"], json.dumps(tools),
                ),
            )
            agent_id = int(cur.lastrowid)
        mapping[role] = agent_id
    conn.commit()
    return mapping


def agent_grants() -> List[Dict[str, Any]]:
    """Return the 12 role grants with tool/skill id lists and agent row ids."""
    mapping = ensure_capability_agents()
    grants: List[Dict[str, Any]] = []
    for role, config in ROLE_MAP.items():
        tools, skills = _role_tools_and_skills(config)
        grants.append({
            "role": role,
            "name": config["name"],
            "agent_db_id": mapping.get(role),
            "tools": tools,
            "skills": skills,
        })
    return grants


# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------


def summary() -> Dict[str, Any]:
    ensure_seeded()
    conn = _conn()
    by_health = {
        row["health_status"]: int(row["n"])
        for row in conn.execute(
            "SELECT health_status, COUNT(*) AS n FROM capability_tools GROUP BY health_status"
        ).fetchall()
    }
    by_category = {
        row["category"]: int(row["n"])
        for row in conn.execute(
            "SELECT category, COUNT(*) AS n FROM capability_tools GROUP BY category"
        ).fetchall()
    }
    tools_total = int(conn.execute("SELECT COUNT(*) FROM capability_tools").fetchone()[0])
    skills_total = int(conn.execute("SELECT COUNT(*) FROM capability_skills").fetchone()[0])
    health_map = _health_map()
    skills_operational = 0
    for row in conn.execute("SELECT * FROM capability_skills").fetchall():
        skill = _parse_skill_row(row)
        if skill is None:
            continue
        _missing, operational = _skill_missing_and_operational(skill, health_map)
        if operational:
            skills_operational += 1
    executions_total = int(conn.execute("SELECT COUNT(*) FROM capability_executions").fetchone()[0])
    return {
        "tools": {
            "total": tools_total,
            "operational": by_health.get("operational", 0),
            "by_health": by_health,
            "by_category": by_category,
        },
        "skills": {"total": skills_total, "operational": skills_operational},
        "executions": {"total": executions_total, "recent": list_executions(limit=10)},
        "agents": {"mapped_roles": len(ROLE_MAP)},
    }
