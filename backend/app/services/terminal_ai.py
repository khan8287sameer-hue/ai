"""AI-assisted terminal proposals and post-execution diagnosis via local Ollama.

The local model only proposes commands and explanations as structured JSON.
Every proposal is classified by the deterministic backend policy and must be
submitted to the human approval queue before it can run. Nothing here executes
a command directly, and no fallback command list is fabricated when the model
is unavailable.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any, Dict, List, Optional

from app.db import terminal_repo
from app.services.ai.ollama_service import (
    OllamaConnectionError,
    OllamaModelNotFoundError,
    OllamaService,
    OllamaServiceError,
    get_active_model,
)
from app.services.terminal_policy import (
    TerminalError,
    classify_command,
    get_shell_spec,
    redact_secrets,
    resolve_workspace_cwd,
    truncate_text,
)

logger = logging.getLogger(__name__)

MAX_PROPOSALS = 3

_PROPOSE_SYSTEM_PROMPT = """You are Elevyn Terminal Copilot inside a local-first Windows app.
Propose 1 to 3 concrete commands to accomplish the user's request in the given shell and working directory.
Rules:
- Reply with ONLY one JSON object, no markdown, matching:
  {"explanation": "short overall plan", "commands": [{"command": "exact command", "rationale": "why"}]}
- The commands run later, one at a time, only after explicit human approval.
- Use Windows PowerShell 5.1 syntax for shell 'powershell' (no '&&', use ';' or separate lines). Use cmd.exe syntax for shell 'cmd'.
- Stay inside the working directory; prefer read-only or local inspection commands first.
- Never use privilege elevation (runas, sudo, Start-Process -Verb RunAs), never touch .env, elevyn.log databases or approval files.
- Do not invent output or claim a command already ran. Keep each command single-purpose and under 300 characters.
"""

_DIAGNOSE_SYSTEM_PROMPT = """You are Elevyn Terminal Copilot diagnosing a failed local command.
Reply with ONLY one JSON object, no markdown, matching:
{"diagnosis": "concise explanation of what went wrong", "suggestions": [{"command": "corrected command", "rationale": "why"}]}
Rules:
- Base the diagnosis only on the provided command, exit code and captured output. Do not invent errors.
- Provide at most 3 suggestions; use an empty list if no safe correction is clear.
- Suggestions must target the same shell and working directory and are NOT executed automatically; they must be approved by the human first.
- Never suggest privilege elevation or touching .env, elevyn.log databases or approval files.
"""


def _extract_json_object(text: str) -> Dict[str, Any]:
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise TerminalError(
            "The local model did not return a structured JSON proposal. Try rephrasing.",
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
            temperature=0.15,
            context_length=4096,
            max_tokens=900,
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
            "Ollama is not reachable; AI terminal assistance requires the local model runtime. "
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
    try:
        terminal_repo.insert_audit_event(
            event_type,
            actor="ai",
            summary=redact_secrets(summary, 600),
            metadata=metadata,
        )
    except Exception:
        logger.exception("Could not write AI terminal audit event")


def _clean_proposals(items: Any, shell: str) -> List[Dict[str, Any]]:
    if not isinstance(items, list) or not items:
        raise TerminalError(
            "The local model did not return any commands. Try rephrasing your request.",
            502,
            "ai_invalid_response",
        )
    proposals: List[Dict[str, Any]] = []
    for item in items[:MAX_PROPOSALS]:
        if not isinstance(item, dict):
            continue
        command = item.get("command")
        if not isinstance(command, str):
            continue
        command = command.strip()
        if not command or len(command) > 2000 or "\x00" in command:
            continue
        rationale = item.get("rationale")
        rationale = rationale.strip()[:400] if isinstance(rationale, str) else ""
        decision = classify_command(command)
        proposals.append(
            {
                "command": command,
                "rationale": rationale,
                "risk_level": decision.risk_level,
                "risk_reasons": decision.reasons,
                "forbidden": decision.forbidden,
                "requires_approval": True,
            }
        )
    if not proposals:
        raise TerminalError(
            "The local model response contained no usable commands.",
            502,
            "ai_invalid_response",
        )
    return proposals


async def propose_commands(
    prompt: str,
    shell: Optional[str] = None,
    cwd: Optional[str] = None,
    session_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Ask the local model for command proposals. Never executes anything."""
    if not isinstance(prompt, str) or not prompt.strip():
        raise TerminalError("Describe what you want to do first.", 400, "invalid_prompt")
    prompt = prompt.strip()
    if len(prompt) > 2000:
        raise TerminalError("Request is too long (max 2000 characters).", 400, "invalid_prompt")
    if "\x00" in prompt:
        raise TerminalError("Request contains invalid characters.", 400, "invalid_prompt")

    resolved_shell = shell or "powershell"
    resolved_cwd_text = cwd
    if session_id:
        from app.services import terminal_sessions

        session = terminal_sessions.manager.get_session_public(session_id)
        if shell is None:
            resolved_shell = session["shell"]
        if not cwd:
            resolved_cwd_text = session["cwd"]

    spec = get_shell_spec(resolved_shell)
    resolved_cwd, matched_root = resolve_workspace_cwd(resolved_cwd_text)

    user_prompt = (
        f"Shell: {spec.id} ({spec.label})\n"
        f"Working directory: {resolved_cwd}\n"
        f"Workspace root: {matched_root}\n"
        f"Request: {prompt}"
    )
    result = await _ollama_json_call(_PROPOSE_SYSTEM_PROMPT, user_prompt)
    parsed = result["parsed"]
    explanation_raw = parsed.get("explanation")
    explanation = (
        explanation_raw.strip()[:2000]
        if isinstance(explanation_raw, str)
        else "Proposed by the local model; review every command before approval."
    )
    proposals = _clean_proposals(parsed.get("commands"), spec.id)

    _audit_ai(
        "ai_proposed",
        f"AI proposed {len(proposals)} command(s) for {spec.id} in {resolved_cwd}",
        {
            "model": result["model"],
            "shell": spec.id,
            "cwd": str(resolved_cwd),
            "prompt_chars": len(prompt),
            "proposals": [
                {"risk_level": p["risk_level"], "forbidden": p["forbidden"]}
                for p in proposals
            ],
        },
    )
    return {
        "model": result["model"],
        "shell": spec.id,
        "cwd": str(resolved_cwd),
        "explanation": explanation,
        "proposals": proposals,
        "executed": False,
        "note": "Proposals are not executed. Submit a command to the approval queue, then approve it explicitly.",
    }


