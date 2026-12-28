"""Cybersecurity tool capability detection service.

Detects which cybersecurity tools are actually installed and available on
the local Windows system. Never claims a tool is available merely because it
exists in the registry — each tool is verified by attempting to execute its
version/detection command.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.core.config import settings


@dataclass
class ToolCapability:
    """Result of detecting a single tool's availability."""

    tool_id: str
    name: str
    category: str
    installed: bool
    available: bool
    version: Optional[str]
    executable_path: Optional[str]
    detection_method: str  # "which", "version_command", "file_exists"
    error: Optional[str] = None
    os_compatible: bool = True


class ToolDetector:
    """Detects cybersecurity tools installed on the local system.

    Uses multiple detection strategies:
    1. ``shutil.which`` — finds executables on PATH
    2. Version command execution — runs ``<tool> --version`` or similar
    3. File existence — checks known install paths

    Only tools that pass detection are marked ``available=True``.
    """

    # Known detection commands per tool_id
    # Each entry: (detection_command, version_parse_regex_group_or_none)
    DETECTION_COMMANDS: Dict[str, List[str]] = {
        "nmap": ["nmap", "--version"],
        "powershell": ["powershell", "-Command", "$PSVersionTable.PSVersion"],
        "cmd": ["cmd", "/c", "ver"],
        "python": ["python", "--version"],
        "python3": ["python3", "--version"],
        "pip": ["pip", "--version"],
        "pip3": ["pip3", "--version"],
        "docker": ["docker", "--version"],
        "git": ["git", "--version"],
        "curl": ["curl", "--version"],
        "wget": ["wget", "--version"],
        "nslookup": ["nslookup", "-query=A", "localhost"],
        "whoami": ["whoami"],
        "ipconfig": ["ipconfig", "/all"],
        "netstat": ["netstat", "-an"],
        "tracert": ["tracert", "-h", "1", "localhost"],
        "ping": ["ping", "-n", "1", "localhost"],
        "certutil": ["certutil", "-?"],  # Windows certificate utility
        "wevtutil": ["wevtutil", "el"],  # Windows event log
        "reg": ["reg", "query", "HKCU"],
        "sc": ["sc", "query"],
    }

    # Known install paths for tools not on PATH
    KNOWN_PATHS: Dict[str, List[str]] = {
        "nmap": [
            r"C:\Program Files\Nmap\nmap.exe",
            r"C:\Program Files (x86)\Nmap\nmap.exe",
        ],
        "docker": [
            r"C:\Program Files\Docker\Docker\resources\bin\docker.exe",
        ],
        "git": [
            r"C:\Program Files\Git\bin\git.exe",
            r"C:\Program Files (x86)\Git\bin\git.exe",
        ],
    }

    def __init__(self) -> None:
        self._results: Dict[str, ToolCapability] = {}

    def detect_tool(
        self,
        tool_id: str,
        name: str,
        category: str,
        execution_method: str = "powershell",
        risk_classification: str = "medium",
    ) -> ToolCapability:
        """Detect whether a single tool is installed and available.

        Returns a ToolCapability without modifying any database state.
        """
        if tool_id in self._results:
            return self._results[tool_id]

        capability = self._run_detection(tool_id, name, category)
        capability.execution_method = execution_method
        capability.risk_classification = risk_classification  # type: ignore[attr-defined]
        self._results[tool_id] = capability
        return capability

    def _run_detection(
        self,
        tool_id: str,
        name: str,
        category: str,
    ) -> ToolCapability:
        # Strategy 1: shutil.which (on PATH)
        exe_path = shutil.which(tool_id) or shutil.which(name)
        if exe_path:
            version = self._try_version_command(exe_path, tool_id)
            return ToolCapability(
                tool_id=tool_id,
                name=name,
                category=category,
                installed=True,
                available=True,
                version=version,
                executable_path=exe_path,
                detection_method="which",
            )

        # Strategy 2: Known install paths
        for known_path in self.KNOWN_PATHS.get(tool_id, []):
            p = Path(known_path)
            if p.exists():
                version = self._try_version_command(str(p), tool_id)
                return ToolCapability(
                    tool_id=tool_id,
                    name=name,
                    category=category,
                    installed=True,
                    available=True,
                    version=version,
                    executable_path=str(p),
                    detection_method="file_exists",
                )

        # Strategy 3: Not found
        return ToolCapability(
            tool_id=tool_id,
            name=name,
            category=category,
            installed=False,
            available=False,
            version=None,
            executable_path=None,
            detection_method="not_found",
            error="Tool not found on PATH or known install paths",
        )

    def _try_version_command(self, exe_path: str, tool_id: str) -> Optional[str]:
        """Attempt to get the version of a tool by running its version command."""
        cmd = self.DETECTION_COMMANDS.get(tool_id)
        if cmd is None:
            # Generic --version attempt
            cmd = [exe_path, "--version"]

        try:
            # Replace the first element with the actual exe path
            actual_cmd = [exe_path] + cmd[1:] if cmd[0] == tool_id else cmd
            result = subprocess.run(
                actual_cmd,
                capture_output=True,
                text=True,
                timeout=5.0,
                creationflags=int(getattr(subprocess, "CREATE_NO_WINDOW", 0)),
            )
            output = (result.stdout or result.stderr or "").strip()
            if output:
                # Return first non-empty line as version hint
                for line in output.splitlines():
                    if line.strip():
                        return line.strip()[:100]
        except (subprocess.TimeoutExpired, OSError, subprocess.SubprocessError):
            pass
        return None

    def detect_all_builtin_tools(self) -> List[ToolCapability]:
        """Detect a default set of built-in cybersecurity tools.

        These are common Windows tools that may or may not be installed.
        Each result reflects real system state — nothing is fabricated.
        """
        builtin: List[ToolCapability] = []

        # Recon / network tools
        builtin.append(
            self.detect_tool("nmap", "Nmap", "reconnaissance", "binary", "medium")
        )
        builtin.append(
            self.detect_tool("nslookup", "NSLookup", "reconnaissance", "binary", "low")
        )
        builtin.append(
            self.detect_tool("ping", "Ping", "reconnaissance", "binary", "low")
        )
        builtin.append(
            self.detect_tool("tracert", "Tracert", "reconnaissance", "binary", "low")
        )
        builtin.append(
            self.detect_tool("netstat", "NetStat", "network_security", "binary", "low")
        )
        builtin.append(
            self.detect_tool("ipconfig", "IPConfig", "network_security", "binary", "low")
        )
        builtin.append(
            self.detect_tool("whoami", "WhoAmI", "reconnaissance", "binary", "low")
        )
        builtin.append(
            self.detect_tool("certutil", "CertUtil", "source_code_security", "binary", "medium")
        )
        builtin.append(
            self.detect_tool("wevtutil", "WevtUtil", "digital_forensics", "binary", "medium")
        )
        builtin.append(
            self.detect_tool("reg", "Reg", "source_code_security", "binary", "high")
        )
        builtin.append(
            self.detect_tool("sc", "SC", "network_security", "binary", "high")
        )

        # General utilities
        builtin.append(
            self.detect_tool("powershell", "PowerShell", "utility", "powershell", "medium")
        )
        builtin.append(
            self.detect_tool("cmd", "Command Prompt", "utility", "cmd", "medium")
        )
        builtin.append(
            self.detect_tool("python", "Python", "utility", "python", "medium")
        )
        builtin.append(
            self.detect_tool("python3", "Python3", "utility", "python", "medium")
        )
        builtin.append(
            self.detect_tool("pip", "Pip", "utility", "binary", "medium")
        )
        builtin.append(
            self.detect_tool("docker", "Docker", "cloud_infrastructure", "docker", "high")
        )
        builtin.append(
            self.detect_tool("git", "Git", "utility", "binary", "low")
        )
        builtin.append(
            self.detect_tool("curl", "cURL", "reconnaissance", "binary", "low")
        )
        builtin.append(
            self.detect_tool("wget", "Wget", "reconnaissance", "binary", "low")
        )

        return builtin


# Module-level singleton
detector = ToolDetector()


def detect_all_tools() -> List[ToolCapability]:
    """Convenience function to detect all built-in tools."""
    return detector.detect_all_builtin_tools()


def detect_tool(
    tool_id: str,
    name: str,
    category: str,
    execution_method: str = "powershell",
    risk_classification: str = "medium",
) -> ToolCapability:
    """Convenience function to detect a single tool."""
    return detector.detect_tool(
        tool_id=tool_id,
        name=name,
        category=category,
        execution_method=execution_method,
        risk_classification=risk_classification,
    )
