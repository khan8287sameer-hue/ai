"""Knowledge ingestion, chunk index and hybrid RAG search API routes."""

from __future__ import annotations

from pathlib import Path
from typing import List, Literal, Optional

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile, status
from pydantic import BaseModel

from app.db import repositories
from app.services import rag_service
from app.services.rag_service import RagError

router = APIRouter()


class RagTextIngestRequest(BaseModel):
    title: str
    content: str
    category: str = "general"
    tags: Optional[List[str]] = None
    source: str = "manual"
    source_name: str = ""


def _http_error(exc: RagError) -> HTTPException:
    return HTTPException(
        status_code=exc.status_code,
        detail={"detail": exc.message, "type": exc.code},
    )


@router.post(
    "/rag/ingest/text",
    status_code=status.HTTP_201_CREATED,
    summary="Ingest a text document into the chunk index",
    description="Create a knowledge document, split it into chunks, and attempt "
    "local embeddings. If embeddings are unavailable, chunks remain keyword-searchable.",
)
async def ingest_text(payload: RagTextIngestRequest):
    try:
        return await rag_service.ingest_text(
            title=payload.title,
            content=payload.content,
            category=payload.category,
            tags=payload.tags,
            source=payload.source,
            source_name=payload.source_name,
        )
    except RagError as exc:
        raise _http_error(exc) from exc


@router.post(
    "/rag/ingest/file",
    status_code=status.HTTP_201_CREATED,
    summary="Upload and ingest a file into the chunk index",
    description="Upload a supported document (text, code, JSON, CSV, HTML, PDF, DOCX; "
    "max 10 MB), extract text, chunk it, and attempt local embeddings.",
)
async def ingest_file(
    file: UploadFile = File(...),
    title: str = Form(""),
    category: str = Form("general"),
    tags: str = Form(""),
):
    filename = (file.filename or "").strip()
    try:
        if not filename:
            raise RagError("Filename is required", 400, "missing_filename")

        data = await file.read(rag_service.MAX_FILE_BYTES + 1)
        if len(data) > rag_service.MAX_FILE_BYTES:
            raise RagError(
                "File exceeds the 10 MB size limit", 413, "file_too_large"
            )

        extracted = rag_service.extract_text(filename, data)

        default_title = Path(filename).stem or filename
        clean_title = title.strip() or default_title
        clean_category = category.strip() or "general"
        tag_list = [t.strip() for t in tags.split(",") if t.strip()]

        result = await rag_service.ingest_text(
            title=clean_title,
            content=extracted,
            category=clean_category,
            tags=tag_list,
            source="upload",
            source_name=filename,
        )
        result["filename"] = filename
        return result
    except RagError as exc:
        raise _http_error(exc) from exc


@router.post(
    "/rag/documents/{document_id}/reindex",
    summary="Rebuild the chunk/embedding index for a document",
)
async def reindex_document(document_id: int):
    try:
        return await rag_service.reindex_document(document_id)
    except RagError as exc:
        raise _http_error(exc) from exc


@router.delete(
    "/rag/documents/{document_id}/chunks",
    summary="Delete all indexed chunks for a document",
)
async def delete_document_chunks(document_id: int):
    doc = repositories.get_knowledge_document(document_id)
    if doc is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Knowledge document not found", "type": "not_found"},
        )
    deleted = rag_service.delete_document_chunks(document_id)
    return {"document_id": document_id, "deleted_chunks": deleted}


@router.get(
    "/rag/search",
    summary="Search indexed knowledge chunks",
    description="Hybrid (FTS5 keyword + vector cosine RRF), keyword-only, or "
    "vector-only search across document chunks.",
)
async def search_rag(
    q: str = Query("", description="Search query"),
    top_k: int = Query(5, ge=1, le=20, description="Number of results"),
    category: Optional[str] = Query(None, description="Optional category filter"),
    mode: Literal["hybrid", "keyword", "vector"] = Query(
        "hybrid", description="Search mode"
    ),
):
    try:
        results = await rag_service.search(
            q, top_k=top_k, category=category, mode=mode
        )
    except RagError as exc:
        raise _http_error(exc) from exc

    return {
        "query": q.strip(),
        "mode": mode,
        "results": results,
        "total": len(results),
        "embedding_model": rag_service.get_embedding_model(),
    }


@router.get(
    "/rag/stats",
    summary="Index statistics and embedding capability status",
)
async def rag_stats():
    stats = rag_service.get_index_stats()
    stats["supported_extensions"] = list(rag_service.SUPPORTED_EXTENSIONS)
    stats["supported_extraction"] = rag_service.get_extraction_capabilities()
    return stats


@router.get("/rag/jobs", summary="List ingestion jobs")
async def rag_jobs(limit: int = Query(50, ge=1, le=500)):
    jobs = rag_service.list_jobs(limit=limit)
    return {"jobs": jobs, "total": len(jobs)}


@router.get("/rag/chunks", summary="List indexed chunks (without embeddings)")
async def rag_chunks(
    document_id: Optional[int] = Query(None, ge=1),
    limit: int = Query(200, ge=1, le=1000),
):
    chunks = rag_service.list_chunks(document_id=document_id, limit=limit)
    return {"chunks": chunks, "total": len(chunks)}


@router.get(
    "/rag/documents/{document_id}/chunks",
    summary="List indexed chunks for a specific document",
)
async def rag_document_chunks(
    document_id: int,
    limit: int = Query(200, ge=1, le=1000),
):
    doc = repositories.get_knowledge_document(document_id)
    if doc is None:
        raise HTTPException(
            status_code=404,
            detail={"detail": "Knowledge document not found", "type": "not_found"},
        )
    chunks = rag_service.list_chunks(document_id=document_id, limit=limit)
    return {"document_id": document_id, "chunks": chunks, "total": len(chunks)}
