"""Code security analysis (SAST / secrets / dependencies / IaC) orchestrator.

Real, tool-backed scanning using only binaries already installed on the host
(detected via ``shutil.which`` -- never auto-installed). Every scan is gated
by the terminal approval gateway (``app/services/terminal_approvals.py``):
nothing executes until a human approves each tool command through
``POST /api/terminal/approvals/{id}/approve``.

Safety boundaries
-----------------
* Read-only analysis only: bandit, semgrep, gitleaks, pip-audit, npm audit
  and trivy are invoked in read-only/report modes. No source is modified.
* No unauthorized network: pip-audit, npm audit and trivy require
  ``allow_network=True`` and are skipped (with an explicit reason) otherwise.
* No fabricated findings: findings come exclusively from real tool output.
  When a tool reports nothing, no findings are recorded. Missing tools produce
  honest errors, not simulated results.
* Execution happens only after a human approval decision. This service never
  decides or executes an approval itself; it polls approval records and
  processes output once an approval reaches a terminal status.
"""

from __future__ import annotations

import hashlib
import json
import logging
import shutil
import sqlite3
import subprocess
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from app.core.config import settings
from app.db import repositories
from app.db.session import get_connection, transaction
from app.services import terminal_approvals
from app.services.code_audit_parsers import (
    parse_tool_output,
    make_fingerprint,
    normalize_severity,
    SEVERITIES,
)
from app.services.terminal_policy import TerminalError, get_workspace_roots

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Tool catalogue
# ---------------------------------------------------------------------------

# Tools supported by the code audit module, in preferred display order.
SUPPORTED_TOOLS: Tuple[str, ...] = ("bandit", "semgrep", "gitleaks", "pip-audit", "npm", "trivy")

# Tools that operate fully offline (no external network).
OFFLINE_TOOLS: Tuple[str, ...] = ("bandit", "semgrep", "gitleaks")

# Tools that contact external services and therefore require allow_network.
NETWORK_TOOLS: Tuple[str, ...] = ("pip-audit", "npm", "trivy")

# Default tool set when none requested: the installed offline tools.
DEFAULT_TOOLS: List[str] = list(OFFLINE_TOOLS)

_TOOL_NAMES: Dict[str, str] = {
    "bandit": "Bandit",
    "semgrep": "Semgrep",
    "gitleaks": "Gitleaks",
    "pip-audit": "pip-audit",
    "npm": "npm audit",
    "trivy": "Trivy",
}

_TOOL_CATEGORIES: Dict[str, str] = {
    "bandit": "sast",
    "semgrep": "sast",
    "gitleaks": "secrets",
    "pip-audit": "dependency",
    "npm": "dependency",
    "trivy": "dependency",
}

_TOOL_DESCRIPTIONS: Dict[str, str] = {
    "bandit": "Python SAST linter for common security issues (offline).",
    "semgrep": "Static analysis with bundled offline rules (offline).",
    "gitleaks": "Hardcoded secret detection in repository history/working tree (offline).",
    "pip-audit": "Python dependency vulnerability lookup via PyPI (network).",
    "npm": "Node.js package vulnerability lookup via the npm registry (network).",
    "trivy": "Filesystem vulnerability, secret and IaC misconfiguration scan (network).",
}

_TOOL_INSTALL_HINTS: Dict[str, str] = {
    "bandit": "pip install bandit",
    "semgrep": "pip install semgrep",
    "gitleaks": "Install gitleaks: https://github.com/gitleaks/gitleaks",
    "pip-audit": "pip install pip-audit",
    "npm": "Install Node.js/npm, then run `npm audit` in the project",
    "trivy": "Install trivy: https://trivy.dev",
}

# Whether each tool needs external network to function.
_TOOL_REQUIRES_NETWORK: Dict[str, bool] = {
    "bandit": False,
    "semgrep": False,
    "gitleaks": False,
    "pip-audit": True,
    "npm": True,
    "trivy": True,
}

# Approval statuses that are terminal (no further decision expected).
_TERMINAL_STATUSES = ("executed", "failed", "cancelled", "rejected", "expired")
# Approval statuses that leave a scan in flight.
_IN_FLIGHT_STATUSES = ("pending", "approved", "pending_approval")

# Shell used to run scan commands through the gateway. PowerShell is the
# default approved shell on Windows and can run all of the audit tools.
_SCAN_SHELL = "powershell"

# Maximum bytes retained for a single raw finding blob before truncation.
_MAX_RAW_BYTES = 4000

# Temp output root for per-scan tool reports (e.g. gitleaks JSON report).
# Resolved relative to the backend working directory.
_SCAN_TMP_ROOT = Path("workspace") / "scan_tmp"


# ---------------------------------------------------------------------------
# Errors
# ---------------------------------------------------------------------------


