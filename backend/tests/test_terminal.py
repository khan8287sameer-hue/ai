"""Integrated Terminal tests: real PTYs, policy, approvals, gateway, cleanup."""

from __future__ import annotations

import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Callable, Dict, Optional

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db import terminal_repo
from app.db.migrations import initialize_database
from app.db.session import close_connection
from app.services import terminal_ai, terminal_approvals, terminal_sessions
from app.services.ai import ollama_service
from app.services.terminal_policy import (
    _containing_root,
    build_child_env,
    classify_command,
    get_workspace_roots,
    redact_secrets,
    resolve_workspace_cwd,
)
from app.services.terminal_policy import TerminalError
from main import app


def wait_until(predicate: Callable[[], Any], timeout: float = 10.0, interval: float = 0.12) -> Any:
    deadline = time.time() + timeout
    value = None
    while time.time() < deadline:
        value = predicate()
        if value:
            return value
        time.sleep(interval)
    return value


@pytest.fixture()
def workspace(tmp_path, monkeypatch):
    ws = tmp_path / "ws"
    sub = ws / "sub"
    sub.mkdir(parents=True)
    (ws / "keep.txt").write_text("do not delete", encoding="utf-8")
    (sub / "inside.txt").write_text("inside", encoding="utf-8")
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "secret.txt").write_text("outside", encoding="utf-8")

    monkeypatch.setattr(settings, "DATABASE_PATH", str(tmp_path / "terminal_test.db"))
    monkeypatch.setattr(settings, "TERMINAL_WORKSPACE_ROOTS", str(ws))
    monkeypatch.setattr(settings, "TERMINAL_MAX_SESSIONS", 6)
    monkeypatch.setattr(settings, "TERMINAL_IDLE_TIMEOUT_SECONDS", 1800)
    monkeypatch.setattr(settings, "TERMINAL_MAX_LIFETIME_SECONDS", 14400)
    monkeypatch.setattr(settings, "TERMINAL_COMMAND_TIMEOUT_SECONDS", 30)
    monkeypatch.setattr(settings, "TERMINAL_MAX_OUTPUT_BYTES", 262144)
    close_connection()
    initialize_database()
    yield {"ws": ws, "sub": sub, "outside": outside, "tmp": tmp_path}
    try:
        terminal_sessions.manager.shutdown()
    except Exception:
        pass
    try:
        terminal_approvals.cancel_all_active("test cleanup")
    except Exception:
        pass
    close_connection()


@pytest.fixture()
def client(workspace):
    with TestClient(app) as test_client:
        yield test_client


