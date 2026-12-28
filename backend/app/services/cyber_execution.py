"""Cybersecurity tool execution adapters.

Provides isolated execution of cybersecurity tools through different backends:

1. **PowerShell adapter** — runs PowerShell commands via subprocess
2. **Docker adapter** — runs tools in Docker containers (if Docker available)
3. **Windows Sandbox adapter** — Windows Sandbox (detected, not auto-executed)
4. **Direct adapter** — runs commands directly (least isolated)

Each adapter returns a standardized ExecutionResult with real output, exit
code, and timing. Nothing is simulated.
"""

from __future__ import annotations

import subprocess
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.config import settings


@dataclass
class ExecutionResult:
    """Result of executing a command through an adapter."""

    command: str
    adapter: str
    status: str  # "completed", "error", "timeout", "cancelled"
    exit_code: Optional[int]
    output: str
    error_output: Optional[str]
    execution_time_ms: int
    isolation_level: str  # "application", "windows_sandbox", "docker", "vm", "none"
    timestamp: str


class ToolAdapter(ABC):
    """Abstract base for tool execution adapters."""

    @abstractmethod
    def is_available(self) -> bool:
        """Return True if this adapter can execute on the current host."""

    @abstractmethod
    def execute(
        self,
        command: str,
        timeout_seconds: int = 30,
        cwd: Optional[str] = None,
        env: Optional[Dict[str, str]] = None,
    ) -> ExecutionResult:
        """Execute a command and return the result."""


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class PowerShellAdapter(ToolAdapter):
    """Executes PowerShell commands via subprocess.

    Isolation level: "application" — runs with the current user token.
    Not an OS sandbox. Requires explicit human approval for destructive ops.
    """

    name = "powershell"
    isolation_level = "application"

    def is_available(self) -> bool:
        import shutil

        return shutil.which("powershell.exe") is not None or shutil.which("pwsh") is not None

    def execute(
        self,
        command: str,
        timeout_seconds: int = 30,
        cwd: Optional[str] = None,
        env: Optional[Dict[str, str]] = None,
    ) -> ExecutionResult:
        import time as _time

        started = _time.monotonic()

        # Use PowerShell -Command to execute the command
        ps_command = command if command.lower().startswith("powershell") else f'powershell -Command "{command}"'

        try:
            result = subprocess.run(
                ps_command,
                shell=True,
                capture_output=True,
                text=True,
                timeout=timeout_seconds,
                cwd=cwd,
                env=env,
                creationflags=int(getattr(subprocess, "CREATE_NO_WINDOW", 0)),
            )
            elapsed = int((_time.monotonic() - started) * 1000)
            status = (
                "completed"
                if result.returncode == 0
                else ("timeout" if result.returncode < 0 else "completed")
            )
            return ExecutionResult(
                command=command,
                adapter=self.name,
                status=status,
                exit_code=result.returncode,
                output=result.stdout,
                error_output=result.stderr or None,
                execution_time_ms=elapsed,
                isolation_level=self.isolation_level,
                timestamp=_utc_now_iso(),
            )
        except subprocess.TimeoutExpired:
            elapsed = int((_time.monotonic() - started) * 1000)
            return ExecutionResult(
                command=command,
                adapter=self.name,
                status="timeout",
                exit_code=None,
                output="",
                error_output=f"Command timed out after {timeout_seconds}s",
                execution_time_ms=elapsed,
                isolation_level=self.isolation_level,
                timestamp=_utc_now_iso(),
            )
        except (OSError, subprocess.SubprocessError) as exc:
            elapsed = int((_time.monotonic() - started) * 1000)
            return ExecutionResult(
                command=command,
                adapter=self.name,
                status="error",
                exit_code=None,
                output="",
                error_output=str(exc),
                execution_time_ms=elapsed,
                isolation_level=self.isolation_level,
                timestamp=_utc_now_iso(),
            )


