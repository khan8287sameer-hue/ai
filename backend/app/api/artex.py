"""ARTEX integration API routes.

Reports the health of the locally vendored ARTEX service and the
compatibility matrix. This API never contacts GitHub or upstream ARTEX
infrastructure; the configured base URL is loopback by default.
"""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, HTTPException, Request

from app.integrations.artex import ARTEX_SOURCE_COMMIT
from app.integrations.artex.client import ArtexClient
from app.integrations.artex.compatibility import classification_counts, list_capabilities
from app.integrations.artex.config import get_artex_config
from app.integrations.artex.health import probe_artex
from app.integrations.artex.models import SyncPlanRequest, SyncPlanResponse
from app.integrations.artex.synchronization import plan_sync

router = APIRouter()
# Separate router WITHOUT the /api prefix for same-origin UI/API proxying.
proxy_router = APIRouter()

_VENDOR_DIR = Path(__file__).resolve().parents[3] / "third_party" / "artex"


def _vendored_info() -> dict:
    return {
        "present": (_VENDOR_DIR / "go.mod").exists(),
        "path": "third_party/artex",
        "license": "AGPL-3.0 (see third_party/artex/LICENSE)",
    }


@router.get("/artex/status", summary="ARTEX service status")
async def artex_status() -> dict:
    try:
        cfg = get_artex_config()
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail={"detail": str(exc), "type": "invalid_config"},
        ) from exc
    if not cfg.enabled:
        service = {"reachable": False, "status_code": None, "health": None, "ready": None, "error": "ARTEX integration disabled via ARTEX_ENABLED=0"}
    else:
        service = await probe_artex(ArtexClient(cfg))
    return {
        "enabled": cfg.enabled,
        "base_url": cfg.base_url,
        "service": service,
        "vendored": _vendored_info(),
        "source_commit": ARTEX_SOURCE_COMMIT,
    }


@router.get("/artex/capabilities", summary="ARTEX capability compatibility matrix")
def artex_capabilities() -> dict:
    return {
        "capabilities": list_capabilities(),
        "classification_counts": classification_counts(),
        "total": len(list_capabilities()),
    }


@router.post("/artex/sync-plan", response_model=SyncPlanResponse, summary="Plan an idempotent ARTEX sync")
def artex_sync_plan(payload: SyncPlanRequest) -> SyncPlanResponse:
    plan = plan_sync(payload.existing_ids, payload.incoming_ids)
    return SyncPlanResponse(create=plan["create"], skip=plan["skip"])


# ---------------------------------------------------------------------------
# Same-origin reverse proxy for the ARTEX web console (keep LAST in router)
# ---------------------------------------------------------------------------

_ALL_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]


@proxy_router.api_route("/artex-api/{path:path}", methods=_ALL_METHODS, include_in_schema=False)
async def artex_api_proxy(request: Request, path: str):
    from app.integrations.artex.proxy import proxy_artex_api

    return await proxy_artex_api(request, path)


@proxy_router.api_route("/artex-app", methods=_ALL_METHODS, include_in_schema=False)
async def artex_app_root(request: Request):
    from app.integrations.artex.proxy import proxy_artex_ui

    return await proxy_artex_ui(request, "")


@proxy_router.api_route("/artex-app/{path:path}", methods=_ALL_METHODS, include_in_schema=False)
async def artex_app_proxy(request: Request, path: str):
    from app.integrations.artex.proxy import proxy_artex_ui

    return await proxy_artex_ui(request, path)


@proxy_router.api_route("/{path:path}", methods=_ALL_METHODS, include_in_schema=False)
async def artex_ui_catchall(request: Request, path: str):
    """Serve the ARTEX SPA for backend-root paths (assets + client routing).

    Registered last: elevyn's own /api/* routes and FastAPI docs routes win
    first. Empty path replicates elevyn's root JSON response.
    """
    from fastapi.responses import JSONResponse

    from app.core.config import settings as _settings
    from app.integrations.artex.proxy import proxy_artex_ui

    if not path:
        return {
            "name": "elevyn.log",
            "version": _settings.APP_VERSION,
            "status": "ok",
        }
    if path.startswith("api/") or path == "api":
        return JSONResponse(
            status_code=404,
            content={"detail": "Not found", "type": "not_found"},
        )
    return await proxy_artex_ui(request, path)
