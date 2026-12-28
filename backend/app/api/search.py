"""Search API routes using SQLite FTS5."""

from typing import List

from fastapi import APIRouter, HTTPException, Query

from app.db import repositories
from app.models.database import SearchResponse, SearchResult

router = APIRouter()


@router.get(
    "/search",
    response_model=SearchResponse,
    summary="Global search",
    description="Search across conversations, messages, projects, and memories "
                "using SQLite FTS5 full-text search.",
)
async def global_search(
    q: str = Query(..., description="Search query"),
    limit: int = Query(20, ge=1, le=100, description="Results per category"),
):
    """Search across all entities."""
    results: List[SearchResult] = []

    # Search conversations
    try:
        conv_rows = repositories.search_conversations(q, limit=limit)
        for row in conv_rows:
            results.append(SearchResult(
                type="conversation",
                id=row["id"],
                title=row.get("title"),
                created_at=row.get("updated_at"),
            ))
    except Exception:
        pass  # FTS5 might not be available

    # Search messages
    try:
        msg_rows = repositories.search_messages(q, limit=limit)
        for row in msg_rows:
            results.append(SearchResult(
                type="message",
                id=row["id"],
                content=row.get("content"),
                created_at=row.get("created_at"),
            ))
    except Exception:
        pass

    # Search projects
    try:
        proj_rows = repositories.search_projects(q, limit=limit)
        for row in proj_rows:
            results.append(SearchResult(
                type="project",
                id=row["id"],
                title=row.get("name"),
                content=row.get("description"),
                created_at=row.get("updated_at"),
            ))
    except Exception:
        pass

    # Search memories
    try:
        mem_rows = repositories.search_memory(q, limit=limit)
        for row in mem_rows:
            results.append(SearchResult(
                type="memory",
                id=row["id"],
                content=row.get("content"),
                created_at=row.get("created_at"),
            ))
    except Exception:
        pass

    # Search knowledge documents
    try:
        knowledge_rows = repositories.search_knowledge_documents(q, limit=limit)
        for row in knowledge_rows:
            results.append(SearchResult(
                type="knowledge",
                id=row["id"],
                title=row.get("title"),
                content=row.get("content"),
                created_at=row.get("updated_at"),
            ))
    except Exception:
        pass

    # Sort by relevance (simple: keep insertion order, cap total)
    return {"results": results[:limit], "total": len(results)}


@router.get(
    "/search/conversations",
    response_model=List[dict],
    summary="Search conversations",
    description="Search conversation titles using FTS5.",
)
async def search_conversations_endpoint(
    q: str = Query(..., description="Search query"),
    limit: int = Query(20, ge=1, le=100),
):
    """Search conversations by title."""
    try:
        return repositories.search_conversations(q, limit=limit)
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail={"detail": f"Search failed: {str(exc)}", "type": "search_error"},
        )


@router.get(
    "/search/messages",
    response_model=List[dict],
    summary="Search messages",
    description="Search message content using FTS5.",
)
async def search_messages_endpoint(
    q: str = Query(..., description="Search query"),
    limit: int = Query(20, ge=1, le=100),
):
    """Search messages by content."""
    try:
        return repositories.search_messages(q, limit=limit)
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail={"detail": f"Search failed: {str(exc)}", "type": "search_error"},
        )


@router.get(
    "/search/projects",
    response_model=List[dict],
    summary="Search projects",
    description="Search project names and descriptions using FTS5.",
)
async def search_projects_endpoint(
    q: str = Query(..., description="Search query"),
    limit: int = Query(20, ge=1, le=100),
):
    """Search projects by name/description."""
    try:
        return repositories.search_projects(q, limit=limit)
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail={"detail": f"Search failed: {str(exc)}", "type": "search_error"},
        )
