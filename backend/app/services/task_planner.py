"""AI task planner: natural language request -> decomposed, approvable plan.

Accepts a natural language request, classifies its domain
(coding, cybersecurity, system_administration, knowledge, memory), asks the
local Ollama model to decompose it into ordered subtasks, and registers every
subtask that carries a shell command in the terminal approval queue. No command
executes without an explicit human decision through the approval gateway.

When the local model is unreachable, the planner degrades to a single
manual-review subtask (no command, no approval required) so the request is still
captured and trackable instead of being silently dropped.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any, Dict, List, Optional

from app.core.config import settings
from app.db import task_repo
from app.services.ai.ollama_service import (
    OllamaConnectionError,
    OllamaModelNotFoundError,
    OllamaService,
    OllamaServiceError,
    get_active_model,
)
from app.services import task_executor
from app.services.terminal_approvals import (
    create_approval as create_terminal_approval,
)
from app.services.terminal_policy import (
    TerminalError,
    classify_command,
    get_shell_spec,
    redact_secrets,
    resolve_workspace_cwd,
    utc_now_iso,
)

logger = logging.getLogger(__name__)

MAX_SUBTASKS = 8
MAX_REQUEST_CHARS = 2000
DEFAULT_SOURCE = "ai"
ALLOWED_SOURCES = ("ai", "manual")

DOMAINS = (
    "coding",
    "cybersecurity",
    "system_administration",
    "knowledge",
    "memory",
)

# Default tool used to handle a subtask when the model does not specify one.
DOMAIN_DEFAULT_TOOL = {
    "coding": "terminal",
    "cybersecurity": "cyber_tool",
    "system_administration": "terminal",
    "knowledge": "knowledge",
    "memory": "memory",
}

# Keyword heuristics used to classify the domain when the local model is
# unavailable or does not return a usable domain.
_DOMAIN_KEYWORDS = {
    "cybersecurity": (
        "scan", "nmap", "vulnerability", "exploit", "pentest", "penetration",
        "security", "firewall", "malware", "virus", "cve", "assess", "port",
        "sniff", "payload", "breach", "threat", "intrusion", "exfiltration",
    ),
    "coding": (
        "write", "code", "function", "class", "git", "commit", "build", "compile",
        "debug", "python", "javascript", "typescript", "script", "program",
        "create file", "edit code", "refactor", "module", "package",
    ),
    "system_administration": (
        "service", "registry", "process", "taskkill", "user", "group",
        "firewall rule", "event log", "scheduled", "start-service", "stop-service",
        "set-service", "system config", "permission", "acl", "takeown",
    ),
    "knowledge": (
        "what is", "explain", "documentation", "wiki", "how do", "tell me about",
        "look up", "reference", "article", "concept",
    ),
    "memory": (
        "remember", "recall", "store", "fact", "memorize", "forget", "memory",
    ),
}


def _extract_json_object(text: str) -> Dict[str, Any]:
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise TerminalError(
            "The local model did not return a structured plan. Try rephrasing.",
            502,
            "ai_invalid_response",
        )
    try:
        parsed = json.loads(cleaned[start : end + 1])
    except (TypeError, ValueError) as exc:
        raise TerminalError(
            "The local model returned malformed JSON. Try rephrasing.",
            502,
            "ai_invalid_response",
        ) from exc
    if not isinstance(parsed, dict):
        raise TerminalError(
            "The local model returned an unexpected response shape.",
            502,
            "ai_invalid_response",
        )
    return parsed


async def _ollama_json_call(system_prompt: str, user_prompt: str) -> Dict[str, Any]:
    model = get_active_model()
    service = OllamaService()
    try:
        content_parts: List[str] = []
        async for chunk in service.chat(
            model=model,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.2,
            context_length=4096,
            max_tokens=1200,
            stream=False,
            think=False,
        ):
            message = chunk.get("message") if isinstance(chunk, dict) else None
            if isinstance(message, dict) and isinstance(message.get("content"), str):
                content_parts.append(message["content"])
        content = "".join(content_parts).strip()
        if not content:
            raise TerminalError(
                "The local model returned an empty response.",
                502,
                "ai_empty_response",
            )
        return {"model": model, "parsed": _extract_json_object(content), "raw": content}
    except TerminalError:
        raise
    except OllamaConnectionError as exc:
        raise TerminalError(
            "Ollama is not reachable; AI task planning requires the local model runtime. "
            "Start Ollama and retry.",
            503,
            "ollama_unavailable",
        ) from exc
    except OllamaModelNotFoundError as exc:
        raise TerminalError(
            f"The active model is not installed in Ollama: {exc.message}",
            503,
            "model_not_installed",
        ) from exc
    except OllamaServiceError as exc:
        raise TerminalError(
            f"Ollama could not complete the AI request: {exc.message}",
            502,
            "ollama_error",
        ) from exc
    finally:
        try:
            await service.close()
        except Exception:
            pass


def _audit_ai(event_type: str, summary: str, metadata: Dict[str, Any]) -> None:
    from app.db import terminal_repo

    try:
        terminal_repo.insert_audit_event(
            event_type,
            actor="ai",
            summary=redact_secrets(summary, 600),
            metadata=metadata,
        )
    except Exception:
        logger.exception("Could not write AI task planner audit event")


def _classify_domain_heuristic(request: str) -> str:
    lowered = request.lower()
    for domain, keywords in _DOMAIN_KEYWORDS.items():
        for keyword in keywords:
            if keyword in lowered:
                return domain
    return "system_administration"


def _fallback_subtask(request: str, domain: str, shell: str) -> Dict[str, Any]:
    """Honest single subtask used when the local model is unavailable."""
    return {
        "title": "Review request manually",
        "description": request,
        "shell_command": None,
        "tool": DOMAIN_DEFAULT_TOOL.get(domain, "terminal"),
        "shell": shell,
        "rationale": "Local model unavailable; no command generated automatically.",
        "status": "pending",
        "risk_level": "low",
        "risk_reasons": [],
        "forbidden": False,
        "requires_approval": False,
        "approval_id": None,
        "dependencies": [],
        "order_index": 0,
    }


def _normalise_subtask(
    raw: Any, shell: str, domain: str, order_index: int
) -> Optional[Dict[str, Any]]:
    """Validate and normalise one model-proposed subtask."""
    if not isinstance(raw, dict):
        return None
    title = raw.get("title")
    if not isinstance(title, str) or not title.strip():
        return None
    title = title.strip()[:200]
    description = raw.get("description")
    description = (
        str(description).strip()[:1000] if description is not None else ""
    )
    command = raw.get("command")
    shell_command: Optional[str] = None
    if command is not None:
        if not isinstance(command, str):
            return None
        shell_command = command.strip()
        if len(shell_command) > 4000 or "\x00" in shell_command:
            return None
    tool = raw.get("tool")
    if not isinstance(tool, str) or tool not in (
        "terminal",
        "knowledge",
        "memory",
        "cyber_tool",
    ):
        tool = DOMAIN_DEFAULT_TOOL.get(domain, "terminal")
    rationale = raw.get("rationale")
    rationale = (
        str(rationale).strip()[:1000] if rationale is not None else ""
    )
    decision = classify_command(shell_command) if shell_command else None
    forbidden = bool(decision.forbidden) if decision else False
    requires_approval = bool(shell_command and not forbidden)
    return {
        "title": title,
        "description": description,
        "shell_command": shell_command,
        "tool": tool,
        "shell": shell,
        "rationale": rationale,
        "status": "pending",
        "risk_level": decision.risk_level if decision else "low",
        "risk_reasons": decision.reasons if decision else [],
        "forbidden": forbidden,
        "requires_approval": requires_approval,
        "approval_id": None,
        "dependencies": [],
        "order_index": order_index,
    }


def _aggregate_status(subtasks: List[Dict[str, Any]]) -> str:
    if not subtasks:
        return "pending"
    statuses = [s.get("status", "pending") for s in subtasks]
    if all(s == "pending" for s in statuses):
        return "pending"
    if all(s == "cancelled" for s in statuses):
        return "cancelled"
    if all(s in ("completed", "skipped") for s in statuses):
        return "completed"
    if "failed" in statuses:
        return "failed"
    if "running" in statuses or "approved" in statuses:
        return "approved"
    return "partial"


async def create_plan(
    *,
    request: str,
    shell: Optional[str] = None,
    cwd: Optional[str] = None,
    source: str = DEFAULT_SOURCE,
    domain_hint: Optional[str] = None,
) -> Dict[str, Any]:
    """Decompose a natural language request into an executable plan.

    The request is classified into a domain and broken into ordered subtasks.
    Every subtask that carries a shell command is registered as a pending
    terminal approval, so it must be approved through the gateway before it can
    run.
    """
    if not isinstance(request, str) or not request.strip():
        raise TerminalError("Describe what you want to accomplish first.", 400, "invalid_request")
    request = request.strip()
    if "\x00" in request:
        raise TerminalError("Request contains invalid characters.", 400, "invalid_request")
    if len(request) > MAX_REQUEST_CHARS:
        raise TerminalError(
            f"Request is too long (max {MAX_REQUEST_CHARS} characters).", 400, "invalid_request"
        )
    if source not in ALLOWED_SOURCES:
        raise TerminalError(
            "Plan source must be 'ai' or 'manual'.", 400, "invalid_source"
        )

    resolved_shell = shell or "powershell"
    spec = get_shell_spec(resolved_shell)
    resolved_cwd, matched_root = resolve_workspace_cwd(cwd or "")

    # --- Domain classification -------------------------------------------
    domain = (domain_hint or "").strip()
    if domain not in DOMAINS:
        domain = ""

    user_prompt = (
        f"Shell: {spec.id} ({spec.label})\n"
        f"Working directory: {resolved_cwd}\n"
        f"Workspace root: {matched_root}\n"
        f"Domain: {domain or 'unknown (classify it)'}\n"
        f"Request: {request}"
    )

    subtasks: List[Dict[str, Any]] = []
    model = "fallback"
    planned_domain = domain or _classify_domain_heuristic(request)
    try:
        result = await _ollama_json_call(_PLAN_SYSTEM_PROMPT, user_prompt)
        model = result["model"]
        parsed = result["parsed"]
        model_domain = parsed.get("domain")
        if isinstance(model_domain, str) and model_domain in DOMAINS:
            planned_domain = model_domain
        title_raw = parsed.get("title")
        title = (
            str(title_raw).strip()[:200]
            if isinstance(title_raw, str) and title_raw.strip()
            else f"Plan: {request[:80]}"
        )
        summary_raw = parsed.get("summary")
        summary = (
            str(summary_raw).strip()[:1000]
            if isinstance(summary_raw, str)
            else f"Decomposed '{request}' into subtasks."
        )
        raw_subtasks = parsed.get("subtasks")
        if isinstance(raw_subtasks, list):
            for index, item in enumerate(raw_subtasks[:MAX_SUBTASKS]):
                normalised = _normalise_subtask(item, spec.id, planned_domain, index)
                if normalised is not None:
                    subtasks.append(normalised)
    except TerminalError:
        logger.warning("Ollama decomposition unavailable; using manual fallback", exc_info=True)
        title = f"Plan: {request[:80]}"
        summary = "Local model unavailable; request captured as a manual review step."
        planned_domain = _classify_domain_heuristic(request)
        subtasks = [_fallback_subtask(request, planned_domain, spec.id)]

    if not subtasks:
        subtasks = [_fallback_subtask(request, planned_domain, spec.id)]

    # Persist the plan header.
    record = task_repo.create_task_plan(
        title=title,
        description=summary,
        request=request,
        status=_aggregate_status(subtasks),
        source=source,
        subtasks=subtasks,
        summary=summary,
        domain=planned_domain,
    )
    plan_id = record["id"]

    # Register command-bearing subtasks in the terminal approval queue and
    # create normalized subtask rows for live execution tracking.
    created_subtasks: List[Dict[str, Any]] = []
    for index, subtask in enumerate(subtasks):
        command = subtask.get("shell_command")
        approval_id: Optional[int] = None
        if command and not subtask.get("forbidden"):
            try:
                approval = create_terminal_approval(
                    command=command,
                    rationale=subtask.get("rationale", ""),
                    explanation=(
                        f"Task plan subtask: {subtask.get('title', '')}. "
                        f"{subtask.get('description', '')}"
                    ),
                    shell=subtask.get("shell") or spec.id,
                    session_id=None,
                    workspace_root=str(resolved_cwd),
                    source=source,
                )
                approval_id = approval.get("id")
                subtask["status"] = approval.get("status", "pending")
            except TerminalError as exc:
                logger.warning(
                    "Could not queue subtask %s for approval: %s", index, exc.message
                )
                subtask["status"] = "failed"
                subtask["error"] = exc.message
        elif subtask.get("forbidden"):
            subtask["status"] = "skipped"
            subtask["error"] = "Command is forbidden by terminal policy."

        # Sequential dependencies: each step depends on the previous one.
        dependencies: List[str] = []
        if index > 0:
            dependencies.append(created_subtasks[index - 1]["id"])  # type: ignore[arg-type]

        db_subtask = task_repo.create_task_subtask(
            plan_id=plan_id,
            title=subtask.get("title", ""),
            description=subtask.get("description", ""),
            shell_command=command,
            tool=subtask.get("tool", DOMAIN_DEFAULT_TOOL.get(planned_domain, "terminal")),
            shell=subtask.get("shell") or spec.id,
            cwd=str(resolved_cwd),
            workspace_root=str(matched_root),
            domain=planned_domain,
            risk_level=subtask.get("risk_level", "low"),
            requires_approval=subtask.get("requires_approval", False),
            dependencies=dependencies,
            order_index=index,
            approval_id=approval_id,
        )
        subtask["id"] = db_subtask["id"]
        subtask["approval_id"] = approval_id
        created_subtasks.append(db_subtask)

    _audit_ai(
        "ai_planned",
        f"AI created plan with {len(subtasks)} subtask(s) for {spec.id} (domain={planned_domain})",
        {
            "model": model,
            "shell": spec.id,
            "cwd": str(resolved_cwd),
            "domain": planned_domain,
            "request_chars": len(request),
            "subtask_count": len(subtasks),
            "source": source,
        },
    )

    return {
        "id": record["id"],
        "title": record["title"],
        "description": record["description"],
        "request": record["request"],
        "domain": record.get("domain", planned_domain),
        "status": record["status"],
        "source": record["source"],
        "subtasks": created_subtasks,
        "summary": record["summary"],
        "created_at": record["created_at"],
        "updated_at": record["updated_at"],
        "model": model,
        "shell": spec.id,
        "cwd": str(resolved_cwd),
        "note": "Subtasks with commands await human approval in the terminal gateway before they can run.",
    }


def get_plan(plan_id: int) -> Dict[str, Any]:
    """Return a plan with the live subtask execution status."""
    record = task_repo.get_task_plan_with_subtasks(plan_id)
    if record is None:
        raise TerminalError("Task plan not found.", 404, "task_not_found")
    return _public_plan(record)


def list_plans(
    status: Optional[str] = None,
    domain: Optional[str] = None,
    limit: int = 50,
) -> Dict[str, Any]:
    if status and status != "all" and status not in (
        "pending",
        "approved",
        "rejected",
        "executed",
        "failed",
        "cancelled",
        "partial",
        "running",
        "completed",
    ):
        raise TerminalError("Invalid task plan status filter.", 400, "invalid_status")
    if domain is not None and domain not in DOMAINS:
        raise TerminalError("Invalid task plan domain filter.", 400, "invalid_domain")
    records = task_repo.list_task_plans(status=status, domain=domain, limit=limit)
    return {"plans": [_public_plan(r) for r in records], "total": len(records)}


def approve_plan(plan_id: int, *, note: str = "") -> Dict[str, Any]:
    """Approve a plan and execute its subtasks through the terminal gateway.

    Execution is delegated to the task execution gateway, which runs subtasks
    sequentially (respecting dependencies), tracks running/completed/failed
    status, captures real output, and records every state change in the
    execution event audit log.
    """
    record = task_repo.get_task_plan(plan_id)
    if record is None:
        raise TerminalError("Task plan not found.", 404, "task_not_found")
    if record["status"] not in ("pending", "approved"):
        raise TerminalError(
            f"Plan #{plan_id} is '{record['status']}' and cannot be approved for execution.",
            409,
            "plan_not_executable",
        )
    safe_note = redact_secrets((note or "").strip(), 1000)
    result = task_executor.executor.execute_plan(plan_id)
    if safe_note:
        task_repo.insert_task_execution_event(
            plan_id=plan_id,
            event_type="plan_approved",
            actor="user",
            summary=redact_secrets(f"Plan #{plan_id} approved for execution: {safe_note}", 600),
        )
    return result


def cancel_plan(plan_id: int, *, reason: str = "") -> Dict[str, Any]:
    """Cancel a plan and abort its in-flight subtask approvals."""
    record = task_repo.get_task_plan(plan_id)
    if record is None:
        raise TerminalError("Task plan not found.", 404, "task_not_found")
    result = task_executor.executor.cancel_plan(plan_id, reason=reason)
    return result


def plan_status(plan_id: int) -> Dict[str, Any]:
    return task_executor.executor.get_execution_status(plan_id)


def _public_plan(record: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": record["id"],
        "title": record["title"],
        "description": record.get("description", ""),
        "request": record.get("request", ""),
        "domain": record.get("domain", ""),
        "status": record["status"],
        "source": record.get("source", "ai"),
        "subtasks": record.get("subtasks", []),
        "summary": record.get("summary", ""),
        "created_at": record.get("created_at"),
        "updated_at": record.get("updated_at"),
        "decided_at": record.get("decided_at"),
        "executed_at": record.get("executed_at"),
    }


_PLAN_SYSTEM_PROMPT = """You are Elevyn Task Planner. Decompose the user's request into a small number of concrete, ordered subtasks that accomplish the goal.
Reply with ONLY one JSON object, no markdown, matching:
{"title": "short plan title", "summary": "one-sentence overall plan", "domain": "coding|cybersecurity|system_administration|knowledge|memory", "subtasks": [{"title": "short subtask title", "description": "what this step does", "command": "exact shell command or null", "tool": "terminal|knowledge|memory|cyber_tool", "rationale": "why this step is needed"}]}
Rules:
- Classify the domain: coding = software development; cybersecurity = security scans/assessments; system_administration = OS/admin operations; knowledge = look up or explain information; memory = store or recall facts.
- Use Windows PowerShell 5.1 syntax for shell commands (no '&&', use ';' or separate lines).
- Prefer read-only inspection commands first; keep commands single-purpose and under 200 characters.
- Set command to null for steps that are not shell commands (e.g. review, verify manually).
- Never use privilege elevation (runas, sudo, Start-Process -Verb RunAs), never touch .env, elevyn.log databases or approval files.
- Return at most 8 subtasks.
- Order subtasks sequentially; each step depends on the previous step completing.
- Do not invent output or claim a step already ran.
"""
