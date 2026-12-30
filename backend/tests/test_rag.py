"""Knowledge ingestion, chunking, embeddings and hybrid RAG search tests.

Runs on an isolated SQLite database. Embeddings are faked (monkeypatched) so no
real Ollama / network calls are made. Chunks remain keyword-searchable when
embeddings are unavailable and vectors are never fabricated.
"""

from __future__ import annotations

from io import BytesIO
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db import repositories
from app.db.migrations import initialize_database
from app.db.session import close_connection
from app.services import rag_service
from app.services.rag_service import RagError
from main import app


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    """Point settings.DATABASE_PATH at a fresh temporary database."""
    db_path = tmp_path / "elevyn_rag_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield str(db_path)
    close_connection()
    rag_service._set_embedding_error("")


# ---------------------------------------------------------------------------
# Fakes
# ---------------------------------------------------------------------------


async def _fake_embed_texts(texts):
    """Return a deterministic 3-dim vector for every input text."""
    return [[0.1, 0.2, 0.3] for _ in texts]


async def _fake_embed_none(texts):
    """Simulate Ollama being unavailable: no vectors for any input."""
    return [None] * len(texts)


def _make_docx_bytes() -> bytes:
    from docx import Document

    document = Document()
    document.add_paragraph("Alpha beta gamma paragraph text.")
    table = document.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "table cell one"
    table.cell(0, 1).text = "table cell two"
    table.cell(1, 0).text = "row two cell one"
    buffer = BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def _make_blank_pdf_bytes() -> bytes:
    from pypdf import PdfWriter

    writer = PdfWriter()
    writer.add_blank_page(width=72, height=72)
    buffer = BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


# ---------------------------------------------------------------------------
# extract_text (sync)
# ---------------------------------------------------------------------------


def test_extract_text_txt(isolated_db):
    text = rag_service.extract_text("notes.txt", b"Hello world\n\nSecond paragraph.")
    assert text == "Hello world\n\nSecond paragraph."


def test_extract_text_md_and_json(isolated_db):
    assert rag_service.extract_text("readme.md", b"# Title\n\ncontent") == "# Title\n\ncontent"
    assert rag_service.extract_text("data.json", b'{"key": "value"}') == '{"key": "value"}'


def test_extract_text_unsupported_extension(isolated_db):
    with pytest.raises(RagError) as exc:
        rag_service.extract_text("script.exe", b"print(1)")
    assert exc.value.status_code == 415
    assert exc.value.code == "unsupported_file_type"
    assert ".txt" in exc.value.message
    assert ".pdf" in exc.value.message


def test_extract_text_empty(isolated_db):
    with pytest.raises(RagError) as exc:
        rag_service.extract_text("empty.txt", b"")
    assert exc.value.status_code == 422
    assert exc.value.code == "empty_content"


def test_extract_text_binary(isolated_db):
    with pytest.raises(RagError) as exc:
        rag_service.extract_text("binary.txt", bytes(range(256)) * 400)
    assert exc.value.status_code == 415
    assert exc.value.code == "binary_file"


def test_extract_text_pdf_blank_page(isolated_db):
    data = _make_blank_pdf_bytes()
    with pytest.raises(RagError) as exc:
        rag_service.extract_text("blank.pdf", data)
    assert exc.value.status_code == 422
    assert exc.value.code == "empty_pdf"
    assert "no extractable text" in exc.value.message


def test_extract_text_pdf_with_text(isolated_db):
    with patch("pypdf.PdfReader") as mock_reader:
        mock_page = MagicMock()
        mock_page.extract_text.return_value = "extracted pdf text"
        mock_reader.return_value.pages = [mock_page]
        text = rag_service.extract_text("doc.pdf", b"%PDF-1.4 fake")
    assert text == "extracted pdf text"


def test_extract_text_docx(isolated_db):
    data = _make_docx_bytes()
    text = rag_service.extract_text("report.docx", data)
    assert "Alpha beta gamma paragraph text." in text
    assert "table cell one" in text
    assert "table cell two" in text
    assert "row two cell one" in text


def test_extract_text_docx_no_text(isolated_db):
    from docx import Document

    document = Document()
    buffer = BytesIO()
    document.save(buffer)
    with pytest.raises(RagError) as exc:
        rag_service.extract_text("empty.docx", buffer.getvalue())
    assert exc.value.status_code == 422


