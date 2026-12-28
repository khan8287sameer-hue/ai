"""Activity feed API route (aggregated from persisted local records)."""

from typing import Optional

from fastapi import APIRouter, HTTPException, Query

from app.models.database import ActivityListResponse
from app.services.activity import EVENT_TYPES, collect_activity

router = APIRouter()


@router.get(
    "/activity",
    response_model=ActivityListResponse,
    summary="List recent activity",
    description="Aggregated, newest-first activity feed built from persisted "
                "local records: tool executions, agent activity, projects, "
                "conversations, knowledge documents, skills, and memory.",
)
async def list_activity(
    limit: int = Query(100, ge=1, le=500),
    event_type: Optional[str] = Query(
        None,
        alias="type",
        description=f"Filter by event type ({', '.join(EVENT_TYPES)} or all)",
    ),
):
    """Return recent activity events."""
    if event_type is not None and event_type not in (*EVENT_TYPES, "all"):
        raise HTTPException(
            status_code=400,
            detail={
                "detail": f"Unknown activity type '{event_type}'.",
                "type": "validation_error",
            },
        )
    return collect_activity(limit=limit, event_type=event_type)
