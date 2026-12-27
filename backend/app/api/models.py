"""Models API route."""

from fastapi import APIRouter, HTTPException

from app.services.ai.ollama_service import (
    OllamaService,
    OllamaServiceError,
    OllamaConnectionError,
)
from app.models.ai import ModelsListResponse

router = APIRouter()

_service: OllamaService | None = None


def _get_service() -> OllamaService:
    global _service
    if _service is None:
        _service = OllamaService()
    return _service


@router.get(
    "/models",
    response_model=ModelsListResponse,
    summary="List installed models",
    description="Retrieve models installed in the local Ollama instance.",
)
async def list_models():
    """Return the list of models installed in Ollama.

    Includes model name, size, family, parameter size, quantization,
    context length, and installed status.
    """
    service = _get_service()
    try:
        models_response = await service.list_models()
        return models_response
    except OllamaConnectionError as exc:
        raise HTTPException(
            status_code=503,
            detail={
                "detail": exc.message,
                "type": "connection_error",
                "code": exc.code,
            },
        )
    except OllamaServiceError as exc:
        raise HTTPException(
            status_code=500,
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
