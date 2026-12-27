"""elevyn.log FastAPI application entry point.

Run locally with:

    uvicorn main:app --host 127.0.0.1 --port 8000

The backend binds to the loopback interface only (127.0.0.1) and is never
exposed to the LAN or the public internet.
"""

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.api.health import router as health_router
from app.core.config import settings

app = FastAPI(
    title="elevyn.log",
    description="Local-first AI platform backend (Phase 0 foundation).",
    version=settings.APP_VERSION,
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
)

# Health endpoint: GET /api/health
app.include_router(health_router, prefix="/api")


@app.get("/", include_in_schema=False)
async def root():
    return {
        "name": "elevyn.log",
        "version": settings.APP_VERSION,
        "status": "ok",
    }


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
