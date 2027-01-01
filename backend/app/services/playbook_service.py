"""Playbook service: builtin + custom runbooks.

Playbooks are reusable, safe runbooks: checklist/prompt templates rendered to
markdown. They never execute automatically; rendering produces a markdown
runbook plus the compiled steps for the user to follow manually.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any

from app.db.session import get_connection, transaction

BUILTIN_PLAYBOOKS: list[dict] = [
    {
        "name": "Local Repository Security Review",
        "category": "security",
        "description": (
            "Review the security posture of a local repository: register the "
            "project, detect installed tools, run offline scanners, optionally "
            "run network dependency audits with explicit consent, promote "
            "verified findings to the Security Center evidence vault, and "
            "export a report."
        ),
        "inputs": [
            {"key": "project_path", "label": "Project path", "type": "path", "required": True, "default": ""},
            {"key": "scope_notes", "label": "Scope notes", "type": "text", "required": False, "default": ""},
        ],
        "steps": [
            {"title": "Register and validate the project in Projects", "description": "Register {{project_path}} as a local project and confirm it is readable and inside an approved workspace root.", "optional": False},
            {"title": "Detect installed code audit tools", "description": "Check PATH for semgrep, bandit, gitleaks, pip-audit, trivy, git and note which are available.", "optional": False},
            {"title": "Run offline security tools via approved scan", "description": "Run available offline scanners (bandit, semgrep, gitleaks) against {{project_path}} through the approval gateway; record raw outputs.", "optional": False},
            {"title": "Optionally enable network dependency audit", "description": "Only with explicit consent, run pip-audit / npm audit for the project's package manager; otherwise skip network steps.", "optional": True},
            {"title": "Review findings and promote verified ones", "description": "Triangulate scanner output, mark false positives, promote verified findings to the Security Center evidence vault.", "optional": False},
            {"title": "Export report", "description": "Export a markdown/JSON security review report for {{project_path}} covering scope, tools used, findings and remediation notes.", "optional": False},
        ],
    },
    {
        "name": "Dependency & Supply Chain Review",
        "category": "security",
        "description": (
            "Review dependencies and supply chain risk: verify the lockfile, "
            "run npm audit / pip-audit only when network access is approved, "
            "review CVEs and fix versions, and log evidence."
        ),
        "inputs": [
            {"key": "package_manager", "label": "Package manager", "type": "select", "required": True, "default": "auto", "options": ["auto", "npm", "pip"]},
            {"key": "allow_network", "label": "Allow network audit", "type": "select", "required": True, "default": "no", "options": ["no", "yes"]},
        ],
        "steps": [
            {"title": "Verify lockfile present and committed", "description": "Confirm package-lock.json (npm) or requirements.txt / poetry.lock (pip) exists and is tracked in Git.", "optional": False},
            {"title": "Run dependency audit (network only if approved)", "description": "Run npm audit or pip-audit only when {{allow_network}} is yes; otherwise record that network audit was skipped by policy.", "optional": False},
            {"title": "Review CVEs and fix versions", "description": "List affected packages, severity, and available fixed versions; flag any critical CVEs without a fix.", "optional": False},
            {"title": "Log evidence", "description": "Record audit output and decisions in the Security Center evidence vault as supply-chain evidence.", "optional": False},
        ],
    },
    {
        "name": "Knowledge Base Digest",
        "category": "research",
        "description": (
            "Produce a digest of a topic from the Knowledge Base: ingest "
            "source documents, rebuild the index, run semantic search, and "
            "summarize with citations."
        ),
        "inputs": [
            {"key": "topic", "label": "Topic", "type": "text", "required": True, "default": ""},
        ],
        "steps": [
            {"title": "Ingest or upload source documents", "description": "Add source documents on {{topic}} to the Knowledge Base.", "optional": False},
            {"title": "Rebuild the search index", "description": "Rebuild the hybrid (keyword + vector) index so newly ingested documents are searchable.", "optional": False},
            {"title": "Semantic search for the topic", "description": "Run semantic search for {{topic}} and collect the top results with document references.", "optional": False},
            {"title": "Summarize with citations", "description": "Write a short digest summarizing findings, citing each source document by title and section.", "optional": False},
        ],
    },
    {
        "name": "Full Website Recon (Passive Only)",
        "category": "security",
        "description": (
            "Beginner-safe passive reconnaissance of a domain you own or are "
            "authorized to assess: DNS, TLS certificate, HTTP security headers, "
            "public certificate-transparency subdomains — then a plain-language report."
        ),
        "inputs": [
            {"key": "domain", "label": "Domain (you own or are authorized)", "type": "text", "required": True, "default": ""},
        ],
        "steps": [
            {"title": "Confirm authorization", "description": "Confirm you own {{domain}} or have written permission to assess it. Passive checks only — no probing.", "optional": False},
            {"title": "Run the Safe Check", "description": "Run Safe Checks → Domain Check on {{domain}} (DNS, certificate, security headers).", "optional": False},
            {"title": "Review subdomains from public sources", "description": "Open OSINT for {{domain}} and review certificate-transparency subdomains; note anything unexpected.", "optional": False},
            {"title": "Track changes", "description": "Add {{domain}} to Monitoring so DNS/certificate changes alert you automatically.", "optional": True},
            {"title": "Export the report", "description": "Export the branded report and fix findings in severity order.", "optional": False},
        ],
    },
    {
        "name": "Repo Security Sweep",
        "category": "security",
        "description": (
            "One-pass security sweep of a local repository: secret-leak scan, "
            "dependency audit (network only with consent), offline SAST with "
            "installed scanners, then verified findings into a report."
        ),
        "inputs": [
            {"key": "project_path", "label": "Project path", "type": "path", "required": True, "default": ""},
            {"key": "allow_network", "label": "Allow network audit", "type": "select", "required": True, "default": "no", "options": ["no", "yes"]},
        ],
        "steps": [
            {"title": "Secret scan", "description": "Run Safe Checks → Secret Scan on {{project_path}} and rotate anything found.", "optional": False},
            {"title": "Offline code audit", "description": "Run Code Audit on {{project_path}}; tools run only if installed (see Tool Setup Center).", "optional": False},
            {"title": "Dependency audit (optional network)", "description": "Only if {{allow_network}} is yes, run pip-audit / npm audit through the approval gateway.", "optional": True},
            {"title": "Triage findings", "description": "Mark false positives, promote verified findings, link them to a Case.", "optional": False},
            {"title": "Export sweep report", "description": "Export the report with score, MITRE mapping and fix order.", "optional": False},
        ],
    },
    {
        "name": "New Project Launch Checklist",
        "category": "security",
        "description": (
            "Pre-launch security checklist for a new project: secrets hygiene, "
            ".env handling, dependency CVEs, security headers, backups and "
            "monitoring registration before anything goes public."
        ),
        "inputs": [
            {"key": "project_path", "label": "Project path", "type": "path", "required": True, "default": ""},
            {"key": "domain", "label": "Production domain (optional)", "type": "text", "required": False, "default": ""},
        ],
        "steps": [
            {"title": "Secrets and .env hygiene", "description": "Confirm no real secrets in {{project_path}} source, .env is git-ignored, and sample values only in .env.example.", "optional": False},
            {"title": "Backup point", "description": "Create a verified backup (Settings → Backup & Recovery) before launch.", "optional": False},
            {"title": "Dependency check", "description": "Run the dependency audit for {{project_path}} and fix critical CVEs.", "optional": False},
            {"title": "HTTPS + headers (if domain given)", "description": "Run Safe Checks on {{domain}}: valid certificate and security headers present.", "optional": True},
            {"title": "Register monitoring", "description": "Add {{domain}} or {{project_path}} to Monitoring for change alerts.", "optional": True},
            {"title": "Launch report", "description": "Export the launch checklist report with the security score.", "optional": False},
        ],
    },
]


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_json(raw: Any, default: Any) -> Any:
    if isinstance(raw, (list, dict)):
        return raw
    if not isinstance(raw, str):
        return default
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return default


def _row_to_dict(row) -> dict | None:
    if row is None:
        return None
    return {key: row[key] for key in row.keys()}


def ensure_builtin_playbooks() -> None:
    """Insert builtin playbooks if they do not already exist (keyed by name + is_builtin)."""
    with transaction() as conn:
        existing = {
            row["name"]
            for row in conn.execute(
                "SELECT name FROM playbooks WHERE is_builtin = 1"
            ).fetchall()
        }
        now = _utc_now()
        for pb in BUILTIN_PLAYBOOKS:
            if pb["name"] in existing:
                continue
            conn.execute(
                """
                INSERT INTO playbooks
                    (name, description, category, inputs, steps, is_builtin, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 1, ?, ?)
                """,
                (
                    pb["name"],
                    pb["description"],
                    pb["category"],
                    json.dumps(pb["inputs"]),
                    json.dumps(pb["steps"]),
                    now,
                    now,
                ),
            )


def list_playbooks(include_builtin: bool = True) -> list[dict]:
    conn = get_connection()
    if include_builtin:
        rows = conn.execute(
            "SELECT * FROM playbooks ORDER BY is_builtin DESC, name COLLATE NOCASE ASC"
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM playbooks WHERE is_builtin = 0 ORDER BY name COLLATE NOCASE ASC"
        ).fetchall()
    return [_serialize(row) for row in rows]


def get_playbook(playbook_id: int) -> dict | None:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM playbooks WHERE id = ?", (playbook_id,)
    ).fetchone()
    return _serialize(row) if row is not None else None


def create_playbook(payload: dict) -> dict:
    name = (payload.get("name") or "").strip()
    if not name:
        raise ValueError("Playbook name is required.")
    description = (payload.get("description") or "").strip()
    category = (payload.get("category") or "general").strip()
    inputs = payload.get("inputs") or []
    steps = payload.get("steps") or []
    if not isinstance(steps, list) or len(steps) == 0:
        raise ValueError("At least one step is required.")
    if not isinstance(inputs, list):
        raise ValueError("inputs must be a list.")
    now = _utc_now()
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO playbooks
                (name, description, category, inputs, steps, is_builtin, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 0, ?, ?)
            """,
            (
                name,
                description,
                category,
                json.dumps(inputs),
                json.dumps(steps),
                now,
                now,
            ),
        )
        playbook_id = cur.lastrowid
    return get_playbook(int(playbook_id))  # type: ignore[arg-type]