class CodeAuditError(Exception):
    """Structured error raised by the code audit service."""

    def __init__(
        self,
        message: str,
        status_code: int = 400,
        code: str = "code_audit_error",
        details: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code
        self.details = details or {}


# ---------------------------------------------------------------------------
# Tool detection
# ---------------------------------------------------------------------------


def _run_version(executable: str) -> Optional[str]:
    """Run ``<executable> --version`` and return the first line of output.

    Honest about failures: returns ``None`` when the tool cannot be executed
    or reports no version. This is detection only -- it is not a scan and is
    never gated by the approval gateway.
    """
    try:
        result = subprocess.run(
            [executable, "--version"],
            capture_output=True,
            text=True,
            timeout=5,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    text = (result.stdout or "").strip() or (result.stderr or "").strip()
    if not text:
        return None
    return text.splitlines()[0].strip()


def detect_tools() -> Dict[str, Dict[str, Any]]:
    """Detect installed audit tools and report their capabilities.

    Purely informational: runs ``--version`` for each detected binary and
    never installs anything. Returns one entry per supported tool.
    """
    tools: Dict[str, Dict[str, Any]] = {}
    for tool in SUPPORTED_TOOLS:
        executable = shutil.which(tool)
        installed = executable is not None
        version: Optional[str] = None
        if installed:
            version = _run_version(executable)
        requires_network = _TOOL_REQUIRES_NETWORK[tool]
        tools[tool] = {
            "id": tool,
            "name": _TOOL_NAMES[tool],
            "installed": installed,
            "version": version,
            "categories": [_TOOL_CATEGORIES[tool]],
            "requires_network": requires_network,
            "description": _TOOL_DESCRIPTIONS[tool],
            "install_hint": None if installed else _TOOL_INSTALL_HINTS[tool],
        }
    return tools


def get_installed_tools() -> List[str]:
    """Return the list of supported tools detected as installed on this host."""
    return [tool for tool, info in detect_tools().items() if info["installed"]]


# ---------------------------------------------------------------------------
# Command building (pure)
# ---------------------------------------------------------------------------


def _ps_quote(value: str) -> str:
    """Quote a string for a PowerShell single-quoted string argument."""
    return "'" + value.replace("'", "''") + "'"


def build_tool_command(
    tool: str,
    project_path: str,
    allow_network: bool,
    workspace_temp_dir: str,
    python_exe: Optional[str] = None,
) -> Dict[str, Any]:
    """Build the approval-gated command for one audit tool.

    This is a pure function: it never executes anything and never touches the
    network. It returns a dict with::

        {
            "tool": str,
            "command": Optional[str],      # None when skipped
            "requires_network": bool,
            "cwd": str,                    # directory the tool runs in
            "reason": Optional[str],       # set when skipped
            "skipped": bool,
            "output_file": Optional[str],  # temp report file (gitleaks)
        }

    When the tool cannot run (not installed, network disabled, missing
    manifest) ``command`` is ``None`` and ``skipped`` is ``True`` with a
    human-readable ``reason``.
    """
    project = Path(project_path)
    requires_network = _TOOL_REQUIRES_NETWORK[tool]
    cwd = str(project)

    base: Dict[str, Any] = {
        "tool": tool,
        "command": None,
        "requires_network": requires_network,
        "cwd": cwd,
        "reason": None,
        "skipped": False,
        "output_file": None,
    }

    if tool not in SUPPORTED_TOOLS:
        base.update(skipped=True, command=None, reason=f"Unsupported audit tool '{tool}'.")
        return base

    # Network tools are gated by allow_network.
    if requires_network and not allow_network:
        base.update(
            skipped=True,
            reason=(
                f"{_TOOL_NAMES[tool]} requires external network access; enable "
                '"Allow network vulnerability lookup" to use it.'
            ),
        )
        return base

    # Honest availability check: never fabricate a command for a missing tool.
    executable = shutil.which(tool)
    if executable is None:
        base.update(
            skipped=True,
            command=None,
            reason=(
                f"{_TOOL_NAMES[tool]} is not installed on this machine. "
                f"Install it yourself (e.g. {_TOOL_INSTALL_HINTS.get(tool, '')}); "
                "elevyn.log never auto-installs tools."
            ),
        )
        return base

    # Gitleaks writes its JSON report to a temp file we read after execution.
    output_file: Optional[str] = None
    if tool == "gitleaks":
        output_file = str(Path(workspace_temp_dir) / "gitleaks.json")

    if tool == "bandit":
        excludes = ", ".join([".venv", "venv", "node_modules", ".git"])
        command = (
            f"Set-Location -LiteralPath {_ps_quote(str(project))}; "
            f"bandit -r . -f json -q --exclude {_ps_quote(excludes)}"
        )
    elif tool == "semgrep":
        config_path = str(Path(__file__).resolve().parent / "rules" / "semgrep_local.yml")
        command = (
            f"Set-Location -LiteralPath {_ps_quote(str(project))}; "
            f'semgrep scan --json --metrics=off --config {_ps_quote(config_path)} .'
        )
    elif tool == "gitleaks":
        if output_file is None:
            base.update(skipped=True, reason="Internal error: gitleaks report path missing.")
            return base
        Path(workspace_temp_dir).mkdir(parents=True, exist_ok=True)
        command = (
            f"Set-Location -LiteralPath {_ps_quote(str(project))}; "
            f'gitleaks detect --no-git --source . --report-format json '
            f"--report-path {_ps_quote(output_file)}"
        )
    elif tool == "pip-audit":
        requirements = project / "requirements.txt"
        if not requirements.exists():
            base.update(
                skipped=True,
                reason="pip-audit selected but requirements.txt is missing from the project root.",
            )
            return base
        command = (
            f"Set-Location -LiteralPath {_ps_quote(str(project))}; "
            f'pip-audit -r {_ps_quote(str(requirements))} --format json'
        )
    elif tool == "npm":
        lockfile = project / "package-lock.json"
        if not lockfile.exists():
            base.update(
                skipped=True,
                reason="npm audit selected but package-lock.json is missing from the project root.",
            )
            return base
        command = (
            f"Set-Location -LiteralPath {_ps_quote(str(project))}; "
            "npm audit --json --package-lock-only"
        )
    elif tool == "trivy":
        command = (
            f"Set-Location -LiteralPath {_ps_quote(str(project))}; "
            'trivy fs --format json --quiet .'
        )
    else:  # pragma: no cover - defensive
        base.update(skipped=True, reason=f"No command builder for tool '{tool}'.")
        return base

    base.update(command=command, output_file=output_file)
    return base


def build_scan_commands(
    tools: List[str],
    project_path: str,
    allow_network: bool,
    workspace_temp_dir: str,
    python_exe: Optional[str] = None,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, str]]]:
    """Build commands for many tools.

    Returns ``(commands, skipped)`` where ``commands`` are executable step
    definitions and ``skipped`` entries describe why a tool was skipped.
    """
    commands: List[Dict[str, Any]] = []
    skipped: List[Dict[str, str]] = []
    for tool in tools:
        step = build_tool_command(tool, project_path, allow_network, workspace_temp_dir, python_exe)
        if step.get("skipped"):
            skipped.append({"tool": tool, "reason": step.get("reason") or "skipped"})
        else:
            commands.append(step)
    return commands, skipped