# ---------------------------------------------------------------------------
# chunk_text (sync)
# ---------------------------------------------------------------------------


def test_chunk_text_basic(isolated_db):
    text = "Sentence one. Sentence two. Sentence three."
    chunks = rag_service.chunk_text(text, chunk_size=20, overlap=5)
    assert chunks
    assert all(c.strip() for c in chunks)
    joined = "".join(chunks)
    assert "Sentence one" in joined


def test_chunk_text_overlap(isolated_db):
    text = "word " * 200
    chunks = rag_service.chunk_text(text, chunk_size=100, overlap=20)
    assert len(chunks) > 1
    assert all(len(c) <= 100 for c in chunks)


def test_chunk_text_empty(isolated_db):
    assert rag_service.chunk_text("") == []
    assert rag_service.chunk_text("   ") == []


def test_chunk_text_no_infinite_loop_when_overlap_too_large(isolated_db):
    chunks = rag_service.chunk_text("A sentence here. Another sentence.", chunk_size=10, overlap=50)
    assert chunks
    assert all(c.strip() for c in chunks)


def test_chunk_text_small_text_single_chunk(isolated_db):
    assert rag_service.chunk_text("Short text.", chunk_size=900, overlap=150) == ["Short text."]


# ---------------------------------------------------------------------------
# ingest_text helpers (async)
# ---------------------------------------------------------------------------


async def _ingest_with(fake_embed, isolated_db, **kwargs):
    payload = dict(
        title="Ingested Doc",
        content="Alpha beta gamma. Delta epsilon zeta. The quick brown fox jumps.",
        category="architecture",
        tags=["local", "test"],
        source="upload",
        source_name="sample.txt",
    )
    payload.update(kwargs)
    with patch("app.services.rag_service.embed_texts", new=fake_embed):
        return await rag_service.ingest_text(**payload)


async def _seed_two_docs(isolated_db):
    with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
        doc_a = (
            await rag_service.ingest_text(
                title="Architecture overview",
                content="The local-first architecture keeps all data on the machine.",
                category="architecture",
                tags=["arch"],
                source="manual",
            )
        )["document"]
        doc_b = (
            await rag_service.ingest_text(
                title="Security procedure",
                content="Encryption keys protect stored credentials at rest.",
                category="security",
                tags=["sec"],
                source="manual",
            )
        )["document"]
    return doc_a, doc_b


# ---------------------------------------------------------------------------
# ingest_text (async)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_ingest_text_creates_document_and_embeds_chunks(isolated_db):
    result = await _ingest_with(_fake_embed_texts, isolated_db)
    doc = result["document"]
    job = result["job"]
    embedding = result["embedding"]

    assert doc["title"] == "Ingested Doc"
    assert doc["category"] == "architecture"
    assert doc["tags"] == ["local", "test"]
    assert doc["chunk_count"] > 0
    assert doc["embedded_count"] == doc["chunk_count"]
    assert job["status"] == "completed"
    assert job["chunks_total"] == job["chunks_done"] == doc["chunk_count"]
    assert job["error"] == ""
    assert embedding["embedded"] == doc["chunk_count"]
    assert embedding["unavailable"] == 0
    assert embedding["error"] == ""

    chunks = rag_service.list_chunks(document_id=doc["id"])
    assert len(chunks) == doc["chunk_count"]
    assert all(c["embedding_status"] == "embedded" for c in chunks)
    assert all(c["has_embedding"] for c in chunks)

    stored = repositories.get_knowledge_document(doc["id"])
    assert stored["title"] == "Ingested Doc"


