"""Elevyn Integrated Terminal API routes.

The browser never executes shell commands itself. Manual terminals talk to a
backend PTY session manager over REST + WebSocket; AI-assisted commands go
through a persisted approval queue and a one-shot execution gateway.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from app.core.config import settings
from app.services import terminal_ai, terminal_approvals, terminal_sessions
from app.services.terminal_policy import TerminalError

logger = logging.getLogger(__name__)

router = APIRouter()

manager = terminal_sessions.manager


def _raise(exc: TerminalError) -> None:
    detail: Dict[str, Any] = {
        "detail": exc.message,
        "type": exc.code,
        "code": exc.code,
    }
    if exc.details:
        detail.update(exc.details)
    raise HTTPException(status_code=exc.status_code, detail=detail)


# ---------------------------------------------------------------------------
# Pydantic request models
# ---------------------------------------------------------------------------

class SessionCreate(BaseModel):
    shell: str = Field(..., min_length=1, max_length=20)
    cwd: Optional[str] = Field(None, max_length=1024)
    cols: int = Field(100, ge=20, le=300)
    rows: int = Field(28, ge=5, le=120)


class InputPayload(BaseModel):
    data: str = Field(..., max_length=20000)


class ResizePayload(BaseModel):
    cols: int = Field(..., ge=20, le=300)
    rows: int = Field(..., ge=5, le=120)


class ApprovalCreate(BaseModel):
    command: str = Field(..., min_length=1, max_length=4000)
    rationale: str = Field("", max_length=1000)
    explanation: Optional[str] = Field(None, max_length=4000)
    shell: Optional[str] = Field(None, max_length=20)
    session_id: Optional[str] = Field(None, max_length=64)
    workspace_root: Optional[str] = Field(None, max_length=1024)
    source: str = Field("ai", max_length=20)


class ApprovalDecision(BaseModel):
    note: Optional[str] = Field("", max_length=1000)
    execute: bool = True


class ApprovalReject(BaseModel):
    reason: Optional[str] = Field("", max_length=1000)


class ApprovalCancel(BaseModel):
    reason: Optional[str] = Field("", max_length=1000)


class ApprovalExecute(BaseModel):
    note: Optional[str] = Field("", max_length=1000)


class AssistRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=2000)
    shell: Optional[str] = Field(None, max_length=20)
    cwd: Optional[str] = Field(None, max_length=1024)
    session_id: Optional[str] = Field(None, max_length=64)


# ---------------------------------------------------------------------------
# Info / workspace / sessions
# ---------------------------------------------------------------------------

@router.get("/terminal/info", summary="Terminal capabilities, shells, limits and policy")
def terminal_info() -> Dict[str, Any]:
    return terminal_sessions.get_info()


@router.get("/terminal/workspace", summary="List directories inside the approved workspace")
def terminal_workspace(path: Optional[str] = Query(None, max_length=1024)) -> Dict[str, Any]:
    try:
        return manager.workspace_listing(path)
    except TerminalError as exc:
        _raise(exc)


@router.get("/terminal/sessions", summary="List terminal sessions")
def terminal_list_sessions(
    all: bool = Query(False, description="Include persisted history, not just live sessions."),
    limit: int = Query(50, ge=1, le=200),
) -> Dict[str, Any]:
    return manager.list_sessions(include_all=all, limit=limit)


@router.post("/terminal/sessions", status_code=201, summary="Create a real PTY terminal session")
def terminal_create_session(payload: SessionCreate) -> Dict[str, Any]:
    try:
        return manager.create_session(
            shell=payload.shell,
            cwd=payload.cwd,
            cols=payload.cols,
            rows=payload.rows,
        )
    except TerminalError as exc:
        _raise(exc)


# Static approval routes are declared before the parameterised session route
# patterns below, matching the project's routing convention.


@router.get("/terminal/sessions/{session_id}", summary="Get terminal session metadata")
def terminal_get_session(session_id: str) -> Dict[str, Any]:
    try:
        return manager.get_session_public(session_id)
    except TerminalError as exc:
        _raise(exc)


@router.get("/terminal/sessions/{session_id}/output", summary="Get the in-memory output ring for a session")
def terminal_get_output(session_id: str) -> Dict[str, Any]:
    try:
        return manager.get_output_snapshot(session_id)
    except TerminalError as exc:
        _raise(exc)


@router.delete("/terminal/sessions/{session_id}", summary="Close a terminal session and its process tree")
def terminal_close_session(session_id: str) -> Dict[str, Any]:
    try:
        return manager.close_session(session_id)
    except TerminalError as exc:
        _raise(exc)


@router.post("/terminal/sessions/{session_id}/input", summary="Write input to a terminal session")
def terminal_input(session_id: str, payload: InputPayload) -> Dict[str, Any]:
    try:
        return manager.write_input(session_id, payload.data)
    except TerminalError as exc:
        _raise(exc)


@router.post("/terminal/sessions/{session_id}/resize", summary="Resize a terminal session PTY")
def terminal_resize(session_id: str, payload: ResizePayload) -> Dict[str, Any]:
    try:
        return manager.resize_session(session_id, payload.cols, payload.rows)
    except TerminalError as exc:
        _raise(exc)


@router.post("/terminal/sessions/{session_id}/cancel", summary="Send Ctrl+C to cancel input or the foreground command")
def terminal_cancel(session_id: str) -> Dict[str, Any]:
    try:
        return manager.cancel_input(session_id)
    except TerminalError as exc:
        _raise(exc)


# ---------------------------------------------------------------------------
# WebSocket streaming
# ---------------------------------------------------------------------------

def _allowed_ws_origins() -> set[str]:
    base = settings.FRONTEND_ORIGIN.rstrip("/")
    return {
        base,
        base.replace("localhost", "127.0.0.1"),
        base.replace("127.0.0.1", "localhost"),
    }


@router.websocket("/terminal/sessions/{session_id}/stream")
async def terminal_stream(websocket: WebSocket, session_id: str) -> None:
    origin = websocket.headers.get("origin")
    if origin and origin.rstrip("/") not in _allowed_ws_origins():
        await websocket.close(code=1008)
        return

    loop = asyncio.get_running_loop()
    try:
        metadata, snapshot, queue, live = manager.subscribe(session_id, loop)
    except TerminalError as exc:
        await websocket.accept()
        await websocket.send_json(
            {"type": "error", "code": exc.code, "message": exc.message}
        )
        await websocket.close(code=4404)
        return

    await websocket.accept()
    await websocket.send_json({"type": "snapshot", "session": metadata, "data": snapshot})
    if not live:
        await websocket.send_json(
            {"type": "exit", "session": metadata, "reason": "session_not_live"}
        )
        await websocket.close(code=1000)
        return

    async def sender() -> None:
        while True:
            message = await queue.get()
            await websocket.send_json(message)
            if message.get("type") == "exit":
                return

    async def receiver() -> None:
        while True:
            payload = await websocket.receive_json()
            if not isinstance(payload, dict):
                continue
            mtype = payload.get("type")
            if mtype == "input":
                text = payload.get("data", "")
                if not isinstance(text, str):
                    continue
                try:
                    await asyncio.to_thread(manager.write_input, session_id, text)
                except TerminalError as exc:
                    # Policy blocks are already dispatched as notices by the
                    # manager; other failures (closed session, write error)
                    # are reported directly here.
                    if exc.code != "command_blocked":
                        await websocket.send_json(
                            {
                                "type": "notice",
                                "level": "error",
                                "code": exc.code,
                                "message": exc.message,
                            }
                        )
            elif mtype == "resize":
                try:
                    cols = int(payload.get("cols", 0))
                    rows = int(payload.get("rows", 0))
                    await asyncio.to_thread(manager.resize_session, session_id, cols, rows)
                except (TypeError, ValueError):
                    pass
                except TerminalError:
                    pass
            elif mtype == "cancel":
                try:
                    await asyncio.to_thread(manager.cancel_input, session_id)
                except TerminalError:
                    pass
            elif mtype == "ping":
                await websocket.send_json({"type": "pong"})

    send_task = asyncio.create_task(sender())
    recv_task = asyncio.create_task(receiver())
    try:
        done, pending = await asyncio.wait(
            {send_task, recv_task}, return_when=asyncio.FIRST_COMPLETED
        )
        for task in pending:
            task.cancel()
        for task in pending:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        for task in done:
            with contextlib.suppress(WebSocketDisconnect, asyncio.CancelledError):
                task.result()
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("Terminal WebSocket error for session %s", session_id)
    finally:
        for task in (send_task, recv_task):
            if not task.done():
                task.cancel()
        manager.unsubscribe(session_id, queue)
        with contextlib.suppress(Exception):
            await websocket.close(code=1000)


# ---------------------------------------------------------------------------
# Audit
# ---------------------------------------------------------------------------

@router.get("/terminal/audit", summary="Redacted terminal audit log")
def terminal_audit(
    limit: int = Query(100, ge=1, le=500),
    session_id: Optional[str] = Query(None, max_length=64),
    approval_id: Optional[int] = Query(None, ge=1),
) -> Dict[str, Any]:
    return manager.list_audit(limit=limit, session_id=session_id, approval_id=approval_id)


# ---------------------------------------------------------------------------
# Approvals / AI gateway
# ---------------------------------------------------------------------------

@router.get("/terminal/approvals", summary="List terminal approval requests")
def terminal_list_approvals(
    status: Optional[str] = Query("pending", max_length=20),
    limit: int = Query(50, ge=1, le=200),
) -> Dict[str, Any]:
    try:
        return terminal_approvals.list_approvals(status=status, limit=limit)
    except TerminalError as exc:
        _raise(exc)


@router.post("/terminal/approvals", status_code=201, summary="Create a pending terminal command approval request")
def terminal_create_approval(payload: ApprovalCreate) -> Dict[str, Any]:
    try:
        return terminal_approvals.create_approval(
            command=payload.command,
            rationale=payload.rationale or "",
            explanation=payload.explanation,
            shell=payload.shell,
            session_id=payload.session_id,
            workspace_root=payload.workspace_root,
            source=payload.source or "ai",
        )
    except TerminalError as exc:
        _raise(exc)


@router.get("/terminal/approvals/{approval_id}", summary="Get one approval request")
def terminal_get_approval(approval_id: int) -> Dict[str, Any]:
    try:
        return terminal_approvals.get_approval(approval_id)
    except TerminalError as exc:
        _raise(exc)


@router.post("/terminal/approvals/{approval_id}/approve", summary="Approve (and by default run once) a pending request")
def terminal_approve(
    approval_id: int, payload: Optional[ApprovalDecision] = None
) -> Dict[str, Any]:
    body = payload or ApprovalDecision()
    try:
        return terminal_approvals.decide_approval(
            approval_id, "approve", note=body.note or "", execute=body.execute
        )
    except TerminalError as exc:
        _raise(exc)


@router.post("/terminal/approvals/{approval_id}/reject", summary="Reject a pending request")
def terminal_reject(
    approval_id: int, payload: Optional[ApprovalReject] = None
) -> Dict[str, Any]:
    body = payload or ApprovalReject()
    try:
        return terminal_approvals.decide_approval(
            approval_id, "reject", note=body.reason or ""
        )
    except TerminalError as exc:
        _raise(exc)


@router.post("/terminal/approvals/{approval_id}/execute", summary="Execute an already-approved request")
def terminal_execute(
    approval_id: int, payload: Optional[ApprovalExecute] = None
) -> Dict[str, Any]:
    body = payload or ApprovalExecute()
    try:
        return terminal_approvals.execute_approved(approval_id, note=body.note or "")
    except TerminalError as exc:
        _raise(exc)


@router.post("/terminal/approvals/{approval_id}/cancel", summary="Cancel a pending request or abort an in-flight execution")
def terminal_cancel_approval(
    approval_id: int, payload: Optional[ApprovalCancel] = None
) -> Dict[str, Any]:
    body = payload or ApprovalCancel()
    try:
        return terminal_approvals.cancel_approval(approval_id, reason=body.reason or "")
    except TerminalError as exc:
        _raise(exc)


@router.post("/terminal/approvals/{approval_id}/diagnose", summary="Ask local Ollama to diagnose an executed/failed request")
async def terminal_diagnose_approval(approval_id: int) -> Dict[str, Any]:
    try:
        return await terminal_ai.diagnose_approval(approval_id)
    except TerminalError as exc:
        _raise(exc)


@router.post("/terminal/assist", summary="Ask local Ollama to propose commands (never executes)")
async def terminal_assist(payload: AssistRequest) -> Dict[str, Any]:
    try:
        return await terminal_ai.propose_commands(
            prompt=payload.prompt,
            shell=payload.shell,
            cwd=payload.cwd,
            session_id=payload.session_id,
        )
    except TerminalError as exc:
        _raise(exc)
