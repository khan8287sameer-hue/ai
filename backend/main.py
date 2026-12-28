"""elevyn.log FastAPI application entry point.

Run locally with:

    uvicorn main:app --host 127.0.0.1 --port 8000

The backend binds to the loopback interface only (127.0.0.1) and is never
exposed to the LAN or the public internet.
"""

from contextlib import asynccontextmanager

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
from app.db.migrations import initialize_database
from app.core.config import settings
from app.services import system_service, terminal_sessions
from app.services.git_service import GitError


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Start local telemetry/terminal managers and clean up managed processes."""
    system_service.sampler_started()
    terminal_sessions.started()
    try:
        yield
    finally:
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

# CORS: allow only the local frontend origin. No wildcard origins.
# Support both localhost and 127.0.0.1 for the Next.js dev server.
cors_origins = [
    settings.FRONTEND_ORIGIN,
    settings.FRONTEND_ORIGIN.replace("localhost", "127.0.0.1"),
    settings.FRONTEND_ORIGIN.replace("127.0.0.1", "localhost"),
]
# De-duplicate while preserving order
cors_origins = list(dict.fromkeys(cors_origins))

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)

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
