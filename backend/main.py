"""elevyn.log FastAPI application entry point.

Run locally with:

    uvicorn main:app --host 127.0.0.1 --port 8000

The backend binds to the loopback interface only (127.0.0.1) and is never
exposed to the LAN or the public internet.
"""

import importlib
import inspect
from contextlib import asynccontextmanager
from urllib.parse import urlparse

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.activity import router as activity_router
from app.api.agents import router as agents_router
from app.api.backup import router as backup_router
from app.api.chat import router as chat_router
from app.api.conversations import router as conversations_router
from app.api.files import router as files_router
from app.api.git import router as git_router
from app.api.health import router as health_router
from app.api.academy import router as academy_router
from app.api.knowledge import router as knowledge_router
from app.api.memory import router as memory_router
from app.api.model_management import router as model_management_router
from app.api.models import router as models_router
from app.api.projects import router as projects_router
from app.api.runtime import router as runtime_router
from app.api.search import router as search_router
from app.api.skills import router as skills_router
from app.api.settings import router as settings_router
from app.api.system import router as system_router
from app.api.tasks import router as tasks_router
from app.api.terminal import router as terminal_router
from app.api.tools import router as tools_router
from app.api.visualizations import router as visualizations_router
from app.api.local_projects import router as local_projects_router
from app.api.cybersecurity import router as cybersecurity_router
from app.api.osint import router as osint_router
from app.api.artex import proxy_router as artex_proxy_router
from app.api.artex import router as artex_router
from app.api.vpn import router as vpn_router
from app.api.capabilities import router as capabilities_router
from app.api.providers import router as providers_router
from app.api.guard import router as guard_router
from app.api.evidence import router as evidence_router
from app.api.code_audit import router as code_audit_router
from app.api.rag import router as rag_router
from app.api.orchestration import router as orchestration_router
from app.api.learning import router as learning_router
from app.api.editor import router as editor_router
from app.api.mcp import router as mcp_router
from app.api.diagnostics import router as diagnostics_router
from app.api.playbooks import router as playbooks_router
# Platform Power Upgrade APIs (v25)
from app.api.cases import router as cases_router
from app.api.reports import router as reports_router
from app.api.audit_chain import router as audit_chain_router
from app.api.automation import router as automation_router
from app.api.prompts import router as prompts_router
from app.api.webhooks import router as webhooks_router
from app.api.plugins import router as plugins_router
from app.api.backup_records import router as backup_records_router
from app.api.safe_checks import router as safe_checks_router
from app.api.monitoring import router as monitoring_router
from app.api.mission import router as mission_router
from app.api.tool_setup import router as tool_setup_router
from app.db.migrations import initialize_database
from app.core.config import settings
from app.services import monitor_service, system_service, terminal_sessions
from app.services.git_service import GitError


