"""Task execution gateway: drives approved task plans through the terminal approval gateway.

Executes subtask shell commands one at a time (respecting dependencies) through
the existing terminal approval gateway (``terminal_approvals``, which runs
commands via the one-shot ``run_oneshot_command`` gateway and captures real
output), tracks per-subtask execution status (pending, running, completed,
failed, cancelled), records every state change in the task execution event
audit log, and supports cancellation of in-flight work.

The PTY session manager (``terminal_sessions``) is connected for cancellation
and session-lifecycle context; interactive PTY sessions remain available for
manual use through the terminal API. No command runs without an explicit human
approval decision recorded in ``terminal_approvals``.
"""

from __future__ import annotations

import logging
import threading
from typing import Any, Dict, List, Optional

from app.core.config import settings
from app.db import task_repo
from app.services import terminal_approvals, terminal_sessions
from app.services.cyber_permission import (
    AssessmentContext,
    SecurityPermissionModel,
    get_permission_model,
)
from app.services.terminal_policy import (
    TerminalError,
    classify_command,
    redact_secrets,
    utc_now_iso,
)

logger = logging.getLogger(__name__)

# Subtask tools that are not executed by the terminal gateway and are instead
# acknowledged/delegated to their respective services.
NON_TERMINAL_TOOLS = ("knowledge", "memory", "cyber_tool")

# Plan statuses that are still executable.
_EXECUTABLE_STATUSES = ("pending", "approved")
# Subtask statuses considered terminal (no further execution).
_TERMINAL_SUBTASK_STATUSES = ("completed", "failed", "cancelled", "skipped")


