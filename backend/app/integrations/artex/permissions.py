"""Permission and authorization mapping between ARTEX tasks and elevyn.log.

ARTEX has its own permission registry (routes return 403 without a recorded
permission). elevyn.log additionally requires: passive collection by default,
explicit human authorization for active work, and scope checks. These pure
helpers encode the elevyn.log side of that contract so adapters never dispatch
work that elevyn policy would deny.
"""

from __future__ import annotations

ACTIVE_MODES = {"authorized_active", "active"}


def requires_authorization(collection_mode: str) -> bool:
    return (collection_mode or "passive").lower() in ACTIVE_MODES


def can_dispatch(
    *,
    collection_mode: str,
    investigation_authorization_status: str,
    authorization_granted: bool,
) -> tuple[bool, list[str]]:
    """Decide whether a job may be dispatched to ARTEX.

    Passive work may dispatch when the ARTEX service is reachable (checked by
    the caller). Active work additionally requires an authorized investigation
    AND an explicit per-job grant.
    """
    reasons: list[str] = []
    if requires_authorization(collection_mode):
        if investigation_authorization_status != "authorized":
            reasons.append("Investigation is not authorized for active collection")
        if not authorization_granted:
            reasons.append("Per-job authorization has not been granted by a human")
    return (len(reasons) == 0, reasons)


def map_role(artex_role: str) -> str:
    """Map ARTEX agent roles onto elevyn.log orchestration roles."""
    role = (artex_role or "worker").lower()
    mapping = {
        "planner": "planner",
        "worker": "worker",
        "researcher": "researcher",
        "explorer": "security_researcher",
        "verifier": "reviewer",
        "retester": "reviewer",
    }
    return mapping.get(role, "worker")
