"""Knowledge ingestion, chunking, embeddings and hybrid retrieval (RAG).

Local-first design:
- Text extraction is local (plain text, PDF via pypdf, DOCX via python-docx).
- Embeddings are requested from the local Ollama runtime (``/api/embed``).
  When Ollama or the embedding model is unavailable, chunks are still stored
  and remain keyword-searchable via SQLite FTS5. They are marked honestly as
  ``unavailable`` — no vectors are ever fabricated.
- Hybrid search fuses SQLite FTS5 keyword ranking and cosine vector ranking
  with reciprocal rank fusion (RRF).
"""

from __future__ import annotations

import json
import math
import re
import sqlite3
from array import array
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Any, List, Optional

import httpx

from app.core.config import settings
from app.db import repositories
from app.db.session import get_connection, transaction

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

MAX_FILE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_CHUNKS = 500
EMBED_BATCH_SIZE = 32
EMBED_TIMEOUT_SECONDS = 60.0
VECTOR_MIN_SCORE = 0.05
RRF_K = 60
CANDIDATE_LIMIT = 50
VECTOR_SCAN_LIMIT = 2000

TEXT_EXTENSIONS = {
    ".txt",
    ".md",
    ".markdown",
    ".py",
    ".js",
    ".jsx",
    ".ts",
    ".tsx",
    ".json",
    ".csv",
    ".html",
    ".htm",
    ".css",
    ".yml",
    ".yaml",
    ".sql",
    ".xml",
    ".ini",
    ".toml",
    ".log",
    ".rst",
}
PDF_EXTENSIONS = {".pdf"}
DOCX_EXTENSIONS = {".docx"}
SUPPORTED_EXTENSIONS = sorted(TEXT_EXTENSIONS | PDF_EXTENSIONS | DOCX_EXTENSIONS)

DEFAULT_EMBEDDING_MODEL = "nomic-embed-text"
GENERIC_EMBEDDING_ERROR = (
    "Embeddings unavailable: Ollama may be down or the embedding model "
    "is not installed"
)

_last_embedding_error: str = ""


# ---------------------------------------------------------------------------
# Errors / helpers
# ---------------------------------------------------------------------------


