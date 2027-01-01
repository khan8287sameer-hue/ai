"""Persistent PTY terminal session manager for the Elevyn Integrated Terminal.

Uses pywinpty (WinPTY backend) on Windows for real PowerShell and CMD sessions.
WinPTY is used instead of ConPTY because it delivers raw Ctrl+C bytes as a real
console interrupt for foreground commands, while ConPTY treats written 0x03 as
plain text. Output is streamed to WebSocket subscribers from a reader thread,
buffered in a bounded in-memory ring, and never simulated. Session metadata and
redacted audit events are persisted in SQLite; raw output is not persisted.
"""

from __future__ import annotations

import asyncio
import logging
import re
import sys
import threading
import time
import uuid
from collections import deque
from dataclasses import dataclass, field
from typing import Any, Deque, Dict, List, Optional, Tuple

from app.core.config import settings
from app.db import terminal_repo
from app.services.terminal_gateway import kill_process_tree
from app.services.terminal_policy import (
    TerminalError,
    build_child_env,
    classify_command,
    get_primary_root,
    get_shell_spec,
    get_shell_specs,
    get_workspace_roots,
    list_workspace_directories,
    redact_secrets,
    resolve_workspace_cwd,
    truncate_text,
    utc_now_iso,
)

try:  # pragma: no cover - platform dependent import
    from winpty import PtyProcess  # type: ignore
    from winpty.enums import Backend as WinPtyBackend  # type: ignore
except Exception:  # pragma: no cover
    PtyProcess = None  # type: ignore
    WinPtyBackend = None  # type: ignore

logger = logging.getLogger(__name__)

MAX_SESSIONS_LIMIT = 32
HOUSEKEEPING_INTERVAL_SECONDS = 1.0
FINALIZED_RETENTION_SECONDS = 90.0
STRIPPED_TAIL_CHARS = 4000

_ANSI_RE = re.compile(
    r"\x1b\[[0-9;?]*[ -/]*[@-~]"
    r"|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)"
    r"|\x1b[PX^_][^\x1b]*(?:\x1b\\|\x07)?"
    r"|\x1b[@-_]"
    r"|[\x00-\x08\x0b\x0c\x0e-\x1a\x1c-\x1f\x7f]"
)


def strip_terminal_codes(text: str) -> str:
    """Remove ANSI/VT escape sequences and non-printable control characters."""
    return _ANSI_RE.sub("", text or "")


@dataclass
class Subscriber:
    loop: asyncio.AbstractEventLoop
    queue: "asyncio.Queue[Dict[str, Any]]"


@dataclass
class TerminalSession:
    id: str
    shell: str
    cwd: str
    workspace_root: str
    proc: Any
    pid: int
    cols: int
    rows: int
    created_at: str
    created_monotonic: float
    lock: threading.RLock = field(default_factory=threading.RLock)
    status: str = "running"
    exit_code: Optional[int] = None
    ended_reason: str = ""
    closed_at: Optional[str] = None
    last_activity_at: str = field(default_factory=utc_now_iso)
    last_activity_monotonic: float = field(default_factory=time.monotonic)
    command_count: int = 0
    output_ring: Deque[str] = field(default_factory=deque)
    output_chars: int = 0
    subscribers: List[Subscriber] = field(default_factory=list)
    line_buffer: List[str] = field(default_factory=list)
    cursor: int = 0
    tainted: bool = False
    esc_pending: str = ""
    finalized: bool = False
    finished_monotonic: float = 0.0
    stop_requested: bool = False
    stop_reason: str = ""
    reader_thread: Optional[threading.Thread] = None
    stripped_tail: str = ""
    stripped_total: int = 0
    command_running: bool = False
    interrupt_clear_len: int = 0


def pty_available() -> bool:
    return sys.platform == "win32" and PtyProcess is not None


def _safe_exitstatus(proc: Any) -> Optional[int]:
    try:
        value = proc.exitstatus
        return int(value) if value is not None else None
    except Exception:
        return None


def _queue_put_latest(queue: "asyncio.Queue[Dict[str, Any]]", message: Dict[str, Any]) -> None:
    if queue.full():
        try:
            queue.get_nowait()
        except asyncio.QueueEmpty:
            pass
    try:
        queue.put_nowait(message)
    except asyncio.QueueFull:
        pass


def _dispatch_subs(subs: List[Subscriber], message: Dict[str, Any]) -> None:
    for sub in list(subs):
        try:
            if not sub.loop.is_closed():
                sub.loop.call_soon_threadsafe(_queue_put_latest, sub.queue, message)
        except RuntimeError:
            # Event loop closed while dispatching; subscriber is gone.
            pass


