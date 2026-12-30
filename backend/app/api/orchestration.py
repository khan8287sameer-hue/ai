"""Multi-agent job orchestration API.

Endpoints for creating, listing, inspecting, cancelling and deleting agent
jobs, plus CRUD for workflow templates. Delegates to
``app.services.agent_orchestrator``.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, status

from app.services import agent_orchestrator
from app.services.agent_orchestrator import OrchestrationError

router = APIRouter()


def _http_error(status_code: int, detail: str, error_type: str) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={"detail": detail, "type": error_type},
    )


def _handle_service_error(exc: Exception) -> HTTPException:
    if isinstance(exc, OrchestrationError):
        return _http_error(exc.status_code, exc.message, exc.code)
    return _http_error(500, str(exc) or "internal server error", "server_error")


# ---------------------------------------------------------------------------
# Jobs
# ---------------------------------------------------------------------------


@router.post(
    "/jobs",
    status_code=status.HTTP_201_CREATED,
    summary="Create and start a multi-agent orchestration job",
)
async def create_job(payload: Dict[str, Any]):
    goal = payload.get("goal") if isinstance(payload, dict) else None
    if not isinstance(goal, str) or not goal.strip():
        raise _http_error(400, "Goal is required.", "invalid_goal")

    title = payload.get("title") if isinstance(payload, dict) else None
    title = str(title).strip() if isinstance(title, str) else ""

    project_id = payload.get("project_id") if isinstance(payload, dict) else None
    if project_id is not None:
        try:
            project_id = int(project_id)
        except (TypeError, ValueError):
            raise _http_error(400, "project_id must be an integer.", "invalid_project")

    workflow_id = payload.get("workflow_id") if isinstance(payload, dict) else None
    if workflow_id is not None:
        try:
            workflow_id = int(workflow_id)
        except (TypeError, ValueError):
            raise _http_error(
                400, "workflow_id must be an integer.", "invalid_workflow"
            )

    provider_id = payload.get("provider_id") if isinstance(payload, dict) else None
    if provider_id is not None:
        try:
            provider_id = int(provider_id)
        except (TypeError, ValueError):
            raise _http_error(
                400, "provider_id must be an integer.", "invalid_provider"
            )

    model = payload.get("model") if isinstance(payload, dict) else None
    model = str(model).strip() if isinstance(model, str) else ""

    budget = payload.get("budget") if isinstance(payload, dict) else None
    if budget is not None and not isinstance(budget, dict):
        raise _http_error(400, "budget must be a JSON object.", "invalid_budget")

    try:
        job = await agent_orchestrator.create_job(
            title=title or None,
            goal=goal.strip(),
            project_id=project_id,
            workflow_id=workflow_id,
            provider_id=provider_id,
            model=model,
            budget=budget,
        )
    except OrchestrationError as exc:
        raise _http_error(exc.status_code, exc.message, exc.code)
    except ValueError as exc:
        raise _http_error(400, str(exc), "invalid_request")
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to create job", "server_error")
    return job


@router.get("/jobs", summary="List orchestration jobs")
def list_jobs(
    status: Optional[str] = Query(None, description="Filter by job status"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    try:
        return agent_orchestrator.list_jobs(status=status, limit=limit, offset=offset)
    except OrchestrationError as exc:
        raise _http_error(exc.status_code, exc.message, exc.code)
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to list jobs", "server_error")


@router.get("/jobs/{job_id}", summary="Get a single orchestration job")
def get_job(job_id: int):
    try:
        return agent_orchestrator.get_job(job_id)
    except OrchestrationError as exc:
        raise _http_error(exc.status_code, exc.message, exc.code)
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to get job", "server_error")


@router.post("/jobs/{job_id}/cancel", summary="Cancel an orchestration job")
def cancel_job(job_id: int):
    try:
        return agent_orchestrator.cancel_job(job_id)
    except OrchestrationError as exc:
        raise _http_error(exc.status_code, exc.message, exc.code)
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to cancel job", "server_error")


@router.delete("/jobs/{job_id}", summary="Delete a finished orchestration job")
def delete_job(job_id: int):
    try:
        agent_orchestrator.delete_job(job_id)
    except OrchestrationError as exc:
        raise _http_error(exc.status_code, exc.message, exc.code)
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to delete job", "server_error")
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Workflows
# ---------------------------------------------------------------------------


@router.get("/workflows", summary="List workflow templates")
def list_workflows():
    try:
        return agent_orchestrator.list_workflows()
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to list workflows", "server_error")


@router.post(
    "/workflows",
    status_code=status.HTTP_201_CREATED,
    summary="Create a custom workflow template",
)
async def create_workflow(payload: Dict[str, Any]):
    if not isinstance(payload, dict):
        raise _http_error(400, "Invalid request body.", "invalid_request")
    name = payload.get("name", "")
    name = str(name).strip() if isinstance(name, str) else ""
    description = payload.get("description", "")
    description = str(description).strip() if isinstance(description, str) else ""
    definition = payload.get("definition", None)
    if definition is not None and not isinstance(definition, dict):
        raise _http_error(
            400, "workflow definition must be a JSON object.", "invalid_workflow"
        )
    try:
        return agent_orchestrator.create_workflow(
            name=name, description=description, definition=definition
        )
    except OrchestrationError as exc:
        raise _http_error(exc.status_code, exc.message, exc.code)
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to create workflow", "server_error")


@router.get("/workflows/{workflow_id}", summary="Get a single workflow template")
def get_workflow(workflow_id: int):
    try:
        return agent_orchestrator.get_workflow(workflow_id)
    except OrchestrationError as exc:
        raise _http_error(exc.status_code, exc.message, exc.code)
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to get workflow", "server_error")


@router.patch("/workflows/{workflow_id}", summary="Update a custom workflow template")
async def update_workflow(workflow_id: int, payload: Dict[str, Any]):
    if not isinstance(payload, dict):
        raise _http_error(400, "Invalid request body.", "invalid_request")
    name = payload.get("name", None)
    description = payload.get("description", None)
    definition = payload.get("definition", None)
    if name is not None:
        name = str(name).strip()
    if description is not None:
        description = str(description).strip()
    if definition is not None and not isinstance(definition, dict):
        raise _http_error(
            400, "workflow definition must be a JSON object.", "invalid_workflow"
        )
    try:
        return agent_orchestrator.update_workflow(
            workflow_id, name=name, description=description, definition=definition
        )
    except OrchestrationError as exc:
        raise _http_error(exc.status_code, exc.message, exc.code)
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to update workflow", "server_error")


@router.delete("/workflows/{workflow_id}", summary="Delete a custom workflow template")
def delete_workflow(workflow_id: int):
    try:
        agent_orchestrator.delete_workflow(workflow_id)
    except OrchestrationError as exc:
        raise _http_error(exc.status_code, exc.message, exc.code)
    except Exception as exc:  # noqa: BLE001
        raise _http_error(500, str(exc) or "failed to delete workflow", "server_error")
    return {"deleted": True}