def update_playbook(playbook_id: int, payload: dict) -> dict | None:
    existing = get_playbook(playbook_id)
    if existing is None:
        return None
    if existing.get("is_builtin"):
        raise ValueError("Built-in playbooks are read-only.")

    fields: list[str] = []
    values: list[Any] = []
    if "name" in payload:
        name = (payload.get("name") or "").strip()
        if not name:
            raise ValueError("Playbook name is required.")
        fields.append("name = ?")
        values.append(name)
    if "description" in payload:
        fields.append("description = ?")
        values.append(str(payload.get("description") or ""))
    if "category" in payload:
        fields.append("category = ?")
        values.append(str(payload.get("category") or "general"))
    if "inputs" in payload:
        if not isinstance(payload["inputs"], list):
            raise ValueError("inputs must be a list.")
        fields.append("inputs = ?")
        values.append(json.dumps(payload["inputs"]))
    if "steps" in payload:
        steps = payload["steps"]
        if not isinstance(steps, list) or len(steps) == 0:
            raise ValueError("At least one step is required.")
        fields.append("steps = ?")
        values.append(json.dumps(steps))
    if not fields:
        return existing
    fields.append("updated_at = ?")
    values.append(_utc_now())
    values.append(playbook_id)
    with transaction() as conn:
        conn.execute(
            f"UPDATE playbooks SET {', '.join(fields)} WHERE id = ?", values
        )
    return get_playbook(playbook_id)