@pytest.mark.asyncio
async def test_ingest_text_embeddings_unavailable_keeps_keyword_searchable(isolated_db):
    result = await _ingest_with(_fake_embed_none, isolated_db)
    doc = result["document"]
    job = result["job"]
    embedding = result["embedding"]

    assert doc["chunk_count"] > 0
    assert doc["embedded_count"] == 0
    assert job["status"] == "partial"
    assert embedding["embedded"] == 0
    assert embedding["unavailable"] == doc["chunk_count"]
    assert embedding["error"]

    chunks = rag_service.list_chunks(document_id=doc["id"])
    assert all(c["embedding_status"] == "unavailable" for c in chunks)
    assert all(not c["has_embedding"] for c in chunks)

    keyword = await rag_service.search("Alpha beta gamma", top_k=5, mode="keyword")
    assert keyword
    assert keyword[0]["document_id"] == doc["id"]

    assert await rag_service.search("Alpha beta gamma", top_k=5, mode="vector") == []

    stats = rag_service.get_index_stats()
    assert stats["documents"] == 1
    assert stats["chunks"] == doc["chunk_count"]
    assert stats["embedded_chunks"] == 0
    assert stats["unavailable_chunks"] == doc["chunk_count"]
    assert stats["last_embedding_error"]


@pytest.mark.asyncio
async def test_ingest_text_validation_errors(isolated_db):
    with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
        with pytest.raises(RagError) as exc:
            await rag_service.ingest_text(title="   ", content="some content")
        assert exc.value.status_code == 400
        assert exc.value.code == "validation_error"

        with pytest.raises(RagError) as exc:
            await rag_service.ingest_text(title="T", content="   ")
        assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_ingest_text_too_many_chunks(isolated_db):
    huge = "word " * 120000
    with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
        with pytest.raises(RagError) as exc:
            await rag_service.ingest_text(title="Huge", content=huge)
    assert exc.value.status_code == 413
    assert exc.value.code == "too_many_chunks"


# ---------------------------------------------------------------------------
# search (async)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_search_keyword_returns_relevant_chunk(isolated_db):
    doc_a, _ = await _seed_two_docs(isolated_db)
    results = await rag_service.search("local-first architecture", top_k=5, mode="keyword")
    assert results
    assert any(r["document_id"] == doc_a["id"] for r in results)
    assert all(r["match"] == "keyword" for r in results)


@pytest.mark.asyncio
async def test_search_vector_returns_relevant_chunk(isolated_db):
    # Keep the fake active through seeding AND the search call.
    with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
        doc_a, _ = await _seed_two_docs(isolated_db)
        results = await rag_service.search("architecture", top_k=5, mode="vector")
    assert results
    assert all(r["match"] == "vector" for r in results)


@pytest.mark.asyncio
async def test_search_hybrid_fuses_modes(isolated_db):
    doc_a, _ = await _seed_two_docs(isolated_db)
    results = await rag_service.search("architecture", top_k=5, mode="hybrid")
    assert results
    assert all(r["match"] in ("keyword", "vector", "hybrid") for r in results)


@pytest.mark.asyncio
async def test_search_category_filter(isolated_db):
    doc_a, doc_b = await _seed_two_docs(isolated_db)
    arch_only = await rag_service.search("data", top_k=10, category="architecture", mode="keyword")
    assert arch_only
    assert all(r["category"] == "architecture" for r in arch_only)
    assert not any(r["document_id"] == doc_b["id"] for r in arch_only)


@pytest.mark.asyncio
async def test_search_empty_query_returns_empty(isolated_db):
    assert await rag_service.search("", top_k=5, mode="hybrid") == []
    assert await rag_service.search("   ", top_k=5, mode="hybrid") == []


@pytest.mark.asyncio
async def test_search_invalid_mode(isolated_db):
    with pytest.raises(RagError) as exc:
        await rag_service.search("query", top_k=5, mode="bogus")
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_search_empty_kb_no_fabricated_results(isolated_db):
    assert await rag_service.search("anything", top_k=5, mode="hybrid") == []
    assert await rag_service.search("anything", top_k=5, mode="keyword") == []
    assert await rag_service.search("anything", top_k=5, mode="vector") == []


# ---------------------------------------------------------------------------
# build_context (async)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_build_context(isolated_db):
    with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
        doc = (
            await rag_service.ingest_text(
                title="Context doc",
                content="The quick brown fox jumps over the lazy dog. " * 5,
                category="general",
                source="manual",
            )
        )["document"]
    result = await rag_service.build_context("fox dog", top_k=5, max_chars=4000)
    assert result["used"] is True
    assert result["context"]
    assert len(result["sources"]) >= 1
    assert result["sources"][0]["document_id"] == doc["id"]
    assert result["sources"][0]["snippet"]
    assert "[1]" in result["context"]