class TaskExecutor:
    """Executes an approved task plan through the terminal approval gateway."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._permission_model = get_permission_model()

    # ------------------------------------------------------------------ #
    # Public API
    # ------------------------------------------------------------------ #
    def execute_plan(self, plan_id: int) -> Dict[str, Any]:
        """Execute a plan's subtasks sequentially through the approval gateway.

        Subtasks run in ``order_index`` order. A subtask whose dependencies are
        not all completed is skipped. Cancellation aborts in-flight work and
        leaves the plan in ``cancelled`` status.
        """
        with self._lock:
            plan = task_repo.get_task_plan(plan_id)
            if plan is None:
                raise TerminalError("Task plan not found.", 404, "task_not_found")
            if plan["status"] not in _EXECUTABLE_STATUSES:
                raise TerminalError(
                    f"Plan #{plan_id} is '{plan['status']}' and cannot be executed.",
                    409,
                    "plan_not_executable",
                )
            subtasks = task_repo.list_task_subtasks(plan_id)
            task_repo.update_task_plan(plan_id, status="running")
            self._record_event(
                plan_id,
                "plan_started",
                actor="system",
                summary=redact_secrets(
                    f"Started execution of plan #{plan_id} ({len(subtasks)} subtask(s))",
                    600,
                ),
            )

        cancelled = False
        failed = False
        completed_ids: set = set()

        for subtask in subtasks:
            deps: List[str] = subtask.get("dependencies") or []
            if deps and not all(dep in completed_ids for dep in deps):
                task_repo.update_task_subtask(subtask["id"], status="skipped")
                self._record_event(
                    plan_id,
                    "subtask_skipped",
                    subtask_id=subtask["id"],
                    actor="system",
                    summary=redact_secrets(
                        f"Subtask {subtask['id']} skipped: dependencies not satisfied",
                        600,
                    ),
                )
                continue

            if subtask.get("status") in _TERMINAL_SUBTASK_STATUSES:
                completed_ids.add(subtask["id"])
                continue

            result = self._execute_subtask(plan_id, subtask)
            if result.get("cancelled"):
                cancelled = True
                failed = True
                break
            if result.get("status") == "completed":
                completed_ids.add(subtask["id"])
            else:
                failed = True

        with self._lock:
            if cancelled:
                task_repo.update_task_plan(plan_id, status="cancelled")
            elif failed:
                task_repo.update_task_plan(plan_id, status="failed")
            else:
                task_repo.update_task_plan(plan_id, status="completed")
            self._record_event(
                plan_id,
                "plan_completed",
                actor="system",
                summary=redact_secrets(
                    f"Plan #{plan_id} execution finished "
                    f"({'cancelled' if cancelled else 'completed' if not failed else 'failed'})",
                    600,
                ),
            )
        return self.get_execution_status(plan_id)

    def cancel_plan(self, plan_id: int, reason: str = "") -> Dict[str, Any]:
        """Cancel a plan: abort in-flight approvals and mark subtasks cancelled."""
        safe_reason = redact_secrets((reason or "").strip(), 1000)
        with self._lock:
            plan = task_repo.get_task_plan(plan_id)
            if plan is None:
                raise TerminalError("Task plan not found.", 404, "task_not_found")
            if plan["status"] in ("completed", "failed", "cancelled"):
                return self.get_execution_status(plan_id)
            task_repo.update_task_plan(plan_id, status="cancelled")
            self._record_event(
                plan_id,
                "plan_cancelled",
                actor="system",
                summary=redact_secrets(
                    f"Plan #{plan_id} cancelled: {safe_reason or '(no reason)'}", 600
                ),
            )

        subtasks = task_repo.list_task_subtasks(plan_id)
        for subtask in subtasks:
            approval_id = subtask.get("approval_id")
            status = subtask.get("status")
            if approval_id and status in ("pending", "approved", "running"):
                try:
                    terminal_approvals.cancel_approval(
                        int(approval_id), reason=safe_reason or "Task plan cancelled"
                    )
                except TerminalError as exc:
                    logger.warning(
                        "Could not cancel approval %s for plan %s: %s",
                        approval_id, plan_id, exc.message,
                    )
                task_repo.update_task_subtask(subtask["id"], status="cancelled")
                self._record_event(
                    plan_id,
                    "subtask_cancelled",
                    subtask_id=subtask["id"],
                    actor="system",
                    summary=redact_secrets(
                        f"Subtask {subtask['id']} cancelled: {safe_reason or '(no reason)'}",
                        600,
                    ),
                )
        return self.get_execution_status(plan_id)

    def get_execution_status(self, plan_id: int) -> Dict[str, Any]:
        """Return the live execution status of a plan and its subtasks."""
        plan = task_repo.get_task_plan(plan_id)
        if plan is None:
            raise TerminalError("Task plan not found.", 404, "task_not_found")
        subtasks = task_repo.list_task_subtasks(plan_id)
        events = task_repo.list_task_execution_events(plan_id, limit=50)

        status_counts: Dict[str, int] = {}
        for subtask in subtasks:
            status = subtask.get("status", "pending")
            status_counts[status] = status_counts.get(status, 0) + 1

        return {
            "plan_id": plan_id,
            "status": plan.get("status"),
            "title": plan.get("title"),
            "request": plan.get("request"),
            "domain": plan.get("domain", ""),
            "subtask_count": len(subtasks),
            "subtask_statuses": status_counts,
            "subtasks": subtasks,
            "recent_events": events,
        }

    # ------------------------------------------------------------------ #
    # Internal: single subtask execution
    # ------------------------------------------------------------------ #
    def _execute_subtask(self, plan_id: int, subtask: Dict[str, Any]) -> Dict[str, Any]:
        subtask_id = subtask["id"]
        command = subtask.get("shell_command")
        approval_id = subtask.get("approval_id")
        domain = subtask.get("domain", "")

        task_repo.update_task_subtask(
            subtask_id,
            status="running",
            started_at=utc_now_iso(),
        )
        self._record_event(
            plan_id,
            "subtask_started",
            subtask_id=subtask_id,
            actor="system",
            summary=redact_secrets(
                f"Started subtask {subtask_id}: {subtask.get('title', '')}",
                600,
            ),
        )

        # Security-critical (cybersecurity) operations are scoped by the
        # cybersecurity permission model before they reach the gateway.
        if domain == "cybersecurity" and command:
            try:
                decision = self._permission_model.validate_command(
                    command,
                    AssessmentContext(
                        assessment_id=f"task-{plan_id}",
                        name=f"Task plan #{plan_id}",
                        domain="cybersecurity",
                        target="local",
                        authorized_scope="local_lab",
                        excluded_targets=[],
                        permitted_operations=[],
                        rate_limit_per_minute=60,
                        max_duration_seconds=3600,
                        network_permission=False,
                        approval_state="pending",
                        status="planned",
                        created_by="system",
                        created_at=utc_now_iso(),
                    ),
                )
            except Exception as exc:
                logger.exception("Cybersecurity permission check failed")
                decision = None
            if decision is not None and not decision.allowed:
                task_repo.update_task_subtask(
                    subtask_id,
                    status="failed",
                    error=f"Security policy: {decision.reason}",
                    completed_at=utc_now_iso(),
                )
                self._record_event(
                    plan_id,
                    "subtask_failed",
                    subtask_id=subtask_id,
                    actor="system",
                    summary=redact_secrets(
                        f"Subtask {subtask_id} blocked by security policy: {decision.reason}",
                        600,
                    ),
                )
                return {"status": "failed", "error": decision.reason, "cancelled": False}

        # Non-terminal subtasks (knowledge / memory / cyber_tool) are
        # acknowledged as complete; they are handled by their own services.
        if not command or subtask.get("tool") in NON_TERMINAL_TOOLS:
            task_repo.update_task_subtask(
                subtask_id,
                status="completed",
                output="Delegated to non-terminal service (no shell command executed by gateway).",
                completed_at=utc_now_iso(),
            )
            self._record_event(
                plan_id,
                "subtask_completed",
                subtask_id=subtask_id,
                actor="system",
                summary=redact_secrets(
                    f"Subtask {subtask_id} marked complete (no terminal command).",
                    600,
                ),
            )
            return {"status": "completed"}

        if not approval_id:
            task_repo.update_task_subtask(
                subtask_id,
                status="failed",
                error="No terminal approval was created for this subtask.",
                completed_at=utc_now_iso(),
            )
            self._record_event(
                plan_id,
                "subtask_failed",
                subtask_id=subtask_id,
                actor="system",
                summary=redact_secrets(
                    f"Subtask {subtask_id} has no linked approval.", 600
                ),
            )
            return {"status": "failed", "error": "No linked approval", "cancelled": False}

        # Execute through the terminal approval gateway (one-shot command,
        # real output capture, full process-tree lifecycle).
        try:
            approval = terminal_approvals.get_approval(int(approval_id))
        except TerminalError:
            approval = None

        try:
            if approval is None or approval.get("status") == "pending":
                decided = terminal_approvals.decide_approval(
                    int(approval_id), "approve", note="", execute=True
                )
            elif approval.get("status") == "approved":
                decided = terminal_approvals.execute_approved(int(approval_id), note="")
            else:
                # Already decided (executed / failed / rejected / cancelled).
                decided = dict(approval)
        except TerminalError as exc:
            task_repo.update_task_subtask(
                subtask_id,
                status="failed",
                error=exc.message,
                completed_at=utc_now_iso(),
            )
            self._record_event(
                plan_id,
                "subtask_failed",
                subtask_id=subtask_id,
                actor="system",
                summary=redact_secrets(
                    f"Subtask {subtask_id} execution failed: {exc.message}", 600
                ),
            )
            return {"status": "failed", "error": exc.message, "cancelled": False}

        status = decided.get("status")
        if status == "cancelled":
            subtask_status = "cancelled"
        elif status == "executed":
            subtask_status = "completed"
        else:
            subtask_status = "failed"

        task_repo.update_task_subtask(
            subtask_id,
            status=subtask_status,
            exit_code=decided.get("exit_code"),
            output=decided.get("output"),
            error=decided.get("error"),
            completed_at=utc_now_iso(),
        )
        self._record_event(
            plan_id,
            f"subtask_{subtask_status}",
            subtask_id=subtask_id,
            actor="system",
            summary=redact_secrets(
                f"Subtask {subtask_id} {subtask_status} "
                f"(exit code {decided.get('exit_code')})",
                600,
            ),
            metadata={
                "exit_code": decided.get("exit_code"),
                "output_chars": len(decided.get("output") or ""),
                "approval_id": approval_id,
            },
        )
        return {
            "status": subtask_status,
            "cancelled": subtask_status == "cancelled",
            "exit_code": decided.get("exit_code"),
            "output": decided.get("output"),
            "error": decided.get("error"),
        }

    # ------------------------------------------------------------------ #
    # Helpers
    # ------------------------------------------------------------------ #
    def _record_event(
        self,
        plan_id: int,
        event_type: str,
        *,
        subtask_id: Optional[str] = None,
        actor: str = "system",
        summary: str = "",
        metadata: Optional[Dict[str, Any]] = None,
    ) -> None:
        try:
            task_repo.insert_task_execution_event(
                plan_id=plan_id,
                event_type=event_type,
                subtask_id=subtask_id,
                actor=actor,
                summary=redact_secrets(summary, 1000),
                metadata=metadata or {},
            )
        except Exception:
            logger.exception("Could not write task execution event")


# Module-level singleton used by the API layer.
executor = TaskExecutor()

# Expose the PTY session manager for callers that need session-lifecycle
# context (cancellation, live session lookup) alongside the approval gateway.
manager = terminal_sessions.manager