# ---------------------------------------------------------------------------
# Utility helpers
# ---------------------------------------------------------------------------


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_json_field(value: Any, default: Any) -> Any:
    if isinstance(value, (dict, list)):
        return value
    if not isinstance(value, str) or not value:
        return default
    try:
        return json.loads(value)
    except (TypeError, ValueError):
        return default


def _truncate_raw(raw: Any, limit: int = _MAX_RAW_BYTES) -> str:
    text = json.dumps(raw, ensure_ascii=False) if not isinstance(raw, str) else raw
    if len(text) <= limit:
        return text
    return text[: limit - 24] + "\n...[truncated]"


def _summary_empty(
    project_id: int, project_name: str, target_path: str, allow_network: bool
) -> Dict[str, Any]:
    return {
        "project_id": project_id,
        "project_name": project_name,
        "target_path": target_path,
        "allow_network": bool(allow_network),
        "steps": [],
        "skipped": [],
        "tools_used": [],
        "tools_skipped": [],
        "tool_errors": {},
        "total_findings": 0,
        "severity_counts": {sev: 0 for sev in SEVERITIES},
        "started_at": None,
        "completed_at": None,
    }


# ---------------------------------------------------------------------------
# Findings persistence + promotion to the evidence vault
# ---------------------------------------------------------------------------


def _fingerprint_for(
    tool: str,
    finding: Dict[str, Any],
) -> str:
    return finding.get("fingerprint") or make_fingerprint(
        tool,
        finding.get("rule_id", ""),
        file_path=finding.get("file_path", ""),
        line=finding.get("line_start"),
        package_name=finding.get("package_name", ""),
        package_version=finding.get("package_version", ""),
        cve=finding.get("cve", ""),
    )


def _insert_findings(
    conn: sqlite3.Connection,
    scan_id: str,
    tool: str,
    project_path: str,
    findings: List[Dict[str, Any]],
) -> int:
    """Insert normalized findings into code_scan_findings (INSERT OR IGNORE).

    Returns the number of newly inserted rows.
    """
    now = _utc_now()
    inserted = 0
    for finding in findings:
        fingerprint = _fingerprint_for(tool, finding)
        raw = _truncate_raw(finding.get("raw", {}))
        cur = conn.execute(
            """
            INSERT OR IGNORE INTO code_scan_findings
            (scan_id, fingerprint, tool, rule_id, category, severity, title,
             description, file_path, line_start, line_end, package_name,
             package_version, fixed_version, cwe, cve, remediation, raw,
             status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
            """,
            (
                scan_id,
                fingerprint,
                tool,
                finding.get("rule_id", ""),
                finding.get("category", "sast"),
                finding.get("severity", "medium"),
                finding.get("title", ""),
                finding.get("description", ""),
                finding.get("file_path", ""),
                finding.get("line_start"),
                finding.get("line_end"),
                finding.get("package_name", ""),
                finding.get("package_version", ""),
                finding.get("fixed_version", ""),
                finding.get("cwe", ""),
                finding.get("cve", ""),
                finding.get("remediation", ""),
                raw,
                now,
                now,
            ),
        )
        if cur.rowcount == 1:
            inserted += 1
    return inserted


