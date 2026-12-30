"""Compatibility classification for ARTEX capabilities inside elevyn.log.

Classifications:
  A - Directly reusable (vendored source runs as-is via Docker)
  B - Adaptable with an adapter (needs the Python integration layer)
  C - Requires a separate service (already separate: ARTEX processes)
  D - Already exists in ELEVYN.LOG (do not duplicate)
  E - Incompatible (not integrated; documented reason)
  F - Requires additional infrastructure (e.g. Ghidra, Android tooling)
  G - Requires security redesign before any enablement
"""

from __future__ import annotations

CAPABILITIES: list[dict[str, str]] = [
    {"capability": "Autonomous task planning", "classification": "C", "notes": "ARTEX planner service runs in its own process; elevyn orchestrator remains for local jobs"},
    {"capability": "Planner/worker agents", "classification": "C", "notes": "Roles mapped via permissions.map_role; execution stays inside ARTEX"},
    {"capability": "Intent decomposition & dispatch", "classification": "C", "notes": "ARTEX exploration/intents APIs"},
    {"capability": "Worker execution (sandbox runner)", "classification": "C", "notes": "artex-runner + worker images; token-authenticated loopback service"},
    {"capability": "Multi-round planning / shared context", "classification": "C", "notes": "ARTEX task state in its PostgreSQL database"},
    {"capability": "Asset graph", "classification": "B", "notes": "Sync ARTEX assets into osint_entities via adapter; ARTEX keeps its own graph"},
    {"capability": "Exploration graph", "classification": "B", "notes": "Sync intents/facts/findings into osint_observations/relationships"},
    {"capability": "Graph anchors / coverage graph", "classification": "B", "notes": "Read via ARTEX API once service is reachable; no elevyn-side rewrite"},
    {"capability": "Evidence-backed findings", "classification": "D", "notes": "elevyn Security Center evidence vault already exists; ARTEX findings sync as evidence items"},
    {"capability": "Traffic recording (proxy :8788)", "classification": "C", "notes": "ARTEX intercept proxy is part of its stack; replay requires explicit approval"},
    {"capability": "HTTP request/response evidence", "classification": "B", "notes": "Map traffic records to osint_evidence_items with hashes preserved"},
    {"capability": "Browser extension", "classification": "E", "notes": "Vendored source preserved; extension install is a manual user action, not auto-enabled"},
    {"capability": "Approval gates", "classification": "D", "notes": "elevyn terminal approval gateway + ARTEX approvals both enforced; neither bypasses the other"},
    {"capability": "Scope enforcement / deny rules", "classification": "B", "notes": "enforced in ARTEX (guard) and elevyn OSINT scope fields; adapter checks both"},
    {"capability": "Execution budgets", "classification": "D", "notes": "elevyn Guard tasks already budget turns/tokens/runtime"},
    {"capability": "Tool invocation", "classification": "B", "notes": "ARTEX tools run inside its runner; elevyn registry shows status, does not re-implement"},
    {"capability": "LLM provider profiles & failover", "classification": "B", "notes": "ARTEX llmpool preserved; elevyn providers remain the source of user keys via vault references"},
    {"capability": "Token accounting", "classification": "B", "notes": "ARTEX records usage; adapter surfaces counts, elevyn keeps its own accounting for local jobs"},
    {"capability": "Agent memory / knowledge", "classification": "D", "notes": "elevyn Memory + RAG already exist"},
    {"capability": "Skills", "classification": "B", "notes": "ARTEX skills/ preserved vendored; import into cyber_skills only after per-skill validation (see catalog docs)"},
    {"capability": "MCP integrations", "classification": "D", "notes": "elevyn MCP manager exists; ARTEX MCP bridge/server vendored for its own use"},
    {"capability": "Workspace / projects", "classification": "D", "notes": "elevyn local projects already exist"},
    {"capability": "Findings verification & retesting", "classification": "B", "notes": "ARTEX verify/retest endpoints; elevyn evidence states mirror outcomes"},
    {"capability": "Reports & exports", "classification": "B", "notes": "ARTEX report/ preserved; elevyn exports Security Center/OSINT evidence separately"},
    {"capability": "Task archives", "classification": "C", "notes": "ARTEX archivestore in its PostgreSQL/S3-compatible storage"},
    {"capability": "Asset synchronization", "classification": "B", "notes": "synchronization.plan_sync provides idempotent diffing"},
    {"capability": "Ghidra integration", "classification": "F", "notes": "Needs Ghidra service (docker-compose.ghidra.yml); not started by default"},
    {"capability": "Web search integration", "classification": "G", "notes": "Requires provider keys + SSRF/egress review before enablement"},
    {"capability": "Android surface (adb/companion)", "classification": "F", "notes": "Needs Android devices/emulators; vendored source only"},
    {"capability": "JEPA service", "classification": "F", "notes": "Optional sidecar (docker-compose.jepa.yml); not required for core operation"},
]


def list_capabilities() -> list[dict[str, str]]:
    return list(CAPABILITIES)


def classification_counts() -> dict[str, int]:
    counts: dict[str, int] = {}
    for cap in CAPABILITIES:
        counts[cap["classification"]] = counts.get(cap["classification"], 0) + 1
    return counts
