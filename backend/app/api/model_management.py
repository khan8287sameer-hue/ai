"""Model management API routes for Ollama model operations."""

import httpx
from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel

from app.services.ai.ollama_service import (
    OllamaService,
    OllamaServiceError,
    OllamaConnectionError,
)

router = APIRouter()

_service: OllamaService | None = None


def _get_service() -> OllamaService:
    global _service
    if _service is None:
        _service = OllamaService()
    return _service


class PullModelRequest(BaseModel):
    model: str


class PullModelResponse(BaseModel):
    status: str
    model: str
    message: str


class DeleteModelRequest(BaseModel):
    model: str


class DeleteModelResponse(BaseModel):
    status: str
    model: str
    message: str


@router.post(
    "/models/pull",
    response_model=PullModelResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Pull a model from Ollama",
    description="Download and install a model from the Ollama library. "
                "This is a user-initiated action - models are never "
                "automatically downloaded.",
)
async def pull_model(request: PullModelRequest):
    """Pull a model from Ollama. User must explicitly request this."""
    service = _get_service()

    # First check if Ollama is available
    try:
        connected = await service.check_availability()
        if not connected:
            raise HTTPException(
                status_code=503,
                detail={
                    "detail": "Ollama is not available.",
                    "type": "connection_error",
                },
            )
    except Exception:
        raise HTTPException(
            status_code=503,
            detail={
                "detail": "Ollama is not available.",
                "type": "connection_error",
            },
        )

    # Check if model already installed
    try:
        models_response = await service.list_models()
        model_names = [m.name for m in models_response.models]
        if request.model in model_names:
            return PullModelResponse(
                status="already_installed",
                model=request.model,
                message=f"Model '{request.model}' is already installed.",
            )
    except Exception:
        pass

    # Pull the model from Ollama
    try:
        client = await service._get_client()
        response = await client.post(
            "/api/pull",
            json={"name": request.model},
            timeout=httpx.Timeout(300.0),  # 5 minute timeout for large models
        )
        response.raise_for_status()
        return PullModelResponse(
            status="success",
            model=request.model,
            message=f"Model '{request.model}' pulled successfully.",
        )
    except httpx.HTTPStatusError as exc:
        detail = f"Ollama API error: {exc.response.status_code}"
        try:
            error_body = exc.response.json()
            detail = error_body.get("error", detail)
        except Exception:
            pass
        raise HTTPException(
            status_code=exc.response.status_code,
            detail={
                "detail": detail,
                "type": "model_pull_error",
            },
        )
    except httpx.ConnectError as exc:
        raise HTTPException(
            status_code=503,
            detail={
                "detail": "Cannot connect to Ollama.",
                "type": "connection_error",
            },
        )
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail={
                "detail": f"Failed to pull model: {str(exc)}",
                "type": "model_pull_error",
            },
        )


@router.delete(
    "/models/{model_name}",
    response_model=DeleteModelResponse,
    summary="Delete a model from Ollama",
    description="Remove a model from the local Ollama instance. "
                "This action cannot be undone.",
)
async def delete_model(model_name: str):
    """Delete a model from Ollama. Requires explicit user confirmation."""
    service = _get_service()

    # Check if Ollama is available
    try:
        connected = await service.check_availability()
        if not connected:
            raise HTTPException(
                status_code=503,
                detail={
                    "detail": "Ollama is not available.",
                    "type": "connection_error",
                },
            )
    except Exception:
        raise HTTPException(
            status_code=503,
            detail={
                "detail": "Ollama is not available.",
                "type": "connection_error",
            },
        )

    # Check if model exists
    try:
        models_response = await service.list_models()
        model_names = [m.name for m in models_response.models]
        if model_name not in model_names:
            raise HTTPException(
                status_code=404,
                detail={
                    "detail": f"Model '{model_name}' is not installed.",
                    "type": "model_not_found",
                },
            )
    except HTTPException:
        raise
    except Exception:
        pass

    # Delete the model from Ollama
    try:
        client = await service._get_client()
        response = await client.delete(
            "/api/delete",
            json={"name": model_name},
        )
        response.raise_for_status()
        return DeleteModelResponse(
            status="success",
            model=model_name,
            message=f"Model '{model_name}' deleted successfully.",
        )
    except httpx.HTTPStatusError as exc:
        detail = f"Ollama API error: {exc.response.status_code}"
        try:
            error_body = exc.response.json()
            detail = error_body.get("error", detail)
        except Exception:
            pass
        raise HTTPException(
            status_code=exc.response.status_code,
            detail={
                "detail": detail,
                "type": "model_delete_error",
            },
        )
    except httpx.ConnectError as exc:
        raise HTTPException(
            status_code=503,
            detail={
                "detail": "Cannot connect to Ollama.",
                "type": "connection_error",
            },
        )
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail={
                "detail": f"Failed to delete model: {str(exc)}",
                "type": "model_delete_error",
            },
        )