def _create_session(client: TestClient, shell: str = "powershell", cwd: Optional[str] = None) -> Dict[str, Any]:
    payload: Dict[str, Any] = {"shell": shell, "cols": 100, "rows": 28}
    if cwd is not None:
        payload["cwd"] = cwd
    response = client.post("/api/terminal/sessions", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def _wait_ready(client: TestClient, session_id: str, shell: str, timeout: float = 10.0) -> str:
    def ready():
        data = client.get(f"/api/terminal/sessions/{session_id}/output").json()["data"]
        clean = terminal_sessions.strip_terminal_codes(data).strip()
        if shell == "powershell" and "PS " in clean and clean.endswith(">"):
            return data
        if shell == "cmd" and ">" in clean:
            return data
        return None

    data = wait_until(ready, timeout=timeout)
    assert data, f"{shell} prompt never appeared"
    return data


def _output_wait(client: TestClient, session_id: str, marker, timeout: float = 10.0) -> str:
    markers = [marker] if isinstance(marker, str) else list(marker)

    def has_markers():
        data = client.get(f"/api/terminal/sessions/{session_id}/output").json()["data"]
        # WinPTY hard-wraps long prompts/paths at the terminal width, which can
        # split a marker across lines in the raw stream.
        compact = re.sub(r"\s+", "", terminal_sessions.strip_terminal_codes(data))
        if all(re.sub(r"\s+", "", m) in compact for m in markers):
            return data
        return None

    data = wait_until(has_markers, timeout=timeout)
    if not data:
        raw = client.get(f"/api/terminal/sessions/{session_id}/output").json().get("data", "")
        raise AssertionError(
            f"Markers {markers} did not appear; clean tail={terminal_sessions.strip_terminal_codes(raw)[-900:]!r}; raw tail={raw[-500:]!r}"
        )
    return data


# ---------------------------------------------------------------------------
# Fast unit tests (policy, redaction, env, cwd validation)
# ---------------------------------------------------------------------------

def test_policy_classifier_levels_and_forbidden_rules():
    low = classify_command("Write-Output 'hello'")
    assert low.risk_level == "low" and not low.requires_approval and not low.forbidden
    assert classify_command("Get-ChildItem").risk_level == "low"
    assert classify_command("git status").risk_level == "low"

    destructive = classify_command("Remove-Item keep.txt")
    assert destructive.risk_level == "medium" and not destructive.requires_approval

    root_delete = classify_command("Remove-Item -Recurse -Force C:\\")
    assert root_delete.risk_level == "critical"
    # System-directory deletion is critical and requires explicit approval
    # (it is not one of the always-forbidden self-tamper/elevation commands).
    system_delete = classify_command("Remove-Item C:\\Windows\\System32 -Recurse")
    assert system_delete.risk_level == "critical"
    assert system_delete.requires_approval is True
    assert system_delete.forbidden is False

    network = classify_command("curl https://example.com")
    assert network.risk_level == "medium" and not network.requires_approval

    git_push = classify_command("git push origin main")
    assert git_push.risk_level == "medium" and not git_push.requires_approval

    overwrite = classify_command("Set-Content notes.txt 'x'")
    assert overwrite.risk_level == "medium" and not overwrite.requires_approval
    redirection = classify_command("Write-Output 'x' > out.txt")
    assert redirection.risk_level == "medium" and not redirection.requires_approval
    # 2>&1 is not a file overwrite.
    assert classify_command("Get-ChildItem 2>&1").risk_level == "low"

    service = classify_command("Stop-Service Spooler")
    assert service.risk_level == "high" and service.requires_approval

    for forbidden_command in (
        "runas /user:Administrator cmd",
        "Start-Process powershell -Verb RunAs",
        "Get-Content .env",
        "Get-Content C:\\Users\\Example\\project\\.env",
        "sqlite3 data/elevyn.db 'delete from terminal_approvals'",
        "Select-String terminal_service.py",
        "Invoke-WebRequest http://127.0.0.1:8000/api/terminal/approvals",
    ):
        decision = classify_command(forbidden_command)
        assert decision.forbidden, forbidden_command
        assert decision.risk_level == "critical"


def test_secret_redaction_patterns():
    raw = (
        "api_key=supersecret123 password='hunter2' token: abcdef123456 "
        "Authorization: Bearer abcdefghijklmnop "
        "sk-1234567890abcdef ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345 "
        "https://user:topsecret@example.local/repo"
    )
    redacted = redact_secrets(raw)
    for secret in (
        "supersecret123",
        "hunter2",
        "abcdef123456",
        "abcdefghijklmnop",
        "sk-1234567890abcdef",
        "ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345",
        "topsecret",
    ):
        assert secret not in redacted
    assert "[REDACTED]" in redacted
    assert redact_secrets("Write-Output 'plain text'") == "Write-Output 'plain text'"


def test_child_env_strips_secret_variables(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-should-not-leak")
    monkeypatch.setenv("ELEVYN_TEST_SECRET_TOKEN", "do-not-pass")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "aws-secret")
    monkeypatch.setenv("NORMAL_UNLISTED_VAR", "also-dropped")
    child = build_child_env()
    assert "OPENAI_API_KEY" not in child
    assert "ELEVYN_TEST_SECRET_TOKEN" not in child
    assert "AWS_SECRET_ACCESS_KEY" not in child
    assert "NORMAL_UNLISTED_VAR" not in child
    assert child["ELEVYN_TERMINAL"] == "1"
    assert child["TERM"] == "xterm-256color"
    # No inherited value may contain the secret values.
    assert all("sk-should-not-leak" not in value for value in child.values())


def test_workspace_cwd_validation_blocks_traversal_and_symlink_escape(workspace):
    ws: Path = workspace["ws"]
    sub: Path = workspace["sub"]
    outside: Path = workspace["outside"]

    resolved, root = resolve_workspace_cwd(None)
    assert resolved == ws.resolve() and root == ws.resolve()
    resolved_sub, _ = resolve_workspace_cwd("sub")
    assert resolved_sub == sub.resolve()
    resolved_abs, _ = resolve_workspace_cwd(str(sub))
    assert resolved_abs == sub.resolve()

    for bad in ("../", "..\\", str(outside), "sub/../../outside", str(ws / "missing")):
        with pytest.raises(TerminalError) as excinfo:
            resolve_workspace_cwd(bad)
        assert excinfo.value.status_code in (400, 403)
    with pytest.raises(TerminalError) as excinfo:
        resolve_workspace_cwd(str(outside))
    assert excinfo.value.code == "path_outside_workspace"
    with pytest.raises(TerminalError) as excinfo:
        resolve_workspace_cwd(str(ws / "keep.txt"))
    assert excinfo.value.code == "not_a_directory"
    with pytest.raises(TerminalError) as excinfo:
        resolve_workspace_cwd("\\\\?\\C:\\Windows")
    assert excinfo.value.status_code == 403

    # Symlink/junction escape (skipped only when Windows denies link creation).
    link = ws / "link_out"
    created = False
    try:
        os.symlink(outside, link, target_is_directory=True)
        created = True
    except (OSError, NotImplementedError):
        try:
            import _winapi  # type: ignore

            _winapi.CreateJunction(str(outside), str(link))
            created = True
        except Exception:
            created = False
    if created:
        try:
            with pytest.raises(TerminalError) as excinfo:
                resolve_workspace_cwd(str(link))
            assert excinfo.value.code == "path_outside_workspace"
            # Directory listing also hides escaping links and never returns
            # their target.
            dirs = [d["name"] for d in terminal_sessions.manager.workspace_listing()["directories"]]
            assert "link_out" not in dirs
        finally:
            try:
                os.rmdir(link)
            except OSError:
                pass


def test_terminal_info_and_workspace_listing(client, workspace):
    info = client.get("/api/terminal/info").json()
    if sys.platform == "win32" and terminal_sessions.pty_available():
        assert info["supported"] is True
        available = {s["id"]: s["available"] for s in info["shells"]}
        assert available == {"powershell": True, "cmd": True}
    assert info["policy"]["os_sandbox"] is False
    assert info["policy"]["auto_elevation"] is False
    assert info["features"]["unrestricted_process_api"] is False
    assert info["limits"]["input_max_bytes"] == 16384
    assert info["limits"]["max_sessions"] == 6
    assert any(Path(r["path"]) == workspace["ws"].resolve() for r in info["workspace_roots"])

    listing = client.get("/api/terminal/workspace").json()
    assert Path(listing["cwd"]) == workspace["ws"].resolve()
    names = [d["name"] for d in listing["directories"]]
    assert "sub" in names

    sub_listing = client.get("/api/terminal/workspace", params={"path": str(workspace["sub"])}).json()
    assert Path(sub_listing["cwd"]) == workspace["sub"].resolve()
    assert sub_listing["parent"] == str(workspace["ws"].resolve())

    outside = client.get("/api/terminal/workspace", params={"path": str(workspace["outside"])})
    assert outside.status_code == 403
    traversal = client.get("/api/terminal/workspace", params={"path": "../outside"})
    assert traversal.status_code == 403


# ---------------------------------------------------------------------------
# Real PTY sessions
# ---------------------------------------------------------------------------

@pytest.mark.skipif(sys.platform != "win32" or not terminal_sessions.pty_available(), reason="Windows PTY support required")
def test_powershell_real_session_command_cwd_and_exit_code(client, workspace):
    ws: Path = workspace["ws"]
    session = _create_session(client, "powershell")
    sid = session["id"]
    assert session["status"] == "running" and session["is_live"] is True
    assert session["shell"] == "powershell"
    _wait_ready(client, sid, "powershell")

    response = client.post(
        f"/api/terminal/sessions/{sid}/input",
        json={"data": "Write-Output ('PS_' + 21); Write-Output ('CWD=' + (Get-Location).Path)\r"},
    )
    assert response.status_code == 200, response.text
    data = _output_wait(client, sid, ("PS_21", f"CWD={ws.resolve()}"))

    response = client.post(f"/api/terminal/sessions/{sid}/input", json={"data": "exit 7\r"})
    assert response.status_code == 200
    final = wait_until(
        lambda: (lambda s: s if s["status"] != "running" else None)(
            client.get(f"/api/terminal/sessions/{sid}").json()
        )
    )
    assert final is not None
    assert final["status"] == "exited"
    assert final["exit_code"] == 7
    assert final["ended_reason"] == "process_exited"
    assert final["is_live"] is False

    # A finished session rejects further input and cannot be written to.
    rejected = client.post(f"/api/terminal/sessions/{sid}/input", json={"data": "echo nope\r"})
    assert rejected.status_code == 409
    assert rejected.json()["detail"]["code"] == "session_not_running"

    audit = client.get("/api/terminal/audit", params={"session_id": sid}).json()["events"]
    event_types = {e["event_type"] for e in audit}
    assert "session_started" in event_types
    assert "input" in event_types
    assert "session_exited" in event_types
    assert client.get("/api/terminal/audit").status_code == 200


@pytest.mark.skipif(sys.platform != "win32" or not terminal_sessions.pty_available(), reason="Windows PTY support required")
def test_cmd_real_session_interactive_and_exit_code(client):
    session = _create_session(client, "cmd")
    sid = session["id"]
    _wait_ready(client, sid, "cmd")
    response = client.post(f"/api/terminal/sessions/{sid}/input", json={"data": "echo CMD_^OK\r"})
    assert response.status_code == 200
    data = _output_wait(client, sid, "CMD_OK")
    assert "CMD_OK" in data

    client.post(f"/api/terminal/sessions/{sid}/input", json={"data": "exit /b 3\r"})
    final = wait_until(
        lambda: (lambda s: s if s["status"] != "running" else None)(
            client.get(f"/api/terminal/sessions/{sid}").json()
        )
    )
    assert final is not None
    assert final["status"] == "exited"
    assert final["exit_code"] == 3


@pytest.mark.skipif(sys.platform != "win32" or not terminal_sessions.pty_available(), reason="Windows PTY support required")
def test_multiple_sessions_websocket_streaming_and_cleanup(client, workspace):
    ws: Path = workspace["ws"]
    ps = _create_session(client, "powershell", cwd=str(workspace["sub"]))
    cmd = _create_session(client, "cmd")
    assert ps["id"] != cmd["id"]
    _wait_ready(client, ps["id"], "powershell")
    _wait_ready(client, cmd["id"], "cmd")

    listing = client.get("/api/terminal/sessions").json()
    assert listing["active"] == 2
    assert {s["id"] for s in listing["sessions"]} == {ps["id"], cmd["id"]}

    with client.websocket_connect(f"/api/terminal/sessions/{cmd['id']}/stream") as ws_conn:
        first = ws_conn.receive_json()
        assert first["type"] == "snapshot"
        assert first["session"]["id"] == cmd["id"]
        assert "cmd" in first["session"]["shell"]

        ws_conn.send_json({"type": "input", "data": "echo WS_^STREAM_^OK\r"})
        streamed = ""
        got_notice = None
        for _ in range(160):
            message = ws_conn.receive_json()
            if message.get("type") == "output":
                streamed += message.get("data", "")
                if "WS_STREAM_OK" in streamed:
                    break
            elif message.get("type") == "notice":
                got_notice = message
        assert "WS_STREAM_OK" in streamed, f"streamed output did not contain marker: {streamed[-300:]!r}"

        # High-risk policy-blocked input arrives as a live WebSocket notice,
        # not as a successful submission.
        ws_conn.send_json({"type": "input", "data": "Stop-Service Spooler\r"})
        for _ in range(60):
            message = ws_conn.receive_json()
            if message.get("type") == "notice":
                got_notice = message
                break
        assert got_notice is not None
        assert got_notice["code"] == "command_blocked"
        assert "approval" in got_notice["message"].lower()
        assert (ws / "keep.txt").exists()

        # Resize through the WebSocket updates real PTY metadata.
        ws_conn.send_json({"type": "resize", "cols": 120, "rows": 35})
        resized = wait_until(
            lambda: (lambda s: s if s["cols"] == 120 and s["rows"] == 35 else None)(
                client.get(f"/api/terminal/sessions/{cmd['id']}").json()
            ),
            timeout=4.0,
        )
        assert resized is not None

    # Closing the WebSocket must not kill the persistent session.
    still = client.get(f"/api/terminal/sessions/{cmd['id']}").json()
    assert still["status"] == "running"

    # Closing sessions removes their process trees.
    close_cmd = client.delete(f"/api/terminal/sessions/{cmd['id']}")
    assert close_cmd.status_code == 200
    assert close_cmd.json()["status"] == "closed"
    assert close_cmd.json()["ended_reason"] == "closed_by_user"
    close_ps = client.delete(f"/api/terminal/sessions/{ps['id']}")
    assert close_ps.status_code == 200

    wait_until(lambda: client.get("/api/terminal/sessions").json()["active"] == 0, timeout=4.0)
    assert client.get("/api/terminal/sessions").json()["active"] == 0
    import psutil
    assert not psutil.pid_exists(cmd["pid"]) or psutil.Process(cmd["pid"]).status() == psutil.STATUS_ZOMBIE

    # Per-session audit records remain queryable after cleanup.
    events = client.get("/api/terminal/audit", params={"session_id": cmd["id"]}).json()["events"]
    assert any(e["event_type"] == "session_closed" for e in events)


@pytest.mark.skipif(sys.platform != "win32" or not terminal_sessions.pty_available(), reason="Windows PTY support required")
def test_manual_terminal_allows_normal_workflow_and_blocks_high_risk(client, workspace):
    ws: Path = workspace["ws"]
    session = _create_session(client, "powershell")
    sid = session["id"]
    _wait_ready(client, sid, "powershell")

    # Normal file editing and redirection run directly in a manual terminal.
    write = client.post(
        f"/api/terminal/sessions/{sid}/input",
        json={"data": "Write-Output ('FILE_' + 4) | Set-Content -Encoding ascii normal.txt\r"},
    )
    assert write.status_code == 200, write.text
    created = wait_until(
        lambda: (ws / "normal.txt").exists()
        and "FILE_4" in (ws / "normal.txt").read_text(encoding="utf-8")
    )
    assert created
    time.sleep(0.35)

    # Up-arrow history recall works like a normal shell.
    client.post(
        f"/api/terminal/sessions/{sid}/input",
        json={"data": "Write-Output ('HIST_' + 6)\r"},
    )
    _output_wait(client, sid, "HIST_6")
    time.sleep(0.35)
    recalled = client.post(
        f"/api/terminal/sessions/{sid}/input", json={"data": "\x1b[A\r"}
    )
    assert recalled.status_code == 200, recalled.text
    repeated = wait_until(
        lambda: (lambda d: d if d.count("HIST_6") >= 2 else None)(
            client.get(f"/api/terminal/sessions/{sid}/output").json()["data"]
        ),
        timeout=8.0,
    )
    assert repeated, "recalled history command did not execute"
    time.sleep(0.35)

    # Tab completion is handled by the shell and the completed command runs.
    tabbed = client.post(
        f"/api/terminal/sessions/{sid}/input",
        json={"data": "Write-Out\t ('TAB_' + 3)\r"},
    )
    assert tabbed.status_code == 200, tabbed.text
    _output_wait(client, sid, "TAB_3", timeout=8.0)
    time.sleep(0.35)

    # High-risk and always-forbidden commands remain guarded.
    blocked = client.post(
        f"/api/terminal/sessions/{sid}/input",
        json={"data": "Stop-Service Spooler\r"},
    )
    assert blocked.status_code == 403, blocked.text
    detail = blocked.json()["detail"]
    assert detail["code"] == "command_blocked"
    assert "approval" in detail["detail"].lower()

    forbidden = client.post(
        f"/api/terminal/sessions/{sid}/input",
        json={"data": "Get-Content .env\r"},
    )
    assert forbidden.status_code == 403, forbidden.text
    assert forbidden.json()["detail"]["code"] == "command_blocked"

    time.sleep(0.35)

    # Ctrl+C clears state and a normal command still runs afterwards.
    cleared = client.post(f"/api/terminal/sessions/{sid}/input", json={"data": "\x03"})
    assert cleared.status_code == 200
    time.sleep(0.25)
    allowed = client.post(
        f"/api/terminal/sessions/{sid}/input",
        json={"data": "Write-Output ('ALIVE_' + 7)\r"},
    )
    assert allowed.status_code == 200, allowed.text
    _output_wait(client, sid, "ALIVE_7")

    # Audit log records blocked attempts with redacted metadata.
    events = client.get("/api/terminal/audit", params={"session_id": sid}).json()["events"]
    blocked_events = [e for e in events if e["event_type"] == "input_blocked"]
    assert len(blocked_events) >= 2
    assert (ws / "keep.txt").read_text(encoding="utf-8") == "do not delete"


@pytest.mark.skipif(sys.platform != "win32" or not terminal_sessions.pty_available(), reason="Windows PTY support required")
def test_session_creation_rejects_unapproved_cwd(client, workspace):
    for bad_cwd in ("../outside", str(workspace["outside"]), "\\\\?\\C:\\Windows"):
        response = client.post(
            "/api/terminal/sessions", json={"shell": "powershell", "cwd": bad_cwd}
        )
        assert response.status_code in (400, 403), response.text
    missing = client.post(
        "/api/terminal/sessions", json={"shell": "powershell", "cwd": "does-not-exist"}
    )
    assert missing.status_code == 400
    unsupported = client.post("/api/terminal/sessions", json={"shell": "bash"})
    assert unsupported.status_code == 400

    # Allowed subdirectory works and becomes the real process cwd.
    session = _create_session(client, "powershell", cwd=str(workspace["sub"]))
    assert Path(session["cwd"]) == workspace["sub"].resolve()
    _wait_ready(client, session["id"], "powershell")
    client.post(
        f"/api/terminal/sessions/{session['id']}/input",
        json={"data": "Write-Output ('LOC_' + (Get-Location).Path)\r"},
    )
    expected = f"LOC_{workspace['sub'].resolve()}"
    data = _output_wait(client, session["id"], expected)
    compact = re.sub(r"\s+", "", terminal_sessions.strip_terminal_codes(data))
    assert re.sub(r"\s+", "", expected) in compact


@pytest.mark.skipif(sys.platform != "win32" or not terminal_sessions.pty_available(), reason="Windows PTY support required")
def test_cancel_interrupts_foreground_command_and_session_stays_usable(client):
    session = _create_session(client, "powershell")
    sid = session["id"]
    _wait_ready(client, sid, "powershell")

    # A blocking Start-Sleep is interrupted promptly by Ctrl+C.
    start = client.post(
        f"/api/terminal/sessions/{sid}/input",
        json={"data": "Start-Sleep -Seconds 12\r"},
    )
    assert start.status_code == 200
    time.sleep(1.4)
    cancel = client.post(f"/api/terminal/sessions/{sid}/cancel")
    assert cancel.status_code == 200
    assert cancel.json()["cancelled"] is True
    assert cancel.json()["interrupted_command"] is True
    time.sleep(0.9)

    # The session remains alive and returns to a normal prompt.
    assert client.get(f"/api/terminal/sessions/{sid}").json()["status"] == "running"
    after = client.post(
        f"/api/terminal/sessions/{sid}/input", json={"data": "Write-Output ('AFTER_' + 9)\r"}
    )
    assert after.status_code == 200
    _output_wait(client, sid, "AFTER_9", timeout=8.0)
    audit = client.get("/api/terminal/audit", params={"session_id": sid}).json()["events"]
    assert any(e["event_type"] == "session_cancelled" for e in audit)

    # Ctrl+C typed through the input path triggers the same interrupt and is
    # reported truthfully instead of being forwarded as a literal character.
    start2 = client.post(
        f"/api/terminal/sessions/{sid}/input",
        json={"data": "Start-Sleep -Seconds 12\r"},
    )
    assert start2.status_code == 200
    time.sleep(1.2)
    interrupt = client.post(
        f"/api/terminal/sessions/{sid}/input", json={"data": "\x03"}
    )
    assert interrupt.status_code == 200
    assert interrupt.json()["cancelled"] is True
    time.sleep(0.5)
    after2 = client.post(
        f"/api/terminal/sessions/{sid}/input", json={"data": "Write-Output ('AGAIN_' + 3)\r"}
    )
    assert after2.status_code == 200
    _output_wait(client, sid, "AGAIN_3", timeout=8.0)


@pytest.mark.skipif(sys.platform != "win32" or not terminal_sessions.pty_available(), reason="Windows PTY support required")
def test_idle_session_is_cleaned_up_by_housekeeping(client, monkeypatch):
    monkeypatch.setattr(settings, "TERMINAL_IDLE_TIMEOUT_SECONDS", 0.6)
    session = _create_session(client, "cmd")
    sid = session["id"]
    final = wait_until(
        lambda: (lambda s: s if s["status"] != "running" else None)(
            client.get(f"/api/terminal/sessions/{sid}").json()
        ),
        timeout=7.0,
    )
    assert final is not None
    assert final["status"] == "closed"
    assert final["ended_reason"] == "idle_timeout"
    events = client.get("/api/terminal/audit", params={"session_id": sid}).json()["events"]
    closed = [e for e in events if e["event_type"] == "session_closed"]
    assert closed and closed[0]["actor"] == "system"


# ---------------------------------------------------------------------------
# Approval queue + execution gateway
# ---------------------------------------------------------------------------

def test_forbidden_commands_cannot_even_enter_approval_queue(client):
    for command in (
        "runas /user:Administrator cmd /c whoami",
        "Get-Content .env",
        "sqlite3 data/elevyn.db '.tables'",
        "Start-Process powershell -Verb RunAs",
        "Set-Content terminal_approvals 'x'",
    ):
        response = client.post(
            "/api/terminal/approvals",
            json={"command": command, "rationale": "test", "source": "ai"},
        )
        assert response.status_code == 403, (command, response.text)
        assert response.json()["detail"]["code"] == "forbidden_command"
    pending = client.get("/api/terminal/approvals", params={"status": "pending"}).json()
    assert pending["total"] == 0
    # low-risk manual commands still need approval if proposed through the AI queue
    created = client.post(
        "/api/terminal/approvals",
        json={"command": "Write-Output 'needs approval anyway'", "source": "ai"},
    )
    assert created.status_code == 201
    assert created.json()["status"] == "pending"
    assert created.json()["risk_level"] == "low"


@pytest.mark.skipif(sys.platform != "win32" or not terminal_sessions.pty_available(), reason="Windows PTY support required")
def test_approval_decision_lifecycle_and_gateway_execution(client, workspace):
    ws: Path = workspace["ws"]

    # Reject flow: nothing executes.
    created = client.post(
        "/api/terminal/approvals",
        json={"command": "Write-Output 'never-runs'", "rationale": "reject me", "source": "ai"},
    ).json()
    rejected = client.post(f"/api/terminal/approvals/{created['id']}/reject", json={"reason": "not needed"})
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "rejected"
    assert rejected.json()["executed_at"] is None and rejected.json()["output"] is None
    # Double decision and executing a rejected request are refused.
    assert client.post(f"/api/terminal/approvals/{created['id']}/approve").status_code == 409
    assert client.post(f"/api/terminal/approvals/{created['id']}/execute").status_code == 409

    # Approve flow (PowerShell): explicit approval executes once.
    created = client.post(
        "/api/terminal/approvals",
        json={"command": "Write-Output ('APPROVED_' + 5)", "rationale": "verify gateway", "source": "ai"},
    ).json()
    assert created["status"] == "pending" and created["output"] is None
    assert client.get("/api/terminal/approvals", params={"status": "pending"}).json()["total"] == 1
    approved = client.post(f"/api/terminal/approvals/{created['id']}/approve", json={"note": "go"})
    assert approved.status_code == 200, approved.text
    data = approved.json()
    assert data["status"] == "executed"
    assert data["exit_code"] == 0
    assert "APPROVED_5" in data["output"]
    assert data["error"] is None
    assert data["executed_at"] and data["decided_at"]
    assert data["decision_note"] == "go"
    # Decision is final; re-approval cannot re-run the command.
    assert client.post(f"/api/terminal/approvals/{created['id']}/approve").status_code == 409
    assert client.post(f"/api/terminal/approvals/{created['id']}/reject").status_code == 409

    # Approve without execution, then execute via the separate gateway endpoint.
    created2 = client.post(
        "/api/terminal/approvals",
        json={"command": "echo CMD_APPROVED_9", "shell": "cmd", "source": "ai"},
    ).json()
    approved_only = client.post(
        f"/api/terminal/approvals/{created2['id']}/approve", json={"execute": False}
    ).json()
    assert approved_only["status"] == "approved" and approved_only["output"] is None
    executed = client.post(f"/api/terminal/approvals/{created2['id']}/execute", json={"note": "run"})
    assert executed.status_code == 200
    assert executed.json()["status"] == "executed"
    assert "CMD_APPROVED_9" in executed.json()["output"]

    # Pending cancel.
    created3 = client.post(
        "/api/terminal/approvals", json={"command": "Get-ChildItem", "source": "ai"}
    ).json()
    cancelled = client.post(f"/api/terminal/approvals/{created3['id']}/cancel", json={"reason": "changed mind"})
    assert cancelled.status_code == 200 and cancelled.json()["status"] == "cancelled"
    assert client.post(f"/api/terminal/approvals/{created3['id']}/cancel").status_code == 409
    assert client.post(f"/api/terminal/approvals/{created3['id']}/approve").status_code == 409

    # Failing command captures real exit code and output.
    failing = client.post(
        "/api/terminal/approvals",
        json={"command": "Write-Output 'before-exit'; exit 4", "source": "ai"},
    ).json()
    failed = client.post(f"/api/terminal/approvals/{failing['id']}/approve").json()
    assert failed["status"] == "failed"
    assert failed["exit_code"] == 4
    assert "before-exit" in failed["output"]
    assert "code 4" in failed["error"]

    # Approval bound to a real session cwd.
    session = _create_session(client, "powershell", cwd=str(workspace["sub"]))
    bound = client.post(
        "/api/terminal/approvals",
        json={
            "command": "Write-Output ('LOC_' + (Get-Location).Path)",
            "session_id": session["id"],
            "source": "ai",
        },
    ).json()
    assert Path(bound["workspace_root"]) == workspace["sub"].resolve()
    assert bound["shell"] == "powershell"
    assert Path(bound["workspace_root"]).is_dir()
    bound_result = client.post(f"/api/terminal/approvals/{bound['id']}/approve").json()
    assert bound_result["status"] == "executed"
    assert f"LOC_{workspace['sub'].resolve()}" in bound_result["output"]

    # Audit trail includes the lifecycle.
    audit = client.get("/api/terminal/audit", params={"approval_id": created["id"]}).json()["events"]
    types = {e["event_type"] for e in audit}
    assert {"approval_created", "approval_approved", "approval_executed"} <= types


@pytest.mark.skipif(sys.platform != "win32" or not terminal_sessions.pty_available(), reason="Windows PTY support required")
def test_gateway_redacts_secrets_and_enforces_timeout_and_output_limit(client, monkeypatch):
    secret = "super-secret-token-987654"
    created = client.post(
        "/api/terminal/approvals",
        json={"command": f"Write-Output 'api_key={secret}'; Write-Output 'password=hunter2'", "source": "ai"},
    ).json()
    result = client.post(f"/api/terminal/approvals/{created['id']}/approve").json()
    assert result["status"] == "executed"
    assert secret not in result["output"]
    assert "hunter2" not in result["output"]
    assert "[REDACTED]" in result["output"]

    # Persisted audit rows and summaries are also redacted.
    events = client.get("/api/terminal/audit", params={"approval_id": created["id"]}).json()["events"]
    serialized = str(events)
    assert secret not in serialized
    assert "hunter2" not in serialized

    # Timeout: the gateway kills the process and marks the request failed.
    monkeypatch.setattr(settings, "TERMINAL_COMMAND_TIMEOUT_SECONDS", 1.0)
    slow = client.post(
        "/api/terminal/approvals",
        json={"command": "Start-Sleep -Seconds 15; Write-Output 'too-late'", "source": "ai"},
    ).json()
    started = time.time()
    timed = client.post(f"/api/terminal/approvals/{slow['id']}/approve")
    elapsed = time.time() - started
    assert timed.status_code == 200
    timed_data = timed.json()
    assert timed_data["status"] == "failed"
    assert "timed out" in timed_data["error"].lower()
    assert "too-late" not in (timed_data["output"] or "")
    assert elapsed < 8.0

    # Output limit: bounded capture and termination with a truthful error.
    monkeypatch.setattr(settings, "TERMINAL_COMMAND_TIMEOUT_SECONDS", 20.0)
    monkeypatch.setattr(settings, "TERMINAL_MAX_OUTPUT_BYTES", 128)
    noisy = client.post(
        "/api/terminal/approvals",
        json={
            "command": "1..500 | ForEach-Object { Write-Output ('line-' + $_) }",
            "source": "ai",
        },
    ).json()
    limited = client.post(f"/api/terminal/approvals/{noisy['id']}/approve").json()
    assert limited["status"] == "failed"
    assert "output limit" in limited["error"].lower()
    assert "truncated" in limited["output"].lower()
    assert len(limited["output"]) < 2000


# ---------------------------------------------------------------------------
# AI assistance (mocked local model; never executes)
# ---------------------------------------------------------------------------

class _FakeOllama:
    responses: list = []
    raise_error: Optional[Exception] = None

    def __init__(self, *args, **kwargs):
        self.closed = False

    async def chat(self, **kwargs):
        if _FakeOllama.raise_error is not None:
            raise _FakeOllama.raise_error
        content = _FakeOllama.responses.pop(0)
        yield {"message": {"content": content}, "done": True}

    async def close(self):
        self.closed = True


def test_ai_assist_returns_classified_proposals_and_never_executes(client, monkeypatch, workspace):
    fake_payload = (
        '{"explanation": "List the workspace then inspect the note.", '
        '"commands": ['
        '{"command": "Get-ChildItem", "rationale": "list files"}, '
        '{"command": "Get-Content keep.txt", "rationale": "read note"}, '
        '{"command": "Stop-Service Spooler", "rationale": "stop a service"}]}'
    )
    _FakeOllama.responses = [fake_payload]
    _FakeOllama.raise_error = None
    monkeypatch.setattr(terminal_ai, "OllamaService", _FakeOllama)
    monkeypatch.setattr(terminal_ai, "get_active_model", lambda: "fake-local-model:1b")

    response = client.post(
        "/api/terminal/assist",
        json={"prompt": "show me what's in the workspace", "shell": "powershell"},
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["model"] == "fake-local-model:1b"
    assert data["executed"] is False
    assert len(data["proposals"]) == 3
    assert data["proposals"][0]["risk_level"] == "low"
    assert data["proposals"][2]["risk_level"] == "high"
    assert data["proposals"][2]["requires_approval"] is True
    assert data["proposals"][2]["forbidden"] is False
    # Proposals are not executed and do not create approvals automatically.
    assert client.get("/api/terminal/approvals", params={"status": "pending"}).json()["total"] == 0
    assert (workspace["ws"] / "keep.txt").exists()

    # Submitting a proposal creates a pending approval only.
    pending = client.post(
        "/api/terminal/approvals",
        json={
            "command": data["proposals"][0]["command"],
            "rationale": data["proposals"][0]["rationale"],
            "explanation": data["explanation"],
            "shell": "powershell",
            "source": "ai",
        },
    )
    assert pending.status_code == 201
    assert pending.json()["status"] == "pending"
    assert pending.json()["explanation"] == data["explanation"]

    # A response containing only forbidden commands still flags them forbidden.
    _FakeOllama.responses = [
        '{"explanation": "bad idea", "commands": [{"command": "Get-Content .env", "rationale": "read env"}]}'
    ]
    flagged = client.post("/api/terminal/assist", json={"prompt": "read env", "shell": "powershell"})
    assert flagged.status_code == 200
    assert flagged.json()["proposals"][0]["forbidden"] is True
    assert flagged.json()["proposals"][0]["risk_level"] == "critical"


def test_ai_assist_and_diagnose_report_ollama_failure_honestly(client, monkeypatch):
    _FakeOllama.raise_error = ollama_service.OllamaConnectionError("offline")
    monkeypatch.setattr(terminal_ai, "OllamaService", _FakeOllama)
    monkeypatch.setattr(terminal_ai, "get_active_model", lambda: "fake-local-model:1b")

    response = client.post("/api/terminal/assist", json={"prompt": "list files"})
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "ollama_unavailable"

    # Malformed JSON is rejected instead of fabricating a proposal.
    _FakeOllama.raise_error = None
    _FakeOllama.responses = ["not json at all"]
    bad = client.post("/api/terminal/assist", json={"prompt": "list files"})
    assert bad.status_code == 502
    assert bad.json()["detail"]["code"] == "ai_invalid_response"
    assert client.get("/api/terminal/approvals", params={"status": "pending"}).json()["total"] == 0


def test_ai_diagnose_requires_executed_request_and_uses_local_model(client, monkeypatch):
    pending = client.post(
        "/api/terminal/approvals", json={"command": "Get-ChildItem", "source": "ai"}
    ).json()
    not_executed = client.post(f"/api/terminal/approvals/{pending['id']}/diagnose")
    assert not_executed.status_code == 400
    assert not_executed.json()["detail"]["code"] == "approval_not_executed"

    # Simulate an already-recorded failed gateway result in the isolated DB.
    terminal_repo.update_approval(
        pending["id"],
        status="failed",
        exit_code=1,
        output="something broke",
        error="Command exited with code 1.",
        executed_at="2026-01-01T00:00:00+00:00",
    )
    _FakeOllama.responses = [
        '{"diagnosis": "The command exited with code 1.", '
        '"suggestions": [{"command": "Get-ChildItem -Force", "rationale": "include hidden entries"}]}'
    ]
    _FakeOllama.raise_error = None
    monkeypatch.setattr(terminal_ai, "OllamaService", _FakeOllama)
    monkeypatch.setattr(terminal_ai, "get_active_model", lambda: "fake-local-model:1b")

    response = client.post(f"/api/terminal/approvals/{pending['id']}/diagnose")
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["approval_id"] == pending["id"]
    assert data["model"] == "fake-local-model:1b"
    assert "code 1" in data["diagnosis"]
    assert data["suggestions"][0]["command"] == "Get-ChildItem -Force"
    assert data["suggestions"][0]["requires_approval"] is True
    # Diagnosing never creates approvals or executes suggestions.
    assert client.get("/api/terminal/approvals", params={"status": "pending"}).json()["total"] == 0
