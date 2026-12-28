"""Knowledge Base API routes (local SQLite + FTS5)."""

from typing import Optional

from fastapi import APIRouter, HTTPException, Query, status

from app.db import repositories
from app.models.database import (
    KnowledgeDocumentCreate,
    KnowledgeDocumentResponse,
    KnowledgeDocumentUpdate,
    KnowledgeListResponse,
)

router = APIRouter()


@router.get(
    "/knowledge",
    response_model=KnowledgeListResponse,
    summary="List or search knowledge documents",
    description="List knowledge documents, newest first. When `query` is "
                "provided the documents are searched using SQLite FTS5.",
)
async def list_knowledge(
    query: Optional[str] = Query(None, description="Optional full-text search query"),
    category: Optional[str] = Query(None, description="Filter by category"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    """List or search knowledge documents."""
    if query and query.strip():
        rows = repositories.search_knowledge_documents(
            query=query.strip(),
            category=category,
            limit=limit,
        )
    else:
        rows = repositories.list_knowledge_documents(
            category=category,
            limit=limit,
            offset=offset,
        )
    return {"documents": rows, "total": len(rows)}


@router.post(
    "/knowledge",
    response_model=KnowledgeDocumentResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a knowledge document",
    description="Create a new local knowledge base document.",
)
async def create_knowledge(document: KnowledgeDocumentCreate):
    """Create a knowledge document."""
    return repositories.create_knowledge_document(
        title=document.title.strip(),
        content=document.content,
        category=(document.category or "general").strip() or "general",
        tags=document.tags or [],
        source=(document.source or "manual").strip() or "manual",
    )


@router.get(
    "/knowledge/{doc_id}",
    response_model=KnowledgeDocumentResponse,
    summary="Get a knowledge document",
    description="Get a single knowledge base document by ID.",
)
async def get_knowledge(doc_id: int):
    """Get a knowledge document by ID."""
    doc = repositories.get_knowledge_document(doc_id)
    if doc is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Knowledge document not found", "type": "not_found"},
        )
    return doc


@router.patch(
    "/knowledge/{doc_id}",
    response_model=KnowledgeDocumentResponse,
    summary="Update a knowledge document",
    description="Update a knowledge base document's title, content, category, tags, or source.",
)
async def update_knowledge(doc_id: int, update: KnowledgeDocumentUpdate):
    """Update a knowledge document."""
    doc = repositories.get_knowledge_document(doc_id)
    if doc is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Knowledge document not found", "type": "not_found"},
        )
    return repositories.update_knowledge_document(
        doc_id=doc_id,
        title=update.title.strip() if update.title is not None else None,
        content=update.content,
        category=update.category.strip() if update.category is not None else None,
        tags=update.tags,
        source=update.source.strip() if update.source is not None else None,
    )


@router.delete(
    "/knowledge/{doc_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a knowledge document",
    description="Delete a knowledge base document.",
)
async def delete_knowledge(doc_id: int):
    """Delete a knowledge document."""
    success = repositories.delete_knowledge_document(doc_id)
    if not success:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Knowledge document not found", "type": "not_found"},
        )
    return None