@pytest.mark.asyncio
async def test_build_context_empty(isolated_db):
    result = await rag_service.build_context("nothing here", top_k=5, max_chars=4000)
    assert result == {"context": "", "sources": [], "used": False}


# ---------------------------------------------------------------------------
# reindex_document (async)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_reindex_replaces_chunks_without_duplicating_document(isolated_db):
    with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
        doc = (
            await rag_service.ingest_text(
                title="Reindex me",
                content="First version content. " * 10,
                category="general",
                source="manual",
            )
        )["document"]
        before_chunks = len(rag_service.list_chunks(document_id=doc["id"]))
        assert before_chunks > 0

        result = await rag_service.reindex_document(doc["id"])
        after_chunks = len(rag_service.list_chunks(document_id=doc["id"]))
        assert result["document"]["id"] == doc["id"]
        assert after_chunks == before_chunks

    docs = repositories.list_knowledge_documents()
    assert len(docs) == 1


@pytest.mark.asyncio
async def test_reindex_missing_document(isolated_db):
    with pytest.raises(RagError) as exc:
        await rag_service.reindex_document(99999)
    assert exc.value.status_code == 404


# ---------------------------------------------------------------------------
# delete_document_chunks / list_chunks / list_jobs / stats
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_delete_document_chunks(isolated_db):
    with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
        doc = (
            await rag_service.ingest_text(
                title="Delete chunks", content="Chunked content here.", source="manual"
            )
        )["document"]
        count = len(rag_service.list_chunks(document_id=doc["id"]))
        assert count > 0

    deleted = rag_service.delete_document_chunks(doc["id"])
    assert deleted == count
    assert rag_service.list_chunks(document_id=doc["id"]) == []


@pytest.mark.asyncio
async def test_list_chunks_excludes_blob(isolated_db):
    with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
        doc = (
            await rag_service.ingest_text(
                title="List chunks", content="Content for listing.", source="manual"
            )
        )["document"]
    chunks = rag_service.list_chunks(document_id=doc["id"])
    assert chunks
    assert "embedding" not in chunks[0]
    assert chunks[0]["has_embedding"] is True


@pytest.mark.asyncio
async def test_list_jobs(isolated_db):
    with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
        await rag_service.ingest_text(title="Job doc", content="content", source="manual")
    jobs = rag_service.list_jobs(limit=50)
    assert jobs
    assert jobs[0]["status"] in ("completed", "partial")


def test_get_index_stats(isolated_db):
    stats = rag_service.get_index_stats()
    assert stats["documents"] == 0
    assert stats["chunks"] == 0
    assert stats["embedding_model"] == "nomic-embed-text"
    assert stats["ollama_base_url"] == "http://127.0.0.1:11434"


# ---------------------------------------------------------------------------
# API routes (TestClient)
# ---------------------------------------------------------------------------


def test_api_ingest_text(isolated_db):
    with TestClient(app) as client:
        with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
            response = client.post(
                "/api/rag/ingest/text",
                json={
                    "title": "API doc",
                    "content": "API ingested content for testing.",
                    "category": "reference",
                    "tags": ["api"],
                },
            )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["document"]["title"] == "API doc"
    assert body["document"]["chunk_count"] > 0
    assert body["job"]["status"] == "completed"
    assert body["embedding"]["embedded"] == body["document"]["embedded_count"]


def test_api_ingest_text_empty_title(isolated_db):
    with TestClient(app) as client:
        response = client.post(
            "/api/rag/ingest/text", json={"title": "   ", "content": "content"}
        )
    assert response.status_code == 400, response.text
    body = response.json()
    assert body["detail"]["type"] == "validation_error"


def test_api_ingest_file(isolated_db):
    with TestClient(app) as client:
        with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
            response = client.post(
                "/api/rag/ingest/file",
                files={"file": ("notes.txt", b"Uploaded file content here.", "text/plain")},
                data={"title": "Uploaded", "category": "general", "tags": "uploaded"},
            )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["document"]["title"] == "Uploaded"
    assert body.get("filename") == "notes.txt"
    assert body["document"]["chunk_count"] > 0


