"""Tool Setup Center: curated install plans + approval-gated install requests.

The catalogue's free-text install hints are turned into concrete, copyable
commands for well-known tools. Actually running an install always goes through
the existing terminal approval queue — this service never executes directly.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from app.db.session import get_connection
from app.services import terminal_approvals


# Curated, conservative install plans. Commands are shown to the user and, when
# requested, submitted to the approval queue — never executed automatically.
INSTALL_PLANS: Dict[str, Dict[str, str]] = {
    "bandit": {"manager": "pip", "command": "pip install bandit", "note": "Python security linter (static analysis)."},
    "semgrep": {"manager": "pip", "command": "pip install semgrep", "note": "Multi-language pattern scanner."},
    "gitleaks": {"manager": "winget", "command": "winget install --id Gitleaks.Gitleaks -e", "note": "Secret scanning for git history."},
    "pip-audit": {"manager": "pip", "command": "pip install pip-audit", "note": "Python dependency CVE audit (needs network when run)."},
    "trivy": {"manager": "winget", "command": "winget install --id AquaSecurity.Trivy -e", "note": "Vulnerability scanner for code, configs and containers."},
    "nmap": {"manager": "winget", "command": "winget install --id Insecure.Nmap -e", "note": "Network discovery — use only on systems you own or are authorized to test."},
    "subfinder": {"manager": "go", "command": "go install -v github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest", "note": "Passive subdomain discovery."},
    "httpx": {"manager": "go", "command": "go install -v github.com/projectdiscovery/httpx/cmd/httpx@latest", "note": "Fast HTTP probing toolkit (passive checks are fine; probing needs authorization)."},
    "nuclei": {"manager": "winget", "command": "winget install --id ProjectDiscovery.Nuclei -e", "note": "Template-based vulnerability checks — authorized targets only."},
    "docker": {"manager": "winget", "command": "winget install --id Docker.DockerDesktop -e", "note": "Docker Desktop for sandboxed tool execution."},
    "git": {"manager": "winget", "command": "winget install --id Git.Git -e", "note": "Git version control."},
    "ollama": {"manager": "winget", "command": "winget install --id Ollama.Ollama -e", "note": "Local AI models runtime."},
}


def list_setup_tools() -> List[Dict[str, Any]]:
    conn = get_connection()
    rows = conn.execute(
        """
        SELECT id, name, binary_name, health_status, install_hint, detected_version
        FROM capability_tools ORDER BY name COLLATE NOCASE ASC
        """
    ).fetchall()
    tools: List[Dict[str, Any]] = []
    for row in rows:
        record = dict(row)
        plan = INSTALL_PLANS.get(record["id"])
        record["operational"] = record.get("health_status") == "operational"
        record["install_plan"] = plan
        record["install_hint"] = record.get("install_hint") or ""
        tools.append(record)
    return tools


def get_install_plan(tool_id: str) -> Optional[Dict[str, str]]:
    return INSTALL_PLANS.get(tool_id)


def request_install(tool_id: str) -> Dict[str, Any]:
    """Submit the curated install command to the human approval queue."""
    plan = INSTALL_PLANS.get(tool_id)
    if plan is None:
        raise ValueError(
            "No curated install plan for this tool yet. Follow its install hint manually, "
            "then use Refresh Detection on the Tools page."
        )
    approval = terminal_approvals.create_approval(
        command=plan["command"],
        rationale=f"Tool Setup Center: install {tool_id} ({plan['note']})",
        source="ai",
    )
    return {"tool_id": tool_id, "command": plan["command"], "approval": approval}