class TerminalManager:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._sessions: Dict[str, TerminalSession] = {}
        self._housekeeping_stop = threading.Event()
        self._housekeeping_thread: Optional[threading.Thread] = None
        self._started_once = False

    # ------------------------------------------------------------------
    # Lifecycle / introspective API
    # ------------------------------------------------------------------

    def started(self) -> Dict[str, Any]:
        """Called from FastAPI lifespan startup."""
        with self._lock:
            if not self._started_once:
                self._started_once = True
                try:
                    closed = terminal_repo.mark_stale_sessions_closed()
                    if closed:
                        logger.info("Marked %s stale terminal session(s) closed.", closed)
                except Exception:
                    logger.exception("Could not mark stale terminal sessions closed")
                self._housekeeping_stop.clear()
                self._housekeeping_thread = threading.Thread(
                    target=self._housekeeping_loop,
                    name="elevyn-terminal-housekeeping",
                    daemon=True,
                )
                self._housekeeping_thread.start()
        return self.status()

    def status(self) -> Dict[str, Any]:
        with self._lock:
            active = [s for s in self._sessions.values() if not s.finalized]
        return {
            "active_sessions": len(active),
            "max_sessions": self._max_sessions(),
            "pty_available": pty_available(),
            "housekeeping_running": bool(
                self._housekeeping_thread and self._housekeeping_thread.is_alive()
            ),
        }

    @staticmethod
    def _max_sessions() -> int:
        try:
            return max(1, min(int(settings.TERMINAL_MAX_SESSIONS), MAX_SESSIONS_LIMIT))
        except Exception:
            return 6

    def get_info(self) -> Dict[str, Any]:
        specs = get_shell_specs()
        try:
            roots = get_workspace_roots()
            root_summaries = [{"name": r.name or str(r), "path": str(r)} for r in roots]
            default_cwd = str(roots[0])
        except TerminalError as exc:
            roots = []
            root_summaries = []
            default_cwd = ""
            workspace_error = exc.message
        else:
            workspace_error = None
        return {
            "platform": sys.platform,
            "supported": pty_available(),
            "backend": "pywinpty (WinPTY)" if pty_available() else None,
            "shells": [
                {
                    "id": spec.id,
                    "label": spec.label,
                    "description": spec.description,
                    "available": bool(spec.executable and pty_available()),
                    "executable": spec.executable,
                }
                for spec in specs.values()
            ],
            "workspace_roots": root_summaries,
            "default_cwd": default_cwd,
            "workspace_error": workspace_error,
            "limits": {
                "max_sessions": self._max_sessions(),
                "idle_timeout_seconds": int(settings.TERMINAL_IDLE_TIMEOUT_SECONDS),
                "max_lifetime_seconds": int(settings.TERMINAL_MAX_LIFETIME_SECONDS),
                "command_timeout_seconds": int(settings.TERMINAL_COMMAND_TIMEOUT_SECONDS),
                "max_output_bytes": int(settings.TERMINAL_MAX_OUTPUT_BYTES),
                "input_max_bytes": int(settings.TERMINAL_INPUT_MAX_BYTES),
                "ring_bytes": int(settings.TERMINAL_RING_BYTES),
                "max_output_chars": int(settings.TERMINAL_MAX_OUTPUT_BYTES),
                "min_cols": 20,
                "max_cols": 300,
                "min_rows": 5,
                "max_rows": 120,
            },
            "policy": {
                "manual_allowed": (
                    "Normal shell interaction: typing, editing, history recall, tab completion, "
                    "pipelines, redirection, file edits/copies/moves/deletions, local tools, "
                    "package managers, network clients and Git workflows."
                ),
                "approval_required": (
                    "High-risk and critical operations: services, scheduled tasks, registry, "
                    "firewall, execution policy, permission/ownership changes, process "
                    "kill/spawn, dynamic code evaluation, destructive Git operations and "
                    "disk/system commands."
                ),
                "always_forbidden": (
                    "Privilege elevation (runas/sudo/-Verb RunAs) and access to elevyn.log "
                    "databases, .env files or approval/security internals."
                ),
                "os_sandbox": False,
                "auto_elevation": False,
                "note": (
                    "The command guard is textual defence-in-depth, not an OS-level sandbox. "
                    "Terminal processes run with the current user token, so approved commands "
                    "must be reviewed carefully."
                ),
            },
            "features": {
                "pty": pty_available(),
                "websocket_streaming": True,
                "multiple_sessions": True,
                "ai_approvals": True,
                "os_sandbox": False,
                "auto_elevation": False,
                "unrestricted_process_api": False,
            },
        }

    def workspace_listing(self, path: Optional[str] = None) -> Dict[str, Any]:
        return list_workspace_directories(path)

    # ------------------------------------------------------------------
    # Session metadata helpers
    # ------------------------------------------------------------------

    def _public_session_locked(self, session: TerminalSession) -> Dict[str, Any]:
        return {
            "id": session.id,
            "shell": session.shell,
            "cwd": session.cwd,
            "workspace_root": session.workspace_root,
            "status": session.status,
            "pid": session.pid,
            "exit_code": session.exit_code,
            "cols": session.cols,
            "rows": session.rows,
            "command_count": session.command_count,
            "created_at": session.created_at,
            "last_activity_at": session.last_activity_at,
            "closed_at": session.closed_at,
            "ended_reason": session.ended_reason,
            "is_live": not session.finalized,
            "transport": "pty",
        }

    def _public_session(self, session: TerminalSession) -> Dict[str, Any]:
        with session.lock:
            return self._public_session_locked(session)

    def _public_from_record(self, record: Dict[str, Any]) -> Dict[str, Any]:
        data = dict(record)
        data["is_live"] = data.get("status") == "running"
        data["transport"] = "pty"
        return data

    def list_sessions(self, include_all: bool = False, limit: int = 50) -> Dict[str, Any]:
        with self._lock:
            active_sessions = [
                self._public_session(s)
                for s in sorted(
                    (s for s in self._sessions.values() if not s.finalized),
                    key=lambda x: x.created_monotonic,
                    reverse=True,
                )
            ]
        active_count = len(active_sessions)
        if include_all:
            records = terminal_repo.list_session_records(limit=limit)
            by_id: Dict[str, Dict[str, Any]] = {}
            for rec in records:
                by_id[rec["id"]] = self._public_from_record(rec)
            for live in active_sessions:
                by_id[live["id"]] = live
            sessions = sorted(
                by_id.values(), key=lambda s: s.get("created_at") or "", reverse=True
            )[:limit]
        else:
            sessions = active_sessions
        return {
            "sessions": sessions,
            "total": len(sessions),
            "active": active_count,
            "max_sessions": self._max_sessions(),
            "pty_available": pty_available(),
            "generated_at": utc_now_iso(),
        }

    def get_session_public(self, session_id: str) -> Dict[str, Any]:
        with self._lock:
            session = self._sessions.get(session_id)
        if session is not None:
            return self._public_session(session)
        record = terminal_repo.get_session_record(session_id)
        if record is None:
            raise TerminalError("Terminal session not found.", 404, "session_not_found")
        return self._public_from_record(record)

    def get_output_snapshot(self, session_id: str) -> Dict[str, Any]:
        """Return the current bounded ring buffer for a session (in-memory only)."""
        with self._lock:
            session = self._sessions.get(session_id)
        if session is None:
            record = terminal_repo.get_session_record(session_id)
            if record is None:
                raise TerminalError("Terminal session not found.", 404, "session_not_found")
            return {
                "session_id": session_id,
                "session": self._public_from_record(record),
                "data": "",
                "chars": 0,
                "live": False,
                "note": "Session output is held in memory only and was released with the PTY.",
            }
        with session.lock:
            data = "".join(session.output_ring)
            metadata = self._public_session_locked(session)
        return {
            "session_id": session_id,
            "session": metadata,
            "data": data,
            "chars": len(data),
            "live": not session.finalized,
        }

    def _get_live_session(self, session_id: str) -> Optional[TerminalSession]:
        with self._lock:
            session = self._sessions.get(session_id)
        if session is None or session.finalized:
            return None
        return session

    # ------------------------------------------------------------------
    # Create / close / housekeeping
    # ------------------------------------------------------------------

    def create_session(
        self,
        shell: str,
        cwd: Optional[str] = None,
        cols: int = 100,
        rows: int = 28,
    ) -> Dict[str, Any]:
        if not pty_available():
            raise TerminalError(
                "Live terminal sessions require Windows PTY support (pywinpty); "
                "this host cannot open real PTY sessions.",
                status_code=501,
                code="pty_unsupported",
            )
        spec = get_shell_spec(shell)
        cols = max(20, min(int(cols), 300))
        rows = max(5, min(int(rows), 120))
        resolved_cwd, matched_root = resolve_workspace_cwd(cwd)

        with self._lock:
            active = [s for s in self._sessions.values() if not s.finalized]
            if len(active) >= self._max_sessions():
                raise TerminalError(
                    f"Maximum of {self._max_sessions()} live terminal sessions reached. "
                    "Close a session and try again.",
                    status_code=429,
                    code="session_limit",
                )
            session_id = "term-" + uuid.uuid4().hex[:12]
            try:
                proc = PtyProcess.spawn(
                    list(spec.pty_argv),
                    cwd=str(resolved_cwd),
                    env=build_child_env(),
                    dimensions=(rows, cols),
                    backend=WinPtyBackend.WinPTY,
                )
            except Exception as exc:
                raise TerminalError(
                    f"Could not start {spec.label}: {exc}",
                    status_code=500,
                    code="session_start_failed",
                ) from exc
            pid = int(getattr(proc, "pid", 0) or 0)
            now = utc_now_iso()
            now_mono = time.monotonic()
            session = TerminalSession(
                id=session_id,
                shell=shell,
                cwd=str(resolved_cwd),
                workspace_root=str(matched_root),
                proc=proc,
                pid=pid,
                cols=cols,
                rows=rows,
                created_at=now,
                created_monotonic=now_mono,
                last_activity_at=now,
                last_activity_monotonic=now_mono,
            )
            try:
                terminal_repo.create_session_record(
                    session_id=session_id,
                    shell=shell,
                    cwd=str(resolved_cwd),
                    workspace_root=str(matched_root),
                    pid=pid,
                    cols=cols,
                    rows=rows,
                    created_at=now,
                )
            except Exception as exc:
                try:
                    kill_process_tree(pid)
                    proc.close(force=True)
                except Exception:
                    pass
                raise TerminalError(
                    "Session metadata could not be persisted.", 500, "persistence_error"
                ) from exc
            self._sessions[session_id] = session
            reader = threading.Thread(
                target=self._read_loop,
                args=(session,),
                name=f"elevyn-terminal-{session_id}",
                daemon=True,
            )
            session.reader_thread = reader

        self._audit(
            "session_started",
            session_id=session_id,
            actor="user",
            summary=f"Started {spec.label} in {resolved_cwd}",
            metadata={
                "shell": shell,
                "cwd": str(resolved_cwd),
                "pid": pid,
                "cols": cols,
                "rows": rows,
            },
        )
        reader.start()
        return self.get_session_public(session_id)

    def _read_loop(self, session: TerminalSession) -> None:
        proc = session.proc
        read_error: Optional[str] = None
        while True:
            if session.stop_requested:
                break
            try:
                data = proc.read(4096)
            except EOFError:
                break
            except Exception as exc:
                if session.stop_requested or session.finalized:
                    break
                read_error = f"{type(exc).__name__}: {exc}"
                break
            if not data:
                if not proc.isalive():
                    break
                time.sleep(0.01)
                continue
            if isinstance(data, bytes):
                text = data.decode("utf-8", errors="replace")
            else:
                text = str(data)
            if not text:
                continue
            self._append_output(session, text)
        if session.stop_requested:
            self._finalize_session(
                session,
                status="closed",
                reason=session.stop_reason or "closed_by_user",
                audit_actor="system" if session.stop_reason in ("idle_timeout", "max_lifetime", "backend_shutdown") else "user",
            )
        elif read_error:
            self._finalize_session(
                session, status="error", reason=redact_secrets(read_error, 300), audit_actor="system"
            )
        else:
            self._finalize_session(
                session, status="exited", reason="process_exited", audit_actor="system"
            )

    def _append_output(self, session: TerminalSession, text: str) -> None:
        with session.lock:
            if session.finalized:
                return
            session.output_ring.append(text)
            session.output_chars += len(text)
            ring_limit = max(4096, int(settings.TERMINAL_RING_BYTES))
            while session.output_chars > ring_limit and len(session.output_ring) > 1:
                removed = session.output_ring.popleft()
                session.output_chars -= len(removed)
            session.last_activity_monotonic = time.monotonic()
            session.last_activity_at = utc_now_iso()
            clean = strip_terminal_codes(text)
            if clean:
                session.stripped_total += len(clean)
                session.stripped_tail = (session.stripped_tail + clean)[-STRIPPED_TAIL_CHARS:]
                if session.command_running and self._ends_with_prompt(session):
                    session.command_running = False
            subs = list(session.subscribers)
        _dispatch_subs(subs, {"type": "output", "data": text})

    @staticmethod
    def _ends_with_prompt(session: TerminalSession) -> bool:
        """Heuristically detect that a shell prompt is the latest output.

        Used only to decide whether the cancel endpoint should clear the
        current input line or interrupt a foreground command. Policy
        enforcement never depends on this heuristic.
        """
        tail = session.stripped_tail
        if not tail:
            return False
        stripped = tail.rstrip()
        if not stripped.endswith(">"):
            return False
        if session.shell == "powershell":
            window = stripped[-800:]
            return "PS " in window or "[DBG]:" in window
        if session.shell == "cmd":
            window = stripped[-400:]
            return bool(re.search(r"[A-Za-z]:\\", window))
        return False

    def _new_stripped_since(self, session: TerminalSession, marker: int) -> str:
        """Return ANSI-stripped output produced after ``marker`` (total count)."""
        count = max(0, session.stripped_total - marker)
        if count == 0:
            return ""
        tail = session.stripped_tail
        return tail if count >= len(tail) else tail[-count:]

    def _emit_notice(
        self,
        session: TerminalSession,
        message: str,
        level: str = "warning",
        code: str = "policy_notice",
    ) -> None:
        safe = redact_secrets(message, 1200)
        with session.lock:
            subs = list(session.subscribers)
        _dispatch_subs(
            subs, {"type": "notice", "level": level, "code": code, "message": safe}
        )

    def _finalize_session(
        self,
        session: TerminalSession,
        *,
        status: str,
        reason: str,
        audit_actor: str = "system",
        exit_code: Optional[int] = None,
    ) -> None:
        with session.lock:
            if session.finalized:
                return
            session.finalized = True
            session.status = status
            session.ended_reason = reason
            session.closed_at = utc_now_iso()
            if exit_code is None:
                exit_code = _safe_exitstatus(session.proc)
            session.exit_code = exit_code
            session.finished_monotonic = time.monotonic()
            metadata = self._public_session_locked(session)
            subs = list(session.subscribers)
            session.subscribers.clear()
        try:
            terminal_repo.update_session_record(
                session.id,
                status=status,
                exit_code=exit_code,
                ended_reason=reason,
                closed_at=session.closed_at,
                last_activity_at=session.last_activity_at,
                command_count=session.command_count,
            )
        except Exception:
            logger.exception("Could not persist terminal session final state")
        self._audit(
            "session_exited" if status == "exited" else "session_closed",
            session_id=session.id,
            actor=audit_actor,
            summary=f"Session {status}: {reason} (exit code {exit_code})",
            metadata={"status": status, "exit_code": exit_code, "reason": reason},
        )
        _dispatch_subs(subs, {"type": "exit", "session": metadata, "reason": reason})
        try:
            session.proc.close(force=True)
        except Exception:
            pass

    def _terminate_session_proc(self, session: TerminalSession) -> None:
        proc = session.proc
        try:
            if proc.isalive() or not session.finalized:
                kill_process_tree(session.pid)
        except Exception:
            pass
        try:
            proc.close(force=True)
        except Exception:
            pass

    def close_session(self, session_id: str, reason: str = "closed_by_user") -> Dict[str, Any]:
        with self._lock:
            session = self._sessions.get(session_id)
        if session is None:
            record = terminal_repo.get_session_record(session_id)
            if record is None:
                raise TerminalError("Terminal session not found.", 404, "session_not_found")
            return self._public_from_record(record)
        if session.finalized:
            return self._public_session(session)
        with session.lock:
            session.stop_requested = True
            session.stop_reason = reason
        self._terminate_session_proc(session)
        audit_actor = "system" if reason in ("idle_timeout", "max_lifetime", "backend_shutdown") else "user"
        self._finalize_session(
            session,
            status="closed",
            reason=reason,
            audit_actor=audit_actor,
            exit_code=_safe_exitstatus(session.proc),
        )
        return self.get_session_public(session_id)

    def _housekeeping_loop(self) -> None:
        while not self._housekeeping_stop.wait(HOUSEKEEPING_INTERVAL_SECONDS):
            now = time.monotonic()
            with self._lock:
                sessions = list(self._sessions.values())
            for session in sessions:
                if session.finalized:
                    if now - session.finished_monotonic > FINALIZED_RETENTION_SECONDS:
                        with self._lock:
                            if self._sessions.get(session.id) is session:
                                self._sessions.pop(session.id, None)
                    continue
                idle_limit = float(settings.TERMINAL_IDLE_TIMEOUT_SECONDS)
                life_limit = float(settings.TERMINAL_MAX_LIFETIME_SECONDS)
                if now - session.last_activity_monotonic > idle_limit:
                    try:
                        self.close_session(session.id, reason="idle_timeout")
                    except Exception:
                        logger.exception("Idle terminal cleanup failed")
                elif now - session.created_monotonic > life_limit:
                    try:
                        self.close_session(session.id, reason="max_lifetime")
                    except Exception:
                        logger.exception("Lifetime terminal cleanup failed")

    # ------------------------------------------------------------------
    # Input policy line tracking
    # ------------------------------------------------------------------

    def _handle_escape_sequence(self, session: TerminalSession, seq: str) -> None:
        """Track cursor movement; mark unverifiable editing as tainted."""
        if seq in ("\x1b[D",):  # left
            session.cursor = max(0, session.cursor - 1)
        elif seq in ("\x1b[C",):  # right
            session.cursor = min(len(session.line_buffer), session.cursor + 1)
        elif seq in ("\x1b[H", "\x1b[1~", "\x1bOH", "\x1b[F", "\x1b[4~", "\x1bOF"):
            if seq in ("\x1b[H", "\x1b[1~", "\x1bOH"):
                session.cursor = 0
            else:
                session.cursor = len(session.line_buffer)
        elif seq in ("\x1b[3~",):  # delete
            if session.cursor < len(session.line_buffer):
                del session.line_buffer[session.cursor]
        else:
            # Up/down history recall, tab completion and unknown sequences
            # change the line in ways the gateway cannot verify.
            session.tainted = True

    def _new_stripped_since(self, session: TerminalSession, marker: int) -> str:
        """Return ANSI-stripped output produced after ``marker`` (total count)."""
        count = max(0, session.stripped_total - marker)
        if count == 0:
            return ""
        tail = session.stripped_tail
        return tail if count >= len(tail) else tail[-count:]

    @staticmethod
    def _erase_line_sequence(length: int) -> str:
        """Return a safe line-erase sequence for WinPTY-hosted shells.

        WinPTY translates a raw 0x03 at an idle prompt into a literal ``c``
        instead of clearing the line (Ctrl+C only interrupts a running
        command). Moving to end-of-line and sending backspaces removes the
        pending input without submitting it in both PowerShell and CMD.
        """
        count = max(0, min(int(length) + 4, 4096))
        return ("\x05" if int(length) > 0 else "") + ("\x7f" * count)

    def _interrupt_session(self, session: TerminalSession) -> bool:
        """Interrupt the foreground operation without killing the shell.

        WinPTY maps a standalone raw 0x03 to a real Ctrl+C console event while
        a foreground command is running. At an idle prompt WinPTY instead
        inserts a literal ``c``; idle cancellation therefore only erases any
        pending input line with Ctrl+E + backspaces and never sends 0x03. The
        two situations are distinguished by the tracked running flag plus the
        prompt heuristic.
        """
        with session.lock:
            if session.finalized:
                return False
            clear_len = session.interrupt_clear_len
            session.interrupt_clear_len = 0
            running = session.command_running and not self._ends_with_prompt(session)
            try:
                if running:
                    session.proc.write("\x03")
                elif clear_len > 0:
                    session.proc.write(self._erase_line_sequence(clear_len))
            except Exception:
                return False
            session.last_activity_monotonic = time.monotonic()
            session.last_activity_at = utc_now_iso()
        return True

    def _process_chars(
        self, session: TerminalSession, data: str
    ) -> Tuple[str, List[str], bool]:
        """Process input chars.

        Returns ``(text_to_write_to_pty, blocked_messages, interrupt_requested)``.

        Character keys are forwarded immediately so the shell echoes normally.
        On Enter the gateway evaluates directly typed lines: ordinary commands
        submit with CR while forbidden or high-risk commands are cleared with
        Ctrl+C and reported for approval. Lines edited with shell history,
        completion or other interactive editing are forwarded unchanged so the
        terminal behaves like a normal shell. Ctrl+C is reported as an
        interrupt request so the caller can send a real console interrupt.
        """
        out: List[str] = []
        blocked: List[str] = []
        interrupt_requested = False
        i = 0
        n = len(data)

        def consume_escape(text: str, start: int) -> Tuple[Optional[str], int]:
            # Returns (complete sequence or None if incomplete, next index)
            if start + 1 >= len(text):
                return None, start + 1
            second = text[start + 1]
            if second in ("[", "O"):
                j = start + 2
                while j < len(text) and not ("@" <= text[j] <= "~"):
                    j += 1
                if j < len(text):
                    return text[start : j + 1], j + 1
                return None, len(text)
            # Two-char escape (e.g. Alt+key)
            return text[start : start + 2], start + 2

        while i < n:
            ch = data[i]

            # Pending/starting escape sequences (arrow keys, history, etc.)
            if session.esc_pending:
                prefix = session.esc_pending
                combined = prefix + data[i:]
                # If the byte following a dangling ESC is Enter, never treat
                # it as an escape payload: process it as Enter below while the
                # line is still marked tainted so it is blocked.
                if len(combined) >= 2 and combined[1] in ("\r", "\n"):
                    session.esc_pending = ""
                    session.tainted = True
                    continue
                seq, consumed = consume_escape(combined, 0)
                if seq is None:
                    session.esc_pending = combined
                    session.tainted = True
                    out.append(data[i:])
                    break
                new_len = consumed - len(prefix)
                new_part = combined[len(prefix) : consumed]
                if new_part:
                    out.append(new_part)
                session.esc_pending = ""
                self._handle_escape_sequence(session, seq)
                i += max(0, new_len)
                continue

            if ch == "\x1b":
                if i + 1 < n and data[i + 1] in ("\r", "\n"):
                    # Dangling ESC immediately before Enter: forward the ESC
                    # only and let the Enter path block the tainted line.
                    session.tainted = True
                    out.append(ch)
                    i += 1
                    continue
                combined = data[i:]
                seq, consumed = consume_escape(combined, 0)
                if seq is None:
                    # Incomplete sequence at end of chunk: forward it now and
                    # remember the prefix. The line stays tainted unless the
                    # sequence completes as a recognised cursor key.
                    session.esc_pending = combined
                    session.tainted = True
                    out.append(combined)
                    break
                out.append(seq)
                self._handle_escape_sequence(session, seq)
                i += consumed
                continue

            if ch in ("\r", "\n"):
                # Treat CRLF as a single Enter.
                if ch == "\r" and i + 1 < n and data[i + 1] == "\n":
                    i += 1
                line = "".join(session.line_buffer)
                tainted = session.tainted or bool(session.esc_pending)
                session.line_buffer = []
                session.cursor = 0
                session.tainted = False
                session.esc_pending = ""
                if not line.strip() and not tainted:
                    # Empty prompt submission: forward Enter unchanged.
                    out.append("\r")
                elif tainted:
                    # History recall, completion and other terminal line editing
                    # change the shell's own input buffer in ways a side-channel
                    # tracker cannot observe. Forward Enter so the terminal
                    # behaves like a normal shell; the guard still covers
                    # directly typed complete command lines.
                    out.append("\r")
                    session.command_count += 1
                    session.command_running = True
                    session.last_activity_monotonic = time.monotonic()
                    session.last_activity_at = utc_now_iso()
                    self._audit(
                        "input",
                        session_id=session.id,
                        actor="user",
                        summary=redact_secrets(line or "<interactive line edit>", 600),
                        metadata={
                            "risk_level": "unverified_interactive",
                            "command": redact_secrets(line, 600),
                            "via": "shell_editing",
                        },
                    )
                    try:
                        terminal_repo.update_session_record(
                            session.id,
                            command_count=session.command_count,
                            last_activity_at=session.last_activity_at,
                        )
                    except Exception:
                        pass
                else:
                    decision = classify_command(line)
                    if decision.forbidden or decision.risk_level in ("high", "critical"):
                        reasons = "; ".join(decision.reasons) or "Command requires approval."
                        kind = "forbidden" if decision.forbidden else "requires approval"
                        message = (
                            f"Blocked ({kind}): {reasons} "
                            "Submit it in the AI Terminal tab so it can be reviewed and approved."
                        )
                        blocked.append(message)
                        out.append(self._erase_line_sequence(len(line)))
                        self._audit(
                            "input_blocked",
                            session_id=session.id,
                            actor="user",
                            summary=redact_secrets(message, 600),
                            metadata={
                                "command": redact_secrets(line, 600),
                                "risk_level": decision.risk_level,
                                "reasons": decision.reasons[:8],
                                "forbidden": decision.forbidden,
                                "source": "manual",
                            },
                        )
                    else:
                        out.append("\r")
                        session.command_count += 1
                        session.command_running = True
                        session.last_activity_monotonic = time.monotonic()
                        session.last_activity_at = utc_now_iso()
                        self._audit(
                            "input",
                            session_id=session.id,
                            actor="user",
                            summary=redact_secrets(line, 600),
                            metadata={
                                "risk_level": decision.risk_level,
                                "command": redact_secrets(line, 600),
                            },
                        )
                        try:
                            terminal_repo.update_session_record(
                                session.id,
                                command_count=session.command_count,
                                last_activity_at=session.last_activity_at,
                            )
                        except Exception:
                            pass
                i += 1
                continue

            if ch == "\t":
                # Tab completion is handled by the shell; the resulting line is
                # not mirrored in the tracker, so mark the line as interactive.
                session.tainted = True
                out.append(ch)
                i += 1
                continue

            if ch == "\x03":  # Ctrl+C
                pending_len = len(session.line_buffer)
                if session.tainted or session.esc_pending:
                    pending_len = 512
                session.interrupt_clear_len = pending_len
                session.line_buffer = []
                session.cursor = 0
                session.tainted = False
                session.esc_pending = ""
                # Always route through the console interrupt path: WinPTY
                # maps 0x03 to a real interrupt while a command runs and the
                # follow-up cleanup removes any literal 'c' at an idle prompt.
                interrupt_requested = True
                i += 1
                continue

            if ch in ("\x7f", "\b"):  # Backspace
                if session.cursor > 0:
                    del session.line_buffer[session.cursor - 1]
                    session.cursor -= 1
                out.append(ch)
                i += 1
                continue

            if ch == "\x01":  # Ctrl+A (home)
                session.cursor = 0
                out.append(ch)
                i += 1
                continue

            if ch == "\x05":  # Ctrl+E (end)
                session.cursor = len(session.line_buffer)
                out.append(ch)
                i += 1
                continue

            if ch == "\x0b":  # Ctrl+K (kill to end)
                del session.line_buffer[session.cursor :]
                out.append(ch)
                i += 1
                continue

            if ch == "\x15":  # Ctrl+U (clear line)
                session.line_buffer = []
                session.cursor = 0
                session.tainted = False
                out.append(ch)
                i += 1
                continue

            if ch == "\x0c":  # Ctrl+L (clear screen) - does not change the line
                out.append(ch)
                i += 1
                continue

            if ch == "\x12":  # Ctrl+R (reverse history search)
                session.tainted = True
                out.append(ch)
                i += 1
                continue

            if ord(ch) < 32:
                # Other control characters can alter line editing state
                # (Ctrl+W, Ctrl+Z, ...): forward but mark unverifiable.
                if ch not in ("\x00",):
                    session.tainted = True
                out.append(ch)
                i += 1
                continue

            # Printable character: insert at tracked cursor.
            session.line_buffer.insert(session.cursor, ch)
            session.cursor += 1
            out.append(ch)
            i += 1

        return "".join(out), blocked, interrupt_requested

    # ------------------------------------------------------------------
    # Input, resize, cancel, streaming
    # ------------------------------------------------------------------

    def write_input(self, session_id: str, data: str) -> Dict[str, Any]:
        if not isinstance(data, str):
            raise TerminalError("Input must be text.", 400, "invalid_input")
        max_bytes = int(settings.TERMINAL_INPUT_MAX_BYTES)
        if len(data.encode("utf-8", errors="replace")) > max_bytes:
            raise TerminalError(
                f"Input exceeds the {max_bytes}-byte per-request limit.",
                status_code=413,
                code="input_too_large",
            )
        session = self._get_live_session(session_id)
        if session is None:
            record = terminal_repo.get_session_record(session_id)
            if record is None:
                raise TerminalError("Terminal session not found.", 404, "session_not_found")
            raise TerminalError(
                "Terminal session is no longer running.", 409, "session_not_running"
            )
        interrupted = False
        with session.lock:
            out_text, blocked, interrupt_requested = self._process_chars(session, data)
            session.last_activity_monotonic = time.monotonic()
            session.last_activity_at = utc_now_iso()
            if out_text:
                try:
                    session.proc.write(out_text)
                except Exception as exc:
                    raise TerminalError(
                        f"Could not write to terminal process: {exc}",
                        status_code=409,
                        code="write_failed",
                    ) from exc
        if interrupt_requested:
            interrupted = self._interrupt_session(session)
            self._audit(
                "session_cancelled",
                session_id=session_id,
                actor="user",
                summary="Sent Ctrl+C to cancel the current input/foreground operation.",
                metadata={"via": "terminal_input", "delivered": interrupted},
            )
            if not interrupted:
                self._emit_notice(
                    session,
                    "Could not deliver the interrupt signal to this terminal session.",
                    level="warning",
                    code="cancel_unavailable",
                )
        if blocked:
            for message in blocked:
                self._emit_notice(session, message, level="error", code="command_blocked")
            raise TerminalError(
                blocked[0],
                status_code=403,
                code="command_blocked",
                details={"blocked_lines": blocked, "risk": "approval_required_or_forbidden"},
            )
        return {
            "session_id": session_id,
            "accepted": True,
            "bytes_written": len(out_text),
            "cancelled": interrupted,
        }

    def cancel_input(self, session_id: str) -> Dict[str, Any]:
        """Interrupt the foreground command / clear the current input line."""
        session = self._get_live_session(session_id)
        if session is None:
            raise TerminalError(
                "Terminal session is not running.", 409, "session_not_running"
            )
        with session.lock:
            pending_len = len(session.line_buffer)
            if session.tainted or session.esc_pending:
                pending_len = 512
            session.interrupt_clear_len = pending_len
            running = not self._ends_with_prompt(session) and bool(session.stripped_tail)
            session.line_buffer = []
            session.cursor = 0
            session.tainted = False
            session.esc_pending = ""
            session.last_activity_monotonic = time.monotonic()
            session.last_activity_at = utc_now_iso()
        delivered = self._interrupt_session(session)
        if not delivered:
            raise TerminalError(
                "Could not deliver the interrupt signal to this terminal session.",
                status_code=503,
                code="cancel_unavailable",
            )
        self._audit(
            "session_cancelled",
            session_id=session_id,
            actor="user",
            summary=(
                "Interrupted the foreground command with Ctrl+C."
                if running
                else "Cleared the pending terminal input line."
            ),
            metadata={"via": "cancel_endpoint", "foreground_command": running},
        )
        return {"session_id": session_id, "cancelled": True, "interrupted_command": running}

    def resize_session(self, session_id: str, cols: int, rows: int) -> Dict[str, Any]:
        if not (20 <= int(cols) <= 300 and 5 <= int(rows) <= 120):
            raise TerminalError(
                "Invalid terminal size (cols 20-300, rows 5-120).",
                400,
                "invalid_size",
            )
        session = self._get_live_session(session_id)
        if session is None:
            raise TerminalError(
                "Terminal session is not running.", 409, "session_not_running"
            )
        with session.lock:
            try:
                session.proc.setwinsize(int(rows), int(cols))
            except Exception:
                pass
            session.cols = int(cols)
            session.rows = int(rows)
            metadata = self._public_session_locked(session)
        try:
            terminal_repo.update_session_record(session.id, cols=int(cols), rows=int(rows))
        except Exception:
            pass
        return metadata

    def subscribe(
        self, session_id: str, loop: asyncio.AbstractEventLoop
    ) -> Tuple[Dict[str, Any], str, "asyncio.Queue[Dict[str, Any]]", bool]:
        """Attach a WebSocket subscriber.

        Returns ``(metadata, snapshot, queue, live)``. Snapshot and subscriber
        registration happen atomically under the session lock so no output is
        lost between the snapshot and the live stream.
        """
        with self._lock:
            session = self._sessions.get(session_id)
        if session is None:
            record = terminal_repo.get_session_record(session_id)
            if record is None:
                raise TerminalError("Terminal session not found.", 404, "session_not_found")
            queue: "asyncio.Queue[Dict[str, Any]]" = asyncio.Queue(maxsize=2000)
            return self._public_from_record(record), "", queue, False
        queue = asyncio.Queue(maxsize=2000)
        with session.lock:
            metadata = self._public_session_locked(session)
            snapshot = "".join(session.output_ring)
            live = not session.finalized
            if live:
                session.subscribers.append(Subscriber(loop=loop, queue=queue))
        return metadata, snapshot, queue, live

    def unsubscribe(self, session_id: str, queue: "asyncio.Queue[Dict[str, Any]]") -> None:
        with self._lock:
            session = self._sessions.get(session_id)
        if session is None:
            return
        with session.lock:
            session.subscribers = [s for s in session.subscribers if s.queue is not queue]

    # ------------------------------------------------------------------
    # Audit + shutdown
    # ------------------------------------------------------------------

    def _audit(
        self,
        event_type: str,
        *,
        session_id: Optional[str] = None,
        approval_id: Optional[int] = None,
        actor: str = "user",
        summary: str = "",
        metadata: Optional[Dict[str, Any]] = None,
    ) -> None:
        try:
            terminal_repo.insert_audit_event(
                event_type,
                session_id=session_id,
                approval_id=approval_id,
                actor=actor,
                summary=redact_secrets(summary, 1000),
                metadata=metadata or {},
            )
        except Exception:
            logger.exception("Could not write terminal audit event")

    def list_audit(
        self, limit: int = 100, session_id: Optional[str] = None, approval_id: Optional[int] = None
    ) -> Dict[str, Any]:
        events = terminal_repo.list_audit_events(
            limit=limit, session_id=session_id, approval_id=approval_id
        )
        return {"events": events, "total": len(events)}

    def shutdown(self) -> None:
        self._housekeeping_stop.set()
        with self._lock:
            sessions = list(self._sessions.values())
        for session in sessions:
            if not session.finalized:
                with session.lock:
                    session.stop_requested = True
                    session.stop_reason = "backend_shutdown"
                self._terminate_session_proc(session)
                self._finalize_session(
                    session, status="closed", reason="backend_shutdown", audit_actor="system"
                )
        with self._lock:
            self._sessions.clear()
            self._started_once = False
            self._housekeeping_thread = None


# Module-level singleton used by the API layer.
manager = TerminalManager()


# Convenience wrappers -------------------------------------------------------

def started() -> Dict[str, Any]:
    return manager.started()


def get_info() -> Dict[str, Any]:
    return manager.get_info()


def shutdown() -> None:
    manager.shutdown()
    try:
        from app.services import terminal_approvals

        terminal_approvals.cancel_all_active("Backend shutting down")
    except Exception:
        pass