def test_api_ingest_file_unsupported_extension(isolated_db):
    with TestClient(app) as client:
        response = client.post(
            "/api/rag/ingest/file",
            files={"file": ("script.exe", b"print(1)", "application/octet-stream")},
        )
    assert response.status_code == 415, response.text


def test_api_search(isolated_db):
    with TestClient(app) as client:
        with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
            client.post(
                "/api/rag/ingest/text",
                json={
                    "title": "Search target",
                    "content": "Distinctive searchable phrase here.",
                    "category": "general",
                },
            )
        response = client.get(
            "/api/rag/search",
            params={"q": "Distinctive searchable", "mode": "keyword"},
        )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["query"] == "Distinctive searchable"
    assert body["mode"] == "keyword"
    assert body["total"] >= 1
    assert body["results"][0]["match"] == "keyword"


def test_api_search_validation(isolated_db):
    with TestClient(app) as client:
        response = client.get("/api/rag/search", params={"q": "x", "top_k": 99, "mode": "hybrid"})
    assert response.status_code == 422, response.text

    response = client.get("/api/rag/search", params={"q": "x", "mode": "bogus"})
    assert response.status_code == 422, response.text


def test_api_stats(isolated_db):
    with TestClient(app) as client:
        response = client.get("/api/rag/stats")
    assert response.status_code == 200, response.text
    body = response.json()
    for key in (
        "documents", "chunks", "embedded_chunks", "pending_chunks",
        "unavailable_chunks", "embedding_model", "ollama_base_url",
        "last_embedding_error", "supported_extensions", "supported_extraction",
    ):
        assert key in body, key
    assert ".txt" in body["supported_extensions"]
    assert ".pdf" in body["supported_extensions"]
    assert ".docx" in body["supported_extensions"]
    assert body["supported_extraction"]["text"] is True


def test_api_jobs(isolated_db):
    with TestClient(app) as client:
        response = client.get("/api/rag/jobs")
    assert response.status_code == 200, response.text
    body = response.json()
    assert "jobs" in body and "total" in body


def test_api_chunks(isolated_db):
    with TestClient(app) as client:
        response = client.get("/api/rag/chunks")
    assert response.status_code == 200, response.text
    body = response.json()
    assert "chunks" in body and "total" in body


def test_api_reindex(isolated_db):
    with TestClient(app) as client:
        with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
            created = client.post(
                "/api/rag/ingest/text",
                json={"title": "Reindex API", "content": "Content to reindex."},
            )
        doc_id = created.json()["document"]["id"]
        before = client.get(f"/api/rag/documents/{doc_id}/chunks").json()["total"]

        with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
            response = client.post(f"/api/rag/documents/{doc_id}/reindex")
        assert response.status_code == 200, response.text
        after = client.get(f"/api/rag/documents/{doc_id}/chunks").json()["total"]
        assert after == before


def test_api_reindex_missing(isolated_db):
    with TestClient(app) as client:
        response = client.post("/api/rag/documents/99999/reindex")
    assert response.status_code == 404, response.text


def test_api_delete_chunks(isolated_db):
    with TestClient(app) as client:
        with patch("app.services.rag_service.embed_texts", new=_fake_embed_texts):
            created = client.post(
                "/api/rag/ingest/text",
                json={"title": "To delete", "content": "Content here."},
            )
        doc_id = created.json()["document"]["id"]
        before = client.get(f"/api/rag/documents/{doc_id}/chunks").json()["total"]
        assert before > 0

        response = client.delete(f"/api/rag/documents/{doc_id}/chunks")
        assert response.status_code == 200, response.text
        assert response.json()["deleted_chunks"] == before
        assert client.get(f"/api/rag/documents/{doc_id}/chunks").json()["total"] == 0


def test_api_empty_kb_no_fabricated_results(isolated_db):
    with TestClient(app) as client:
        stats = client.get("/api/rag/stats").json()
        assert stats["documents"] == 0
        assert stats["chunks"] == 0

        search = client.get("/api/rag/search", params={"q": "anything", "mode": "hybrid"})
        assert search.status_code == 200
        assert search.json()["results"] == []
        assert search.json()["total"] == 0

        vector = client.get("/api/rag/search", params={"q": "anything", "mode": "vector"})
        assert vector.json()["results"] == []
