"""Runtime status API route."""

from fastapi import APIRouter, HTTPException

from app.services.ai.ollama_service import (
    OllamaService,
    OllamaServiceError,
)
from app.models.ai import RuntimeStatusResponse

router = APIRouter()

_service: OllamaService | None = None


def _get_service() -> OllamaService:
    global _service
    if _service is None:
        _service = OllamaService()
    return _service


@router.get(
    "/runtime/status",
    response_model=RuntimeStatusResponse,
    summary="Ollama runtime status",
    description="Check if Ollama is reachable and list running models.",
)
async def runtime_status():
    """Return Ollama runtime status.

    Returns whether Ollama is connected, the base URL, the default model,
    and the list of models currently loaded in Ollama.
    """
    service = _get_service()
    try:
        status = await service.get_runtime_status()
        return status
    except OllamaServiceError as exc:
        raise HTTPException(
            status_code=503,
            detail={
                "detail": exc.message,
                "type": "service_error",
                "code": exc.code,
            },
        )
    except Exception:
        raise HTTPException(
            status_code=500,
            detail={
                "detail": "internal server error",
                "type": "server_error",
            },
        )