async def _run_stale_recovery(module_path: str, function_name: str) -> None:
    """Invoke an optional startup recovery hook without blocking startup.

    Background jobs (agent runs, learning-lab evaluations) cannot survive a
    backend restart, so their services expose recovery hooks that mark
    interrupted work honestly as failed.
    """
    try:
        module = importlib.import_module(module_path)
        hook = getattr(module, function_name, None)
        if hook is None:
            return
        result = hook()
        if inspect.isawaitable(result):
            await result
    except Exception:
        # Recovery is best-effort and must never prevent the API from starting.
        pass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Start local telemetry/terminal managers and clean up managed processes."""
    system_service.sampler_started()
    terminal_sessions.started()
    await _run_stale_recovery(
        "app.services.agent_orchestrator", "recover_stale_jobs"
    )
    await _run_stale_recovery("app.services.learning_lab", "recover_stale_runs")
    await _run_stale_recovery("app.services.monitor_service", "start_monitor_worker")
    try:
        yield
    finally:
        monitor_service.stop_monitor_worker()
        terminal_sessions.shutdown()
        system_service.shutdown()


app = FastAPI(
    title="elevyn.log",
    description="Local-first AI platform backend (Phase 3: Persistent AI Workspace).",
    version=settings.APP_VERSION,
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

# CORS is handled by the local_origin_guard middleware below (adds
# Access-Control-Allow-Origin for loopback origins). No separate
# CORSMiddleware is needed.

_LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1", "testserver"}
_LOOPBACK_ORIGIN_HOSTS = {"localhost", "127.0.0.1", "::1"}


def _url_hostname(value: str) -> str:
    try:
        parsed = urlparse(value if "://" in value else f"//{value}")
        return (parsed.hostname or "").lower()
    except Exception:
        return ""


def _is_loopback_origin(origin: str) -> bool:
    try:
        parsed = urlparse(origin)
        return parsed.scheme in ("http", "https") and (parsed.hostname or "").lower() in _LOOPBACK_ORIGIN_HOSTS
    except Exception:
        return False


@app.middleware("http")
async def local_origin_guard(request: Request, call_next):
    """Block DNS rebinding and cross-site browser requests to the local API.

    Only loopback Host headers are accepted. Requests carrying an Origin
    header from a non-loopback origin are rejected, preventing malicious
    websites from driving the local backend through the user's browser.

    CORS headers are added for loopback origins so the Next.js frontend
    (e.g. localhost:3000 -> 127.0.0.1:8000) can call the API reliably.
    """
    if not settings.LOCAL_ORIGIN_GUARD:
        return await call_next(request)

    host_header = request.headers.get("host", "")
    host = _url_hostname(host_header)
    if host and host not in _LOOPBACK_HOSTS:
        return JSONResponse(
            status_code=400,
            content={
                "detail": "Invalid Host header. elevyn.log only serves loopback hosts.",
                "type": "invalid_host",
            },
        )

    origin = request.headers.get("origin")
    if origin and not _is_loopback_origin(origin):
        return JSONResponse(
            status_code=403,
            content={
                "detail": "Cross-origin requests from non-local origins are not allowed.",
                "type": "origin_forbidden",
            },
        )

    # Note: sec-fetch-site is intentionally NOT used to block cross-site
    # requests. Frontend (localhost:3000) and backend (127.0.0.1:8000) are
    # different loopback sites from the browser's perspective, so local
    # development legitimately sends sec-fetch-site: cross-site. The Origin
    # header check above already provides precise protection.

    # Handle CORS preflight (OPTIONS) directly so the browser gets proper
    # Access-Control-Allow-Origin headers without needing a matching route.
    if request.method == "OPTIONS" and origin and _is_loopback_origin(origin):
        return JSONResponse(
            status_code=200,
            content={},
            headers={
                "Access-Control-Allow-Origin": origin,
                "Access-Control-Allow-Credentials": "true",
                "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
                "Access-Control-Allow-Headers": "Content-Type, Accept",
                "Access-Control-Max-Age": "86400",
            },
        )

    response = await call_next(request)

    # Add CORS headers for trusted loopback origins. This ensures the
    # browser can access the API from any loopback frontend origin.
    if origin and _is_loopback_origin(origin):
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Allow-Credentials"] = "true"

    return response

# Initialize database on startup
initialize_database()

# Health endpoint: GET /api/health
app.include_router(health_router, prefix="/api")

# Ollama runtime endpoints
app.include_router(runtime_router, prefix="/api")
app.include_router(models_router, prefix="/api")
app.include_router(model_management_router, prefix="/api")
app.include_router(chat_router, prefix="/api")

# Conversation management
app.include_router(conversations_router, prefix="/api")

# Agent management
app.include_router(agents_router, prefix="/api")

# Tool execution
app.include_router(tools_router, prefix="/api")

# Project management
app.include_router(projects_router, prefix="/api")

# Project file management
app.include_router(files_router, prefix="/api")

# Application settings
app.include_router(settings_router, prefix="/api")

# Memory management
app.include_router(memory_router, prefix="/api")

# Search
app.include_router(search_router, prefix="/api")

# Skills management
app.include_router(skills_router, prefix="/api")

# Academy
app.include_router(academy_router, prefix="/api/academy")

# Knowledge base
app.include_router(knowledge_router, prefix="/api")

# Activity feed (aggregated from persisted records)
app.include_router(activity_router, prefix="/api")

# Git workspace (repositories, branches, commits, GitHub sync)
app.include_router(git_router, prefix="/api")

# Advanced visualization data (read-only summaries of real local state)
app.include_router(visualizations_router, prefix="/api")

# Local system telemetry and scoped runtime controls (Dashboard Command Centre)
app.include_router(system_router, prefix="/api")

# Elevyn Integrated Terminal (PTY sessions, streaming, AI approval gateway)
app.include_router(terminal_router, prefix="/api")

# AI task orchestration (natural language -> decomposable plans -> approval gateway)
app.include_router(tasks_router, prefix="/api")

# Cybersecurity Ecosystem (tool registry, skills, assessments, findings)
app.include_router(cybersecurity_router, prefix="/api")

# Local Project Management (folder picker, project registration)
app.include_router(local_projects_router, prefix="/api")

# Backup and recovery
app.include_router(backup_router, prefix="/api")

# AI providers, API keys and local secrets vault
app.include_router(providers_router, prefix="/api")

# Guard engine, evidence vault, asset and exploration graph
app.include_router(guard_router, prefix="/api")
app.include_router(evidence_router, prefix="/api")

# Code security analysis (SAST / dependency / secrets / IaC)
app.include_router(code_audit_router, prefix="/api")

# Knowledge ingestion, chunks and hybrid RAG search
app.include_router(rag_router, prefix="/api")

# Multi-agent orchestration + learning lab
app.include_router(orchestration_router, prefix="/api")
app.include_router(learning_router, prefix="/api")

# Code editor (registered local projects only)
app.include_router(editor_router, prefix="/api")

# Local MCP servers and playbooks
app.include_router(mcp_router, prefix="/api")
app.include_router(playbooks_router, prefix="/api")

# Diagnostics and onboarding
app.include_router(diagnostics_router, prefix="/api")

# OSINT Intelligence Centre
app.include_router(osint_router, prefix="/api")

# ARTEX integration (vendored local service; loopback only)
app.include_router(artex_router, prefix="/api")

# Custom VPN (WireGuard control plane)
app.include_router(vpn_router, prefix="/api")
# Universal Tools & Skills capability registry
app.include_router(capabilities_router, prefix="/api")

# Platform Power Upgrade APIs (v25)
app.include_router(cases_router, prefix="/api")
app.include_router(reports_router, prefix="/api")
app.include_router(audit_chain_router, prefix="/api")
app.include_router(automation_router, prefix="/api")
app.include_router(prompts_router, prefix="/api")
app.include_router(webhooks_router, prefix="/api")
app.include_router(plugins_router, prefix="/api")
app.include_router(backup_records_router, prefix="/api")
app.include_router(safe_checks_router, prefix="/api")
app.include_router(monitoring_router, prefix="/api")
app.include_router(mission_router, prefix="/api")
app.include_router(tool_setup_router, prefix="/api")

# ARTEX same-origin console proxy (no prefix; catch-all registered last)
app.include_router(artex_proxy_router)


@app.get("/", include_in_schema=False)
async def root():
    return {
        "name": "elevyn.log",
        "version": settings.APP_VERSION,
        "status": "ok",
    }


@app.exception_handler(GitError)
async def git_error_handler(request: Request, exc: GitError):
    """Return Git failures as structured, user-facing error messages."""
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": {"detail": exc.message, "type": "git_error"}},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    """Basic error handling: return JSON instead of leaking stack traces."""
    return JSONResponse(
        status_code=500,
        content={
            "detail": "internal server error",
            "type": "server_error",
        },
    )
