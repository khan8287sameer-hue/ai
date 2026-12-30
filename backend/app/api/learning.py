"""Learning Lab evaluation API.

Endpoints for creating, listing, inspecting, cancelling and deleting model
evaluation runs. Delegates to ``app.services.learning_lab``.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status

from app.services import learning_lab

router = APIRouter()


def _http_error(status_code: int, detail: str, error_type: str) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={"detail": detail, "type": error_type},
    )


def _handle_service_error(exc: Exception) -> HTTPException:
    return _http_error(500, str(exc) or "internal server error", "server_error")


# ---------------------------------------------------------------------------
# Eval runs
# ---------------------------------------------------------------------------


@router.post(
    "/learning/runs",
    status_code=status.HTTP_201_CREATED,
    summary="Create and start a model evaluation run",
)
async def create_run(payload: Dict[str, Any]):
    if not isinstance(payload, dict):
        raise _http_error(400, "Invalid request body.", "invalid_request")

    name = payload.get("name", "")
    name = str(name).strip() if isinstance(name, str) else ""
    description = payload.get("description", "")
    description = str(description).strip() if isinstance(description, str) else ""
    dataset = payload.get("dataset", None)
    models = payload.get("models", None)
    temperature = payload.get("temperature", None)
    max_tokens = payload.get("max_tokens", None)

    try:
        run = await learning_lab.create_run(
            name=name,
            description=description,
            dataset=dataset,
            models=models,
            temperature=temperature,
            max_tokens=max_tokens,
        )
    except ValueError as exc:
        raise _http_error(400, str(exc), "invalid_request")
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to create run", "server_error")
    return run


@router.get("/learning/runs", summary="List evaluation runs")
def list_runs(
    status: Optional[str] = Query(None, description="Filter by run status"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    try:
        return learning_lab.list_runs(status=status, limit=limit, offset=offset)
    except ValueError as exc:
        raise _http_error(400, str(exc), "invalid_request")
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to list runs", "server_error")


@router.get("/learning/runs/{run_id}", summary="Get a single evaluation run")
def get_run(run_id: int):
    try:
        return learning_lab.get_run(run_id)
    except ValueError as exc:
        raise _http_error(404, str(exc), "run_not_found")
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to get run", "server_error")


@router.post("/learning/runs/{run_id}/cancel", summary="Cancel an evaluation run")
def cancel_run(run_id: int):
    try:
        return learning_lab.cancel_run(run_id)
    except ValueError as exc:
        if "not found" in str(exc):
            raise _http_error(404, str(exc), "run_not_found")
        raise _http_error(409, str(exc), "run_not_cancellable")
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to cancel run", "server_error")


@router.delete("/learning/runs/{run_id}", summary="Delete a finished evaluation run")
def delete_run(run_id: int):
    try:
        learning_lab.delete_run(run_id)
    except ValueError as exc:
        if "not found" in str(exc):
            raise _http_error(404, str(exc), "run_not_found")
        raise _http_error(409, str(exc), "run_not_deletable")
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to delete run", "server_error")
    return {"deleted": True}
