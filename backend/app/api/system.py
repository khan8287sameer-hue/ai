"""System telemetry and runtime-control routes for the Dashboard Command Centre.

All telemetry values are measured from the local machine. Ollama process
control is limited to the fixed ``ollama serve`` command and only stops a
process this backend started itself. Model switching validates the requested
model against the models installed in Ollama before persisting it.
"""

from typing import Any, Dict

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from app.services import system_service as system

router = APIRouter()


class ActiveModelUpdate(BaseModel):
    model: str = Field(..., min_length=1, max_length=200)


def _raise(exc: system.SystemServiceError) -> None:
    raise HTTPException(
        status_code=exc.status_code,
        detail={"detail": exc.message, "type": exc.code, "code": exc.code},
    )


@router.get(
    "/system/telemetry",
    summary="Live local system telemetry",
    description=(
        "Real CPU, memory, disk, optional GPU, process, uptime, backend, SQLite and "
        "loopback Ollama measurements. GPU utilization is null with supported=false "
        "when the platform exposes no GPU counters."
    ),
)
def system_telemetry() -> Dict[str, Any]:
    try:
        return system.get_telemetry()
    except system.SystemServiceError as exc:
        _raise(exc)


@router.get(
    "/system/pulse",
    summary="Resource history since backend start",
    description=(
        "Bounded in-memory history of real resource samples recorded by the backend "
        "sampler (5 s interval, 1 h capacity), plus a fresh telemetry snapshot."
    ),
)
def system_pulse(
    limit: int = Query(180, ge=10, le=720, description="Maximum samples to return."),
) -> Dict[str, Any]:
    return system.get_pulse(limit=limit)


@router.put(
    "/system/model",
    summary="Switch the active local model",
    description=(
        "Persist the active model after verifying it is installed in the local Ollama "
        "runtime. Fails with 503 when Ollama is unreachable and 400 when the model is "
        "not installed."
    ),
)
def system_set_model(payload: ActiveModelUpdate) -> Dict[str, Any]:
    try:
        return system.set_active_model(payload.model)
    except system.SystemServiceError as exc:
        _raise(exc)


@router.post(
    "/system/ollama/start",
    summary="Start Ollama if it is not running",
    description=(
        "Starts the fixed 'ollama serve' command (resolved from PATH, no shell, no "
        "user arguments) only when Ollama is not already reachable. The child process "
        "is tracked by this backend."
    ),
)
def system_start_ollama() -> Dict[str, Any]:
    try:
        return system.start_ollama()
    except system.SystemServiceError as exc:
        _raise(exc)


@router.post(
    "/system/ollama/stop",
    summary="Stop the Ollama process started by elevyn.log",
    description=(
        "Only terminates an Ollama process that this backend launched. Externally "
        "managed runtimes are never stopped; the request is rejected with 409."
    ),
)
def system_stop_ollama() -> Dict[str, Any]:
    try:
        return system.stop_ollama()
    except system.SystemServiceError as exc:
        _raise(exc)
