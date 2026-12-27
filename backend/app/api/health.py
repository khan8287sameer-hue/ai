"""Health-check API route."""

from fastapi import APIRouter

from app.core.config import settings

router = APIRouter()


@router.get(
    "/health",
    summary="Application health",
    description="Return application status and version.",
)
async def health():
    """Health endpoint.

    Returns the application status and version. No external systems
    (database, Ollama, network) are contacted in Phase 0.
    """
    return {
        "status": "ok",
        "version": settings.APP_VERSION,
        "environment": settings.APP_ENV,
    }
