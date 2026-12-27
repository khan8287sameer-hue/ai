"""Skills management API routes."""

from typing import List, Optional

from fastapi import APIRouter, HTTPException, Query, status

from app.db import repositories
from app.models.database import (
    SkillCreate,
    SkillListResponse,
    SkillResponse,
    SkillUpdate,
)

router = APIRouter()

# In-memory skills store (would be database-backed in production)
_skills: List[dict] = []
_skill_id_counter = 1


def _get_next_id() -> int:
    global _skill_id_counter
    _skill_id_counter += 1
    return _skill_id_counter - 1


@router.get(
    "/skills",
    response_model=SkillListResponse,
    summary="List skills",
    description="List all registered skills.",
)
async def list_skills():
    """List all skills."""
    return {"skills": _skills, "total": len(_skills)}


@router.post(
    "/skills",
    response_model=SkillResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a skill",
    description="Create a new skill definition.",
)
async def create_skill(skill: SkillCreate):
    """Create a new skill."""
    global _skill_id_counter
    skill_dict = {
        "id": _skill_id_counter,
        "name": skill.name,
        "description": skill.description or "",
        "instructions": skill.instructions or "",
        "enabled": skill.is_enabled if skill.is_enabled is not None else True,
        "created_at": "2024-01-01T00:00:00",
        "updated_at": "2024-01-01T00:00:00",
    }
    _skill_id_counter += 1
    _skills.append(skill_dict)
    return skill_dict


@router.get(
    "/skills/{skill_id}",
    response_model=SkillResponse,
    summary="Get a skill",
    description="Get a single skill by ID.",
)
async def get_skill(skill_id: int):
    """Get a skill by ID."""
    for skill in _skills:
        if skill["id"] == skill_id:
            return skill
    raise HTTPException(
        status_code=404,
        detail={"detail": "Skill not found", "type": "not_found"},
    )


@router.patch(
    "/skills/{skill_id}",
    response_model=SkillResponse,
    summary="Update a skill",
    description="Update skill definition.",
)
async def update_skill(skill_id: int, update: SkillUpdate):
    """Update a skill."""
    for skill in _skills:
        if skill["id"] == skill_id:
            if update.name is not None:
                skill["name"] = update.name
            if update.description is not None:
                skill["description"] = update.description
            if update.instructions is not None:
                skill["instructions"] = update.instructions
            if update.is_enabled is not None:
                skill["is_enabled"] = update.is_enabled
            return skill
    raise HTTPException(
        status_code=404,
        detail={"detail": "Skill not found", "type": "not_found"},
    )


@router.delete(
    "/skills/{skill_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a skill",
    description="Delete a skill definition.",
)
async def delete_skill(skill_id: int):
    """Delete a skill."""
    global _skills
    for i, skill in enumerate(_skills):
        if skill["id"] == skill_id:
            _skills.pop(i)
            return None
    raise HTTPException(
        status_code=404,
        detail={"detail": "Skill not found", "type": "not_found"},
    )