def delete_playbook(playbook_id: int) -> bool:
    existing = get_playbook(playbook_id)
    if existing is None:
        return False
    if existing.get("is_builtin"):
        raise ValueError("Built-in playbooks are read-only.")
    with transaction() as conn:
        conn.execute("DELETE FROM playbooks WHERE id = ?", (playbook_id,))
    return True


def _serialize(row) -> dict:
    if row is None:
        return None
    result = _row_to_dict(row)
    result["is_builtin"] = bool(result.get("is_builtin"))
    result["inputs"] = _parse_json(result.get("inputs"), [])
    result["steps"] = _parse_json(result.get("steps"), [])
    return result


def render_playbook(playbook_id: int, inputs: dict[str, str]) -> dict:
    """Render a playbook to markdown runbook.

    Validates required inputs are non-empty, substitutes {{key}} placeholders
    in step titles/descriptions, and returns markdown + compiled_steps. Never
    executes anything.
    """
    playbook = get_playbook(playbook_id)
    if playbook is None:
        raise ValueError("Playbook not found.")

    schema_inputs = playbook.get("inputs") or []
    provided = dict(inputs or {})

    missing: list[str] = []
    for inp in schema_inputs:
        if not isinstance(inp, dict):
            continue
        if inp.get("required") and not str(provided.get(inp.get("key", ""), "")).strip():
            missing.append(str(inp.get("key", "")))
    if missing:
        raise ValueError(
            "Missing required inputs: " + ", ".join(missing)
        )

    def substitute(text: str) -> str:
        if not isinstance(text, str):
            return text
        def replacer(match):
            key = match.group(1)
            return str(provided.get(key, match.group(0)))
        return re.sub(r"\{\{([a-zA-Z0-9_]+)\}\}", replacer, text)

    compiled_steps: list[dict] = []
    for index, step in enumerate(playbook.get("steps") or [], start=1):
        compiled_steps.append({
            "number": index,
            "title": substitute(step.get("title", "")),
            "description": substitute(step.get("description", "")),
            "optional": bool(step.get("optional")),
        })

    lines: list[str] = []
    lines.append(f"# {playbook['name']}")
    lines.append("")
    lines.append(f"> Category: {playbook.get('category', 'general')}")
    if playbook.get("description"):
        lines.append("")
        lines.append(playbook["description"])
    lines.append("")
    lines.append("> **Runbook only.** These steps are a checklist / prompt template. ")
    lines.append("> They are **not executed automatically** by elevyn.log. Follow ")
    lines.append("> each step manually and apply your own judgment.")
    lines.append("")
    lines.append("## Inputs")
    lines.append("")
    if schema_inputs:
        lines.append("| Key | Type | Required | Value |")
        lines.append("| --- | ---- | -------- | ----- |")
        for inp in schema_inputs:
            key = str(inp.get("key", ""))
            itype = str(inp.get("type", "text"))
            required = "Yes" if inp.get("required") else "No"
            value = str(provided.get(key, inp.get("default", "")))
            lines.append(f"| {key} | {itype} | {required} | {value} |")
    else:
        lines.append("_No inputs defined._")
    lines.append("")
    lines.append("## Steps")
    lines.append("")
    for step in compiled_steps:
        marker = "(optional)" if step["optional"] else ""
        lines.append(f"### {step['number']}. {step['title']} {marker}".strip())
        lines.append("")
        desc = step.get("description") or ""
        if desc:
            lines.append(desc)
            lines.append("")
        lines.append("- [ ] Done")
        lines.append("")
    lines.append("---")
    lines.append("")
    lines.append("_Generated by elevyn.log Playbooks. Review each step before acting._")

    return {
        "playbook_id": playbook_id,
        "name": playbook["name"],
        "markdown": "\n".join(lines),
        "compiled_steps": compiled_steps,
    }
