"""Memory management API routes."""

from typing import List, Optional

from fastapi import APIRouter, HTTPException, Query, status

from app.db import repositories
from app.models.database import (
    MemoryEntryCreate,
    MemoryEntryListResponse,
    MemoryEntryResponse,
    MemoryEntryUpdate,
)

router = APIRouter()


# ---------------------------------------------------------------------------
# Memory CRUD
# ---------------------------------------------------------------------------

@router.get(
    "/memory",
    response_model=MemoryEntryListResponse,
    summary="List memory entries",
    description="List memory entries, optionally filtered by project or category.",
)
async def list_memories(
    project_id: Optional[int] = Query(None, description="Filter by project ID (NULL = global only)"),
    category: Optional[str] = Query(None, description="Filter by category"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List memory entries."""
    rows = repositories.list_memory_entries(
        project_id=project_id,
        category=category,
        limit=limit,
        offset=offset,
    )
    return {"memories": rows, "total": len(rows)}


@router.post(
    "/memory",
    response_model=MemoryEntryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a memory entry",
    description="Create a new memory entry (global or project-scoped).",
)
async def create_memory(memory: MemoryEntryCreate):
    """Create a new memory entry."""
    if memory.project_id is not None:
        project = repositories.get_project(memory.project_id)
        if project is None:
            raise HTTPException(
                status_code=404,
                detail={"detail": "Project not found", "type": "not_found"},
            )
    return repositories.create_memory_entry(
        content=memory.content,
        category=memory.category or "fact",
        source=memory.source or "manual",
        importance=memory.importance or 5,
        project_id=memory.project_id,
    )


# ---------------------------------------------------------------------------
# Memory retrieval for AI context
# ---------------------------------------------------------------------------
# NOTE: static paths ("/memory/retrieve", "/memory/search") must be declared
# before the parameterised "/memory/{entry_id}" route. Otherwise Starlette
# matches "retrieve" as {entry_id} and returns a 422 int-parsing error.

@router.get(
    "/memory/retrieve",
    response_model=List[MemoryEntryResponse],
    summary="Retrieve relevant memories",
    description="Retrieve relevant memories for AI context. Includes global "
                "memories and, if project_id is given, project-specific memories.",
)
async def retrieve_memories(
    project_id: Optional[int] = Query(None, description="Project ID for project-scoped memories"),
    limit: int = Query(10, ge=1, le=50, description="Maximum number of memories to retrieve"),
):
    """Retrieve relevant memories for AI context."""
    # Get settings to check if memory retrieval is enabled
    settings_dict = repositories.get_all_settings()
    if settings_dict.get("memory_retrieval_enabled", "true") != "true":
        return []

    # Retrieve memories ordered by importance
    rows = repositories.list_memory_entries(
        project_id=project_id,
        limit=limit,
        offset=0,
    )
    return rows


@router.post(
    "/memory/search",
    response_model=MemoryEntryListResponse,
    summary="Search memory entries",
    description="Search memory entries using FTS5 full-text search.",
)
async def search_memories(
    query: str = Query(..., description="Search query"),
    project_id: Optional[int] = Query(None, description="Filter by project ID"),
    limit: int = Query(20, ge=1, le=100),
):
    """Search memory entries using FTS5."""
    # Note: SQLite FTS5 doesn't easily support combined project_id filter
    # We'll search all and filter in Python if needed
    import sqlite3

    try:
        rows = repositories.search_memory(query=query, limit=limit * 2)
    except sqlite3.OperationalError:
        raise HTTPException(
            status_code=400,
            detail={"detail": "Invalid search query", "type": "invalid_query"},
        )
    if project_id is not None:
        rows = [r for r in rows if r.get("project_id") == project_id or r.get("project_id") is None]
    rows = rows[:limit]
    return {"memories": rows, "total": len(rows)}


@router.get(
    "/memory/{entry_id}",
    response_model=MemoryEntryResponse,
    summary="Get a memory entry",
    description="Get a single memory entry by ID.",
)
async def get_memory(entry_id: int):
    """Get a memory entry by ID."""
    entry = repositories.get_memory_entry(entry_id)
    if entry is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Memory entry not found", "type": "not_found"},
        )
    return entry


@router.patch(
    "/memory/{entry_id}",
    response_model=MemoryEntryResponse,
    summary="Update a memory entry",
    description="Update a memory entry's content, category, source, or importance.",
)
async def update_memory(entry_id: int, update: MemoryEntryUpdate):
    """Update a memory entry."""
    entry = repositories.get_memory_entry(entry_id)
    if entry is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Memory entry not found", "type": "not_found"},
        )
    return repositories.update_memory_entry(
        entry_id=entry_id,
        content=update.content,
        category=update.category,
        source=update.source,
        importance=update.importance,
    )


@router.delete(
    "/memory/{entry_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a memory entry",
    description="Delete a single memory entry.",
)
async def delete_memory(entry_id: int):
    """Delete a memory entry."""
    success = repositories.delete_memory_entry(entry_id)
    if not success:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Memory entry not found", "type": "not_found"},
        )
    return None


@router.delete(
    "/memory",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Clear all memory entries",
    description="Clear all memory entries. Optionally scoped to a project.",
)
async def clear_memories(
    project_id: Optional[int] = Query(None, description="If set, clears global + project memory for this project"),
):
    """Clear memory entries."""
    repositories.clear_memory_entries(project_id=project_id)
    return None
