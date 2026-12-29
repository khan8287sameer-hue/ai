"""Cybersecurity scan orchestrator.

Integrates real, read-only terminal tools (``whoami``, ``ipconfig``,
``netstat``, ``nmap``, ``curl``) through the terminal approval gateway
(``app/services/terminal_approvals.py``).

Safety boundaries
-----------------
* No exploitation. Only passive diagnostic commands are supported.
* No unauthorized network access. Targets are restricted to loopback
  addresses (``127.0.0.1``, ``::1``, ``localhost``). ``nmap`` is limited to
  a ping scan (``-sn``) of the loopback target; ``curl`` only touches the
  local backend health endpoint on loopback.
* All commands go through the terminal approval gateway: each scan step is
  linked to a pending approval request and runs only after an explicit
  human approval decision via ``POST /api/terminal/approvals/{id}/approve``.
  Nothing executes at scan creation time.
* Cancellation revokes pending/in-flight approvals via
  ``terminal_approvals.cancel_approval``.

Nothing here is simulated: every executed step produces real command output
(or a real error, e.g. when a tool is not installed on the host).
"""

from __future__ import annotations

import json
import shutil
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.config import settings
from app.db import repositories
from app.db.session import get_connection
from app.services import terminal_approvals
from app.services.terminal_policy import TerminalError

# ---------------------------------------------------------------------------
# Safety policy
# ---------------------------------------------------------------------------

# Loopback-only targets: nothing may be scanned outside the local host.
LOOPBACK_TARGETS = {"127.0.0.1", "localhost", "::1"}

# Read-only diagnostic tools supported by the scanner.
SUPPORTED_TOOLS = ("whoami", "ipconfig", "netstat", "nmap", "curl")
DEFAULT_TOOLS = list(SUPPORTED_TOOLS)

# Approval outcomes that are terminal (no further decision expected).
_TERMINAL_STATUSES = ("executed", "failed", "cancelled", "rejected", "expired")

# Approval statuses that leave a scan "in flight".
_IN_FLIGHT_STATUSES = ("pending", "approved")

# Shell used for scan commands: cmd.exe is universally available on Windows
# and ships with whoami/ipconfig/netstat; curl.exe is also on PATH. PowerShell
# would alias ``curl`` to Invoke-WebRequest, so cmd is the safer choice.
_SCAN_SHELL = "cmd"


def _normalize_target(target: str) -> str:
    """Validate and normalize a scan target.

    Only loopback targets are permitted: no external network access, no
    unauthorized targets.
    """
    if not isinstance(target, str) or not target.strip():
        raise TerminalError(
            "Scan target is required.", status_code=400, code="invalid_target"
        )
    text = target.strip()
    lowered = text.lower()
    if lowered not in LOOPBACK_TARGETS:
        raise TerminalError(
            "Unauthorized scan target. Scans are restricted to loopback "
            "addresses (127.0.0.1, ::1, localhost).",
            status_code=403,
            code="unauthorized_target",
            details={"target": text},
        )
    return text


def _normalize_tools(tools: Optional[List[str]]) -> List[str]:
    if tools is None:
        return list(DEFAULT_TOOLS)
    result: List[str] = []
    for tool in tools:
        if tool not in SUPPORTED_TOOLS:
            raise TerminalError(
                f"Unsupported scan tool '{tool}'. Supported: "
                + ", ".join(SUPPORTED_TOOLS),
                status_code=400,
                code="unsupported_tool",
            )
        if tool not in result:
            result.append(tool)
    return result


def _tool_available(tool: str) -> bool:
    """True if the real tool binary exists on this host."""
    if tool in ("whoami", "ipconfig", "netstat"):
        # Windows console tools; shutil.which resolves .exe on PATHEXT.
        return shutil.which(tool + ".exe") is not None or shutil.which(tool) is not None
    return shutil.which(tool) is not None


def _build_command(tool: str, target: str) -> str:
    """Build the read-only command for a tool against a loopback target."""
    if tool == "whoami":
        return "whoami"
    if tool == "ipconfig":
        return "ipconfig"
    if tool == "netstat":
        return "netstat -ano"
    if tool == "nmap":
        # Ping scan only: host discovery, no port scan, loopback target only.
        return f"nmap -sn {target}"
    if tool == "curl":
        return (
            f"curl -I --max-time {int(settings.TERMINAL_COMMAND_TIMEOUT_SECONDS)} "
            f"http://127.0.0.1:{int(settings.BACKEND_PORT)}/api/health"
        )
    raise TerminalError(
        f"Unsupported scan tool '{tool}'.",
        status_code=400,
        code="unsupported_tool",
    )