class DockerAdapter(ToolAdapter):
    """Executes tools in Docker containers.

    Isolation level: "docker" — container provides process and filesystem
    isolation. Requires Docker Desktop/Engine to be installed and running.
    """

    name = "docker"
    isolation_level = "docker"

    def is_available(self) -> bool:
        import shutil

        if shutil.which("docker") is None:
            return False
        try:
            result = subprocess.run(
                ["docker", "--version"],
                capture_output=True,
                text=True,
                timeout=5.0,
                creationflags=int(getattr(subprocess, "CREATE_NO_WINDOW", 0)),
            )
            return result.returncode == 0
        except (subprocess.TimeoutExpired, OSError, subprocess.SubprocessError):
            return False

    def execute(
        self,
        command: str,
        timeout_seconds: int = 30,
        cwd: Optional[str] = None,
        env: Optional[Dict[str, str]] = None,
    ) -> ExecutionResult:
        import time as _time

        started = _time.monotonic()

        parts = command.strip().split()
        if not parts:
            return ExecutionResult(
                command=command,
                adapter=self.name,
                status="error",
                exit_code=None,
                output="",
                error_output="Empty command",
                execution_time_ms=0,
                isolation_level=self.isolation_level,
                timestamp=_utc_now_iso(),
            )

        image = parts[0]
        args = parts[1:]

        cmd = ["docker", "run", "--rm"]
        if timeout_seconds:
            cmd.extend(["--timeout", str(timeout_seconds * 1000)])
        cmd.extend([image] + args)

        try:
            result = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=timeout_seconds + 5,
                cwd=cwd,
                env=env,
                creationflags=int(getattr(subprocess, "CREATE_NO_WINDOW", 0)),
            )
            elapsed = int((_time.monotonic() - started) * 1000)
            status = (
                "completed"
                if result.returncode == 0
                else ("timeout" if result.returncode < 0 else "error")
            )
            return ExecutionResult(
                command=command,
                adapter=self.name,
                status=status,
                exit_code=result.returncode,
                output=result.stdout,
                error_output=result.stderr or None,
                execution_time_ms=elapsed,
                isolation_level=self.isolation_level,
                timestamp=_utc_now_iso(),
            )
        except subprocess.TimeoutExpired:
            elapsed = int((_time.monotonic() - started) * 1000)
            return ExecutionResult(
                command=command,
                adapter=self.name,
                status="timeout",
                exit_code=None,
                output="",
                error_output=f"Command timed out after {timeout_seconds}s",
                execution_time_ms=elapsed,
                isolation_level=self.isolation_level,
                timestamp=_utc_now_iso(),
            )
        except (OSError, subprocess.SubprocessError) as exc:
            elapsed = int((_time.monotonic() - started) * 1000)
            return ExecutionResult(
                command=command,
                adapter=self.name,
                status="error",
                exit_code=None,
                output="",
                error_output=str(exc),
                execution_time_ms=elapsed,
                isolation_level=self.isolation_level,
                timestamp=_utc_now_iso(),
            )


class WindowsSandboxAdapter(ToolAdapter):
    """Windows Sandbox adapter (detected, not auto-executed).

    Isolation level: "windows_sandbox" — full OS-level isolation.
    Requires Windows Sandbox feature enabled (Windows Pro/Enterprise).
    Automated execution not yet implemented — returns an error directing
    users to manual sandbox usage.
    """

    name = "windows_sandbox"
    isolation_level = "windows_sandbox"

    def is_available(self) -> bool:
        import shutil

        if shutil.which("dism.exe") is None:
            return False
        try:
            result = subprocess.run(
                ["dism.exe", "/online", "/get-featureinfo", "/featurename:Containers"],
                capture_output=True,
                text=True,
                timeout=10.0,
                creationflags=int(getattr(subprocess, "CREATE_NO_WINDOW", 0)),
            )
            return "Enabled" in result.stdout
        except (subprocess.TimeoutExpired, OSError, subprocess.SubprocessError):
            return False

    def execute(
        self,
        command: str,
        timeout_seconds: int = 30,
        cwd: Optional[str] = None,
        env: Optional[Dict[str, str]] = None,
    ) -> ExecutionResult:
        import time as _time

        started = _time.monotonic()
        return ExecutionResult(
            command=command,
            adapter=self.name,
            status="error",
            exit_code=None,
            output="",
            error_output=(
                "Windows Sandbox automated execution not yet implemented. "
                "Manual sandbox configuration required."
            ),
            execution_time_ms=int((_time.monotonic() - started) * 1000),
            isolation_level=self.isolation_level,
            timestamp=_utc_now_iso(),
        )