def _promote_to_evidence_vault(
    conn: sqlite3.Connection,
    scan_id: str,
    tool: str,
    project_path: str,
    findings: List[Dict[str, Any]],
    inserted_fingerprints: set,
    command: str,
    exit_code: Optional[int],
    raw_output: str,
    tool_version: Optional[str],
) -> None:
    """Promote newly inserted findings into sec_assets / sec_findings / sec_evidence.

    Best-effort: failures are logged and never crash the scan.
    """
    project_root = str(Path(project_path))
    # Upsert the repository asset.
    asset_id: Optional[int] = None
    try:
        conn.execute(
            """
            INSERT INTO sec_assets
            (asset_type, value, source, metadata, first_seen, last_seen, created_at, updated_at)
            VALUES ('repo', ?, 'code_audit', '{}', datetime('now'), datetime('now'), datetime('now'), datetime('now'))
            ON CONFLICT(asset_type, value) DO UPDATE SET
                last_seen = datetime('now'),
                updated_at = datetime('now')
            """,
            (project_root,),
        )
        row = conn.execute(
            "SELECT id FROM sec_assets WHERE asset_type = 'repo' AND value = ?",
            (project_root,),
        ).fetchone()
        if row:
            asset_id = int(row["id"])
    except sqlite3.Error:
        logger.exception("Could not upsert sec_asset for scan %s", scan_id)

    now = _utc_now()
    output_sha256 = hashlib.sha256(raw_output.encode("utf-8")).hexdigest()
    output_excerpt = terminal_approvals.redact_secrets(raw_output, limit=2000) if raw_output else ""

    for finding in findings:
        fingerprint = _fingerprint_for(tool, finding)
        if fingerprint not in inserted_fingerprints:
            continue
        dedup_key = f"code_audit:{tool}:{fingerprint}"
        target = finding.get("file_path") or finding.get("package_name") or ""
        try:
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO sec_findings
                (id, asset_id, title, description, severity, confidence, status,
                 domain, source_tool, deduplication_key, remediation,
                 created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 'high', 'verified', 'code', ?, ?, ?, datetime('now'), datetime('now'))
                """,
                (
                    str(uuid.uuid4()),
                    asset_id,
                    finding.get("title", ""),
                    finding.get("description", ""),
                    finding.get("severity", "medium"),
                    tool,
                    dedup_key,
                    finding.get("remediation", ""),
                ),
            )
            if cur.rowcount != 1:
                # Finding already existed in the vault; do not duplicate evidence.
                continue
            row = conn.execute(
                "SELECT id FROM sec_findings WHERE deduplication_key = ?", (dedup_key,)
            ).fetchone()
            finding_row_id = str(row["id"]) if row else str(cur.lastrowid)
            conn.execute(
                """
                INSERT INTO sec_evidence
                (finding_id, command, reproducible_command, tool_name, tool_version,
                 target, exit_code, output_excerpt, output_sha256, stderr_excerpt,
                 metadata, observed_at, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?)
                """,
                (
                    finding_row_id,
                    command,
                    command,
                    tool,
                    tool_version or "",
                    target,
                    exit_code,
                    output_excerpt,
                    output_sha256,
                    "",
                    now,
                    now,
                ),
            )
        except sqlite3.Error:
            logger.exception("Could not promote finding %s to evidence vault", fingerprint)


# ---------------------------------------------------------------------------
# Scan output processing
# ---------------------------------------------------------------------------


def _process_step_output(
    conn: sqlite3.Connection,
    scan: Dict[str, Any],
    step: Dict[str, Any],
    tool: str,
    project_path: str,
    output: str,
    exit_code: Optional[int],
    tool_version: Optional[str],
    inserted_fingerprints: set,
) -> List[Dict[str, Any]]:
    """Parse tool output, insert findings, and promote to the evidence vault.

    Returns the list of parsed findings (may be empty). Parser errors are
    captured as tool errors rather than crashing the scan.
    """
    scan_id = scan["id"]
    findings: List[Dict[str, Any]] = []
    try:
        findings = parse_tool_output(tool, output, project_root=project_path)
    except ValueError as exc:
        logger.warning("Tool %s produced unparsable output for scan %s: %s", tool, scan_id, exc)
        findings = []

    inserted = _insert_findings(conn, scan_id, tool, project_path, findings)
    if inserted:
        for finding in findings:
            fingerprint = _fingerprint_for(tool, finding)
            exists = conn.execute(
                "SELECT 1 FROM code_scan_findings WHERE scan_id = ? AND fingerprint = ?",
                (scan_id, fingerprint),
            ).fetchone()
            if exists:
                inserted_fingerprints.add(fingerprint)

    _promote_to_evidence_vault(
        conn,
        scan_id,
        tool,
        project_path,
        findings,
        inserted_fingerprints,
        step.get("command", ""),
        exit_code,
        output,
        tool_version,
    )
    return findings


def _read_gitleaks_report(step: Dict[str, Any]) -> str:
    """Read the gitleaks JSON report file if present; otherwise return empty."""
    output_file = step.get("output_file")
    if not output_file:
        return ""
    try:
        with open(output_file, "r", encoding="utf-8", errors="replace") as fh:
            return fh.read()
    except (OSError, FileNotFoundError):
        return ""


# ---------------------------------------------------------------------------
# Scan status computation
# ---------------------------------------------------------------------------


def _compute_code_scan_status(steps: List[Dict[str, Any]]) -> str:
    """Derive overall scan status from step statuses.

    * Any in-flight step -> running.
    * All non-skipped terminal steps cancelled/rejected/expired and none
      executed -> cancelled.
    * No executed step among terminal steps -> failed.
    * Otherwise -> completed (at least one tool ran).
    """
    active = [
        s
        for s in steps
        if s.get("status") not in _TERMINAL_STATUSES and s.get("status") != "skipped"
    ]
    if active:
        return "running"
    non_skipped = [s for s in steps if s.get("status") != "skipped"]
    if not non_skipped:
        return "failed"
    executed = [s for s in steps if s.get("status") == "executed"]
    if executed:
        return "completed"
    if all(s.get("status") in ("cancelled", "rejected") for s in non_skipped):
        return "cancelled"
    return "failed"


def _step_severity_counts(findings: List[Dict[str, Any]]) -> Dict[str, int]:
    counts = {sev: 0 for sev in SEVERITIES}
    for finding in findings:
        sev = finding.get("severity", "medium")
        if sev in counts:
            counts[sev] += 1
    return counts


# ---------------------------------------------------------------------------
# Service
# ---------------------------------------------------------------------------


class CodeAuditService:
    """Orchestrates approval-gated code security scans."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._scan_locks: Dict[str, threading.Lock] = {}
        self._poller_threads: Dict[str, threading.Thread] = {}
        self._poller_stop: Dict[str, threading.Event] = {}

    def _start_poller(self, scan_id: str) -> None:
        with self._lock:
            if scan_id in self._poller_threads:
                return
            stop_event = threading.Event()
            self._poller_stop[scan_id] = stop_event
            thread = threading.Thread(
                target=self._poller_for_scan,
                args=(scan_id, stop_event),
                name=f"code-audit-poller-{scan_id[:8]}",
                daemon=True,
            )
            self._poller_threads[scan_id] = thread
            thread.start()

    def _poller_for_scan(self, scan_id: str, stop_event: threading.Event) -> None:
        while not stop_event.is_set():
            stop_event.wait(1.0)
            try:
                self.refresh_scan(scan_id)
            except Exception:
                # The database may have been torn down (e.g. test fixture) or
                # become unreachable; stop polling rather than throwing from a
                # daemon thread.
                break
            try:
                scan = self._scan_row(scan_id)
            except Exception:
                break
            if scan is None or scan["status"] in ("completed", "failed", "cancelled"):
                break

    def _stop_poller(self, scan_id: str) -> None:
        with self._lock:
            stop_event = self._poller_stop.pop(scan_id, None)
            thread = self._poller_threads.pop(scan_id, None)
        if stop_event is not None:
            stop_event.set()

    # ------------------------------------------------------------------ #
    # Tool listing
    # ------------------------------------------------------------------ #
    def list_tools(self) -> Dict[str, Any]:
        tools = detect_tools()
        installed = [t for t in tools.values() if t["installed"]]
        return {
            "tools": list(tools.values()),
            "installed_count": len(installed),
            "any_installed": len(installed) > 0,
        }

    # ------------------------------------------------------------------ #
    # Internal: project validation
    # ------------------------------------------------------------------ #
    def _load_project(self, local_project_id: int) -> Dict[str, Any]:
        project = repositories.get_local_project(local_project_id)
        if project is None:
            raise CodeAuditError("Local project not found.", 404, "project_not_found")
        path = Path(project.get("absolute_path") or "")
        if not path.exists() or not path.is_dir():
            raise CodeAuditError(
                "Local project directory does not exist or is not accessible.",
                400,
                "project_path_invalid",
            )
        status = project.get("status")
        if status is not None and status != "active":
            raise CodeAuditError(
                f"Local project is not active (status: {status}).",
                400,
                "project_not_active",
            )
        return project

    def _primary_workspace_root(self) -> str:
        """Return the primary approved terminal workspace root path.

        The terminal approval gateway validates that ``workspace_root`` is
        inside an approved root. Local projects may live outside the terminal
        workspace root, so approvals are created against the approved root and
        each command changes directory into the project itself
        (``Set-Location -LiteralPath '<project>'; ...``). The gateway still
        runs with cwd inside the workspace root; the command then executes
        the audit tool against the registered project path.
        """
        return str(get_workspace_roots()[0])

    # ------------------------------------------------------------------ #
    # Scan creation
    # ------------------------------------------------------------------ #
    def create_scan(
        self,
        name: Optional[str],
        local_project_id: int,
        tools: Optional[List[str]] = None,
        allow_network: bool = False,
    ) -> Dict[str, Any]:
        """Create an awaiting-approval code audit scan.

        Creates one terminal approval per selected tool. Nothing is executed
        at creation time.
        """
        project = self._load_project(local_project_id)
        project_path = project["absolute_path"]
        project_name = project.get("name") or f"Project {local_project_id}"
        if not name:
            name = f"{project_name} audit {_utc_now()[:16]}"

        installed_info = detect_tools()
        installed = {t for t, info in installed_info.items() if info["installed"]}

        # Normalize requested tools.
        requested: List[str]
        if tools is None:
            requested = [t for t in DEFAULT_TOOLS if t in installed]
        else:
            for t in tools:
                if t not in SUPPORTED_TOOLS:
                    raise CodeAuditError(
                        f"Unsupported audit tool '{t}'. Supported: {', '.join(SUPPORTED_TOOLS)}.",
                        400,
                        "unsupported_tool",
                    )
            requested = list(dict.fromkeys(tools))  # preserve order, de-dup

        workspace_temp_dir = str(_SCAN_TMP_ROOT)
        commands, skipped = build_scan_commands(
            requested, project_path, allow_network, workspace_temp_dir
        )

        if not commands:
            raise CodeAuditError(
                "No supported security tools are installed and available for "
                "this project. Install one of: bandit, semgrep, gitleaks "
                "(offline) or enable network and install pip-audit / npm / "
                "trivy.",
                400,
                "no_tools",
            )

        # Create the scan record.
        scan_id = str(uuid.uuid4())
        summary = _summary_empty(
            int(local_project_id), project_name, project_path, allow_network
        )
        summary["steps"] = [
            {
                "tool": cmd["tool"],
                "command": cmd["command"],
                "approval_id": None,
                "status": "pending_approval",
                "requires_network": cmd["requires_network"],
                "cwd": cmd["cwd"],
                "output_file": cmd.get("output_file"),
                "exit_code": None,
                "output": None,
                "error": None,
                "duration_ms": None,
                "processed": False,
                "counts": {},
                "reason": None,
            }
            for cmd in commands
        ]
        summary["skipped"] = skipped
        summary["tools_skipped"] = [s["tool"] for s in skipped]

        with transaction() as conn:
            conn.execute(
                """
                INSERT INTO code_scans
                (id, name, project_id, target_path, tools, allow_network,
                 status, approval_id, summary, error, created_at, updated_at,
                 started_at, completed_at)
                VALUES (?, ?, ?, ?, ?, ?, 'awaiting_approval', NULL, ?, '',
                        datetime('now'), datetime('now'), NULL, NULL)
                """,
                (
                    scan_id,
                    name,
                    local_project_id,
                    project_path,
                    json.dumps([cmd["tool"] for cmd in commands]),
                    1 if allow_network else 0,
                    json.dumps(summary),
                ),
            )

        # Create one terminal approval per tool step. The gateway runs inside
        # the approved workspace root; the command cds into the project.
        workspace_root = self._primary_workspace_root()
        first_approval_id: Optional[int] = None
        for cmd, step in zip(commands, summary["steps"]):
            try:
                approval = terminal_approvals.create_approval(
                    command=cmd["command"],
                    rationale=(
                        f"Code audit tool {cmd['tool']} on registered local "
                        f"project '{project_name}' (read-only analysis)."
                    ),
                    explanation=(
                        f"Runs {_TOOL_NAMES[cmd['tool']]} against {project_path}. "
                        "Output is captured and stored with the scan. No source "
                        "files are modified."
                    ),
                    shell=_SCAN_SHELL,
                    session_id=None,
                    workspace_root=workspace_root,
                    source="manual",
                )
            except TerminalError as exc:
                # Record the step as failed so the scan can still complete
                # with the remaining tools.
                step["status"] = "failed"
                step["error"] = exc.message
                summary.setdefault("tool_errors", {})[cmd["tool"]] = exc.message
                continue
            approval_id = int(approval["id"])
            step["approval_id"] = approval_id
            step["status"] = "pending_approval"
            if first_approval_id is None:
                first_approval_id = approval_id

        # Persist approval ids + updated summary, and the scan-level approval id.
        summary["started_at"] = None
        summary["completed_at"] = None
        with transaction() as conn:
            conn.execute(
                """
                UPDATE code_scans
                SET approval_id = ?, summary = ?, updated_at = datetime('now')
                WHERE id = ?
                """,
                (first_approval_id, json.dumps(summary), scan_id),
            )

        scan = self._scan_row(scan_id)
        if scan is None:
            raise CodeAuditError("Failed to create code audit scan.", 500, "scan_create_failed")
        scan["summary"] = _parse_json_field(scan.get("summary"), {})
        scan["steps"] = summary["steps"]
        scan["skipped"] = skipped
        # Start a background poller so approval-driven progress continues
        # without requiring the client to poll (GET detail also refreshes).
        self._start_poller(scan_id)
        return {"scan": scan, "status": "awaiting_approval"}

    # ------------------------------------------------------------------ #
    # Query
    # ------------------------------------------------------------------ #
    def _scan_row(self, scan_id: str) -> Optional[Dict[str, Any]]:
        conn = get_connection()
        row = conn.execute("SELECT * FROM code_scans WHERE id = ?", (scan_id,)).fetchone()
        return None if row is None else {key: row[key] for key in row.keys()}

    def _scan_lock_for(self, scan_id: str) -> threading.RLock:
        with self._lock:
            lock = self._scan_locks.get(scan_id)
            if lock is None:
                lock = threading.RLock()
                self._scan_locks[scan_id] = lock
            return lock

    def get_scan(self, scan_id: str) -> Optional[Dict[str, Any]]:
        """Get a scan, syncing live approval statuses (refresh)."""
        return self.refresh_scan(scan_id)

    def refresh_scan(self, scan_id: str) -> Optional[Dict[str, Any]]:
        """Synchronize a scan with its terminal approval records.

        Called by GET detail and by the background poller. Deterministic and
        safe to call repeatedly: already-processed steps are skipped, and
        findings use INSERT OR IGNORE.
        """
        lock = self._scan_lock_for(scan_id)
        with lock:
            scan = self._scan_row(scan_id)
            if scan is None:
                return None
            if scan["status"] in ("completed", "failed", "cancelled"):
                scan["summary"] = _parse_json_field(scan.get("summary"), {})
                scan["steps"] = scan["summary"].get("steps", [])
                scan["skipped"] = scan["summary"].get("skipped", [])
                return scan

            now = _utc_now()
            summary = _parse_json_field(scan.get("summary"), {})
            steps: List[Dict[str, Any]] = summary.get("steps", [])
            tool_errors = dict(summary.get("tool_errors", {}))
            any_in_flight = False

            with transaction() as conn:
                for step in steps:
                    approval_id = step.get("approval_id")
                    current_status = step.get("status")
                    if current_status in _TERMINAL_STATUSES or current_status == "skipped":
                        continue
                    if approval_id is None:
                        # No approval was created (e.g. approval creation failed).
                        continue

                    try:
                        approval = terminal_approvals.get_approval(int(approval_id))
                    except TerminalError:
                        step["status"] = "failed"
                        step["error"] = step.get("error") or "Approval record is no longer available."
                        tool_errors[step["tool"]] = step["error"]
                        continue

                    status = approval.get("status")
                    step["status"] = status
                    step["exit_code"] = approval.get("exit_code")
                    step["error"] = approval.get("error") or step.get("error")

                    if status in ("pending", "approved"):
                        any_in_flight = True
                        continue

                    if status == "executed":
                        if step.get("processed"):
                            continue
                        # Determine output: gitleaks writes a report file; others use
                        # the gateway-captured output.
                        if step["tool"] == "gitleaks":
                            output = _read_gitleaks_report(step)
                        else:
                            output = approval.get("output") or ""
                        if output is None:
                            output = ""

                        tool_version: Optional[str] = None
                        try:
                            exe = shutil.which(step["tool"]) or ""
                            tool_version = _run_version(exe) if exe else None
                        except Exception:
                            tool_version = None

                        project_path = scan["target_path"]
                        inserted_fingerprints: set = set()
                        try:
                            findings = _process_step_output(
                                conn,
                                scan,
                                step,
                                step["tool"],
                                project_path,
                                output,
                                approval.get("exit_code"),
                                tool_version,
                                inserted_fingerprints,
                            )
                        except Exception:
                            logger.exception(
                                "Failed to process output for scan %s step %s", scan_id, step["tool"]
                            )
                            findings = []
                            tool_errors[step["tool"]] = tool_errors.get(
                                step["tool"], "Failed to process tool output."
                            )

                        step["processed"] = True
                        step["output"] = output
                        step["counts"] = _step_severity_counts(findings)
                        # Duration from approval timestamps.
                        created = approval.get("created_at") or ""
                        executed_at = approval.get("executed_at") or ""
                        if created and executed_at:
                            try:
                                started = datetime.fromisoformat(created)
                                finished = datetime.fromisoformat(executed_at)
                                step["duration_ms"] = int(
                                    (finished - started).total_seconds() * 1000
                                )
                            except ValueError:
                                step["duration_ms"] = None
                        if not summary.get("started_at"):
                            summary["started_at"] = executed_at or now
                    else:
                        # failed / rejected / expired / cancelled
                        step["processed"] = True
                        step["error"] = step.get("error") or f"Approval {status}."
                        if status != "cancelled":
                            tool_errors[step["tool"]] = step["error"]

                new_status = "running" if any_in_flight else _compute_code_scan_status(steps)
                summary["steps"] = steps
                summary["tool_errors"] = tool_errors
                summary["tools_used"] = [
                    s["tool"] for s in steps if s.get("status") == "executed"
                ]
                summary["tools_skipped"] = [
                    s["tool"]
                    for s in steps
                    if s.get("status") != "executed" and s.get("status") != "skipped"
                ]

                # Recompute totals from persisted findings.
                total_findings, severity_counts = self._aggregate_findings(conn, scan_id)
                summary["total_findings"] = total_findings
                summary["severity_counts"] = severity_counts

                update_fields: Dict[str, Any] = {
                    "status": new_status,
                    "summary": json.dumps(summary),
                    "updated_at": now,
                }
                if new_status in ("completed", "failed", "cancelled"):
                    update_fields["completed_at"] = now
                if new_status == "running" and not scan.get("started_at"):
                    update_fields["started_at"] = now

                set_clause = ", ".join(f"{k} = ?" for k in update_fields)
                params = list(update_fields.values()) + [scan_id]
                conn.execute(f"UPDATE code_scans SET {set_clause} WHERE id = ?", params)

            result = dict(scan)
            result["status"] = new_status
            result["summary"] = summary
            result["steps"] = steps
            result["skipped"] = summary.get("skipped", [])
            result["error"] = scan.get("error") or ""
            return result

    # ------------------------------------------------------------------ #
    # Listing
    # ------------------------------------------------------------------ #
    def list_scans(
        self,
        project_id: Optional[int] = None,
        status: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> Dict[str, Any]:
        conn = get_connection()
        conditions = []
        params: List[Any] = []
        if project_id is not None:
            conditions.append("project_id = ?")
            params.append(project_id)
        if status is not None:
            conditions.append("status = ?")
            params.append(status)
        where_clause = " AND ".join(conditions) if conditions else "1=1"
        params.extend([limit, offset])
        rows = conn.execute(
            f"""
            SELECT * FROM code_scans
            WHERE {where_clause}
            ORDER BY created_at DESC
            LIMIT ? OFFSET ?
            """,
            params,
        ).fetchall()
        scans = []
        for row in rows:
            entry = {key: row[key] for key in row.keys()}
            entry["summary"] = _parse_json_field(entry.get("summary"), {})
            scans.append(entry)
        total_params = params[:-2]
        total_row = conn.execute(
            f"SELECT COUNT(*) AS c FROM code_scans WHERE {where_clause}", total_params
        ).fetchone()
        return {"scans": scans, "total": int(total_row["c"])}

    # ------------------------------------------------------------------ #
    # Findings
    # ------------------------------------------------------------------ #
    def _aggregate_findings(self, conn: sqlite3.Connection, scan_id: str) -> Tuple[int, Dict[str, int]]:
        counts = {sev: 0 for sev in SEVERITIES}
        total = 0
        rows = conn.execute(
            "SELECT severity FROM code_scan_findings WHERE scan_id = ?", (scan_id,)
        ).fetchall()
        for row in rows:
            total += 1
            sev = row["severity"]
            if sev in counts:
                counts[sev] += 1
        return total, counts

    def get_findings(
        self,
        scan_id: str,
        severity: Optional[str] = None,
        tool: Optional[str] = None,
        finding_status: Optional[str] = None,
    ) -> Dict[str, Any]:
        conn = get_connection()
        conditions = ["scan_id = ?"]
        params: List[Any] = [scan_id]
        if severity:
            conditions.append("severity = ?")
            params.append(severity)
        if tool:
            conditions.append("tool = ?")
            params.append(tool)
        if finding_status:
            conditions.append("status = ?")
            params.append(finding_status)
        where_clause = " AND ".join(conditions)
        rows = conn.execute(
            f"""
            SELECT * FROM code_scan_findings
            WHERE {where_clause}
            ORDER BY
                CASE severity
                    WHEN 'critical' THEN 0
                    WHEN 'high' THEN 1
                    WHEN 'medium' THEN 2
                    WHEN 'low' THEN 3
                    WHEN 'info' THEN 4
                END,
                created_at DESC
            """,
            params,
        ).fetchall()
        findings = [{key: row[key] for key in row.keys()} for row in rows]
        total, severity_counts = self._aggregate_findings(
            get_connection(), scan_id
        )
        return {"findings": findings, "total": len(findings), "severity_counts": severity_counts}

    def update_finding_status(self, finding_id: int, finding_status: str) -> Optional[Dict[str, Any]]:
        if finding_status not in ("open", "false_positive", "resolved", "accepted"):
            raise CodeAuditError("Invalid finding status.", 400, "invalid_status")
        conn = get_connection()
        row = conn.execute(
            "SELECT * FROM code_scan_findings WHERE id = ?", (finding_id,)
        ).fetchone()
        if row is None:
            return None
        now = _utc_now()
        with transaction() as conn:
            conn.execute(
                """
                UPDATE code_scan_findings
                SET status = ?, updated_at = ?
                WHERE id = ?
                """,
                (finding_status, now, finding_id),
            )
        return self._get_finding_row(finding_id)

    def _get_finding_row(self, finding_id: int) -> Optional[Dict[str, Any]]:
        conn = get_connection()
        row = conn.execute(
            "SELECT * FROM code_scan_findings WHERE id = ?", (finding_id,)
        ).fetchone()
        return None if row is None else {key: row[key] for key in row.keys()}

    # ------------------------------------------------------------------ #
    # Cancellation / deletion
    # ------------------------------------------------------------------ #
    def cancel_scan(self, scan_id: str) -> Optional[Dict[str, Any]]:
        """Cancel a scan: cancel pending/in-flight approvals, mark cancelled."""
        lock = self._scan_lock_for(scan_id)
        with lock:
            scan = self._scan_row(scan_id)
            if scan is None:
                return None
            if scan["status"] in ("completed", "failed", "cancelled"):
                raise CodeAuditError(
                    f"Cannot cancel a {scan['status']} scan.",
                    409,
                    "scan_not_cancellable",
                )
            summary = _parse_json_field(scan.get("summary"), {})
            for step in summary.get("steps", []):
                approval_id = step.get("approval_id")
                step_status = step.get("status")
                if approval_id is None or step_status in _TERMINAL_STATUSES:
                    continue
                try:
                    terminal_approvals.cancel_approval(
                        int(approval_id), reason="Code audit scan cancelled by user."
                    )
                except TerminalError:
                    # Already decided; keep cancelling.
                    pass
            now = _utc_now()
            with transaction() as conn:
                conn.execute(
                    "UPDATE code_scans SET status = 'cancelled', completed_at = ?, updated_at = ? WHERE id = ?",
                    (now, now, scan_id),
                )
            return self.refresh_scan(scan_id)

    def delete_scan(self, scan_id: str) -> bool:
        """Delete a scan if it is in a terminal state."""
        scan = self._scan_row(scan_id)
        if scan is None:
            return False
        if scan["status"] in ("running", "awaiting_approval"):
            raise CodeAuditError(
                f"Cannot delete a {scan['status']} scan; cancel it first.",
                409,
                "scan_not_deletable",
            )
        with transaction() as conn:
            conn.execute("DELETE FROM code_scans WHERE id = ?", (scan_id,))
        return True

    # ------------------------------------------------------------------ #
    # Report
    # ------------------------------------------------------------------ #
    def get_report(self, scan_id: str, fmt: str = "markdown") -> Tuple[str, str, str]:
        """Return (content, mime_type, filename) for a scan report."""
        scan = self._scan_row(scan_id)
        if scan is None:
            raise CodeAuditError("Scan not found.", 404, "scan_not_found")
        if scan["status"] not in ("completed", "failed", "cancelled"):
            raise CodeAuditError("Report is only available for terminal scans.", 400, "scan_not_terminal")
        summary = _parse_json_field(scan.get("summary"), {})
        findings_data = self.get_findings(scan_id)
        findings = findings_data["findings"]
        if fmt == "json":
            payload = {
                "scan": scan,
                "summary": summary,
                "findings": findings,
                "generated_at": _utc_now(),
            }
            return (
                json.dumps(payload, indent=2, ensure_ascii=False),
                "application/json",
                f"code-audit-{scan_id}.json",
            )
        # markdown
        lines = [
            f"# Code Audit Report",
            f"",
            f"- Scan: {scan.get('name')} (id: {scan_id})",
            f"- Project: {summary.get('project_name', '')} ({summary.get('target_path', '')})",
            f"- Status: {scan.get('status')}",
            f"- Created: {scan.get('created_at')}",
            f"- Allow network: {summary.get('allow_network', False)}",
            f"",
            f"## Summary",
            f"",
            f"- Total findings: {summary.get('total_findings', 0)}",
        ]
        for sev in SEVERITIES:
            lines.append(f"  - {sev.capitalize()}: {summary.get('severity_counts', {}).get(sev, 0)}")
        lines.append("")
        lines.append("## Tool coverage")
        for step in summary.get("steps", []):
            lines.append(
                f"- {step.get('tool')}: {step.get('status')} "
                f"(exit {step.get('exit_code')})"
            )
        if summary.get("skipped"):
            lines.append("")
            lines.append("## Skipped tools")
            for item in summary["skipped"]:
                lines.append(f"- {item.get('tool')}: {item.get('reason')}")
        if summary.get("tool_errors"):
            lines.append("")
            lines.append("## Tool errors")
            for tool, error in summary["tool_errors"].items():
                lines.append(f"- {tool}: {error}")
        lines.append("")
        lines.append("## Findings")
        if not findings:
            lines.append("No findings reported.")
        for f in findings:
            lines.append("")
            lines.append(f"### {f.get('title') or f.get('rule_id')}")
            lines.append(f"- Tool: {f.get('tool')}  |  Severity: {f.get('severity')}  |  Category: {f.get('category')}")
            lines.append(f"- Status: {f.get('status')}")
            if f.get("file_path"):
                loc = f.get("file_path")
                if f.get("line_start"):
                    loc += f":{f.get('line_start')}"
                    if f.get("line_end") and f.get("line_end") != f.get("line_start"):
                        loc += f"-{f.get('line_end')}"
                lines.append(f"- Location: {loc}")
            if f.get("package_name"):
                pkg = f"{f.get('package_name')} {f.get('package_version')}".strip()
                lines.append(f"- Package: {pkg}")
                if f.get("fixed_version"):
                    lines.append(f"- Fixed version: {f.get('fixed_version')}")
            if f.get("cve"):
                lines.append(f"- CVE: {f.get('cve')}")
            if f.get("cwe"):
                lines.append(f"- CWE: {f.get('cwe')}")
            if f.get("description"):
                lines.append(f"- Description: {f.get('description')}")
            if f.get("remediation"):
                lines.append(f"- Remediation: {f.get('remediation')}")
        content = "\n".join(lines) + "\n"
        return content, "text/markdown", f"code-audit-{scan_id}.md"


# ---------------------------------------------------------------------------
# Module-level singleton
# ---------------------------------------------------------------------------

code_audit_service = CodeAuditService()
