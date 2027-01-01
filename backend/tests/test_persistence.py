"""Persistence, migration, and streaming-chat tests on an isolated SQLite DB."""

import sqlite3
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db import repositories
from app.db.migrations import (
    get_current_version,
    initialize_database,
    run_migrations,
)
from app.db.session import close_connection
from app.services.ai.ollama_service import OllamaServiceError
from main import app


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    """Point settings.DATABASE_PATH at a fresh temporary database."""
    db_path = tmp_path / "elevyn_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield str(db_path)
    close_connection()


class FakeStreamingService:
    """Minimal stand-in for OllamaService used by conversation stream tests."""

    def __init__(self, chunks=None, error=None, stop_result=True):
        self.chunks = chunks or []
        self.error = error
        self.stop_result = stop_result
        self.calls = []

    async def chat(self, **kwargs):
        self.calls.append(kwargs)
        for chunk in self.chunks:
            yield chunk
        if self.error is not None:
            raise self.error

    async def stop_stream(self, request_id):
        return self.stop_result


def _chat_payload(request_id, content="Hi there", messages=None):
    if messages is None:
        messages = [{"role": "user", "content": content}]
    return {
        "request_id": request_id,
        "model": "qwen3.5:4b",
        "messages": messages,
    }


# ---------------------------------------------------------------------------
# Schema migrations
# ---------------------------------------------------------------------------