class DirectAdapter(ToolAdapter):
    """Executes commands directly on the host via subprocess.

    Isolation level: "none" — runs with full user privileges.
    Requires explicit human approval. Not suitable for untrusted tools.
    """

    name = "direct"
    isolation_level = "none"

    def is_available(self) -> bool:
        return True

    def execute(
        self,
        command: str,
        timeout_seconds: int = 30,
        cwd: Optional[str] = None,
        env: Optional[Dict[str, str]] = None,
    ) -> ExecutionResult:
        import time as _time

        started = _time.monotonic()

        try:
            result = subprocess.run(
                command,
                shell=True,
                capture_output=True,
                text=True,
                timeout=timeout_seconds,
                cwd=cwd,
                env=env,
                creationflags=int(getattr(subprocess, "CREATE_NO_WINDOW", 0)),
            )
            elapsed = int((_time.monotonic() - started) * 1000)
            status = (
                "completed"
                if result.returncode == 0
                else ("timeout" if result.returncode < 0 else "completed")
            )
            return ExecutionResult(
                command=command,
                adapter=self.name,
                status=status,
                exit_code=result.returncode,
                output=result.stdout,
                error_output=result.stderr or None,
                execution_time_ms=elapsed,
                isolation_level=self.isolation_level,
                timestamp=_utc_now_iso(),
            )
        except subprocess.TimeoutExpired:
            elapsed = int((_time.monotonic() - started) * 1000)
            return ExecutionResult(
                command=command,
                adapter=self.name,
                status="timeout",
                exit_code=None,
                output="",
                error_output=f"Command timed out after {timeout_seconds}s",
                execution_time_ms=elapsed,
                isolation_level=self.isolation_level,
                timestamp=_utc_now_iso(),
            )
        except (OSError, subprocess.SubprocessError) as exc:
            elapsed = int((_time.monotonic() - started) * 1000)
            return ExecutionResult(
                command=command,
                adapter=self.name,
                status="error",
                exit_code=None,
                output="",
                error_output=str(exc),
                execution_time_ms=elapsed,
                isolation_level=self.isolation_level,
                timestamp=_utc_now_iso(),
            )


# Adapter registry
_ADAPTERS: Dict[str, ToolAdapter] = {}


def _register_adapter(adapter: ToolAdapter) -> None:
    _ADAPTERS[adapter.name] = adapter


_register_adapter(PowerShellAdapter())
_register_adapter(DockerAdapter())
_register_adapter(WindowsSandboxAdapter())
_register_adapter(DirectAdapter())


def get_adapter(name: str) -> Optional[ToolAdapter]:
    """Get an execution adapter by name."""
    return _ADAPTERS.get(name)


def list_adapters() -> List[Dict[str, Any]]:
    """List all available execution adapters with their availability."""
    return [
        {
            "name": adapter.name,
            "isolation_level": adapter.isolation_level,
            "available": adapter.is_available(),
        }
        for adapter in _ADAPTERS.values()
    ]


def select_adapter(
    preferred: Optional[str] = None,
    require_isolation: bool = False,
) -> Optional[ToolAdapter]:
    """Select the best available execution adapter.

    If require_isolation is True, prefers docker/windows_sandbox over direct.
    """
    if preferred:
        adapter = _ADAPTERS.get(preferred)
        if adapter and adapter.is_available():
            return adapter
        return None

    if require_isolation:
        for name in ("docker", "windows_sandbox"):
            adapter = _ADAPTERS.get(name)
            if adapter and adapter.is_available():
                return adapter

    for name in ("powershell", "direct"):
        adapter = _ADAPTERS.get(name)
        if adapter and adapter.is_available():
            return adapter

    for adapter in _ADAPTERS.values():
        if adapter.is_available():
            return adapter

    return None


def execute_command(
    command: str,
    adapter_name: Optional[str] = None,
    timeout_seconds: int = 30,
    cwd: Optional[str] = None,
    env: Optional[Dict[str, str]] = None,
    require_isolation: bool = False,
) -> ExecutionResult:
    """Execute a command through the best available adapter."""
    adapter = get_adapter(adapter_name) if adapter_name else None
    if adapter is None:
        adapter = select_adapter(preferred=adapter_name, require_isolation=require_isolation)

    if adapter is None:
        return ExecutionResult(
            command=command,
            adapter="none",
            status="error",
            exit_code=None,
            output="",
            error_output="No execution adapter available",
            execution_time_ms=0,
            isolation_level="none",
            timestamp=_utc_now_iso(),
        )

    return adapter.execute(
        command=command,
        timeout_seconds=timeout_seconds,
        cwd=cwd,
        env=env,
    )
