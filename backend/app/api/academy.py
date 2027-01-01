"""ELEVYN ACADEMY persistence API.

All state is stored in the local SQLite database (schema v24) so learning
progress, bookmarks, recently viewed modules, onboarding dismissal and guided
tour position survive browser reloads and backend restarts.

Router paths are relative to the ``/api/academy`` prefix applied in
``main.py``; the final URLs are therefore ``/api/academy/state``,
``/api/academy/progress/{module_id}``, and so on.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.db import repositories

router = APIRouter()

# Module ids understood by the Academy. Unknown ids are rejected rather than
# silently storing orphaned state.
ACADEMY_MODULE_IDS = frozenset(
    {
        "getting-started",
        "dashboard-guide",
        "intelligence-centre",
        "chat-ai-workspace",
        "projects-git",
        "tools-academy",
        "skills-academy",
        "agents-academy",
        "osint-academy",
        "artex-academy",
        "terminal-academy",
        "security-integrations",
        "settings-academy",
        "troubleshooting",
        "command-reference",
    }
)

_SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
_TOUR_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")


def _error(
    status_code: int, message: str, code: str, **extra: Any
) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={"detail": message, "type": code, **extra},
    )


def _validate_module_id(module_id: str) -> str:
    value = (module_id or "").strip().lower()
    if not _SLUG_RE.match(value):
        raise _error(
            422,
            "module_id must be a lowercase kebab-case identifier.",
            "invalid_module_id",
            module_id=module_id,
        )
    if value not in ACADEMY_MODULE_IDS:
        raise _error(
            404,
            f"Unknown academy module '{module_id}'.",
            "academy_module_not_found",
            module_id=module_id,
        )
    return value


def _validate_lesson_id(lesson_id: str) -> str:
    value = (lesson_id or "").strip().lower()
    if not value or len(value) > 120 or not _SLUG_RE.match(value):
        raise _error(
            422,
            "lesson_id must be a lowercase kebab-case identifier (max 120 characters).",
            "invalid_lesson_id",
            lesson_id=lesson_id,
        )
    return value


def _validate_tour_id(tour_id: str) -> str:
    value = (tour_id or "").strip().lower()
    if not _TOUR_ID_RE.match(value):
        raise _error(
            422,
            "tour_id must be a lowercase kebab-case identifier (max 64 characters).",
            "invalid_tour_id",
            tour_id=tour_id,
        )
    return value


def _module_progress(module_id: str) -> Dict[str, Any]:
    rows = repositories.list_academy_progress(module_id)
    completed = [row["lesson_id"] for row in rows if row["completed"]]
    updated_at = max((row.get("updated_at") or "" for row in rows), default="") or None
    return {
        "module_id": module_id,
        "completed_lesson_ids": completed,
        "completed_count": len(completed),
        "lessons": [
            {
                "lesson_id": row["lesson_id"],
                "completed": bool(row["completed"]),
                "time_spent_seconds": int(row.get("time_spent_seconds") or 0),
                "completed_at": row.get("completed_at"),
                "updated_at": row.get("updated_at"),
            }
            for row in rows
        ],
        "updated_at": updated_at,
    }


def _recent_payload() -> Dict[str, Any]:
    items = repositories.list_academy_recently_viewed(limit=5)
    return {
        "recently_viewed": [item["module_id"] for item in items],
        "items": items,
    }


def _full_state() -> Dict[str, Any]:
    grouped: Dict[str, Dict[str, Any]] = {}
    for row in repositories.list_academy_progress():
        entry = grouped.setdefault(
            row["module_id"],
            {
                "module_id": row["module_id"],
                "completed_lesson_ids": [],
                "completed_count": 0,
                "lessons": [],
                "updated_at": None,
            },
        )
        entry["lessons"].append(
            {
                "lesson_id": row["lesson_id"],
                "completed": bool(row["completed"]),
                "time_spent_seconds": int(row.get("time_spent_seconds") or 0),
                "completed_at": row.get("completed_at"),
                "updated_at": row.get("updated_at"),
            }
        )
        if row["completed"]:
            entry["completed_lesson_ids"].append(row["lesson_id"])
        if row.get("updated_at") and (
            entry["updated_at"] is None or row["updated_at"] > entry["updated_at"]
        ):
            entry["updated_at"] = row["updated_at"]
    for entry in grouped.values():
        entry["completed_lesson_ids"].sort()
        entry["completed_count"] = len(entry["completed_lesson_ids"])

    bookmarks = [row["module_id"] for row in repositories.list_academy_bookmarks()]
    recent = _recent_payload()
    tours = {row["tour_id"]: row for row in repositories.list_academy_tours()}
    return {
        "progress": grouped,
        "bookmarks": bookmarks,
        "recently_viewed": recent["recently_viewed"],
        "recently_viewed_items": recent["items"],
        "onboarding": repositories.get_academy_onboarding(),
        "tours": tours,
    }


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------


class ProgressUpdate(BaseModel):
    lesson_id: str = Field(min_length=1, max_length=120)
    completed: bool
    time_spent_seconds: int = Field(default=0, ge=0, le=86_400 * 365)


class OnboardingDismiss(BaseModel):
    reason: str = Field(default="maybe_later", max_length=64)


class TourStart(BaseModel):
    total_steps: int = Field(default=0, ge=0, le=100)


class TourUpdate(BaseModel):
    status: Literal["not_started", "in_progress", "completed", "skipped"]
    current_step: int = Field(default=0, ge=0, le=100)
    total_steps: Optional[int] = Field(default=None, ge=0, le=100)


# ---------------------------------------------------------------------------
# Consolidated state
# ---------------------------------------------------------------------------


@router.get("/state", summary="Get all Academy learner state")
def get_academy_state() -> Dict[str, Any]:
    return _full_state()


# ---------------------------------------------------------------------------
# Lesson progress
# ---------------------------------------------------------------------------


@router.get("/progress", summary="List all lesson progress")
def list_progress() -> Dict[str, Any]:
    modules: Dict[str, Any] = {}
    for row in repositories.list_academy_progress():
        modules.setdefault(row["module_id"], None)
    return {
        "progress": {module_id: _module_progress(module_id) for module_id in sorted(modules)}
    }


@router.get("/progress/{module_id}", summary="Get progress for one module")
def get_progress(module_id: str) -> Dict[str, Any]:
    canonical = _validate_module_id(module_id)
    return _module_progress(canonical)


@router.put("/progress/{module_id}", summary="Set lesson completion state")
@router.post("/progress/{module_id}", include_in_schema=False)
def update_progress(module_id: str, payload: ProgressUpdate) -> Dict[str, Any]:
    canonical = _validate_module_id(module_id)
    lesson_id = _validate_lesson_id(payload.lesson_id)
    repositories.upsert_academy_progress(
        canonical,
        lesson_id,
        payload.completed,
        payload.time_spent_seconds,
    )
    result = _module_progress(canonical)
    result["lesson_id"] = lesson_id
    result["completed"] = payload.completed
    return result


@router.delete("/progress/{module_id}/{lesson_id}", summary="Reset one lesson's progress")
def delete_progress(module_id: str, lesson_id: str) -> Dict[str, Any]:
    canonical = _validate_module_id(module_id)
    canonical_lesson = _validate_lesson_id(lesson_id)
    deleted = repositories.delete_academy_progress(canonical, canonical_lesson)
    if not deleted:
        raise _error(
            404,
            f"No progress recorded for lesson '{canonical_lesson}' in '{canonical}'.",
            "academy_progress_not_found",
        )
    result = _module_progress(canonical)
    result["deleted_lesson_id"] = canonical_lesson
    return result


# ---------------------------------------------------------------------------
# Bookmarks
# ---------------------------------------------------------------------------


@router.get("/bookmarks", summary="List bookmarked modules")
def list_bookmarks() -> Dict[str, Any]:
    rows = repositories.list_academy_bookmarks()
    return {
        "bookmarked_ids": [row["module_id"] for row in rows],
        "bookmarks": rows,
    }


@router.put("/bookmarks/{module_id}", summary="Bookmark a module")
@router.post("/bookmarks/{module_id}", include_in_schema=False)
def add_bookmark(module_id: str) -> Dict[str, Any]:
    canonical = _validate_module_id(module_id)
    repository_row = repositories.add_academy_bookmark(canonical)
    return {
        "module_id": canonical,
        "bookmarked": True,
        "created_at": repository_row.get("created_at"),
    }


@router.delete("/bookmarks/{module_id}", summary="Remove a module bookmark")
def remove_bookmark(module_id: str) -> Dict[str, Any]:
    canonical = _validate_module_id(module_id)
    repositories.remove_academy_bookmark(canonical)
    return {"module_id": canonical, "bookmarked": False}


# ---------------------------------------------------------------------------
# Recently viewed
# ---------------------------------------------------------------------------


@router.get("/recently-viewed", summary="List recently viewed modules")
def get_recently_viewed() -> Dict[str, Any]:
    return _recent_payload()


@router.put("/recently-viewed/{module_id}", summary="Record a viewed module")
@router.post("/recently-viewed/{module_id}", include_in_schema=False)
def set_recently_viewed(module_id: str) -> Dict[str, Any]:
    canonical = _validate_module_id(module_id)
    items = repositories.record_academy_recently_viewed(canonical, limit=5)
    return {
        "recently_viewed": [item["module_id"] for item in items],
        "items": items,
    }


# ---------------------------------------------------------------------------
# Onboarding popup state
# ---------------------------------------------------------------------------


@router.get("/onboarding", summary="Get welcome popup state")
def get_onboarding() -> Dict[str, Any]:
    state = repositories.get_academy_onboarding()
    return {"onboarding": state, **state}


@router.post("/onboarding/open", summary="Record that the welcome popup was opened")
def open_onboarding() -> Dict[str, Any]:
    state = repositories.mark_academy_onboarding_opened()
    return {"onboarding": state, **state}


@router.post("/onboarding/dismiss", summary="Persist welcome popup dismissal")
def dismiss_onboarding(payload: OnboardingDismiss) -> Dict[str, Any]:
    reason = payload.reason.strip() or "maybe_later"
    state = repositories.dismiss_academy_onboarding(reason=reason)
    return {"onboarding": state, **state}


@router.post("/onboarding/reset", summary="Reset welcome popup dismissal")
def reset_onboarding() -> Dict[str, Any]:
    state = repositories.reset_academy_onboarding()
    return {"onboarding": state, **state}


# ---------------------------------------------------------------------------
# Guided tours
# ---------------------------------------------------------------------------


@router.get("/tours", summary="List guided tour states")
def list_tours() -> Dict[str, Any]:
    rows = repositories.list_academy_tours()
    return {
        "tours": {row["tour_id"]: row for row in rows},
        "total": len(rows),
    }


@router.get("/tours/{tour_id}", summary="Get guided tour state")
def get_tour(tour_id: str) -> Dict[str, Any]:
    canonical = _validate_tour_id(tour_id)
    row = repositories.get_academy_tour(canonical)
    if row is None:
        return {
            "tour_id": canonical,
            "status": "not_started",
            "current_step": 0,
            "total_steps": 0,
            "started_at": None,
            "completed_at": None,
            "updated_at": None,
        }
    return row


@router.post("/tours/{tour_id}/start", summary="Start or restart a guided tour")
def start_tour(tour_id: str, payload: Optional[TourStart] = None) -> Dict[str, Any]:
    canonical = _validate_tour_id(tour_id)
    total_steps = payload.total_steps if payload is not None else 0
    row = repositories.reset_academy_tour(canonical, total_steps=total_steps)
    return {"tour_id": canonical, **row}


@router.put("/tours/{tour_id}", summary="Persist guided tour step or status")
def update_tour(tour_id: str, payload: TourUpdate) -> Dict[str, Any]:
    canonical = _validate_tour_id(tour_id)
    existing = repositories.get_academy_tour(canonical)
    total_steps = (
        payload.total_steps
        if payload.total_steps is not None
        else int(existing["total_steps"] if existing else 0)
    )
    if total_steps > 0 and payload.current_step >= total_steps:
        raise _error(
            422,
            f"current_step must be between 0 and {total_steps - 1}.",
            "invalid_tour_step",
            total_steps=total_steps,
            current_step=payload.current_step,
        )
    row = repositories.save_academy_tour(
        canonical,
        payload.status,
        payload.current_step,
        total_steps=total_steps,
    )
    return {"tour_id": canonical, **row}