def _rationale(tool: str) -> str:
    return (
        f"Passive {tool} diagnostic against loopback target only. "
        "Read-only reconnaissance; no exploitation, no external network access."
    )


def _compute_scan_status(steps: List["ScanStep"]) -> str:
    """Derive a scan's overall status from its steps' approval statuses."""
    if not steps:
        return "pending"
    in_flight = [s for s in steps if s.status in _IN_FLIGHT_STATUSES]
    if in_flight:
        return "running"
    if all(s.status == "failed" for s in steps):
        return "failed"
    if all(s.status in ("cancelled", "rejected") for s in steps):
        return "cancelled"
    if any(s.status == "failed" for s in steps):
        return "failed"
    return "completed"


@dataclass
class ScanStep:
    """In-memory representation of one scan step before/after approval."""

    step_id: Optional[int]
    scan_id: str
    tool: str
    command: str
    approval_id: Optional[int]
    status: str
    tool_available: bool
    exit_code: Optional[int] = None
    output: Optional[str] = None
    error_output: Optional[str] = None
    execution_time_ms: Optional[int] = None


class CyberScanner:
    """Orchestrates loopback-only scans through the approval gateway."""

    def __init__(self) -> None:
        self._lock = threading.RLock()

    # ------------------------------------------------------------------ #
    # Creation
    # ------------------------------------------------------------------ #
    def create_scan(
        self,
        name: str,
        target: str,
        tools: Optional[List[str]] = None,
        description: str = "",
        assessment_id: Optional[str] = None,
        created_by: str = "user",
    ) -> Dict[str, Any]:
        """Create a scan and one pending approval per available tool.

        Returns the scan record with its steps. Steps for tools not installed
        on the host are recorded as failed (no approval is created, since
        there is no command to gate). Every other step is linked to a fresh
        terminal approval awaiting a human decision.
        """
        normalized_target = _normalize_target(target)
        tool_list = _normalize_tools(tools)

        scan = repositories.create_cyber_scan(
            name=name,
            target=normalized_target,
            description=description,
            tools=tool_list,
            assessment_id=assessment_id,
            created_by=created_by,
        )

        steps: List[ScanStep] = []
        for tool in tool_list:
            if not _tool_available(tool):
                step = repositories.create_cyber_scan_step(
                    scan_id=scan["id"],
                    tool=tool,
                    command=_build_command(tool, normalized_target),
                    approval_id=None,
                    status="failed",
                    tool_available=False,
                )
                steps.append(
                    ScanStep(
                        step_id=step["id"],
                        scan_id=scan["id"],
                        tool=tool,
                        command=_build_command(tool, normalized_target),
                        approval_id=None,
                        status="failed",
                        tool_available=False,
                    )
                )
                continue

            command = _build_command(tool, normalized_target)
            approval = terminal_approvals.create_approval(
                command=command,
                rationale=_rationale(tool),
                explanation=(
                    f"Requested scan tool '{tool}' against loopback target "
                    f"{normalized_target}. Output is captured and stored with "
                    "the scan step."
                ),
                shell=_SCAN_SHELL,
                session_id=None,
                workspace_root=None,
                source="manual",
            )
            step = repositories.create_cyber_scan_step(
                scan_id=scan["id"],
                tool=tool,
                command=command,
                approval_id=approval["id"],
                status="pending",
                tool_available=True,
            )
            steps.append(
                ScanStep(
                    step_id=step["id"],
                    scan_id=scan["id"],
                    tool=tool,
                    command=command,
                    approval_id=approval["id"],
                    status="pending",
                    tool_available=True,
                )
            )

        return {
            "scan": scan,
            "steps": [self._step_to_dict(s) for s in steps],
            "status": _compute_scan_status(steps),
        }

    # ------------------------------------------------------------------ #
    # Query
    # ------------------------------------------------------------------ #
    def get_scan(self, scan_id: str) -> Optional[Dict[str, Any]]:
        """Get a scan with live step statuses pulled from approval records."""
        scan = repositories.get_cyber_scan(scan_id)
        if scan is None:
            return None
        steps = self._fetch_steps_with_approvals(scan_id)
        return {
            "scan": scan,
            "steps": [self._step_to_dict(s) for s in steps],
            "status": _compute_scan_status(steps),
        }

    def list_scans(
        self,
        assessment_id: Optional[str] = None,
        status: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> Dict[str, Any]:
        """List scans with live computed statuses."""
        scans = repositories.list_cyber_scans(
            assessment_id=assessment_id, limit=limit, offset=offset
        )
        results: List[Dict[str, Any]] = []
        for scan in scans:
            steps = self._fetch_steps_with_approvals(scan["id"])
            computed = _compute_scan_status(steps)
            if status is not None and computed != status:
                continue
            entry = dict(scan)
            entry["status"] = computed
            entry["step_count"] = len(steps)
            results.append(entry)
        return {"scans": results, "total": len(results)}

    # ------------------------------------------------------------------ #
    # Cancellation
    # ------------------------------------------------------------------ #
    def cancel_scan(self, scan_id: str) -> Optional[Dict[str, Any]]:
        """Cancel a scan: abort pending/in-flight approvals, mark cancelled."""
        with self._lock:
            scan = repositories.get_cyber_scan(scan_id)
            if scan is None:
                return None
            # Sync from live approval records first so an approval that was
            # already executed/rejected is not overwritten as cancelled.
            steps = self._fetch_steps_with_approvals(scan_id)
            for step in steps:
                approval_id = step.approval_id
                step_status = step.status
                if approval_id is None or step_status in _TERMINAL_STATUSES:
                    continue
                try:
                    terminal_approvals.cancel_approval(
                        approval_id, reason="Scan cancelled by user."
                    )
                except TerminalError:
                    # Approval may already have been decided; keep the
                    # scan-level cancellation proceeding.
                    pass
            updated = repositories.update_cyber_scan(
                scan_id,
                status="cancelled",
                completed_at=datetime.now(timezone.utc).isoformat(),
            )
            return updated

    # ------------------------------------------------------------------ #
    # Helpers
    # ------------------------------------------------------------------ #
    def _fetch_steps_with_approvals(
        self, scan_id: str
    ) -> List[ScanStep]:
        """Load steps and sync their status from terminal approval records."""
        rows = repositories.list_cyber_scan_steps(scan_id)
        if not rows:
            return []

        approval_ids = [
            int(r["approval_id"])
            for r in rows
            if r.get("approval_id") is not None
        ]
        approvals: Dict[int, Dict[str, Any]] = {}
        if approval_ids:
            # get_connection() returns a thread-local connection shared by
            # the repository layer; it must not be closed here.
            conn = get_connection()
            placeholders = ",".join("?" for _ in approval_ids)
            db_rows = conn.execute(
                f"SELECT * FROM terminal_approvals WHERE id IN ({placeholders})",
                approval_ids,
            ).fetchall()
            for row in db_rows:
                data = {key: row[key] for key in row.keys()}
                data["risk_reasons"] = self._parse_json(
                    data.get("risk_reasons"), []
                )
                approvals[data["id"]] = data

        steps: List[ScanStep] = []
        for row in rows:
            step = ScanStep(
                step_id=int(row["id"]),
                scan_id=row["scan_id"],
                tool=row["tool"],
                command=row["command"],
                approval_id=row["approval_id"],
                status=row["status"],
                tool_available=bool(row["tool_available"]),
                exit_code=row["exit_code"],
                output=row["output"],
                error_output=row["error_output"],
                execution_time_ms=row["execution_time_ms"],
            )
            approval = approvals.get(step.approval_id) if step.approval_id else None
            if approval is not None:
                # The gateway is the source of truth once an approval has
                # been decided/executed.
                step.status = approval["status"]
                step.exit_code = approval["exit_code"]
                step.output = approval["output"]
                step.error_output = approval["error"]
            steps.append(step)
        return steps

    @staticmethod
    def _parse_json(raw: Any, fallback: Any) -> Any:
        if isinstance(raw, (dict, list)):
            return raw
        if not isinstance(raw, str) or not raw:
            return fallback
        try:
            return json.loads(raw)
        except (TypeError, ValueError):
            return fallback

    @staticmethod
    def _step_to_dict(step: ScanStep) -> Dict[str, Any]:
        return {
            "id": step.step_id,
            "scan_id": step.scan_id,
            "tool": step.tool,
            "command": step.command,
            "approval_id": step.approval_id,
            "status": step.status,
            "exit_code": step.exit_code,
            "output": step.output,
            "error_output": step.error_output,
            "execution_time_ms": step.execution_time_ms,
            "tool_available": step.tool_available,
        }


scanner = CyberScanner()