class RagError(Exception):
    """Structured RAG failure with an HTTP-friendly status and code."""

    def __init__(self, message: str, status_code: int = 400, code: str = "rag_error"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _row_dict(row: Optional[sqlite3.Row]) -> Optional[dict]:
    if row is None:
        return None
    return {key: row[key] for key in row.keys()}


def _parse_json(raw: Any, default: Any) -> Any:
    if isinstance(raw, (dict, list)):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            return json.loads(raw)
        except (TypeError, ValueError):
            return default
    return default


def get_last_embedding_error() -> str:
    """Return the most recent embedding failure message ('' if none)."""
    return _last_embedding_error


def _set_embedding_error(message: str) -> None:
    global _last_embedding_error
    _last_embedding_error = message or ""


def get_rag_setting(key: str, default: Optional[str] = None) -> Optional[str]:
    """Read an application setting, tolerating a not-yet-initialized DB."""
    try:
        return repositories.get_setting(key, default)
    except Exception:
        return default


def get_embedding_model() -> str:
    """Return the configured embedding model name."""
    value = get_rag_setting("embedding_model", DEFAULT_EMBEDDING_MODEL)
    if value is None or not str(value).strip():
        return DEFAULT_EMBEDDING_MODEL
    return str(value).strip()


def get_top_k() -> int:
    """Return the configured RAG top-k, clamped to the API search range."""
    raw = get_rag_setting("rag_top_k", "5")
    try:
        value = int(str(raw).strip())
    except (TypeError, ValueError):
        value = 5
    return max(1, min(value, 20))


def is_rag_enabled() -> bool:
    raw = get_rag_setting("rag_enabled", "true")
    return str(raw).strip().lower() not in ("0", "false", "no", "off", "")


def get_extraction_capabilities() -> dict:
    """Report which optional extraction backends are importable."""
    import importlib.util

    def _available(module_name: str) -> bool:
        try:
            return importlib.util.find_spec(module_name) is not None
        except Exception:
            return False

    return {
        "text": True,
        "pdf": _available("pypdf"),
        "docx": _available("docx"),
    }


# ---------------------------------------------------------------------------
# Text extraction
# ---------------------------------------------------------------------------


def _looks_binary_bytes(data: bytes) -> bool:
    """Heuristic binary check on raw bytes (control/null byte ratio)."""
    if not data:
        return False
    sample = data[:20000]
    suspicious = 0
    for byte in sample:
        if byte == 0 or byte == 127 or (byte < 32 and byte not in (9, 10, 12, 13)):
            suspicious += 1
    return (suspicious / len(sample)) > 0.10


def _looks_binary_text(text: str) -> bool:
    """Heuristic binary check after UTF-8 decoding."""
    if not text:
        return False
    sample = text[:20000]
    suspicious = 0
    for ch in sample:
        code = ord(ch)
        if ch == "\ufffd":
            suspicious += 1
        elif code < 32 and ch not in ("\n", "\r", "\t", "\f", "\b"):
            suspicious += 1
        elif code == 127:
            suspicious += 1
    return (suspicious / len(sample)) > 0.10


def _extract_pdf(data: bytes) -> str:
    try:
        from pypdf import PdfReader
    except Exception as exc:  # pragma: no cover - dependency is in requirements
        raise RagError(
            f"PDF extraction is unavailable: {exc}", 500, "pdf_unavailable"
        ) from exc

    try:
        reader = PdfReader(BytesIO(data))
        parts: List[str] = []
        for page in reader.pages:
            try:
                page_text = page.extract_text() or ""
            except Exception:
                page_text = ""
            if page_text.strip():
                parts.append(page_text)
    except RagError:
        raise
    except Exception as exc:
        raise RagError(f"Failed to parse PDF: {exc}", 422, "invalid_pdf") from exc

    text = "\n".join(parts).strip()
    if not text:
        raise RagError("PDF contains no extractable text", 422, "empty_pdf")
    return text


def _extract_docx(data: bytes) -> str:
    try:
        import docx
    except Exception as exc:  # pragma: no cover - dependency is in requirements
        raise RagError(
            f"DOCX extraction is unavailable: {exc}", 500, "docx_unavailable"
        ) from exc

    try:
        document = docx.Document(BytesIO(data))
        parts: List[str] = []
        for paragraph in document.paragraphs:
            if paragraph.text and paragraph.text.strip():
                parts.append(paragraph.text.strip())
        for table in document.tables:
            for row in table.rows:
                for cell in row.cells:
                    if cell.text and cell.text.strip():
                        parts.append(cell.text.strip())
    except Exception as exc:
        raise RagError(f"Failed to parse DOCX: {exc}", 422, "invalid_docx") from exc

    text = "\n".join(parts).strip()
    if not text:
        raise RagError("No extractable text", 422, "empty_content")
    return text


def extract_text(filename: str, data: bytes) -> str:
    """Extract plain text from a supported file.

    Raises RagError for unsupported types, oversize files, binary content,
    and documents with no extractable text.
    """
    suffix = Path(filename or "").suffix.lower()
    if suffix not in SUPPORTED_EXTENSIONS:
        supported = ", ".join(SUPPORTED_EXTENSIONS)
        raise RagError(
            f"Unsupported file type '{suffix or '(none)'}'. Supported types: {supported}",
            415,
            "unsupported_file_type",
        )

    if len(data) > MAX_FILE_BYTES:
        raise RagError(
            f"File exceeds the 10 MB size limit (got {len(data)} bytes)",
            413,
            "file_too_large",
        )

    if suffix in PDF_EXTENSIONS:
        return _extract_pdf(data)

    if suffix in DOCX_EXTENSIONS:
        return _extract_docx(bytes(data))

    if _looks_binary_bytes(data):
        raise RagError(
            "File appears to be binary, not text", 415, "binary_file"
        )

    text = bytes(data).decode("utf-8", errors="replace")
    text = text.replace("\x00", "")

    if text and _looks_binary_text(text):
        raise RagError(
            "File appears to be binary, not text", 415, "binary_file"
        )

    text = text.strip()
    if not text:
        raise RagError("No extractable text", 422, "empty_content")
    return text


# ---------------------------------------------------------------------------
# Chunking
# ---------------------------------------------------------------------------

_SENTENCE_SEPS = (". ", "! ", "? ", ".\n", "!\n", "?\n")


def _find_break(text: str, min_pos: int, end: int) -> int:
    """Find a natural split point in text[min_pos:end], or return end."""
    window = text[min_pos:end]
    if not window:
        return end

    # Prefer paragraph boundaries.
    idx = window.rfind("\n\n")
    if idx >= 0:
        boundary = min_pos + idx + 2
        if boundary <= end:
            return boundary

    # Then sentence endings.
    best = -1
    for sep in _SENTENCE_SEPS:
        i = window.rfind(sep)
        if i > best:
            best = i
    if best >= 0:
        boundary = min_pos + best + 1
        if boundary <= end:
            return boundary

    # Then newline / whitespace word boundaries.
    i = window.rfind("\n")
    if i >= 0:
        boundary = min_pos + i
        if boundary > min_pos:
            return boundary
    i = window.rfind(" ")
    if i >= 0:
        boundary = min_pos + i
        if boundary > min_pos:
            return boundary

    return end


def chunk_text(text: str, chunk_size: int = 900, overlap: int = 150) -> List[str]:
    """Split text into overlapping chunks near natural boundaries.

    Pure function: returns all chunks (no cap; callers such as ingestion
    enforce MAX_CHUNKS). Overlap is clamped below chunk_size // 2 so the
    sliding window always makes progress.
    """
    if not isinstance(text, str):
        return []
    text = text.strip()
    if not text:
        return []

    try:
        size = int(chunk_size)
    except (TypeError, ValueError):
        size = 900
    size = max(1, size)

    try:
        ov = int(overlap)
    except (TypeError, ValueError):
        ov = 150
    ov = max(0, ov)
    if size > 1:
        # Guarantee strictly less than half the chunk size (and non-negative).
        max_overlap = max(0, size // 2 - 1)
        ov = min(ov, max_overlap)
    else:
        ov = 0

    # Never allow overlap to stall the window.
    if ov >= size:
        ov = max(0, size // 2 - 1)

    chunks: List[str] = []
    n = len(text)
    pos = 0
    # Hard safety bound: every iteration must advance pos by at least 1.
    max_iterations = n + 1
    iterations = 0

    while pos < n and iterations < max_iterations:
        iterations += 1
        end = min(pos + size, n)
        if end < n:
            min_offset = max(1, ov + 1, size // 4)
            min_pos = min(pos + min_offset, end)
            end = _find_break(text, min_pos, end)
            if end <= pos:
                end = min(pos + size, n)

        piece = text[pos:end].strip()
        if piece:
            chunks.append(piece)

        if end >= n:
            break

        next_pos = end - ov
        if next_pos <= pos:
            next_pos = end if end > pos else pos + 1
        elif (
            next_pos > 0
            and next_pos < end
            and not text[next_pos].isspace()
            and not text[next_pos - 1].isspace()
        ):
            # Prefer starting the next chunk at a word boundary.
            j = next_pos
            while j < end and not text[j].isspace():
                j += 1
            if j < end:
                next_pos = j
        pos = next_pos

    return chunks


# ---------------------------------------------------------------------------
# Embeddings (local Ollama)
# ---------------------------------------------------------------------------


def _validate_embedding(value: Any) -> Optional[List[float]]:
    if not isinstance(value, (list, tuple)) or not value:
        return None
    try:
        return [float(x) for x in value]
    except (TypeError, ValueError):
        return None


async def embed_texts(texts: List[str]) -> List[Optional[List[float]]]:
    """Request embeddings from Ollama for each text (batched by 32).

    Returns a list aligned with ``texts`` where failed batches yield ``None``
    entries. Never raises and never fabricates vectors; the last failure
    message is available via :func:`get_last_embedding_error`.
    """
    if not texts:
        return []

    _set_embedding_error("")
    model = get_embedding_model()
    base = str(settings.OLLAMA_BASE_URL).rstrip("/")
    url = f"{base}/api/embed"

    results: List[Optional[List[float]]] = []
    try:
        async with httpx.AsyncClient(
            timeout=EMBED_TIMEOUT_SECONDS, trust_env=False
        ) as client:
            for start in range(0, len(texts), EMBED_BATCH_SIZE):
                batch = [
                    str(t) if t is not None else "" for t in texts[start : start + EMBED_BATCH_SIZE]
                ]
                try:
                    response = await client.post(
                        url, json={"model": model, "input": batch}
                    )
                except httpx.TimeoutException:
                    _set_embedding_error(
                        f"Embedding request timed out after {int(EMBED_TIMEOUT_SECONDS)}s "
                        f"({url}, model '{model}')"
                    )
                    results.extend([None] * len(batch))
                    continue
                except httpx.ConnectError as exc:
                    _set_embedding_error(
                        f"Could not connect to Ollama at {base} for embeddings: {exc}"
                    )
                    results.extend([None] * len(batch))
                    continue
                except Exception as exc:
                    _set_embedding_error(f"Embedding request failed: {exc}")
                    results.extend([None] * len(batch))
                    continue

                if response.status_code != 200:
                    detail = ""
                    try:
                        body = response.json()
                        if isinstance(body, dict):
                            detail = str(body.get("error") or body.get("detail") or "")
                    except Exception:
                        detail = (response.text or "")[:200]
                    hint = ""
                    if response.status_code == 404:
                        hint = (
                            f" (embedding model '{model}' may not be installed; "
                            f"run: ollama pull {model})"
                        )
                    _set_embedding_error(
                        f"Ollama embedding request failed with HTTP "
                        f"{response.status_code}{hint}"
                        + (f": {detail}" if detail else "")
                    )
                    results.extend([None] * len(batch))
                    continue

                try:
                    payload = response.json()
                except Exception as exc:
                    _set_embedding_error(
                        f"Malformed embedding response from Ollama: {exc}"
                    )
                    results.extend([None] * len(batch))
                    continue

                embeddings = (
                    payload.get("embeddings") if isinstance(payload, dict) else None
                )
                if not isinstance(embeddings, list) or len(embeddings) != len(batch):
                    _set_embedding_error(
                        "Malformed embedding response from Ollama: "
                        "expected 'embeddings' list matching input batch"
                    )
                    results.extend([None] * len(batch))
                    continue

                parsed_batch: List[Optional[List[float]]] = []
                malformed = False
                for raw_vec in embeddings:
                    vec = _validate_embedding(raw_vec)
                    if vec is None:
                        malformed = True
                        break
                    parsed_batch.append(vec)

                if malformed or len(parsed_batch) != len(batch):
                    _set_embedding_error(
                        "Malformed embedding response from Ollama: invalid vector data"
                    )
                    results.extend([None] * len(batch))
                    continue

                results.extend(parsed_batch)
    except Exception as exc:  # defensive: client construction failure etc.
        processed = len(results)
        remaining = max(0, len(texts) - processed)
        _set_embedding_error(f"Embedding request failed: {exc}")
        results.extend([None] * remaining)

    # Defensive alignment.
    if len(results) < len(texts):
        results.extend([None] * (len(texts) - len(results)))
    return results[: len(texts)]


# ---------------------------------------------------------------------------
# Ingestion / indexing
# ---------------------------------------------------------------------------


def _get_job(job_id: int) -> Optional[dict]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM knowledge_ingest_jobs WHERE id = ?", (job_id,)
    ).fetchone()
    return _row_dict(row)


def _create_running_job(document_id: int, source_name: str) -> dict:
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO knowledge_ingest_jobs
            (document_id, status, source_name, chunks_total, chunks_done, error, created_at)
            VALUES (?, 'running', ?, 0, 0, '', datetime('now'))
            """,
            (document_id, source_name or ""),
        )
        job_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM knowledge_ingest_jobs WHERE id = ?", (job_id,)
        ).fetchone()
        return _row_dict(row)


def _update_job_progress(job_id: int, chunks_total: int) -> None:
    with transaction() as conn:
        conn.execute(
            "UPDATE knowledge_ingest_jobs SET chunks_total = ? WHERE id = ?",
            (chunks_total, job_id),
        )


def _finish_job(
    job_id: int,
    *,
    status: str,
    chunks_total: int,
    chunks_done: int,
    error: str = "",
) -> None:
    with transaction() as conn:
        conn.execute(
            """
            UPDATE knowledge_ingest_jobs
            SET status = ?, chunks_total = ?, chunks_done = ?, error = ?,
                completed_at = datetime('now')
            WHERE id = ?
            """,
            (status, chunks_total, chunks_done, error or "", job_id),
        )


def _fail_job(job_id: int, error: str) -> None:
    try:
        with transaction() as conn:
            conn.execute(
                """
                UPDATE knowledge_ingest_jobs
                SET status = 'failed', error = ?, completed_at = datetime('now')
                WHERE id = ?
                """,
                (error or "Ingestion failed", job_id),
            )
    except Exception:
        # Never mask the original indexing failure.
        pass


async def _index_document(document_id: int, job_source_name: str) -> dict:
    """Shared indexing helper: replace chunks and embed them for a document.

    Creates a ``knowledge_ingest_jobs`` row (status running) and updates it to
    completed/partial/failed. Reuses the existing document row without
    duplicating it.
    """
    doc = repositories.get_knowledge_document(document_id)
    if doc is None:
        raise RagError("Knowledge document not found", 404, "not_found")

    model = get_embedding_model()
    job = _create_running_job(document_id, job_source_name or "")
    job_id = job["id"]

    try:
        content = doc.get("content") or ""
        chunks = chunk_text(content)
        if not chunks:
            raise RagError("No extractable text", 422, "empty_content")
        if len(chunks) > MAX_CHUNKS:
            raise RagError(
                f"Document too large; >{MAX_CHUNKS} chunks "
                f"({len(chunks)} chunks). Split the document and try again.",
                413,
                "too_many_chunks",
            )

        _update_job_progress(job_id, len(chunks))

        metadata = json.dumps({"source_name": job_source_name or ""})
        chunk_rows: List[tuple] = []
        with transaction() as conn:
            conn.execute(
                "DELETE FROM knowledge_chunks WHERE document_id = ?",
                (document_id,),
            )
            for index, chunk in enumerate(chunks):
                cur = conn.execute(
                    """
                    INSERT INTO knowledge_chunks
                    (document_id, chunk_index, content, token_estimate,
                     embedding, embedding_model, embedding_status, metadata, created_at)
                    VALUES (?, ?, ?, ?, NULL, '', 'pending', ?, datetime('now'))
                    """,
                    (
                        document_id,
                        index,
                        chunk,
                        max(1, len(chunk) // 4),
                        metadata,
                    ),
                )
                chunk_rows.append((cur.lastrowid, chunk))

        _set_embedding_error("")
        vectors = await embed_texts([chunk for _, chunk in chunk_rows])
        if not isinstance(vectors, list):
            vectors = [None] * len(chunk_rows)
        if len(vectors) < len(chunk_rows):
            vectors = list(vectors) + [None] * (len(chunk_rows) - len(vectors))

        embedded = 0
        unavailable = 0
        with transaction() as conn:
            for (chunk_id, _chunk), vector in zip(chunk_rows, vectors):
                if vector:
                    try:
                        packed = array("f", (float(x) for x in vector)).tobytes()
                    except (TypeError, ValueError):
                        packed = b""
                    if packed:
                        conn.execute(
                            """
                            UPDATE knowledge_chunks
                            SET embedding = ?, embedding_model = ?,
                                embedding_status = 'embedded'
                            WHERE id = ?
                            """,
                            (packed, model, chunk_id),
                        )
                        embedded += 1
                        continue
                conn.execute(
                    """
                    UPDATE knowledge_chunks
                    SET embedding = NULL, embedding_model = '',
                        embedding_status = 'unavailable'
                    WHERE id = ?
                    """,
                    (chunk_id,),
                )
                unavailable += 1

        embed_error = get_last_embedding_error()
        if unavailable and not embed_error:
            _set_embedding_error(GENERIC_EMBEDDING_ERROR)
            embed_error = get_last_embedding_error()

        if unavailable:
            status = "partial"
            job_error = embed_error or GENERIC_EMBEDDING_ERROR
        else:
            status = "completed"
            job_error = ""

        _finish_job(
            job_id,
            status=status,
            chunks_total=len(chunk_rows),
            chunks_done=len(chunk_rows),
            error=job_error,
        )
    except RagError as exc:
        _fail_job(job_id, exc.message)
        raise
    except Exception as exc:
        message = f"Failed to index document: {exc}"
        _fail_job(job_id, message)
        raise RagError(message, 500, "index_error") from exc

    refreshed_doc = repositories.get_knowledge_document(document_id) or dict(doc)
    refreshed_doc = dict(refreshed_doc)
    refreshed_doc["chunk_count"] = len(chunk_rows)
    refreshed_doc["embedded_count"] = embedded
    job_row = _get_job(job_id) or {}

    return {
        "document": refreshed_doc,
        "job": job_row,
        "embedding": {
            "model": model,
            "embedded": embedded,
            "unavailable": unavailable,
            "error": get_last_embedding_error(),
        },
    }


def _clean_tags(tags: Any) -> List[str]:
    if tags is None:
        return []
    if isinstance(tags, str):
        iterable: Any = tags.split(",")
    elif isinstance(tags, (list, tuple, set)):
        iterable = tags
    else:
        iterable = [tags]
    clean: List[str] = []
    for tag in iterable:
        text = str(tag).strip()
        if text:
            clean.append(text)
    return clean


async def ingest_text(
    *,
    title: str,
    content: str,
    category: str = "general",
    tags: Optional[List[str]] = None,
    source: str = "upload",
    source_name: str = "",
) -> dict:
    """Create a knowledge document and build its chunk + embedding index."""
    clean_title = title.strip() if isinstance(title, str) else ""
    if not clean_title:
        raise RagError("Title is required", 400, "validation_error")
    if not isinstance(content, str) or not content.strip():
        raise RagError("Content is required", 400, "validation_error")

    clean_category = (
        category.strip() if isinstance(category, str) and category.strip() else "general"
    )
    clean_source = source.strip() if isinstance(source, str) and source.strip() else "manual"
    clean_source_name = (
        source_name.strip() if isinstance(source_name, str) else ""
    )

    document = repositories.create_knowledge_document(
        title=clean_title,
        content=content,
        category=clean_category,
        tags=_clean_tags(tags),
        source=clean_source,
    )

    return await _index_document(document["id"], clean_source_name)


async def reindex_document(document_id: int) -> dict:
    """Rebuild chunks/embeddings for an existing document (no duplicate doc)."""
    doc = repositories.get_knowledge_document(document_id)
    if doc is None:
        raise RagError("Knowledge document not found", 404, "not_found")
    source_name = doc.get("source") or ""
    return await _index_document(document_id, source_name)


def delete_document_chunks(document_id: int) -> int:
    """Delete all chunks for a document. FTS rows are cleaned by triggers."""
    with transaction() as conn:
        result = conn.execute(
            "DELETE FROM knowledge_chunks WHERE document_id = ?", (document_id,)
        )
        return int(result.rowcount or 0)


# ---------------------------------------------------------------------------
# Search (keyword FTS5 + vector cosine + hybrid RRF)
# ---------------------------------------------------------------------------


def _tokenize_query(query: str) -> List[str]:
    tokens = re.findall(r"\w+", query, flags=re.UNICODE)
    # Drop pure underscore tokens and cap token count for query sanity.
    tokens = [t for t in tokens if t and t.strip("_")]
    return tokens[:32]


def _fts_match_expression(tokens: List[str]) -> str:
    parts = []
    for token in tokens:
        escaped = token.replace('"', '""')
        parts.append(f'"{escaped}"')
    return " OR ".join(parts)


def _parse_result_row(row: sqlite3.Row, *, score: float, match: str) -> dict:
    tags = _parse_json(row["tags"], [])
    if not isinstance(tags, list):
        tags = []
    return {
        "chunk_id": int(row["chunk_id"]),
        "document_id": int(row["document_id"]),
        "title": row["title"] or "",
        "content": row["content"] or "",
        "category": row["category"] or "general",
        "source": row["source"] or "",
        "chunk_index": int(row["chunk_index"]),
        "score": float(score),
        "match": match,
        "embedding_status": row["embedding_status"] or "pending",
        "tags": [str(t) for t in tags],
    }


_RESULT_COLUMNS = """
    c.id AS chunk_id,
    c.document_id AS document_id,
    c.chunk_index AS chunk_index,
    c.content AS content,
    c.embedding_status AS embedding_status,
    d.title AS title,
    d.category AS category,
    d.source AS source,
    d.tags AS tags
"""


def _keyword_like_search(
    query: str, category: Optional[str], limit: int
) -> List[dict]:
    terms = [t for t in query.replace('"', " ").split() if t.strip()]
    if not terms:
        terms = [query.strip()] if query.strip() else []
    terms = terms[:8]
    if not terms:
        return []

    def _escape_like(value: str) -> str:
        return (
            value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        )

    params: List[Any] = []
    clauses = []
    for term in terms:
        clauses.append("c.content LIKE ? ESCAPE '\\'")
        params.append(f"%{_escape_like(term)}%")

    category_clause = ""
    if category:
        category_clause = "AND d.category = ?"
        params.append(category)

    sql = f"""
        SELECT {_RESULT_COLUMNS}
        FROM knowledge_chunks c
        JOIN knowledge_documents d ON d.id = c.document_id
        WHERE ({' OR '.join(clauses)})
        {category_clause}
        ORDER BY c.id DESC
        LIMIT ?
    """
    params.append(limit)
    conn = get_connection()
    try:
        rows = conn.execute(sql, params).fetchall()
    except sqlite3.Error:
        return []

    results: List[dict] = []
    for rank, row in enumerate(rows, start=1):
        results.append(
            _parse_result_row(row, score=1.0 / (RRF_K + rank), match="keyword")
        )
    return results


def _keyword_search(
    query: str, category: Optional[str], limit: int = CANDIDATE_LIMIT
) -> List[dict]:
    tokens = _tokenize_query(query)
    if not tokens:
        return _keyword_like_search(query, category, limit)

    match_expr = _fts_match_expression(tokens)
    params: List[Any] = [match_expr]
    category_clause = ""
    if category:
        category_clause = "AND d.category = ?"
        params.append(category)
    params.append(limit)

    sql = f"""
        SELECT {_RESULT_COLUMNS},
               bm25(knowledge_chunks_fts) AS bm25_score
        FROM knowledge_chunks_fts
        JOIN knowledge_chunks c ON c.id = knowledge_chunks_fts.rowid
        JOIN knowledge_documents d ON d.id = c.document_id
        WHERE knowledge_chunks_fts MATCH ?
        {category_clause}
        ORDER BY bm25_score ASC, c.id ASC
        LIMIT ?
    """

    conn = get_connection()
    rows: List[sqlite3.Row] = []
    try:
        rows = conn.execute(sql, params).fetchall()
    except sqlite3.Error:
        return _keyword_like_search(query, category, limit)

    if not rows:
        # Substring fallback for partial terms/word forms not matched by FTS.
        return _keyword_like_search(query, category, limit)

    results: List[dict] = []
    for rank, row in enumerate(rows, start=1):
        bm25_value = row["bm25_score"]
        try:
            bm25_float = float(bm25_value)
        except (TypeError, ValueError):
            bm25_float = 0.0
        score = -bm25_float if bm25_float < 0 else 1.0 / (RRF_K + rank)
        results.append(_parse_result_row(row, score=score, match="keyword"))
    return results


def _embedding_from_blob(blob: Any) -> Optional[List[float]]:
    if blob is None:
        return None
    try:
        raw = bytes(blob)
    except Exception:
        return None
    if not raw or len(raw) % 4 != 0:
        return None
    try:
        values = array("f")
        values.frombytes(raw)
        return list(values)
    except Exception:
        return None


def _cosine_similarity(a: List[float], b: List[float]) -> Optional[float]:
    if not a or not b or len(a) != len(b):
        return None
    dot = 0.0
    norm_a = 0.0
    norm_b = 0.0
    for x, y in zip(a, b):
        dot += x * y
        norm_a += x * x
        norm_b += y * y
    if norm_a <= 0.0 or norm_b <= 0.0:
        return None
    denom = math.sqrt(norm_a) * math.sqrt(norm_b)
    if denom == 0.0:
        return None
    return dot / denom


async def _vector_search(
    query: str, category: Optional[str], limit: int = CANDIDATE_LIMIT
) -> List[dict]:
    # Load embedded candidates first; no embeddings means no vector hits.
    params: List[Any] = []
    category_clause = ""
    if category:
        category_clause = "AND d.category = ?"
        params.append(category)
    params.append(VECTOR_SCAN_LIMIT)

    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT {_RESULT_COLUMNS}, c.embedding AS embedding
        FROM knowledge_chunks c
        JOIN knowledge_documents d ON d.id = c.document_id
        WHERE c.embedding IS NOT NULL
        {category_clause}
        ORDER BY c.id DESC
        LIMIT ?
        """,
        params,
    ).fetchall()
    if not rows:
        return []

    embedded = await embed_texts([query])
    query_vec = embedded[0] if embedded else None
    if not query_vec:
        if not get_last_embedding_error():
            _set_embedding_error(GENERIC_EMBEDDING_ERROR)
        return []

    scored: List[tuple] = []
    for row in rows:
        chunk_vec = _embedding_from_blob(row["embedding"])
        if not chunk_vec:
            continue
        similarity = _cosine_similarity(query_vec, chunk_vec)
        if similarity is None:
            continue
        if similarity >= VECTOR_MIN_SCORE:
            scored.append((similarity, row))

    scored.sort(key=lambda item: (-item[0], int(item[1]["chunk_id"])))
    results: List[dict] = []
    for similarity, row in scored[:limit]:
        results.append(
            _parse_result_row(row, score=float(similarity), match="vector")
        )
    return results


def _rrf_fuse(
    keyword_results: List[dict], vector_results: List[dict], top_k: int
) -> List[dict]:
    fused: dict[int, dict] = {}

    def _add(item: dict, mode: str, rank: int) -> None:
        chunk_id = item["chunk_id"]
        entry = fused.get(chunk_id)
        if entry is None:
            entry = {
                "data": dict(item),
                "score": 0.0,
                "modes": set(),
            }
            fused[chunk_id] = entry
        entry["score"] += 1.0 / (RRF_K + rank)
        entry["modes"].add(mode)

    for rank, item in enumerate(keyword_results, start=1):
        _add(item, "keyword", rank)
    for rank, item in enumerate(vector_results, start=1):
        _add(item, "vector", rank)

    combined: List[dict] = []
    for entry in fused.values():
        modes = entry["modes"]
        if len(modes) > 1:
            match = "hybrid"
        elif "vector" in modes:
            match = "vector"
        else:
            match = "keyword"
        data = dict(entry["data"])
        data["score"] = float(entry["score"])
        data["match"] = match
        combined.append(data)

    combined.sort(key=lambda item: (-item["score"], item["chunk_id"]))
    return combined[:top_k]


async def search(
    query: str,
    top_k: int = 5,
    category: Optional[str] = None,
    mode: str = "hybrid",
) -> List[dict]:
    """Search indexed chunks using keyword, vector, or hybrid retrieval."""
    clean_query = query.strip() if isinstance(query, str) else ""
    if not clean_query:
        return []

    clean_mode = (mode or "hybrid").strip().lower()
    if clean_mode not in ("hybrid", "keyword", "vector"):
        raise RagError(
            "Invalid search mode. Use 'hybrid', 'keyword' or 'vector'.",
            400,
            "invalid_mode",
        )

    try:
        k = int(top_k)
    except (TypeError, ValueError):
        k = 5
    k = max(1, min(k, 50))

    clean_category = (
        category.strip() if isinstance(category, str) and category.strip() else None
    )

    if clean_mode == "keyword":
        results = _keyword_search(clean_query, clean_category, CANDIDATE_LIMIT)
        return results[:k]

    if clean_mode == "vector":
        results = await _vector_search(clean_query, clean_category, max(k, CANDIDATE_LIMIT))
        return results[:k]

    keyword_results = _keyword_search(clean_query, clean_category, CANDIDATE_LIMIT)
    vector_results = await _vector_search(clean_query, clean_category, CANDIDATE_LIMIT)
    return _rrf_fuse(keyword_results, vector_results, k)


async def build_context(
    query: str, top_k: int = 5, max_chars: int = 4000
) -> dict:
    """Build numbered RAG context blocks and citation metadata for a query."""
    try:
        limit = max(1, int(top_k))
    except (TypeError, ValueError):
        limit = 5
    try:
        char_budget = max(1, int(max_chars))
    except (TypeError, ValueError):
        char_budget = 4000

    results = await search(query, top_k=limit, mode="hybrid")
    if not results:
        return {"context": "", "sources": [], "used": False}

    blocks: List[str] = []
    sources: List[dict] = []
    used_chars = 0

    for index, result in enumerate(results, start=1):
        header = (
            f"[{index}] {result['title']} (source: {result['source']}, "
            f"document #{result['document_id']}, chunk {result['chunk_index']})\n"
        )
        content = result.get("content") or ""
        separator = "\n\n" if blocks else ""
        remaining = char_budget - used_chars - len(separator)
        if remaining <= len(header):
            break
        body = content
        available_for_body = remaining - len(header)
        if len(body) > available_for_body:
            body = body[:available_for_body].rstrip()
        block = header + body
        blocks.append(block)
        used_chars += len(separator) + len(block)
        sources.append(
            {
                "index": index,
                "document_id": result["document_id"],
                "title": result["title"],
                "source": result["source"],
                "chunk_id": result["chunk_id"],
                "chunk_index": result["chunk_index"],
                "score": result["score"],
                "snippet": content[:300],
            }
        )
        if used_chars >= char_budget:
            break

    context = "\n\n".join(blocks)
    return {"context": context, "sources": sources, "used": bool(blocks)}


# ---------------------------------------------------------------------------
# Introspection
# ---------------------------------------------------------------------------


def get_index_stats() -> dict:
    """Return honest counts and embedding runtime status."""
    conn = get_connection()

    def _count(sql: str, params: tuple = ()) -> int:
        row = conn.execute(sql, params).fetchone()
        return int(row[0]) if row and row[0] is not None else 0

    documents = _count("SELECT COUNT(*) FROM knowledge_documents")
    chunks = _count("SELECT COUNT(*) FROM knowledge_chunks")
    embedded_chunks = _count(
        "SELECT COUNT(*) FROM knowledge_chunks WHERE embedding_status = 'embedded'"
    )
    pending_chunks = _count(
        "SELECT COUNT(*) FROM knowledge_chunks WHERE embedding_status = 'pending'"
    )
    unavailable_chunks = _count(
        "SELECT COUNT(*) FROM knowledge_chunks "
        "WHERE embedding_status IN ('unavailable', 'error')"
    )

    return {
        "documents": documents,
        "chunks": chunks,
        "embedded_chunks": embedded_chunks,
        "pending_chunks": pending_chunks,
        "unavailable_chunks": unavailable_chunks,
        "embedding_model": get_embedding_model(),
        "ollama_base_url": str(settings.OLLAMA_BASE_URL).rstrip("/"),
        "last_embedding_error": get_last_embedding_error(),
    }


def list_jobs(limit: int = 50) -> List[dict]:
    """List recent ingestion jobs, newest first."""
    try:
        max_rows = max(1, min(int(limit), 500))
    except (TypeError, ValueError):
        max_rows = 50
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM knowledge_ingest_jobs ORDER BY id DESC LIMIT ?",
        (max_rows,),
    ).fetchall()
    return [dict(_row_dict(row) or {}) for row in rows]


def list_chunks(
    document_id: Optional[int] = None, limit: int = 200
) -> List[dict]:
    """List stored chunks (without raw embedding blobs)."""
    try:
        max_rows = max(1, min(int(limit), 1000))
    except (TypeError, ValueError):
        max_rows = 200

    sql = """
        SELECT id, document_id, chunk_index, content, token_estimate,
               embedding_model, embedding_status, metadata, created_at,
               (embedding IS NOT NULL) AS has_embedding
        FROM knowledge_chunks
    """
    params: List[Any] = []
    if document_id is not None:
        sql += " WHERE document_id = ?"
        params.append(document_id)
    sql += " ORDER BY document_id ASC, chunk_index ASC LIMIT ?"
    params.append(max_rows)

    conn = get_connection()
    rows = conn.execute(sql, params).fetchall()
    results: List[dict] = []
    for row in rows:
        entry = dict(_row_dict(row) or {})
        entry["metadata"] = _parse_json(entry.get("metadata"), {})
        entry["has_embedding"] = bool(entry.get("has_embedding"))
        results.append(entry)
    return results
