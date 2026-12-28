"""One-shot execution gateway for human-approved terminal commands.

Only commands that already passed through the approval queue are executed here.
Execution uses fixed shell argument vectors (never ``shell=True``), an approved
workspace cwd, a stripped environment, a hard timeout, bounded output capture
and full process-tree termination. The result is redacted before persistence.
"""

from __future__ import annotations

import locale
import os
import subprocess
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import psutil

from app.services.terminal_policy import (
    build_child_env,
    get_shell_spec,
    redact_secrets,
)


@dataclass
class GatewayResult:
    exit_code: Optional[int]
    output: str
    error: Optional[str]
    timed_out: bool
    cancelled: bool
    truncated: bool
    duration_ms: int


def kill_process_tree(pid: int) -> None:
    """Terminate a process and all descendants (best effort, never raises)."""
    try:
        parent = psutil.Process(pid)
    except (psutil.Error, ValueError):
        return
    children = []
    try:
        children = parent.children(recursive=True)
    except psutil.Error:
        pass
    for child in children:
        try:
            child.kill()
        except psutil.Error:
            pass
    try:
        parent.kill()
    except psutil.Error:
        pass


def _decode_output(raw: bytes) -> str:
    if not raw:
        return ""
    for encoding in ("utf-8", locale.getpreferredencoding(False) or "cp1252", "mbcs", "latin-1"):
        try:
            return raw.decode(encoding)
        except (UnicodeDecodeError, LookupError):
            continue
    return raw.decode("utf-8", errors="replace")


def _creation_flags() -> int:
    if os.name != "nt":
        return 0
    return int(getattr(subprocess, "CREATE_NO_WINDOW", 0)) | int(
        getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    )


def run_oneshot_command(
    command: str,
    shell: str,
    cwd: Path,
    *,
    timeout_seconds: Optional[float] = None,
    output_limit_bytes: Optional[int] = None,
    cancel_event: Optional[threading.Event] = None,
    proc_registered=None,
) -> GatewayResult:
    """Run one approved command once and capture real output/exit code.

    ``proc_registered`` is an optional callback invoked with the Popen object so
    another request (cancel) can find and terminate the active process.
    """
    from app.core.config import settings

    spec = get_shell_spec(shell)
    if not spec.one_shot_prefix:
        raise RuntimeError(f"Shell '{shell}' is not available for gateway execution.")

    timeout = float(
        timeout_seconds if timeout_seconds is not None else settings.TERMINAL_COMMAND_TIMEOUT_SECONDS
    )
    limit_bytes = int(
        output_limit_bytes if output_limit_bytes is not None else settings.TERMINAL_MAX_OUTPUT_BYTES
    )
    argv = list(spec.one_shot_prefix) + [command]
    started = time.monotonic()
    cancel_event = cancel_event or threading.Event()
    if cancel_event.is_set():
        return GatewayResult(
            exit_code=None,
            output="",
            error="Execution cancelled by user.",
            timed_out=False,
            cancelled=True,
            truncated=False,
            duration_ms=0,
        )

    try:
        proc = subprocess.Popen(
            argv,
            cwd=str(cwd),
            env=build_child_env(),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            shell=False,
            creationflags=_creation_flags(),
            close_fds=True,
        )
    except OSError as exc:
        raise RuntimeError(f"Could not start command: {exc}") from exc

    if proc_registered is not None:
        proc_registered(proc)

    stdout_buf = bytearray()
    stderr_buf = bytearray()
    total_bytes = 0
    overflow = threading.Event()
    lock = threading.Lock()

    def read_stream(stream, target: bytearray) -> None:
        nonlocal total_bytes
        try:
            while True:
                chunk = stream.read(4096)
                if not chunk:
                    break
                with lock:
                    remaining = max(0, limit_bytes - total_bytes)
                    if remaining > 0:
                        piece = chunk[:remaining]
                        target.extend(piece)
                        total_bytes += len(piece)
                    if len(chunk) > remaining or total_bytes >= limit_bytes:
                        overflow.set()
        except (OSError, ValueError):
            pass
        finally:
            try:
                stream.close()
            except Exception:
                pass

    threads = [
        threading.Thread(target=read_stream, args=(proc.stdout, stdout_buf), daemon=True),
        threading.Thread(target=read_stream, args=(proc.stderr, stderr_buf), daemon=True),
    ]
    for thread in threads:
        thread.start()

    deadline = started + timeout
    timed_out = False
    cancelled = False
    truncated = False

    while True:
        if cancel_event.is_set():
            cancelled = True
            kill_process_tree(proc.pid)
            break
        if overflow.is_set():
            truncated = True
            kill_process_tree(proc.pid)
            break
        if proc.poll() is not None:
            break
        if time.monotonic() >= deadline:
            timed_out = True
            kill_process_tree(proc.pid)
            break
        time.sleep(0.05)

    try:
        proc.wait(timeout=3.0)
    except subprocess.TimeoutExpired:
        kill_process_tree(proc.pid)
        try:
            proc.wait(timeout=2.0)
        except subprocess.TimeoutExpired:
            pass

    for thread in threads:
        thread.join(timeout=2.0)

    # Output beyond the byte budget was never read; if the process ended
    # naturally while producing more than the budget, note truncation.
    if overflow.is_set() and not truncated and not timed_out and not cancelled:
        truncated = True

    duration_ms = int((time.monotonic() - started) * 1000)
    stdout_text = _decode_output(bytes(stdout_buf))
    stderr_text = _decode_output(bytes(stderr_buf))
    combined = stdout_text
    if stderr_text:
        if combined and not combined.endswith("\n"):
            combined += "\n"
        combined += stderr_text

    combined = redact_secrets(combined, limit=40000)
    if truncated:
        combined += "\n...[output truncated at limit]"

    error: Optional[str] = None
    exit_code: Optional[int] = proc.returncode
    if cancelled:
        error = "Execution cancelled by user."
        exit_code = proc.returncode
    elif timed_out:
        error = f"Command timed out after {int(timeout)} seconds and was terminated."
    elif truncated:
        error = "Output limit exceeded; process was terminated."
    elif exit_code not in (0, None):
        error = f"Command exited with code {exit_code}."

    return GatewayResult(
        exit_code=exit_code,
        output=combined,
        error=error,
        timed_out=timed_out,
        cancelled=cancelled,
        truncated=truncated,
        duration_ms=duration_ms,
    )
