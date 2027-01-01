"""Security helpers for the Elevyn Integrated Terminal.

Contains cwd validation against approved workspace roots, child environment
stripping, secret redaction, fixed shell specifications and the textual command
policy classifier. This is defence-in-depth, not an OS-level sandbox; see
``docs/INTEGRATED_TERMINAL_SECURITY_REPORT.md`` for the honest limitations.
"""

from __future__ import annotations

import os
import re
import shutil
import sys
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from app.core.config import settings


class TerminalError(Exception):
    """Structured error raised by terminal endpoints."""

    def __init__(
        self,
        message: str,
        status_code: int = 400,
        code: str = "terminal_error",
        details: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code
        self.details = details or {}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def truncate_text(text: str, limit: int = 4000) -> str:
    if len(text) <= limit:
        return text
    return text[: max(0, limit - 24)] + "\n...[truncated]"


# ---------------------------------------------------------------------------
# Secret redaction (applied to every audit summary and persisted output)
# ---------------------------------------------------------------------------

_SECRET_KEYWORDS = (
    r"password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|"
    r"client[_-]?secret|credential|private[_-]?key|"
    r"refresh[_-]?token|session[_-]?id|cookie"
)

_REDACT_PATTERNS: List[Tuple[re.Pattern[str], str]] = [
    # Authorization headers with an optional scheme keep the scheme label but
    # replace the whole credential ("Authorization: Bearer [REDACTED]").
    (
        re.compile(
            r"(?i)\b(authorization)\b(\s*[:=]\s*)((?:(?:bearer|basic|token|digest)\s+)?)"
            r"(\"[^\"]*\"|'[^']*'|[^\s,;]+)"
        ),
        r"\1\2\3[REDACTED]",
    ),
    (
        re.compile(
            rf"(?i)\b({_SECRET_KEYWORDS})\b(\s*[:=]\s*)(\"[^\"]*\"|'[^']*'|[^\s,;]+)"
        ),
        r"\1\2[REDACTED]",
    ),
    (
        re.compile(r"(?i)\b(bearer)\s+[A-Za-z0-9._~+/=-]{8,}"),
        r"\1 [REDACTED]",
    ),
    (
        re.compile(r"(?i)\bset\s+([A-Za-z0-9_]*(?:key|token|secret|pass)[A-Za-z0-9_]*)=([^\s&\"']+)"),
        r"set \1=[REDACTED]",
    ),
    (re.compile(r"\bsk-[A-Za-z0-9_-]{12,}\b"), "[REDACTED_API_KEY]"),
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b"), "[REDACTED_GITHUB_TOKEN]"),
    (re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b"), "[REDACTED_GITHUB_TOKEN]"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "[REDACTED_AWS_KEY]"),
    (re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b"), "[REDACTED_SLACK_TOKEN]"),
    (re.compile(r"\bAIza[0-9A-Za-z_-]{20,}\b"), "[REDACTED_GOOGLE_KEY]"),
    (
        re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b"),
        "[REDACTED_JWT]",
    ),
    (
        re.compile(r"(?i)(https?://[^/\s:@]+:)([^/\s@]+)(@)"),
        r"\1[REDACTED]\3",
    ),
]


def redact_secrets(text: Optional[str], limit: Optional[int] = None) -> str:
    """Redact secret-like values from logs and persisted output."""
    if not text:
        return ""
    redacted = str(text)
    for pattern, replacement in _REDACT_PATTERNS:
        redacted = pattern.sub(replacement, redacted)
    if limit is not None:
        redacted = truncate_text(redacted, limit)
    return redacted


# ---------------------------------------------------------------------------
# Child environment: allowlist only, with a second-layer secret-name filter
# ---------------------------------------------------------------------------

_ENV_ALLOWLIST = {
    "SYSTEMROOT",
    "WINDIR",
    "COMSPEC",
    "PATHEXT",
    "PATH",
    "OS",
    "NUMBER_OF_PROCESSORS",
    "PROCESSOR_ARCHITECTURE",
    "PROCESSOR_IDENTIFIER",
    "SYSTEMDRIVE",
    "HOMEDRIVE",
    "HOMEPATH",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "PROGRAMFILES",
    "PROGRAMFILES(X86)",
    "COMMONPROGRAMFILES",
    "COMMONPROGRAMFILES(X86)",
    "TEMP",
    "TMP",
    "PSMODULEPATH",
}

_SECRET_ENV_WORDS = (
    "KEY",
    "TOKEN",
    "SECRET",
    "PASSWORD",
    "PASSWD",
    "CREDENTIAL",
    "AUTH",
    "COOKIE",
    "SESSION",
    "PRIVATE",
)


def _looks_secret_env_name(name: str) -> bool:
    upper = name.upper()
    return any(word in upper for word in _SECRET_ENV_WORDS)


def build_child_env() -> Dict[str, str]:
    """Build a minimal environment for terminal children.

    Only an allowlist of OS/runtime variables is inherited. Every other
    variable (API keys, tokens, proxy credentials, app secrets) is dropped.
    """
    env: Dict[str, str] = {}
    for key, value in os.environ.items():
        upper = key.upper()
        if upper not in _ENV_ALLOWLIST:
            continue
        if _looks_secret_env_name(upper):
            continue
        env[upper] = value
    env["TERM"] = "xterm-256color"
    env["COLORTERM"] = "truecolor"
    env["ELEVYN_TERMINAL"] = "1"
    return env


# ---------------------------------------------------------------------------
# Approved workspace roots and server-side cwd validation
# ---------------------------------------------------------------------------

def _backend_cwd() -> Path:
    return Path.cwd().resolve()


def get_workspace_roots() -> List[Path]:
    """Resolve configured approved workspace roots.

    The default root ``workspace`` is created if missing. Additional roots can
    be supplied via ``TERMINAL_WORKSPACE_ROOTS`` separated by semicolons. A
    root that cannot be resolved or does not exist is skipped; if no root is
    usable a 500 error is raised rather than falling back to a broader path.
    """
    raw = (settings.TERMINAL_WORKSPACE_ROOTS or "workspace").strip()
    parts = [part.strip() for part in raw.split(";") if part.strip()]
    if not parts:
        parts = ["workspace"]
    roots: List[Path] = []
    base = _backend_cwd()
    for index, part in enumerate(parts):
        expanded = os.path.expandvars(os.path.expanduser(part))
        candidate = Path(expanded)
        if not candidate.is_absolute():
            candidate = base / candidate
        try:
            if index == 0 and not candidate.exists():
                candidate.mkdir(parents=True, exist_ok=True)
            if not candidate.exists() or not candidate.is_dir():
                continue
            resolved = candidate.resolve(strict=True)
        except (OSError, RuntimeError):
            continue
        if resolved not in roots:
            roots.append(resolved)
    if not roots:
        raise TerminalError(
            "No approved terminal workspace root is available.",
            status_code=500,
            code="workspace_unavailable",
        )
    return roots


def get_primary_root() -> Path:
    return get_workspace_roots()[0]


def resolve_workspace_cwd(
    cwd: Optional[str] = None,
    roots: Optional[List[Path]] = None,
) -> Tuple[Path, Path]:
    """Validate a requested cwd and return ``(resolved_cwd, containing_root)``.

    Relative paths are resolved against the primary approved root. The final
    path is resolved through symlinks/junctions (``Path.resolve(strict=True)``)
    and must remain inside one of the approved roots. Traversal sequences and
    symlink escapes are therefore rejected after canonicalisation.
    """
    root_list = roots if roots is not None else get_workspace_roots()
    if not root_list:
        raise TerminalError(
            "No approved terminal workspace root is available.",
            status_code=500,
            code="workspace_unavailable",
        )
    primary = root_list[0]
    if cwd is None or not str(cwd).strip():
        return primary, primary

    raw = str(cwd).strip()
    if "\x00" in raw:
        raise TerminalError("Invalid path.", status_code=400, code="invalid_path")
    if len(raw) > 1024:
        raise TerminalError("Path is too long.", status_code=400, code="invalid_path")

    # Reject device/UNC namespace paths before touching the filesystem.
    lowered = raw.lower()
    if lowered.startswith("\\\\?\\") or lowered.startswith("\\\\.\\"):
        raise TerminalError(
            "Device paths are not permitted.",
            status_code=403,
            code="path_outside_workspace",
        )

    candidate = Path(os.path.expandvars(os.path.expanduser(raw)))
    if not candidate.is_absolute():
        candidate = primary / candidate

    try:
        if not candidate.exists():
            # Resolve parent to detect traversal before reporting not found.
            resolved_parent = candidate.parent.resolve(strict=False)
            if not _is_within_any(resolved_parent, root_list):
                raise TerminalError(
                    "Path resolves outside the approved workspace roots.",
                    status_code=403,
                    code="path_outside_workspace",
                )
            raise TerminalError(
                "Directory does not exist inside the approved workspace.",
                status_code=400,
                code="cwd_not_found",
            )
        resolved = candidate.resolve(strict=True)
    except TerminalError:
        raise
    except (OSError, RuntimeError) as exc:
        raise TerminalError(
            "Directory could not be resolved.",
            status_code=400,
            code="invalid_path",
        ) from exc

    if not resolved.is_dir():
        raise TerminalError(
            "Requested path is not a directory.",
            status_code=400,
            code="not_a_directory",
        )

    matched = _containing_root(resolved, root_list)
    if matched is None:
        raise TerminalError(
            "Path resolves outside the approved workspace roots.",
            status_code=403,
            code="path_outside_workspace",
        )
    return resolved, matched


def _containing_root(path: Path, roots: List[Path]) -> Optional[Path]:
    best: Optional[Path] = None
    for root in roots:
        try:
            path.relative_to(root)
        except ValueError:
            continue
        if best is None or len(str(root)) > len(str(best)):
            best = root
    return best


def _is_within_any(path: Path, roots: List[Path]) -> bool:
    return _containing_root(path, roots) is not None


def list_workspace_directories(cwd: Optional[str] = None) -> Dict[str, Any]:
    """Return directory entries inside an approved workspace location."""
    roots = get_workspace_roots()
    resolved, root = resolve_workspace_cwd(cwd, roots)
    directories: List[Dict[str, str]] = []
    try:
        entries = sorted(resolved.iterdir(), key=lambda p: p.name.lower())
    except OSError as exc:
        raise TerminalError(
            f"Directory could not be listed: {exc}", status_code=400, code="invalid_path"
        ) from exc
    for entry in entries:
        if len(directories) >= 100:
            break
        try:
            if not entry.is_dir():
                continue
            target = entry.resolve(strict=True)
        except (OSError, RuntimeError):
            continue
        if _containing_root(target, roots) is None:
            # Symlink/junction that escapes the workspace: hide it.
            continue
        directories.append(
            {
                "name": entry.name,
                "path": str(target),
                "parent": str(resolved),
            }
        )
    root_summaries = []
    for r in roots:
        try:
            rel = os.path.relpath(resolved, r)
        except ValueError:
            rel = ""
        root_summaries.append({"name": r.name or str(r), "path": str(r)})
    parent: Optional[str] = None
    if resolved != root and resolved.parent != resolved:
        try:
            resolved.parent.relative_to(root)
            parent = str(resolved.parent)
        except ValueError:
            parent = None
    return {
        "cwd": str(resolved),
        "root": str(root),
        "roots": root_summaries,
        "directories": directories,
        "parent": parent,
        "relative": _relative_posix(resolved, root),
    }


def _relative_posix(path: Path, base: Path) -> str:
    try:
        rel = path.relative_to(base)
    except ValueError:
        return "."
    text = rel.as_posix()
    return text if text else "."


# ---------------------------------------------------------------------------
# Fixed shell specifications
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class ShellSpec:
    id: str
    label: str
    description: str
    executable: Optional[str]
    pty_argv: Tuple[str, ...] = field(default_factory=tuple)
    one_shot_prefix: Tuple[str, ...] = field(default_factory=tuple)


def get_shell_specs() -> Dict[str, ShellSpec]:
    """Resolve fixed shell executables and arguments (never user supplied)."""
    if sys.platform == "win32":
        system_root = os.environ.get("SYSTEMROOT", r"C:\Windows")
        ps = shutil.which("powershell.exe") or os.path.join(
            system_root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"
        )
        if not os.path.isfile(ps):
            ps = None
        cmd = os.environ.get("COMSPEC") or os.path.join(
            system_root, "System32", "cmd.exe"
        )
        if not os.path.isfile(cmd):
            cmd = shutil.which("cmd.exe")
        powershell = ShellSpec(
            id="powershell",
            label="Windows PowerShell",
            description="Windows PowerShell 5.1 with -NoLogo -NoProfile.",
            executable=ps,
            pty_argv=(ps, "-NoLogo", "-NoProfile") if ps else (),
            one_shot_prefix=(
                ps,
                "-NoLogo",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
            )
            if ps
            else (),
        )
        cmd_spec = ShellSpec(
            id="cmd",
            label="Command Prompt",
            description="Windows cmd.exe with echo off (/Q).",
            executable=cmd,
            pty_argv=(cmd, "/Q") if cmd else (),
            one_shot_prefix=(cmd, "/Q", "/D", "/C") if cmd else (),
        )
        return {"powershell": powershell, "cmd": cmd_spec}

    # Non-Windows hosts: the PTY/session layer is not enabled, so no shell is
    # advertised as available. One-shot gateway execution is also Windows-only.
    return {
        "powershell": ShellSpec(
            id="powershell",
            label="Windows PowerShell",
            description="Open a session from the elevyn.log backend on Windows.",
            executable=None,
        ),
        "cmd": ShellSpec(
            id="cmd",
            label="Command Prompt",
            description="Open a session from the elevyn.log backend on Windows.",
            executable=None,
        ),
    }


def get_shell_spec(shell: str) -> ShellSpec:
    specs = get_shell_specs()
    spec = specs.get(shell)
    if spec is None:
        raise TerminalError(
            "Unsupported shell. Choose 'powershell' or 'cmd'.",
            status_code=400,
            code="unsupported_shell",
        )
    if not spec.executable:
        raise TerminalError(
            f"{spec.label} is not available on this host.",
            status_code=503,
            code="shell_unavailable",
        )
    return spec


# ---------------------------------------------------------------------------
# Textual command policy classifier
# ---------------------------------------------------------------------------

_FORBIDDEN_SELF_PATTERNS: List[Tuple[re.Pattern[str], str]] = [
    (
        re.compile(r"(?i)(?:^|[\s/\\'\"=])\.env(?:\.|$|[\s/\\'\";])"),
        "Access to elevyn.log environment files (.env) is not permitted from the terminal.",
    ),
    (
        re.compile(r"(?i)\belevyn(?:[_-][a-z0-9]+)*\.(?:db|sqlite3?)\b"),
        "Touching elevyn.log database files is not permitted from the terminal.",
    ),
    (
        re.compile(
            r"(?i)(?:terminal_approvals|terminal_audit_events|terminal_sessions|"
            r"terminal_service|terminal_repo|terminal_policy|/api/terminal|"
            r"app[\\/]+api[\\/]+terminal)"
        ),
        "Modifying or querying elevyn.log approval/security data is not permitted from the terminal.",
    ),
    (
        re.compile(
            r"(?i)\b(?:runas|sudo|gsudo|elevate\.exe|doas|pkexec)\b|"
            r"-verb\s+[\"']?runas\b|"
            r"\bstart-process\b[^\r\n]*-verb\s+[\"']?runas\b"
        ),
        "Privilege elevation is not permitted (no auto elevation; terminals cannot runas/sudo).",
    ),
]

_CRITICAL_PATTERNS: List[Tuple[re.Pattern[str], str]] = [
    (
        re.compile(
            r"(?i)\b(?:format-volume|clear-disk|initialize-disk|remove-partition|diskpart|"
            r"manage-bde|bootrec|bcdedit|vssadmin\s+delete|wbadmin\s+delete)\b|"
            r"\bformat\s+[a-z]:"
        ),
        "Disk, partition or boot configuration operation is critical.",
    ),
    (
        re.compile(
            r"(?i)\b(?:shutdown|restart-computer|stop-computer)\b|"
            r"\bwevtutil\s+(?:cl|clear)\b"
        ),
        "Shutdown, restart or security event-log clearing is critical.",
    ),
    (
        re.compile(
            r"(?i)\b(?:remove-item|ri|rm|del|erase|rmdir|rd|unlink|srm)\b[^\r\n]*"
            r"(?:[a-z]:[\\/]+(?:\s|$|[\"'])|\\windows\b|\\program files\b|"
            r"%systemroot%|\$env:systemroot|/etc\b|/(?:\s|$))"
        ),
        "Recursive or direct deletion of a drive root or system directory is critical.",
    ),
    (
        re.compile(
            r"(?i)\breg(?:\.exe)?\s+(?:delete|restore|load|unload)\s+(?:hklm|hkcr|hku|hkey_local_machine)\b|"
            r"\bregedit\b"
        ),
        "System registry deletion/restore or direct registry editor launch is critical.",
    ),
]

_HIGH_PATTERNS: List[Tuple[re.Pattern[str], str]] = [
    (
        re.compile(
            r"(?i)\b(?:set|new|stop|restart|start|remove|suspend|resume)-service\b|"
            r"\bsc(?:\.exe)?\s+(?:create|delete|config|start|stop|pause|continue|failure|sdset)\b|"
            r"\bschtasks\b|\b(?:register|unregister|set|disable|enable)-scheduledtask\b|"
            r"\bpowercfg\b|\bsetx\b|\bwmic\b|\bwinrm\b|\benable-psremoting\b"
        ),
        "Service, scheduled-task, system-setting or remote-management operation requires approval.",
    ),
    (
        re.compile(
            r"(?i)\bset-executionpolicy\b|\b(?:set|add|remove)-mppreference\b|"
            r"\b(?:new|set|remove|enable|disable)-netfirewallrule\b|"
            r"\bset-netfirewallprofile\b|\bnetsh\b"
        ),
        "Security-policy, firewall or execution-policy change requires approval.",
    ),
    (
        re.compile(
            r"(?i)\b(?:set-itemproperty|new-itemproperty|remove-itemproperty|set-acl|takeown|icacls|cacls)\b"
        ),
        "Registry, permission or ownership modification requires approval.",
    ),
    (
        re.compile(
            r"(?i)\breg(?:\.exe)?\s+(?:add|delete|import)\b|"
            r"\bnet\s+(?:user|localgroup|share|stop|start)\b|"
            r"\b(?:new|remove|set|add|disable|enable)-(?:localuser|localgroup|localgroupmember)\b"
        ),
        "Registry, account, share or service modification requires approval.",
    ),
    (
        re.compile(
            r"(?i)\b(?:stop-process|taskkill|tskill|pkill|killall|kill)\b|"
            r"\bstart-process\b|\bstart-job\b|\bstart-threadjob\b|"
            r"\binvoke-expression\b|\biex\b"
        ),
        "Process termination, process spawning or dynamic code evaluation requires approval.",
    ),
    (
        re.compile(
            r"(?i)\bgit\s+(?:clean|reset\s+--hard)\b|"
            r"\bgit\s+push\b[^\r\n]*(?:--force|-f)\b|\bgit\s+branch\s+-d\b"
        ),
        "Destructive Git operation requires approval.",
    ),
]

_MEDIUM_PATTERNS: List[Tuple[re.Pattern[str], str]] = [
    (
        re.compile(
            r"(?i)\b(?:curl|wget|invoke-webrequest|iwr|invoke-restmethod|irm|"
            r"start-bitstransfer|ssh|scp|sftp|ftp|telnet|nc|ncat|netcat|"
            r"ping|tracert|traceroute|nslookup|resolve-dnsname|test-netconnection|"
            r"test-connection|dig|nmap|arp|gh|winget|choco|scoop\s+(?:install|update)|"
            r"docker\s+(?:pull|push|login|run|search|build))\b"
        ),
        "Network operation requires approval.",
    ),
    (
        re.compile(
            r"(?i)\bgit\s+(?:clone|fetch|pull|push|remote|submodule|ls-remote|send-email)\b|"
            r"\b(?:npm|pnpm|yarn)\s+(?:install|i|add|ci|publish|update|upgrade|link)\b|"
            r"\bnpx\b|\bpnpm\s+dlx\b|\bpip3?\s+install\b|"
            r"\bpython[0-9.]*\s+-m\s+pip\s+install\b"
        ),
        "Package installation, publishing or remote Git operation requires approval.",
    ),
    (
        re.compile(
            r"(?i)\b(?:remove-item|ri|del|erase|rmdir|rd|rm|unlink|clear-content|clc|shred|srm)\b"
        ),
        "File or item deletion requires approval.",
    ),
    (
        re.compile(
            r"(?i)\b(?:set-content|out-file|copy-item|copy|xcopy|robocopy|move-item|"
            r"move|mv|rename-item|ren|rename|tee-object|truncate)\b|"
            # Redirecting to the null device discards output and writes no
            # file, so it is not an overwrite ("> $null", "> nul", "2>$null").
            r"(?<![&>])>(?!>|&|\s*(?:\$null\b|nul\b))"
        ),
        "File overwrite, copy, move, rename or redirection requires approval.",
    ),
]


@dataclass
class PolicyDecision:
    risk_level: str
    reasons: List[str]
    forbidden: bool
    requires_approval: bool

    def as_dict(self) -> Dict[str, Any]:
        return {
            "risk_level": self.risk_level,
            "reasons": list(self.reasons),
            "forbidden": self.forbidden,
            "requires_approval": self.requires_approval,
        }


def classify_command(command: str) -> PolicyDecision:
    """Classify a command string using deterministic textual rules.

    - ``forbidden`` commands (elevation, elevyn.log policy/DB/.env tampering)
      can never run, even with approval.
    - ``low`` and ``medium`` risk commands are allowed directly in a manual
      terminal so normal shell workflows (editing, redirection, file
      operations, history, completion, local tools, network/package commands)
      work without approval friction.
    - ``high`` and ``critical`` commands are gated behind an explicit human
      approval decision in the AI Terminal tab.
    """
    text = " ".join((command or "").split())
    if not text:
        return PolicyDecision("low", [], False, False)

    forbidden_reasons: List[str] = []
    for pattern, reason in _FORBIDDEN_SELF_PATTERNS:
        if pattern.search(text) and reason not in forbidden_reasons:
            forbidden_reasons.append(reason)
    if forbidden_reasons:
        return PolicyDecision("critical", forbidden_reasons, True, True)

    reasons: List[str] = []
    level = "low"
    rank = {"low": 0, "medium": 1, "high": 2, "critical": 3}

    def add(pattern_list: List[Tuple[re.Pattern[str], str]], matched_level: str) -> None:
        nonlocal level
        for pattern, reason in pattern_list:
            if pattern.search(text):
                if reason not in reasons:
                    reasons.append(reason)
                if rank[matched_level] > rank[level]:
                    level = matched_level

    add(_CRITICAL_PATTERNS, "critical")
    if level != "critical":
        add(_HIGH_PATTERNS, "high")
    if level in ("low", "medium"):
        add(_MEDIUM_PATTERNS, "medium")

    return PolicyDecision(level, reasons[:8], False, level in ("high", "critical"))