def test_schema_migrations_record_all_versions(isolated_db):
    assert get_current_version() == 26
    assert run_migrations() == []

    conn = sqlite3.connect(isolated_db)
    try:
        rows = conn.execute(
            "SELECT version, name FROM schema_migrations ORDER BY version"
        ).fetchall()
        tables = {
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
    finally:
        conn.close()

    assert rows == [
        (1, "initial_schema"),
        (2, "agents_schema"),
        (3, "tools_schema"),
        (4, "skills_schema"),
        (5, "knowledge_schema"),
        (6, "thinking_setting"),
        (7, "git_repositories"),
        (8, "terminal_sessions_approvals"),
        (9, "cybersecurity_ecosystem"),
        (10, "local_projects"),
        (11, "task_plans"),
        (12, "cyber_scans"),
        (13, "vault_and_ai_providers"),
        (14, "guard_evidence_graph"),
        (15, "code_security_audit"),
        (16, "knowledge_rag"),
        (17, "multi_agent_orchestration"),
        (18, "mcp_and_playbooks"),
        (19, "editor_revisions"),
        (20, "osint_intelligence_centre"),
        (21, "vpn_peers"),
        (22, "capability_registry"),
        (23, "capability_registry_metadata"),
        (24, "academy_state"),
        (25, "platform_power_upgrade"),
        (26, "beginner_security_platform"),
    ]
    assert "skills" in tables
    assert "academy_progress" in tables
    assert "academy_bookmarks" in tables
    assert "academy_recently_viewed" in tables
    assert "academy_tours" in tables
    assert "academy_onboarding" in tables
    assert "cases" in tables
    assert "case_items" in tables
    assert "case_timeline_events" in tables
    assert "reports" in tables
    assert "audit_chain_events" in tables
    assert "automation_schedules" in tables
    assert "automation_triggers" in tables
    assert "playbook_runs" in tables
    assert "prompt_templates" in tables
    assert "webhook_endpoints" in tables
    assert "webhook_deliveries" in tables
    assert "plugin_registry" in tables
    assert "backup_records" in tables
    assert "safe_check_runs" in tables
    assert "monitor_watches" in tables
    assert "monitor_snapshots" in tables
    assert "knowledge_documents" in tables
    assert "git_repositories" in tables
    assert "terminal_sessions" in tables
    assert "terminal_audit_events" in tables
    assert "terminal_approvals" in tables
    assert "cyber_security_scopes" in tables
    assert "cyber_assessments" in tables
    assert "cyber_assessment_scopes" in tables
    assert "cyber_findings" in tables
    assert "cyber_tools" in tables
    assert "cyber_tool_executions" in tables
    assert "cyber_skills" in tables
    assert "cyber_skill_executions" in tables
    assert "cyber_threat_intel" in tables
    assert "cyber_asset_inventory" in tables
    assert "local_projects" in tables
    assert "task_plans" in tables
    assert "task_subtasks" in tables
    assert "task_execution_events" in tables
    assert "cyber_scans" in tables
    for power_pack_table in (
        "vault_secrets",
        "vault_audit_events",
        "ai_providers",
        "guard_policies",
        "guard_tasks",
        "guard_decisions",
        "sec_assets",
        "sec_findings",
        "sec_evidence",
        "exploration_nodes",
        "code_scans",
        "code_scan_findings",
        "knowledge_chunks",
        "knowledge_ingest_jobs",
        "agent_workflows",
        "agent_jobs",
        "agent_job_tasks",
        "agent_job_events",
        "agent_artifacts",
        "eval_runs",
        "eval_results",
        "mcp_servers",
        "mcp_tool_calls",
        "playbooks",
        "editor_revisions",
    ):
        assert power_pack_table in tables
    all_settings = repositories.get_all_settings()
    assert all_settings["thinking_enabled"] == "false"
    assert all_settings["embedding_model"] == "nomic-embed-text"
    assert all_settings["rag_enabled"] == "true"
    assert all_settings["rag_top_k"] == "5"


def test_upgrade_from_version_3_creates_skills_table(isolated_db):
    """Simulate an existing version-3 DB that predates skills/knowledge."""
    conn = sqlite3.connect(isolated_db)
    try:
        conn.execute("DROP TABLE skills")
        conn.execute("DROP TABLE knowledge_documents")
        conn.execute("DROP TABLE git_repositories")
        conn.execute("DROP TABLE terminal_approvals")
        conn.execute("DROP TABLE terminal_audit_events")
        conn.execute("DROP TABLE terminal_sessions")
        conn.execute("DELETE FROM schema_migrations WHERE version >= 4")
        conn.execute(
            "DELETE FROM application_settings WHERE setting_key = 'thinking_enabled'"
        )
        conn.commit()
    finally:
        conn.close()

    close_connection()
    applied = run_migrations()
    assert applied == [
        (4, "skills_schema"),
        (5, "knowledge_schema"),
        (6, "thinking_setting"),
        (7, "git_repositories"),
        (8, "terminal_sessions_approvals"),
        (9, "cybersecurity_ecosystem"),
        (10, "local_projects"),
        (11, "task_plans"),
        (12, "cyber_scans"),
        (13, "vault_and_ai_providers"),
        (14, "guard_evidence_graph"),
        (15, "code_security_audit"),
        (16, "knowledge_rag"),
        (17, "multi_agent_orchestration"),
        (18, "mcp_and_playbooks"),
        (19, "editor_revisions"),
        (20, "osint_intelligence_centre"),
        (21, "vpn_peers"),
        (22, "capability_registry"),
        (23, "capability_registry_metadata"),
        (24, "academy_state"),
        (25, "platform_power_upgrade"),
        (26, "beginner_security_platform"),
    ]
    assert get_current_version() == 26
    assert repositories.get_all_settings()["thinking_enabled"] == "false"

    created = repositories.create_skill(
        name="After upgrade",
        description="persisted",
        instructions="do things",
    )
    assert repositories.get_skill(created["id"])["name"] == "After upgrade"

    doc = repositories.create_knowledge_document(
        title="After upgrade", content="knowledge persisted"
    )
    assert repositories.get_knowledge_document(doc["id"])["title"] == "After upgrade"


# ---------------------------------------------------------------------------
# Skills persistence
# ---------------------------------------------------------------------------

def test_skills_persist_across_connection_restart(isolated_db):
    created = repositories.create_skill(
        name="Summarizer",
        description="Summarizes notes",
        instructions="Be concise",
        is_enabled=True,
    )
    skill_id = created["id"]

    # Simulate a backend restart by closing the thread-local connection.
    close_connection()
    loaded = repositories.get_skill(skill_id)
    assert loaded is not None
    assert loaded["name"] == "Summarizer"
    assert loaded["description"] == "Summarizes notes"
    assert loaded["instructions"] == "Be concise"

    updated = repositories.update_skill(
        skill_id,
        name="Summarizer v2",
        is_enabled=False,
    )
    assert updated["name"] == "Summarizer v2"
    assert updated["is_enabled"] == 0
    assert [s["id"] for s in repositories.list_skills()] == [skill_id]

    close_connection()
    assert repositories.delete_skill(skill_id) is True
    assert repositories.get_skill(skill_id) is None
    assert repositories.delete_skill(skill_id) is False


def test_skills_api_crud_and_restart_persistence(isolated_db):
    with TestClient(app) as client:
        response = client.post(
            "/api/skills",
            json={
                "name": "Planner",
                "description": "Plans work",
                "instructions": "Break tasks down",
            },
        )
        assert response.status_code == 201, response.text
        skill = response.json()
        assert skill["name"] == "Planner"
        assert skill["is_enabled"] is True
        skill_id = skill["id"]

        listed = client.get("/api/skills").json()
        assert listed["total"] == 1
        assert listed["skills"][0]["id"] == skill_id

        patched = client.patch(
            f"/api/skills/{skill_id}",
            json={"name": "Planner v2", "is_enabled": False},
        )
        assert patched.status_code == 200, patched.text
        assert patched.json()["name"] == "Planner v2"
        assert patched.json()["is_enabled"] is False

    # New client == new process connection: data must still be there.
    with TestClient(app) as client:
        fetched = client.get(f"/api/skills/{skill_id}")
        assert fetched.status_code == 200
        assert fetched.json()["name"] == "Planner v2"

        deleted = client.delete(f"/api/skills/{skill_id}")
        assert deleted.status_code == 204
        assert client.get(f"/api/skills/{skill_id}").status_code == 404


# ---------------------------------------------------------------------------
# Conversations & streaming persistence
# ---------------------------------------------------------------------------

def test_conversation_stream_persists_messages_and_count(isolated_db):
    fake = FakeStreamingService(
        chunks=[
            {"message": {"content": "Hello"}, "done": False},
            {"message": {"content": " world"}, "done": False},
            {"message": {"content": ""}, "done": True, "model": "qwen3.5:4b"},
        ]
    )

    with patch("app.api.conversations._get_service", return_value=fake):
        with TestClient(app) as client:
            conv = client.post(
                "/api/conversations", json={"title": "Streaming test"}
            ).json()
            conv_id = conv["id"]

            response = client.post(
                f"/api/conversations/{conv_id}/messages/stream",
                json=_chat_payload("req-stream-1"),
            )
            assert response.status_code == 200
            assert "Hello" in response.text
            assert " world" in response.text
            # Thinking-mode is off by default so replies stream visibly.
            assert fake.calls[0]["think"] is False

            messages = client.get(
                f"/api/conversations/{conv_id}/messages"
            ).json()["messages"]
            assert [m["role"] for m in messages] == ["user", "assistant"]
            assert messages[0]["content"] == "Hi there"
            assert messages[0]["status"] == "completed"
            assert messages[1]["content"] == "Hello world"
            assert messages[1]["status"] == "completed"
            assert messages[1]["request_id"] == "req-stream-1-assistant"

            refreshed = client.get(f"/api/conversations/{conv_id}").json()
            assert refreshed["message_count"] == 2

            # Duplicate request_id is rejected and does not duplicate rows.
            duplicate = client.post(
                f"/api/conversations/{conv_id}/messages/stream",
                json=_chat_payload("req-stream-1"),
            )
            assert duplicate.status_code == 409
            messages_after = client.get(
                f"/api/conversations/{conv_id}/messages"
            ).json()["messages"]
            assert len(messages_after) == 2

            # Persisted history survives a new client/connection.
            with TestClient(app) as second_client:
                reloaded = second_client.get(
                    f"/api/conversations/{conv_id}/messages"
                ).json()["messages"]
                assert [m["content"] for m in reloaded] == ["Hi there", "Hello world"]


def test_conversation_stream_rejects_empty_messages(isolated_db):
    with TestClient(app) as client:
        conv = client.post("/api/conversations", json={"title": "Empty"}).json()
        response = client.post(
            f"/api/conversations/{conv['id']}/messages/stream",
            json={"request_id": "req-empty", "model": "qwen3.5:4b", "messages": []},
        )
        assert response.status_code == 422


def test_conversation_stream_error_persists_error_status(isolated_db):
    fake = FakeStreamingService(
        chunks=[{"message": {"content": "Partial"}, "done": False}],
        error=OllamaServiceError("upstream failed", code=500),
    )

    with patch("app.api.conversations._get_service", return_value=fake):
        with TestClient(app) as client:
            conv = client.post("/api/conversations", json={"title": "Error"}).json()
            conv_id = conv["id"]
            response = client.post(
                f"/api/conversations/{conv_id}/messages/stream",
                json=_chat_payload("req-error-1"),
            )
            assert response.status_code == 200
            assert "upstream failed" in response.text

            messages = client.get(
                f"/api/conversations/{conv_id}/messages"
            ).json()["messages"]
            assert [m["role"] for m in messages] == ["user", "assistant"]
            assert messages[1]["content"] == "Partial"
            assert messages[1]["status"] == "error"

            refreshed = client.get(f"/api/conversations/{conv_id}").json()
            assert refreshed["message_count"] == 2


def test_stop_endpoint_marks_only_streaming_message_stopped(isolated_db):
    conv = repositories.create_conversation("Stop test")
    conv_id = conv["id"]
    streaming = repositories.create_message(
        conversation_id=conv_id,
        role="assistant",
        content="Partial answer",
        model="qwen3.5:4b",
        request_id="req-stop-1-assistant",
        status="streaming",
    )
    completed = repositories.create_message(
        conversation_id=conv_id,
        role="assistant",
        content="Finished answer",
        model="qwen3.5:4b",
        request_id="req-done-1-assistant",
        status="completed",
    )

    fake = FakeStreamingService(stop_result=True)
    with patch("app.api.conversations._get_service", return_value=fake):
        with TestClient(app) as client:
            stop = client.post(
                f"/api/conversations/{conv_id}/messages/stop",
                json={"request_id": "req-stop-1"},
            )
            assert stop.status_code == 200, stop.text
            assert stop.json()["stopped"] is True

            stopped_msg = repositories.get_message(streaming["id"])
            assert stopped_msg["status"] == "stopped"
            assert stopped_msg["content"] == "Partial answer"

            # A late stop must not overwrite an already-completed message.
            fake.stop_result = False
            late = client.post(
                f"/api/conversations/{conv_id}/messages/stop",
                json={"request_id": "req-done-1"},
            )
            assert late.status_code == 200
            assert repositories.get_message(completed["id"])["status"] == "completed"


# ---------------------------------------------------------------------------
# Memory listing / retrieval / search
# ---------------------------------------------------------------------------

def test_memory_api_lists_global_and_project_scoped_entries(isolated_db):
    with TestClient(app) as client:
        project = client.post("/api/projects", json={"name": "Memory Project"}).json()
        other = client.post("/api/projects", json={"name": "Other Project"}).json()

        global_entry = repositories.create_memory_entry(content="Global note")
        project_entry = repositories.create_memory_entry(
            content="Project note", project_id=project["id"]
        )
        other_entry = repositories.create_memory_entry(
            content="Other project note", project_id=other["id"]
        )

        # Regression: listing global memory used to 500 (unmatched SQL binding).
        listing = client.get("/api/memory")
        assert listing.status_code == 200, listing.text
        ids = [m["id"] for m in listing.json()["memories"]]
        assert ids == [global_entry["id"]]

        scoped = client.get(f"/api/memory?project_id={project['id']}")
        assert scoped.status_code == 200, scoped.text
        scoped_ids = [m["id"] for m in scoped.json()["memories"]]
        assert set(scoped_ids) == {global_entry["id"], project_entry["id"]}
        assert other_entry["id"] not in scoped_ids

        filtered = client.get("/api/memory?category=fact")
        assert [m["id"] for m in filtered.json()["memories"]] == [global_entry["id"]]

        updated = client.patch(
            f"/api/memory/{project_entry['id']}",
            json={"content": "Updated note", "importance": 9},
        )
        assert updated.status_code == 200, updated.text
        assert updated.json()["content"] == "Updated note"
        assert updated.json()["importance"] == 9

        deleted = client.delete(f"/api/memory/{global_entry['id']}")
        assert deleted.status_code == 204
        assert client.get(f"/api/memory/{global_entry['id']}").status_code == 404


def test_memory_static_routes_are_not_shadowed_by_entry_id(isolated_db):
    with TestClient(app) as client:
        created = client.post(
            "/api/memory",
            json={"content": "Remember the local-first architecture", "importance": 7},
        )
        assert created.status_code == 201, created.text

        # Regression: /memory/retrieve used to match /memory/{entry_id} -> 422.
        retrieved = client.get("/api/memory/retrieve")
        assert retrieved.status_code == 200, retrieved.text
        assert [m["content"] for m in retrieved.json()] == [
            "Remember the local-first architecture"
        ]

        # Frontend now POSTs to /api/memory/search.
        found = client.post("/api/memory/search?query=local-first")
        assert found.status_code == 200, found.text
        assert found.json()["total"] == 1
        assert found.json()["memories"][0]["id"] == created.json()["id"]

        # Disabling retrieval in settings makes /retrieve return an empty list.
        client.patch("/api/settings", json={"settings": {"memory_retrieval_enabled": "false"}})
        disabled = client.get("/api/memory/retrieve")
        assert disabled.status_code == 200
        assert disabled.json() == []


# ---------------------------------------------------------------------------
# Tool executions listing (route ordering) + simulated execution
# ---------------------------------------------------------------------------

def test_tool_execution_routes_are_reachable(isolated_db):
    with TestClient(app) as client:
        tool = client.post(
            "/api/tools",
            json={
                "name": "list-workspace",
                "description": "Lists workspace files",
                "tool_type": "file",
                "command_template": "ls {args}",
                "is_enabled": True,
                "requires_approval": True,
            },
        )
        assert tool.status_code == 201, tool.text
        tool_id = tool.json()["id"]

        executed = client.post(
            f"/api/tools/{tool_id}/execute",
            json={"command": "ls"},
        )
        assert executed.status_code == 200, executed.text
        body = executed.json()
        assert body["status"] == "completed"
        assert body["exit_code"] == 0
        assert "would be executed" in body["output"]

        # Regression: GET /tools/executions used to match /tools/{tool_id} -> 422.
        all_executions = client.get("/api/tools/executions")
        assert all_executions.status_code == 200, all_executions.text
        assert [e["id"] for e in all_executions.json()] == [body["id"]]

        per_tool = client.get(f"/api/tools/{tool_id}/executions")
        assert per_tool.status_code == 200, per_tool.text
        assert len(per_tool.json()) == 1

        # Disabled tools cannot be executed.
        client.patch(f"/api/tools/{tool_id}", json={"is_enabled": False})
        blocked = client.post(
            f"/api/tools/{tool_id}/execute",
            json={"command": "ls"},
        )
        assert blocked.status_code == 403


# ---------------------------------------------------------------------------
# Creation endpoints return decoded JSON fields (projects / tools / agents)
# ---------------------------------------------------------------------------

def test_creation_endpoints_decode_json_fields(isolated_db):
    with TestClient(app) as client:
        project = client.post(
            "/api/projects",
            json={"name": "Decoded", "generation_settings": {"temperature": 0.2}},
        )
        assert project.status_code == 201, project.text
        assert project.json()["generation_settings"] == {"temperature": 0.2}

        tool = client.post(
            "/api/tools",
            json={
                "name": "decode-tool",
                "allowed_paths": ["workspace"],
                "allowed_args": ["--verbose"],
                "is_enabled": True,
            },
        )
        assert tool.status_code == 201, tool.text
        assert tool.json()["allowed_paths"] == ["workspace"]
        assert tool.json()["allowed_args"] == ["--verbose"]

        agent = client.post(
            "/api/agents",
            json={"name": "decode-agent", "allowed_tools": ["decode-tool"]},
        )
        assert agent.status_code == 201, agent.text
        assert agent.json()["allowed_tools"] == ["decode-tool"]

        updated = client.patch(
            f"/api/agents/{agent.json()['id']}",
            json={"is_enabled": False, "is_active": True},
        )
        assert updated.status_code == 200, updated.text
        assert updated.json()["is_enabled"] is False
        assert updated.json()["is_active"] is True


# ---------------------------------------------------------------------------
# Knowledge base
# ---------------------------------------------------------------------------

def test_knowledge_crud_search_and_persistence(isolated_db):
    with TestClient(app) as client:
        created = client.post(
            "/api/knowledge",
            json={
                "title": "Local-first architecture",
                "content": "All data stays on the local machine. No cloud APIs.",
                "category": "architecture",
                "tags": ["local", "security"],
                "source": "manual",
            },
        )
        assert created.status_code == 201, created.text
        doc = created.json()
        doc_id = doc["id"]
        assert doc["tags"] == ["local", "security"]

        listed = client.get("/api/knowledge")
        assert listed.status_code == 200, listed.text
        assert listed.json()["total"] == 1
        assert listed.json()["documents"][0]["id"] == doc_id

        # FTS search with a hyphenated term must not raise an FTS5 syntax error.
        found = client.get("/api/knowledge", params={"query": "local-first"})
        assert found.status_code == 200, found.text
        assert [d["id"] for d in found.json()["documents"]] == [doc_id]

        by_category = client.get("/api/knowledge", params={"category": "other"})
        assert by_category.json()["total"] == 0

        updated = client.patch(
            f"/api/knowledge/{doc_id}",
            json={
                "title": "Local-first platform",
                "content": "Updated body about encryption keys.",
                "tags": ["updated"],
            },
        )
        assert updated.status_code == 200, updated.text
        assert updated.json()["title"] == "Local-first platform"
        assert updated.json()["tags"] == ["updated"]

        # The FTS index is kept in sync on UPDATE.
        assert client.get("/api/knowledge", params={"query": "encryption"}).json()["total"] == 1
        assert client.get("/api/knowledge", params={"query": "cloud"}).json()["total"] == 0

        # Global search includes knowledge documents.
        global_hits = client.get("/api/search", params={"q": "encryption"}).json()["results"]
        assert any(r["type"] == "knowledge" and r["id"] == doc_id for r in global_hits)

    # Persisted across a fresh client/connection.
    with TestClient(app) as client:
        fetched = client.get(f"/api/knowledge/{doc_id}")
        assert fetched.status_code == 200
        assert fetched.json()["title"] == "Local-first platform"
        assert client.delete(f"/api/knowledge/{doc_id}").status_code == 204
        assert client.get(f"/api/knowledge/{doc_id}").status_code == 404


# ---------------------------------------------------------------------------
# Activity feed
# ---------------------------------------------------------------------------

def test_activity_feed_aggregates_persisted_records(isolated_db):
    with TestClient(app) as client:
        # Empty database -> empty feed with zero counts.
        empty = client.get("/api/activity")
        assert empty.status_code == 200, empty.text
        assert empty.json()["events"] == []
        assert empty.json()["counts"]["tool"] == 0

        project = client.post("/api/projects", json={"name": "Feed Project"}).json()
        tool = client.post(
            "/api/tools",
            json={"name": "feed-tool", "command_template": "echo hi", "is_enabled": True},
        ).json()
        execution = client.post(
            f"/api/tools/{tool['id']}/execute", json={"command": "echo hi"}
        ).json()
        agent = client.post("/api/agents", json={"name": "Feed Agent"}).json()
        activity = client.post(
            f"/api/agents/{agent['id']}/activity",
            json={"action": "plan", "status": "completed"},
        ).json()
        skill = client.post("/api/skills", json={"name": "Feed Skill"}).json()
        memory = client.post("/api/memory", json={"content": "Feed memory"}).json()
        doc = client.post(
            "/api/knowledge", json={"title": "Feed Doc", "content": "Feed knowledge"}
        ).json()
        conv = client.post("/api/conversations", json={"title": "Feed Chat"}).json()

        feed = client.get("/api/activity")
        assert feed.status_code == 200, feed.text
        body = feed.json()
        types = {e["type"] for e in body["events"]}
        assert types == {
            "tool", "agent", "conversation", "knowledge", "skill", "memory", "project",
        }
        assert body["counts"] == {
            "tool": 1,
            "agent": 1,
            "conversation": 1,
            "knowledge": 1,
            "skill": 1,
            "memory": 1,
            "project": 1,
        }
        # Newest first.
        timestamps = [e["timestamp"] for e in body["events"]]
        assert timestamps == sorted(timestamps, reverse=True)

        # Every entity is represented with its real database ID.
        entity_pairs = {(e["type"], e["entity_id"]) for e in body["events"]}
        assert ("tool", execution["id"]) in entity_pairs
        assert ("agent", activity["id"]) in entity_pairs
        assert ("project", project["id"]) in entity_pairs
        assert ("skill", skill["id"]) in entity_pairs
        assert ("memory", memory["id"]) in entity_pairs
        assert ("knowledge", doc["id"]) in entity_pairs
        assert ("conversation", conv["id"]) in entity_pairs

        filtered = client.get("/api/activity", params={"type": "tool"}).json()
        assert [e["type"] for e in filtered["events"]] == ["tool"]
        assert filtered["total"] == 1
        # Counts still describe all sources.
        assert filtered["counts"]["skill"] == 1

        limited = client.get("/api/activity", params={"limit": 2}).json()
        assert len(limited["events"]) == 2

        bad = client.get("/api/activity", params={"type": "does-not-exist"})
        assert bad.status_code == 400


# ---------------------------------------------------------------------------
# Memory retrieval during chat streaming
# ---------------------------------------------------------------------------

def test_stream_injects_memory_context_only_when_enabled(isolated_db):
    fake_enabled = FakeStreamingService(
        chunks=[{"message": {"content": "ok"}, "done": True, "model": "qwen3.5:4b"}]
    )
    repositories.create_memory_entry(content="User prefers concise answers", importance=9)

    with patch("app.api.conversations._get_service", return_value=fake_enabled):
        with TestClient(app) as client:
            conv = client.post("/api/conversations", json={"title": "Mem"}).json()
            resp = client.post(
                f"/api/conversations/{conv['id']}/messages/stream",
                json=_chat_payload("req-mem-1"),
            )
            assert resp.status_code == 200
            sent = fake_enabled.calls[0]["messages"]
            assert sent[0]["role"] == "system"
            assert "User prefers concise answers" in sent[0]["content"]
            assert sent[-1] == {"role": "user", "content": "Hi there"}

            # Disable retrieval -> no system context is injected.
            client.patch(
                "/api/settings",
                json={"settings": {"memory_retrieval_enabled": "false"}},
            )
            fake_disabled = FakeStreamingService(
                chunks=[{"message": {"content": "ok"}, "done": True, "model": "qwen3.5:4b"}]
            )
            with patch("app.api.conversations._get_service", return_value=fake_disabled):
                resp2 = client.post(
                    f"/api/conversations/{conv['id']}/messages/stream",
                    json=_chat_payload("req-mem-2", content="Second"),
                )
                assert resp2.status_code == 200
                sent2 = fake_disabled.calls[0]["messages"]
                assert all(m["role"] != "system" for m in sent2)


# ---------------------------------------------------------------------------
# Thinking-mode setting and stale stream recovery
# ---------------------------------------------------------------------------

def test_stream_passes_thinking_setting_to_service(isolated_db):
    fake = FakeStreamingService(
        chunks=[{"message": {"content": "ok"}, "done": True, "model": "qwen3.5:4b"}]
    )
    with patch("app.api.conversations._get_service", return_value=fake):
        with TestClient(app) as client:
            conv = client.post("/api/conversations", json={"title": "Think"}).json()
            assert client.post(
                f"/api/conversations/{conv['id']}/messages/stream",
                json=_chat_payload("req-think-1"),
            ).status_code == 200
            assert fake.calls[0]["think"] is False

            client.patch(
                "/api/settings", json={"settings": {"thinking_enabled": "true"}}
            )
            assert client.post(
                f"/api/conversations/{conv['id']}/messages/stream",
                json=_chat_payload("req-think-2", content="Again"),
            ).status_code == 200
            assert fake.calls[1]["think"] is True

            reset = client.post("/api/settings/reset")
            assert reset.status_code == 200
            assert reset.json()["settings"]["thinking_enabled"] == "false"


def test_recover_stale_streams_cleans_up_after_restart(isolated_db):
    conv = repositories.create_conversation("Stale stream")
    conv_id = conv["id"]
    empty_placeholder = repositories.create_message(
        conversation_id=conv_id,
        role="user",
        content="Question",
        status="completed",
    )
    empty_assistant = repositories.create_message(
        conversation_id=conv_id,
        role="assistant",
        content="",
        status="streaming",
    )
    partial = repositories.create_message(
        conversation_id=conv_id,
        role="assistant",
        content="Partial answer",
        status="streaming",
    )
    finished = repositories.create_message(
        conversation_id=conv_id,
        role="user",
        content="Done",
        status="completed",
    )

    result = repositories.recover_stale_streams()

    assert result == {"stopped": 1, "removed": 1}
    assert repositories.get_message(empty_assistant["id"]) is None
    assert repositories.get_message(partial["id"])["status"] == "stopped"
    assert repositories.get_message(partial["id"])["content"] == "Partial answer"
    assert repositories.get_message(finished["id"])["status"] == "completed"
    rows = repositories.list_messages(conv_id)
    assert [r["id"] for r in rows] == [
        empty_placeholder["id"],
        partial["id"],
        finished["id"],
    ]
    assert repositories.get_conversation(conv_id)["message_count"] == 3


# ---------------------------------------------------------------------------
# Backups
# ---------------------------------------------------------------------------

def test_backup_list_includes_checksum(isolated_db, tmp_path, monkeypatch):
    # The backup directory is relative to the process working directory.
    monkeypatch.chdir(tmp_path)
    created = repositories.create_backup()
    assert created["checksum"]

    listed = repositories.list_backups()
    assert len(listed) == 1
    assert listed[0]["filename"] == created["filename"]
    # GET /api/backup validates against BackupInfo, which requires checksum.
    assert listed[0]["checksum"] == created["checksum"]

    with TestClient(app) as client:
        response = client.get("/api/backup")
        assert response.status_code == 200, response.text
        assert response.json()["backups"][0]["checksum"] == created["checksum"]


# ---------------------------------------------------------------------------
# CORS for mutating methods used by the frontend
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("method", ["PATCH", "DELETE", "POST"])
def test_cors_preflight_allows_mutating_methods(method):
    with TestClient(app) as client:
        response = client.options(
            "/api/conversations/1",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": method,
                "Access-Control-Request-Headers": "content-type",
            },
        )
    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:3000"
    allowed = response.headers.get("access-control-allow-methods", "")
    assert method in allowed


def test_cors_preflight_rejects_non_local_origin():
    with TestClient(app) as client:
        response = client.options(
            "/api/conversations/1",
            headers={
                "Origin": "http://evil.example",
                "Access-Control-Request-Method": "DELETE",
            },
        )
    assert response.status_code in (400, 403)
    assert "access-control-allow-origin" not in response.headers
