"""Human approval queue and one-shot execution gateway for AI terminal commands.

Nothing in this module executes a command until an approval record has moved
from ``pending`` to ``approved`` through an explicit human decision. Approval
requests that touch elevyn.log approval/security internals, .env files,
elevyn.log databases or privilege elevation are refused even before queuing.
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.core.config import settings
from app.db import terminal_repo
from app.services.terminal_gateway import kill_process_tree, run_oneshot_command
from app.services.terminal_policy import (
    TerminalError,
    classify_command,
    get_shell_spec,
    get_primary_root,
    redact_secrets,
    resolve_workspace_cwd,
    truncate_text,
    utc_now_iso,
)

logger = logging.getLogger(__name__)

APPROVAL_STATUSES = (
    "pending",
    "approved",
    "rejected",
    "executed",
    "failed",
    "expired",
    "cancelled",
)
ALLOWED_SOURCES = ("ai", "manual")

_approval_lock = threading.RLock()
_gateway_lock = threading.Lock()
_active_gateway: Dict[int, "ActiveGateway"] = {}


@dataclass
class ActiveGateway:
    cancel_event: threading.Event = field(default_factory=threading.Event)
    done_event: threading.Event = field(default_factory=threading.Event)
    proc: Any = None


def _audit(
    event_type: str,
    *,
    approval_id: Optional[int] = None,
    session_id: Optional[str] = None,
    actor: str = "user",
    summary: str = "",
    metadata: Optional[Dict[str, Any]] = None,
) -> None:
    try:
        terminal_repo.insert_audit_event(
            event_type,
            session_id=session_id,
            approval_id=approval_id,
            actor=actor,
            summary=redact_secrets(summary, 1000),
            metadata=metadata or {},
        )
    except Exception:
        logger.exception("Could not write terminal approval audit event")


def _public_approval(record: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if record is None:
        return {}
    data = dict(record)
    with _gateway_lock:
        executing = data.get("id") in _active_gateway
    data["executing"] = bool(executing)
    return data


def _get_record_or_404(approval_id: int) -> Dict[str, Any]:
    record = terminal_repo.get_approval(approval_id)
    if record is None:
        raise TerminalError("Approval request not found.", 404, "approval_not_found")
    return record


def _normalise_command(command: str) -> str:
    if not isinstance(command, str):
        raise TerminalError("Command must be text.", 400, "invalid_command")
    text = command.strip()
    if not text:
        raise TerminalError("Command is required.", 400, "invalid_command")
    if "\x00" in text:
        raise TerminalError("Command contains a null byte.", 400, "invalid_command")
    if len(text) > 4000:
        raise TerminalError("Command is too long (max 4000 characters).", 400, "invalid_command")
    if len(text.splitlines()) > 20:
        raise TerminalError("Command is too long (max 20 lines).", 400, "invalid_command")
    return text


def create_approval(
    *,
    command: str,
    rationale: str = "",
    explanation: Optional[str] = None,
    shell: Optional[str] = None,
    session_id: Optional[str] = None,
    workspace_root: Optional[str] = None,
    source: str = "ai",
) -> Dict[str, Any]:
    """Create a pending approval request. Never executes anything."""
    text = _normalise_command(command)
    if source not in ALLOWED_SOURCES:
        raise TerminalError(
            "Approval source must be 'ai' or 'manual'.", 400, "invalid_source"
        )

    resolved_shell = shell or "powershell"
    resolved_cwd_text = workspace_root
    if session_id:
        # Import lazily to avoid a circular module import at load time.
        from app.services import terminal_sessions

        session = terminal_sessions.manager.get_session_public(session_id)
        if workspace_root is None or not str(workspace_root).strip():
            resolved_cwd_text = session["cwd"]
        if shell is None:
            resolved_shell = session["shell"]

    spec = get_shell_spec(resolved_shell)
    resolved_cwd, _matched_root = resolve_workspace_cwd(resolved_cwd_text)

    decision = classify_command(text)
    if decision.forbidden:
        _audit(
            "approval_blocked",
            session_id=session_id,
            actor="system",
            summary=redact_secrets(text, 600),
            metadata={
                "reason": "forbidden_command",
                "risk_reasons": decision.reasons[:8],
                "shell": resolved_shell,
            },
        )
        raise TerminalError(
            "This command is always forbidden from the terminal: "
            + " ".join(decision.reasons),
            status_code=403,
            code="forbidden_command",
            details={"risk_reasons": decision.reasons, "risk_level": "critical"},
        )

    max_pending = max(1, int(settings.TERMINAL_MAX_PENDING_APPROVALS))
    pending = terminal_repo.count_approvals("pending")
    if pending >= max_pending:
        raise TerminalError(
            f"Approval queue is full ({max_pending} pending requests). Decide existing requests first.",
            status_code=429,
            code="approval_queue_full",
        )

    record = terminal_repo.create_approval(
        session_id=session_id,
        workspace_root=str(resolved_cwd),
        shell=spec.id,
        command=text,
        rationale=redact_secrets((rationale or "").strip(), 1000),
        explanation=(
            redact_secrets(explanation.strip(), 4000)
            if explanation and explanation.strip()
            else None
        ),
        risk_level=decision.risk_level,
        risk_reasons=decision.reasons,
        source=source,
    )
    _audit(
        "approval_created",
        approval_id=record["id"],
        session_id=session_id,
        actor="ai" if source == "ai" else "user",
        summary=redact_secrets(text, 600),
        metadata={
            "shell": spec.id,
            "cwd": str(resolved_cwd),
            "risk_level": decision.risk_level,
            "risk_reasons": decision.reasons[:8],
            "source": source,
        },
    )
    return _public_approval(record)


def list_approvals(status: Optional[str] = None, limit: int = 50) -> Dict[str, Any]:
    if status and status != "all" and status not in APPROVAL_STATUSES:
        raise TerminalError(
            "Invalid approval status filter.", 400, "invalid_status"
        )
    records = terminal_repo.list_approvals(status=status, limit=limit)
    approvals = [_public_approval(r) for r in records]
    return {"approvals": approvals, "total": len(approvals)}


def get_approval(approval_id: int) -> Dict[str, Any]:
    return _public_approval(_get_record_or_404(approval_id))


def _fail_before_execution(record: Dict[str, Any], message: str, note: str = "") -> Dict[str, Any]:
    now = utc_now_iso()
    updated = terminal_repo.update_approval(
        record["id"],
        status="failed",
        decided_at=now,
        decided_by="local_user",
        executed_at=now,
        exit_code=None,
        output=None,
        error=redact_secrets(message, 2000),
        decision_note=redact_secrets(note, 1000) if note else None,
    )
    _audit(
        "approval_failed",
        approval_id=record["id"],
        session_id=record.get("session_id"),
        actor="system",
        summary=redact_secrets(f"{record['command']} — {message}", 800),
        metadata={"exit_code": None, "stage": "pre_execution"},
    )
    return _public_approval(updated)


def _finalize_execution(
    approval_id: int,
    *,
    status: str,
    exit_code: Optional[int],
    output: Optional[str],
    error: Optional[str],
) -> Dict[str, Any]:
    record = _get_record_or_404(approval_id)
    updated = terminal_repo.update_approval(
        approval_id,
        status=status,
        executed_at=utc_now_iso(),
        exit_code=exit_code,
        output=redact_secrets(output, 40000) if output else ("" if output == "" else None),
        error=redact_secrets(error, 2000) if error else None,
    )
    event_type = {
        "executed": "approval_executed",
        "cancelled": "approval_cancelled",
        "failed": "approval_failed",
    }.get(status, "approval_failed")
    _audit(
        event_type,
        approval_id=approval_id,
        session_id=record.get("session_id"),
        actor="system",
        summary=redact_secrets(
            f"{record['command']} — {status} (exit code {exit_code})", 800
        ),
        metadata={
            "exit_code": exit_code,
            "status": status,
            "output_chars": len(output or ""),
            "error": redact_secrets(error, 400) if error else None,
        },
    )
    return _public_approval(updated)


def _execute_approved(approval_id: int) -> Dict[str, Any]:
    """Execute a record whose status is already 'approved' exactly once."""
    record = _get_record_or_404(approval_id)
    if record["status"] != "approved":
        raise TerminalError(
            f"Approval #{approval_id} is '{record['status']}', not 'approved'.",
            status_code=409,
            code="approval_not_approved",
        )

    decision = classify_command(record["command"])
    if decision.forbidden:
        return _finalize_execution(
            approval_id,
            status="failed",
            exit_code=None,
            output=None,
            error="Command is forbidden by terminal policy: " + " ".join(decision.reasons),
        )

    try:
        resolved_cwd, _root = resolve_workspace_cwd(record["workspace_root"])
    except TerminalError as exc:
        return _fail_before_execution(record, f"Workspace cwd is no longer valid: {exc.message}")

    try:
        spec = get_shell_spec(record["shell"])
        if not spec.one_shot_prefix:
            raise TerminalError(
                f"Shell '{record['shell']}' is not available for execution.",
                503,
                "shell_unavailable",
            )
    except TerminalError as exc:
        return _fail_before_execution(record, exc.message)

    active = ActiveGateway()
    with _gateway_lock:
        _active_gateway[approval_id] = active

    def register_proc(proc: Any) -> None:
        with _gateway_lock:
            active.proc = proc
        if active.cancel_event.is_set():
            try:
                kill_process_tree(proc.pid)
            except Exception:
                pass

    try:
        result = run_oneshot_command(
            record["command"],
            record["shell"],
            resolved_cwd,
            cancel_event=active.cancel_event,
            proc_registered=register_proc,
        )
    except Exception as exc:
        logger.exception("Gateway execution failed")
        with _gateway_lock:
            _active_gateway.pop(approval_id, None)
        active.done_event.set()
        return _finalize_execution(
            approval_id,
            status="failed",
            exit_code=None,
            output=None,
            error=redact_secrets(f"Execution gateway error: {exc}", 2000),
        )

    with _gateway_lock:
        _active_gateway.pop(approval_id, None)
    active.done_event.set()

    if result.cancelled:
        status = "cancelled"
    elif result.exit_code == 0 and not result.error:
        status = "executed"
    else:
        status = "failed"

    error = result.error
    if status == "failed" and not error:
        error = f"Command exited with code {result.exit_code}."

    return _finalize_execution(
        approval_id,
        status=status,
        exit_code=result.exit_code,
        output=result.output,
        error=error,
    )


def decide_approval(
    approval_id: int,
    action: str,
    *,
    note: str = "",
    execute: bool = True,
) -> Dict[str, Any]:
    """Approve/reject a pending request. Approval executes once by default."""
    if action not in ("approve", "reject"):
        raise TerminalError("Action must be 'approve' or 'reject'.", 400, "invalid_action")

    safe_note = redact_secrets((note or "").strip(), 1000)
    with _approval_lock:
        record = _get_record_or_404(approval_id)
        if record["status"] != "pending":
            raise TerminalError(
                f"Approval #{approval_id} was already decided (status: {record['status']}).",
                status_code=409,
                code="approval_not_pending",
                details={"status": record["status"]},
            )

        if action == "reject":
            updated = terminal_repo.update_approval(
                approval_id,
                status="rejected",
                decided_at=utc_now_iso(),
                decided_by="local_user",
                decision_note=safe_note or None,
            )
            _audit(
                "approval_rejected",
                approval_id=approval_id,
                session_id=record.get("session_id"),
                actor="user",
                summary=redact_secrets(record["command"], 600),
                metadata={"note": safe_note or ""},
            )
            return _public_approval(updated)

        decision = classify_command(record["command"])
        if decision.forbidden:
            _audit(
                "approval_blocked",
                approval_id=approval_id,
                session_id=record.get("session_id"),
                actor="system",
                summary=redact_secrets(record["command"], 600),
                metadata={"risk_reasons": decision.reasons[:8]},
            )
            raise TerminalError(
                "This command is forbidden by terminal policy and cannot be approved.",
                status_code=403,
                code="forbidden_command",
                details={"risk_reasons": decision.reasons},
            )

        # Pre-validate cwd before transitioning, so stale requests fail clearly.
        try:
            resolve_workspace_cwd(record["workspace_root"])
        except TerminalError as exc:
            return _fail_before_execution(
                record, f"Workspace cwd is no longer valid: {exc.message}", safe_note
            )

        now = utc_now_iso()
        terminal_repo.update_approval(
            approval_id,
            status="approved",
            decided_at=now,
            decided_by="local_user",
            decision_note=safe_note or None,
        )
        _audit(
            "approval_approved",
            approval_id=approval_id,
            session_id=record.get("session_id"),
            actor="user",
            summary=redact_secrets(record["command"], 600),
            metadata={
                "note": safe_note or "",
                "risk_level": record["risk_level"],
                "shell": record["shell"],
                "cwd": record["workspace_root"],
            },
        )
        if not execute:
            return _public_approval(_get_record_or_404(approval_id))
        return _execute_approved(approval_id)


def execute_approved(approval_id: int, note: str = "") -> Dict[str, Any]:
    """Execute an already-approved request (e.g. after a prior execute=false)."""
    with _approval_lock:
        record = _get_record_or_404(approval_id)
        if record["status"] not in ("approved",):
            raise TerminalError(
                f"Only approved requests can be executed (status: {record['status']}).",
                status_code=409,
                code="approval_not_approved",
            )
        if note:
            terminal_repo.update_approval(
                approval_id, decision_note=redact_secrets(note.strip(), 1000)
            )
        return _execute_approved(approval_id)


def cancel_approval(approval_id: int, reason: str = "") -> Dict[str, Any]:
    """Cancel a pending request or abort an in-flight approved execution."""
    safe_reason = redact_secrets((reason or "").strip(), 1000)
    record = _get_record_or_404(approval_id)

    if record["status"] == "pending":
        with _approval_lock:
            current = _get_record_or_404(approval_id)
            if current["status"] != "pending":
                raise TerminalError(
                    f"Approval #{approval_id} was already decided (status: {current['status']}).",
                    409,
                    "approval_not_pending",
                )
            updated = terminal_repo.update_approval(
                approval_id,
                status="cancelled",
                decided_at=utc_now_iso(),
                decided_by="local_user",
                decision_note=safe_reason or None,
                error="Cancelled before execution.",
            )
            _audit(
                "approval_cancelled",
                approval_id=approval_id,
                session_id=current.get("session_id"),
                actor="user",
                summary=redact_secrets(current["command"], 600),
                metadata={"stage": "pending"},
            )
            return _public_approval(updated)

    with _gateway_lock:
        active = _active_gateway.get(approval_id)
        if active is not None:
            active.cancel_event.set()
            proc = active.proc
    if active is not None:
        if proc is not None:
            try:
                kill_process_tree(proc.pid)
            except Exception:
                pass
        active.done_event.wait(timeout=6.0)
        return _public_approval(_get_record_or_404(approval_id))

    if record["status"] == "approved":
        with _approval_lock:
            current = _get_record_or_404(approval_id)
            if current["status"] == "approved":
                updated = terminal_repo.update_approval(
                    approval_id,
                    status="cancelled",
                    executed_at=utc_now_iso(),
                    error="Cancelled before execution.",
                    decision_note=safe_reason or current.get("decision_note"),
                )
                _audit(
                    "approval_cancelled",
                    approval_id=approval_id,
                    session_id=current.get("session_id"),
                    actor="user",
                    summary=redact_secrets(current["command"], 600),
                    metadata={"stage": "approved"},
                )
                return _public_approval(updated)
            return _public_approval(current)

    raise TerminalError(
        f"Approval #{approval_id} cannot be cancelled (status: {record['status']}).",
        status_code=409,
        code="approval_not_cancellable",
    )


def cancel_all_active(reason: str = "") -> None:
    """Best-effort abort of in-flight gateway executions (backend shutdown)."""
    with _gateway_lock:
        active_items = list(_active_gateway.items())
    for _approval_id, active in active_items:
        active.cancel_event.set()
        proc = active.proc
        if proc is not None:
            try:
                kill_process_tree(proc.pid)
            except Exception:
                pass
    if active_items:
        time.sleep(0.2)