async def diagnose_approval(approval_id: int) -> Dict[str, Any]:
    """Ask the local model to diagnose a recorded gateway execution."""
    record = terminal_repo.get_approval(approval_id)
    if record is None:
        raise TerminalError("Approval request not found.", 404, "approval_not_found")
    if not record.get("executed_at") or record.get("status") not in (
        "executed",
        "failed",
        "cancelled",
    ):
        raise TerminalError(
            "Only an executed, failed or cancelled request can be diagnosed.",
            400,
            "approval_not_executed",
        )
    output_text = (record.get("output") or "").strip()
    error_text = (record.get("error") or "").strip()
    if not output_text and not error_text:
        raise TerminalError(
            "No captured output or error is recorded for this request.",
            400,
            "no_output",
        )
    user_prompt = (
        f"Shell: {record['shell']}\n"
        f"Working directory: {record['workspace_root']}\n"
        f"Approved command: {record['command']}\n"
        f"Status: {record['status']}\n"
        f"Exit code: {record.get('exit_code')}\n"
        f"Gateway error: {truncate_text(error_text, 1000) or 'none'}\n"
        f"Captured output (may be truncated):\n{truncate_text(output_text, 5000) or '(empty)'}"
    )
    result = await _ollama_json_call(_DIAGNOSE_SYSTEM_PROMPT, user_prompt)
    parsed = result["parsed"]
    diagnosis_raw = parsed.get("diagnosis")
    if not isinstance(diagnosis_raw, str) or not diagnosis_raw.strip():
        raise TerminalError(
            "The local model did not return a usable diagnosis. Try again.",
            502,
            "ai_invalid_response",
        )
    diagnosis = diagnosis_raw.strip()[:3000]
    suggestions: List[Dict[str, Any]] = []
    raw_suggestions = parsed.get("suggestions")
    if isinstance(raw_suggestions, list):
        for item in raw_suggestions[:MAX_PROPOSALS]:
            if not isinstance(item, dict):
                continue
            command = item.get("command")
            if not isinstance(command, str):
                continue
            command = command.strip()
            if not command or len(command) > 2000 or "\x00" in command:
                continue
            rationale = item.get("rationale")
            rationale = rationale.strip()[:400] if isinstance(rationale, str) else ""
            decision = classify_command(command)
            suggestions.append(
                {
                    "command": command,
                    "rationale": rationale,
                    "risk_level": decision.risk_level,
                    "risk_reasons": decision.reasons,
                    "forbidden": decision.forbidden,
                    "requires_approval": True,
                }
            )
    _audit_ai(
        "ai_diagnosed",
        f"AI diagnosed approval #{approval_id} ({record['status']}, exit code {record.get('exit_code')})",
        {
            "approval_id": approval_id,
            "model": result["model"],
            "suggestion_count": len(suggestions),
        },
    )
    return {
        "approval_id": approval_id,
        "model": result["model"],
        "diagnosis": diagnosis,
        "suggestions": suggestions,
        "based_on_status": record["status"],
        "exit_code": record.get("exit_code"),
        "note": "Suggestions are not executed; submit one to the approval queue to review and approve it.",
    }
