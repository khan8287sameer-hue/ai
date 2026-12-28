"""Security permission model for the cybersecurity ecosystem.

Implements strict scope controls for security assessments:

- Target definition with authorized scope
- Excluded targets
- Permitted operations
- Rate limits and execution duration
- Network permission
- Approval state

Default policy: local lab and user-owned assets only. External targets
require explicit authorization. Passive reconnaissance separated from
active testing. Destructive testing disabled by default.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.config import settings
from app.db import repositories


@dataclass
class ScopeDecision:
    """Result of a scope check for a proposed action."""

    allowed: bool
    reason: str
    scope: Optional[str] = None
    requires_approval: bool = False
    risk_level: str = "medium"


@dataclass
class AssessmentContext:
    """Context for a security assessment, including all scope controls."""

    assessment_id: str
    name: str
    domain: str
    target: str
    authorized_scope: str
    excluded_targets: List[str]
    permitted_operations: List[str]
    rate_limit_per_minute: int
    max_duration_seconds: int
    network_permission: bool
    approval_state: str
    status: str
    created_by: str
    created_at: str


class SecurityPermissionModel:
    """Enforces security scope controls for all cybersecurity operations.

    Default policy:
    - Local lab and user-owned assets only
    - External targets require explicit authorization
    - Passive reconnaissance separated from active testing
    - Destructive testing disabled by default
    - No exploitation, credential theft, persistence, evasion,
      unauthorized access, or data exfiltration
    """

    DESTRUCTIVE_OPERATIONS = {
        "format", "delete", "rm", "del", "erase", "shred", "wipe",
        "exploit", "payload", "reverse_shell", "backdoor", "keylogger",
        "credential_theft", "password_spray", "brute_force",
        "persist", "persistence", "evasion", "stealth",
        "exfiltrate", "exfiltration", "data_exfiltration",
    }

    NETWORK_OPERATIONS = {
        "nmap", "masscan", "zmap", "unicornscan", "netcat", "nc",
        "ncat", "hping3", "fierce", "dnsrecon", "dnsmap",
        "amass", "subfinder", "assetfinder", "shodan",
        "censys", "zoomeye", "fofa",
    }

    def __init__(self) -> None:
        self._default_scope: Optional[Dict[str, Any]] = None

    # ------------------------------------------------------------------
    # Default scope policy
    # ------------------------------------------------------------------

    def get_default_scope(self) -> Dict[str, Any]:
        """Return the default security scope policy.

        Loaded from the database if a scope record exists, otherwise
        returns the hardcoded default (local_lab_only).
        """
        if self._default_scope is not None:
            return self._default_scope

        # Try to load from database
        scopes = repositories.list_security_scopes()
        if scopes:
            self._default_scope = scopes[0]
            return self._default_scope

        # Hardcoded default
        self._default_scope = {
            "id": 0,
            "name": "default",
            "description": "Default local-only security scope",
            "default_policy": "local_lab_only",
            "allow_passive_recon": True,
            "allow_active_testing": False,
            "allow_destructive_testing": False,
            "allow_external_targets": False,
            "max_assessment_duration_seconds": 3600,
            "rate_limit_requests_per_minute": 60,
        }
        return self._default_scope

    # ------------------------------------------------------------------
    # Scope validation
    # ------------------------------------------------------------------

    def validate_target(
        self,
        target: str,
        domain: str,
        authorized_scope: str = "local_lab",
        network_permission: bool = False,
        is_active_testing: bool = False,
        is_destructive: bool = False,
    ) -> ScopeDecision:
        """Validate whether a target is authorized for assessment.

        Returns a ScopeDecision indicating whether the action is allowed
        and what approval is needed.
        """
        default = self.get_default_scope()

        # Check for destructive operations
        if is_destructive and not default.get("allow_destructive_testing", False):
            return ScopeDecision(
                allowed=False,
                reason="Destructive testing is disabled by default policy",
                requires_approval=True,
                risk_level="critical",
            )

        # Check for active testing
        if is_active_testing and not default.get("allow_active_testing", False):
            return ScopeDecision(
                allowed=False,
                reason="Active testing requires explicit authorization",
                requires_approval=True,
                risk_level="high",
            )

        # Check network operations
        if network_permission and not default.get("allow_passive_recon", False):
            return ScopeDecision(
                allowed=False,
                reason="Network operations require explicit authorization",
                requires_approval=True,
                risk_level="medium",
            )

        # Check external targets
        if authorized_scope == "authorized_external" and not default.get(
            "allow_external_targets", False
        ):
            return ScopeDecision(
                allowed=False,
                reason="External target scanning requires explicit scope authorization",
                requires_approval=True,
                risk_level="high",
            )

        # Local lab and user-owned assets are allowed by default
        if authorized_scope in ("local_lab", "user_owned"):
            return ScopeDecision(
                allowed=True,
                reason=f"Target '{target}' is within authorized scope '{authorized_scope}'",
                scope=authorized_scope,
                requires_approval=False,
                risk_level="low",
            )

        # Authorized external requires explicit approval
        if authorized_scope == "authorized_external":
            return ScopeDecision(
                allowed=False,
                reason="External target requires explicit approval before scanning",
                scope=authorized_scope,
                requires_approval=True,
                risk_level="medium",
            )

        # Unknown scope - deny by default
        return ScopeDecision(
            allowed=False,
            reason=f"Unknown authorized_scope '{authorized_scope}'",
            requires_approval=True,
            risk_level="critical",
        )

    def is_destructive_operation(self, command: str) -> bool:
        """Check if a command contains destructive operation keywords."""
        cmd_lower = command.lower()
        for op in self.DESTRUCTIVE_OPERATIONS:
            if op in cmd_lower:
                return True
        return False

    def is_network_operation(self, command: str) -> bool:
        """Check if a command contains network operation keywords."""
        cmd_lower = command.lower()
        for op in self.NETWORK_OPERATIONS:
            if op in cmd_lower:
                return True
        return False

    def validate_command(
        self,
        command: str,
        context: AssessmentContext,
    ) -> ScopeDecision:
        """Validate a specific command against the assessment context.

        Checks:
        - Command is not destructive (unless explicitly permitted)
        - Command is not a network operation (unless network_permission)
        - Target is within scope
        - Rate limits are not exceeded
        """
        # Check for destructive operations
        if self.is_destructive_operation(command):
            if not context.permitted_operations or "destructive" not in context.permitted_operations:
                return ScopeDecision(
                    allowed=False,
                    reason="Destructive operation not permitted in this assessment scope",
                    requires_approval=True,
                    risk_level="critical",
                )

        # Check for network operations
        if self.is_network_operation(command):
            if not context.network_permission:
                return ScopeDecision(
                    allowed=False,
                    reason="Network operation requires network permission in assessment scope",
                    requires_approval=True,
                    risk_level="medium",
                )

        # Check target scope
        target_decision = self.validate_target(
            target=context.target,
            domain=context.domain,
            authorized_scope=context.authorized_scope,
            network_permission=context.network_permission,
            is_active_testing=True,
            is_destructive=self.is_destructive_operation(command),
        )
        if not target_decision.allowed:
            return target_decision

        return ScopeDecision(
            allowed=True,
            reason="Command is within assessment scope",
            scope=context.authorized_scope,
            requires_approval=False,
            risk_level="low",
        )

    def check_rate_limit(
        self,
        context: AssessmentContext,
        recent_executions: int,
    ) -> ScopeDecision:
        """Check if the rate limit would be exceeded."""
        if recent_executions >= context.rate_limit_per_minute:
            return ScopeDecision(
                allowed=False,
                reason=f"Rate limit of {context.rate_limit_per_minute} requests/minute exceeded",
                requires_approval=True,
                risk_level="medium",
            )
        return ScopeDecision(
            allowed=True,
            reason="Rate limit not exceeded",
            requires_approval=False,
            risk_level="low",
        )

    def check_duration(
        self,
        context: AssessmentContext,
        elapsed_seconds: float,
    ) -> ScopeDecision:
        """Check if the maximum duration has been exceeded."""
        if elapsed_seconds >= context.max_duration_seconds:
            return ScopeDecision(
                allowed=False,
                reason=f"Maximum assessment duration of {context.max_duration_seconds}s exceeded",
                requires_approval=True,
                risk_level="medium",
            )
        return ScopeDecision(
            allowed=True,
            reason="Duration within limits",
            requires_approval=False,
            risk_level="low",
        )


# Module-level singleton
permission_model = SecurityPermissionModel()


def get_permission_model() -> SecurityPermissionModel:
    """Get the module-level security permission model."""
    return permission_model
