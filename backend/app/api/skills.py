"""Skills management API routes."""

from typing import List

from fastapi import APIRouter, HTTPException, Query, status

from app.db import repositories
from app.models.database import (
    SkillCreate,
    SkillListResponse,
    SkillResponse,
    SkillUpdate,
)

router = APIRouter()


@router.get(
    "/skills",
    response_model=SkillListResponse,
    summary="List skills",
    description="List all registered skills.",
)
async def list_skills():
    """List all skills."""
    rows = repositories.list_skills()
    return {"skills": rows, "total": len(rows)}


@router.post(
    "/skills",
    response_model=SkillResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a skill",
    description="Create a new skill definition.",
)
async def create_skill(skill: SkillCreate):
    """Create a new skill."""
    return repositories.create_skill(
        name=skill.name,
        description=skill.description or "",
        instructions=skill.instructions or "",
        is_enabled=skill.is_enabled if skill.is_enabled is not None else True,
    )


@router.get(
    "/skills/{skill_id}",
    response_model=SkillResponse,
    summary="Get a skill",
    description="Get a single skill by ID.",
)
async def get_skill(skill_id: int):
    """Get a skill by ID."""
    skill = repositories.get_skill(skill_id)
    if skill is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Skill not found", "type": "not_found"},
        )
    return skill


@router.patch(
    "/skills/{skill_id}",
    response_model=SkillResponse,
    summary="Update a skill",
    description="Update skill definition.",
)
async def update_skill(skill_id: int, update: SkillUpdate):
    """Update a skill."""
    skill = repositories.get_skill(skill_id)
    if skill is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Skill not found", "type": "not_found"},
        )
    return repositories.update_skill(
        skill_id=skill_id,
        name=update.name,
        description=update.description,
        instructions=update.instructions,
        is_enabled=update.is_enabled,
    )


@router.delete(
    "/skills/{skill_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a skill",
    description="Delete a skill definition.",
)
async def delete_skill(skill_id: int):
    """Delete a skill."""
    success = repositories.delete_skill(skill_id)
    if not success:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Skill not found", "type": "not_found"},
        )
    return None