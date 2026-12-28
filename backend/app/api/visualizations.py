"""Advanced visualization data API routes.

Read-only endpoints that aggregate real local state for the Intelligence
Center. All routes are synchronous (`def`) so Git/runtime probes run in
Starlette's threadpool and never block the event loop.
"""

from typing import Any, Dict

from fastapi import APIRouter, Query, Request

from app.services import visualization_service as viz

router = APIRouter()

_WINDOW_PATTERN = "^(24h|7d|30d|all)$"
_WINDOW_DESCRIPTION = "Time window for activity-derived visuals: 24h, 7d, 30d or all."


_MUTATING_METHODS = {"post", "put", "patch", "delete"}


def _api_surface(openapi_paths: Dict[str, Any]) -> Dict[str, Any]:
    """Summarize the registered /api operations from the OpenAPI schema.

    Uses the app's own schema (not third-party introspection) so it remains
    correct across FastAPI router internals. Each path+method pair counts as
    one API operation.
    """
    areas: Dict[str, Dict[str, Any]] = {}
    total = 0
    mutating_total = 0
    read_only_total = 0
    for path, path_item in openapi_paths.items():
        if not path.startswith("/api/") or not isinstance(path_item, dict):
            continue
        area = path[len("/api/"):].split("/", 1)[0] or "root"
        bucket = areas.setdefault(
            area,
            {"area": area, "routes": 0, "mutating": 0, "read_only": 0},
        )
        for method in path_item:
            verb = str(method).lower()
            if verb not in ("get", "post", "put", "patch", "delete"):
                continue
            total += 1
            bucket["routes"] += 1
            if verb in _MUTATING_METHODS:
                mutating_total += 1
                bucket["mutating"] += 1
            else:
                read_only_total += 1
                bucket["read_only"] += 1
    ordered = sorted(areas.values(), key=lambda a: (-a["routes"], a["area"]))
    return {
        "total_routes": total,
        "mutating_routes": mutating_total,
        "read_only_routes": read_only_total,
        "areas": ordered,
    }


@router.get(
    "/visualizations/overview",
    summary="Intelligence Center overview",
    description="Real aggregate metrics, activity timeline/heatmap, runtime, Git and security posture derived from local records. Contains no synthetic events.",
)
def visualization_overview(
    request: Request,
    window: str = Query("7d", pattern=_WINDOW_PATTERN, description=_WINDOW_DESCRIPTION),
):
    return viz.get_overview(
        window=window,
        surface=_api_surface(request.app.openapi().get("paths", {})),
    )


@router.get(
    "/visualizations/topology",
    summary="Workspace system topology",
    description="Graph of real persisted records, installed models, registered repositories and their real relationships, plus recorded activity events mapped to nodes.",
)
def visualization_topology(
    window: str = Query("7d", pattern=_WINDOW_PATTERN, description=_WINDOW_DESCRIPTION),
):
    return viz.get_topology(window=window)


@router.get(
    "/visualizations/ai-graph",
    summary="AI neural orchestration graph",
    description="Live view of the AI-adjacent subsystems (core, models, configured agents, tools, conversations, knowledge, memory, skills). Particles only replay recorded activity events.",
)
def visualization_ai_graph(
    window: str = Query("7d", pattern=_WINDOW_PATTERN, description=_WINDOW_DESCRIPTION),
):
    return viz.get_ai_graph(window=window)


@router.get(
    "/visualizations/threats",
    summary="Verified geographic threat intelligence",
    description="Returns verified geographic threat events from connected sources. None are connected, so the live response is intentionally empty.",
)
def visualization_threats(
    window: str = Query("7d", pattern=_WINDOW_PATTERN, description=_WINDOW_DESCRIPTION),
):
    return viz.get_threats(window=window)
