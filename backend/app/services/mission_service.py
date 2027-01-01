"""Agent Mission Mode: goal in plain language -> Case + agent job.

The user states a goal ("check my website"), picks passive/code/full mode, and
the platform creates a Case and starts an orchestrated agent job whose goal
text embeds the safety constraints (passive checks, approval gates, no
fabricated results). Execution itself stays inside the existing orchestrator
and approval gateway.
"""

from __future__ import annotations

from typing import Any, Dict

from app.services import agent_orchestrator, case_service


MODE_INSTRUCTIONS = {
    "passive_recon": (
        "Passive reconnaissance only: public DNS, certificates, HTTP headers and OSINT "
        "observations. No active probing, no exploitation, no credential testing."
    ),
    "code_audit": (
        "Code security review of the target repository/project: registered local scanners "
        "via the approval gateway, secret-leak review, then evidence-backed findings."
    ),
    "full_check": (
        "Full beginner security check: passive domain/headers/certificate review plus "
        "secret-leak scanning of any local project path given. Stop at evidence; "
        "never attempt exploitation."
    ),
}


async def start_mission(goal: str, target: str = "", mode: str = "passive_recon") -> Dict[str, Any]:
    clean_goal = (goal or "").strip()
    if len(clean_goal) < 8:
        raise ValueError("Tell the mission in a sentence (at least 8 characters), e.g. 'Check my website example.com'.")
    if mode not in MODE_INSTRUCTIONS:
        raise ValueError("mode must be passive_recon, code_audit or full_check")
    clean_target = (target or "").strip()[:300]

    case = case_service.create_case(
        title=f"Mission: {clean_goal[:80]}",
        description=f"Mode: {mode}. Target: {clean_target or '(from goal)'}.",
        severity="medium",
        tags=["mission", mode],
    )
    case_service.add_timeline_event(
        case["id"], "mission_started", summary=f"Mission started in {mode} mode for target {clean_target or 'goal text'}."
    )

    composed = (
        f"{clean_goal}\n\n"
        f"Target: {clean_target or '(infer from the goal; ask for clarification in output if missing)'}\n"
        f"Safety rules: {MODE_INSTRUCTIONS[mode]} "
        "All high-risk actions must go through the human approval queue. "
        "Report only verified evidence with sources; say exactly what could not be checked."
    )
    job = await agent_orchestrator.create_job(title=f"Mission: {clean_goal[:60]}", goal=composed)
    case_service.add_case_item(
        case["id"], "job", str(job.get("id", "")),
        f"Agent job #{job.get('id')}", "Mission execution job", {"mode": mode},
    )
    return {"case": case, "job": job, "mode": mode}
