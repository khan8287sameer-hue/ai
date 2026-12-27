"""Agent management API routes."""

from typing import List, Optional

from fastapi import APIRouter, HTTPException, Query, status

from app.db import repositories
from app.models.database import (
    AgentActivityResponse,
    AgentCreate,
    AgentListResponse,
    AgentResponse,
    AgentUpdate,
)

router = APIRouter()


# ---------------------------------------------------------------------------
# Agent CRUD
# ---------------------------------------------------------------------------

@router.get(
    "/agents",
    response_model=AgentListResponse,
    summary="List agents",
    description="List all configured AI agents.",
)
async def list_agents():
    """List all agents."""
    rows = repositories.list_agents()
    return {"agents": rows, "total": len(rows)}


@router.post(
    "/agents",
    response_model=AgentResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create an agent",
    description="Create a new AI agent with configurable permissions.",
)
async def create_agent(agent: AgentCreate):
    """Create a new agent."""
    return repositories.create_agent(
        name=agent.name,
        description=agent.description or "",
        instructions=agent.instructions or "",
        model=agent.model or "qwen3.5:4b",
        system_prompt=agent.system_prompt or "",
        allowed_tools=agent.allowed_tools or [],
        permission_profile=agent.permission_profile or "restricted",
    )


@router.get(
    "/agents/{agent_id}",
    response_model=AgentResponse,
    summary="Get an agent",
    description="Get a single agent by ID.",
)
async def get_agent(agent_id: int):
    """Get an agent by ID."""
    agent = repositories.get_agent(agent_id)
    if agent is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Agent not found", "type": "not_found"},
        )
    return agent


@router.patch(
    "/agents/{agent_id}",
    response_model=AgentResponse,
    summary="Update an agent",
    description="Update agent properties.",
)
async def update_agent(agent_id: int, update: AgentUpdate):
    """Update an agent."""
    agent = repositories.get_agent(agent_id)
    if agent is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Agent not found", "type": "not_found"},
        )
    return repositories.update_agent(
        agent_id=agent_id,
        name=update.name,
        description=update.description,
        instructions=update.instructions,
        model=update.model,
        system_prompt=update.system_prompt,
        allowed_tools=update.allowed_tools,
        is_enabled=update.is_enabled,
        is_active=update.is_active,
        permission_profile=update.permission_profile,
    )


@router.delete(
    "/agents/{agent_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an agent",
    description="Delete an agent and its activity logs.",
)
async def delete_agent(agent_id: int):
    """Delete an agent."""
    success = repositories.delete_agent(agent_id)
    if not success:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Agent not found", "type": "not_found"},
        )
    return None


# ---------------------------------------------------------------------------
# Agent Activity
# ---------------------------------------------------------------------------

@router.get(
    "/agents/{agent_id}/activity",
    response_model=List[AgentActivityResponse],
    summary="List agent activity",
    description="List activity logs for a specific agent.",
)
async def list_agent_activity(
    agent_id: int,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List activity logs for an agent."""
    agent = repositories.get_agent(agent_id)
    if agent is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Agent not found", "type": "not_found"},
        )
    return repositories.list_agent_activity(
        agent_id=agent_id, limit=limit, offset=offset
    )


@router.post(
    "/agents/{agent_id}/activity",
    response_model=AgentActivityResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Log agent activity",
    description="Log an agent activity event.",
)
async def log_agent_activity(agent_id: int, data: dict):
    """Log an agent activity."""
    agent = repositories.get_agent(agent_id)
    if agent is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Agent not found", "type": "not_found"},
        )
    return repositories.log_agent_activity(
        agent_id=agent_id,
        action=data.get("action", "unknown"),
        input_data=data.get("input_data", {}),
        output_data=data.get("output_data", {}),
        status=data.get("status", "pending"),
    )
