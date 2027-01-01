"""Visualization data endpoints: real-data aggregation and honesty checks."""

import sqlite3

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db import repositories
from app.db.migrations import initialize_database
from app.db.session import close_connection
from app.services import visualization_service as viz
from main import app


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    """Point settings.DATABASE_PATH at a fresh temporary database."""
    db_path = tmp_path / "elevyn_viz_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield str(db_path)
    close_connection()


@pytest.fixture()
def fake_runtime(monkeypatch):
    runtime = {
        "ollama_connected": True,
        "ollama_url": "http://127.0.0.1:11434",
        "current_model": "qwen3.5:4b",
        "active_models": [],
        "models": [
            {
                "name": "qwen3.5:4b",
                "size": 3324173934,
                "family": "qwen35",
                "parameter_size": "4.2B",
                "quantization": "Q4_K_M",
                "context_length": 262144,
                "capabilities": ["completion", "tools"],
                "installed": True,
                "running": False,
            }
        ],
    }
    monkeypatch.setattr(viz, "_collect_runtime", lambda: runtime)
    return runtime


@pytest.fixture()
def client(isolated_db, fake_runtime):
    return TestClient(app)


def _seed_records(db_path: str) -> dict:
    project = repositories.create_project(
        "Apollo",
        description="Local research workspace",
        default_model="qwen3.5:4b",
    )
    conversation = repositories.create_conversation(
        "Design review", model="qwen3.5:4b", project_id=project["id"]
    )
    repositories.create_message(conversation["id"], "user", "First question")
    repositories.create_message(
        conversation["id"], "assistant", "First answer", model="qwen3.5:4b"
    )
    recent_memory = repositories.create_memory_entry(
        "User prefers concise answers", category="preference", importance=8,
        project_id=project["id"],
    )
    old_memory = repositories.create_memory_entry(
        "Old global fact", category="fact", importance=5
    )
    doc = repositories.create_knowledge_document(
        "Runbook", "Steps for local operation. " * 20, category="ops"
    )
    repositories.create_knowledge_document(
        "Glossary", "Terms used across the workspace.", category="reference"
    )
    skill = repositories.create_skill("Reviewer", "Reviews changes")
    tool = repositories.create_tool(
        "read_file", description="Read a project file", tool_type="file",
        is_enabled=True,
    )
    agent = repositories.create_agent(
        "Research Agent",
        description="Configured research agent",
        model="qwen3.5:4b",
        allowed_tools=["read_file", "ghost_tool"],
    )
    repositories.log_agent_activity(
        agent["id"], "triage", {"input": "x"}, {"output": "y"}, status="completed"
    )
    repositories.log_tool_execution(
        tool["id"],
        "read_file docs/guide.md",
        agent_id=agent["id"],
        status="completed",
        exit_code=0,
        output="simulated",
        execution_time_ms=12,
    )
    # Make one memory entry older than the 7d window (still in "all").
    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            "UPDATE memory_entries SET created_at = datetime('now', '-40 days'), "
            "updated_at = datetime('now', '-40 days') WHERE id = ?",
            (old_memory["id"],),
        )
        conn.commit()
    finally:
        conn.close()
    return {
        "project": project,
        "conversation": conversation,
        "recent_memory": recent_memory,
        "old_memory": old_memory,
        "doc": doc,
        "skill": skill,
        "tool": tool,
        "agent": agent,
    }


def test_empty_database_is_honest(client):
    overview = client.get("/api/visualizations/overview?window=7d")
    assert overview.status_code == 200
    data = overview.json()
    assert data["data_source"] == "live_local_database"
    assert data["counts"]["conversations"] == 0
    assert data["activity"]["total"] == 0
    assert data["activity"]["events"] == []
    assert data["activity"]["heatmap"] == []
    assert data["activity"]["timeline"]["bucket"] == "day"
    assert len(data["activity"]["timeline"]["buckets"]) == 7
    assert all(b["total"] == 0 for b in data["activity"]["timeline"]["buckets"])
    assert data["knowledge"]["documents"] == []
    assert data["memory"]["by_category"] == []
    assert data["git"]["total"] == 0
    assert data["agents"]["orchestration_engine"] is True
    assert data["tools"]["simulated"] is True
    assert data["security"]["loopback_only"] is True
    assert data["security"]["surface"]["total_routes"] > 20
    areas = {a["area"] for a in data["security"]["surface"]["areas"]}
    assert {"visualizations", "git", "conversations"} <= areas
    unavailable = {item["id"] for item in data["not_available"]}
    assert {
        "network_inventory",
        "vulnerability_scan",
        "security_events",
        "network_traffic",
        "geo_threat_feed",
    } <= unavailable

    topology = client.get("/api/visualizations/topology?window=7d").json()
    # Empty DB + connected runtime: only the core and the real installed
    # runtime model (with its runtime edge) exist; no records are invented.
    assert {n["id"] for n in topology["nodes"]} == {"core", "model:qwen3.5:4b"}
    assert [e["id"] for e in topology["edges"]] == ["core->model:qwen3.5:4b:runtime"]
    assert topology["events"] == []
    assert len(topology["not_available"]) == 1

    ai = client.get("/api/visualizations/ai-graph?window=7d").json()
    node_ids = {n["id"] for n in ai["nodes"]}
    assert {"core", "knowledge_hub", "memory_hub", "skills_hub"} <= node_ids
    assert not any(n["category"] in ("agent", "tool", "task") for n in ai["nodes"])
    assert ai["events"] == []
    assert ai["orchestration"]["engine_implemented"] is True
    assert ai["orchestration"]["agent_to_agent_messages"] == 0
    assert ai["orchestration"]["task_delegation"] == "implemented"

    threats = client.get("/api/visualizations/threats?window=7d").json()
    assert threats["available"] is False
    assert threats["verified_events"] == []
    assert threats["sources"] == []
    assert threats["data_source"] == "live_local_database"
    assert threats["demo_available"] is True


def test_invalid_window_rejected(client):
    for endpoint in ("overview", "topology", "ai-graph", "threats"):
        res = client.get(f"/api/visualizations/{endpoint}?window=1y")
        assert res.status_code == 422


def test_overview_aggregates_real_records(client, isolated_db):
    _seed_records(isolated_db)

    res = client.get("/api/visualizations/overview?window=7d")
    assert res.status_code == 200
    data = res.json()

    counts = data["counts"]
    assert counts["projects"] == 1
    assert counts["conversations"] == 1
    assert counts["messages"] == 2
    assert counts["memory_entries"] == 2
    assert counts["knowledge_documents"] == 2
    assert counts["skills"] == 1
    assert counts["agents"] == 1
    assert counts["tools"] == 1
    assert counts["tool_executions"] == 1
    assert counts["agent_activity"] == 1

    activity = data["activity"]
    # project + conversation + knowledge x2 + skill + recent memory + tool + agent = 8
    assert activity["total"] == 8
    assert activity["by_type"] == {
        "tool": 1,
        "agent": 1,
        "conversation": 1,
        "knowledge": 2,
        "skill": 1,
        "memory": 1,
        "project": 1,
    }
    # success = completed tool + completed agent log + enabled skill; rest info
    assert activity["by_status"]["success"] == 3
    assert activity["by_status"]["info"] == 5
    assert sum(b["total"] for b in activity["timeline"]["buckets"]) == 8
    assert sum(c["count"] for c in activity["heatmap"]) == 8
    assert len(activity["events"]) == 8
    assert all("timestamp" in e for e in activity["events"])

    assert data["knowledge"]["total_documents"] == 2
    assert data["knowledge"]["by_category"] == [
        {"name": "ops", "documents": 1, "characters": 540},
        {"name": "reference", "documents": 1, "characters": 32},
    ]
    assert {d["category"] for d in data["knowledge"]["documents"]} == {"ops", "reference"}

    assert data["memory"]["total"] == 2
    assert data["memory"]["project_scoped"] == 1
    assert data["memory"]["global"] == 1
    assert data["agents"]["total"] == 1
    assert data["agents"]["enabled"] == 1
    assert data["tools"]["executions"] == 1
    assert data["tools"]["completed"] == 1
    assert data["tools"]["avg_execution_ms"] == 12.0
    assert data["runtime"]["ollama_connected"] is True
    assert data["security"]["tools_simulated"] is True
    assert data["security"]["agent_orchestration"] is True
    assert data["security"]["knowledge_rag"] is True

    # "all" includes the 40-day-old memory event (9), 24h covers recent 8.
    all_data = client.get("/api/visualizations/overview?window=all").json()
    assert all_data["activity"]["total"] == 9
    assert all_data["activity"]["by_type"]["memory"] == 2
    day_data = client.get("/api/visualizations/overview?window=24h").json()
    assert day_data["activity"]["total"] == 8
    assert len(day_data["activity"]["timeline"]["buckets"]) == 24
    month_data = client.get("/api/visualizations/overview?window=30d").json()
    assert month_data["activity"]["total"] == 8
    assert len(month_data["activity"]["timeline"]["buckets"]) == 30


def test_topology_contains_real_relationships_only(client, isolated_db):
    seeded = _seed_records(isolated_db)
    data = client.get("/api/visualizations/topology?window=7d").json()

    nodes = {n["id"]: n for n in data["nodes"]}
    edges = {e["id"]: e for e in data["edges"]}

    project_id = seeded["project"]["id"]
    conv_id = seeded["conversation"]["id"]
    agent_id = seeded["agent"]["id"]
    tool_id = seeded["tool"]["id"]
    doc_id = seeded["doc"]["id"]
    skill_id = seeded["skill"]["id"]
    recent_memory = seeded["recent_memory"]["id"]

    expected_nodes = {
        "core",
        "model:qwen3.5:4b",
        f"agent:{agent_id}",
        f"tool:{tool_id}",
        f"project:{project_id}",
        f"conv:{conv_id}",
        f"knowledge:{doc_id}",
        f"memory:{recent_memory}",
        f"skill:{skill_id}",
        "tool-ref:ghost_tool",
    }
    assert expected_nodes <= set(nodes)
    assert nodes[f"agent:{agent_id}"]["recent_events"] == 1
    assert nodes[f"tool:{tool_id}"]["recent_events"] == 1
    assert nodes[f"conv:{conv_id}"]["recent_events"] == 1
    assert nodes[f"knowledge:{doc_id}"]["recent_events"] == 1
    assert nodes[f"memory:{recent_memory}"]["recent_events"] == 1
    assert nodes["tool-ref:ghost_tool"]["metadata"]["registered"] is False

    expected_edges = {
        f"core->project:{project_id}:registry",
        f"project:{project_id}->conv:{conv_id}:belongs_to",
        f"core->conv:{conv_id}:hosts",
        f"conv:{conv_id}->msg:1:contains",
        f"project:{project_id}->memory:{recent_memory}:scoped_to",
        f"core->knowledge:{doc_id}:indexed",
        f"core->skill:{skill_id}:registered",
        f"core->tool:{tool_id}:registry",
        f"core->agent:{agent_id}:registry",
        f"agent:{agent_id}->model:qwen3.5:4b:uses_model",
        f"agent:{agent_id}->tool:{tool_id}:allowed_tool",
        f"agent:{agent_id}->tool-ref:ghost_tool:allowed_tool",
        f"agent:{agent_id}->tool:{tool_id}:execution",
        "core->model:qwen3.5:4b:runtime",
    }
    assert expected_edges <= set(edges)
    # Active edges carry real recorded traffic; runtime edge has none.
    assert edges[f"core->agent:{agent_id}:registry"]["active"] is True
    assert edges[f"core->tool:{tool_id}:registry"]["recent_events"] == 1
    assert edges["core->model:qwen3.5:4b:runtime"]["active"] is False
    assert nodes[f"tool-ref:ghost_tool"]["category"] == "tool"

    # Every edge references existing nodes and is backed by a real record.
    for edge in data["edges"]:
        assert edge["source"] in nodes and edge["target"] in nodes

    # Events are mapped to existing nodes or honestly left unmapped.
    event_nodes = {e["node_id"] for e in data["events"]}
    assert f"agent:{agent_id}" in event_nodes
    assert f"tool:{tool_id}" in event_nodes
    assert None not in event_nodes
    # The 40-day-old memory record is a real node, but its activity event is
    # excluded from the 7d window (recent_events stays 0). "all" includes it.
    old_node_id = f"memory:{seeded['old_memory']['id']}"
    assert nodes[old_node_id]["recent_events"] == 0
    assert all(e["node_id"] != old_node_id for e in data["events"])
    all_data = client.get("/api/visualizations/topology?window=all").json()
    all_nodes = {n["id"]: n for n in all_data["nodes"]}
    assert all_nodes[old_node_id]["recent_events"] == 1
    assert any(e["node_id"] == old_node_id for e in all_data["events"])


def test_ai_graph_reports_honest_orchestration_state(client, isolated_db):
    seeded = _seed_records(isolated_db)
    data = client.get("/api/visualizations/ai-graph?window=7d").json()

    nodes = {n["id"]: n for n in data["nodes"]}
    edges = {e["id"]: e for e in data["edges"]}
    agent_id = seeded["agent"]["id"]
    tool_id = seeded["tool"]["id"]
    conv_id = seeded["conversation"]["id"]

    assert nodes["core"]["category"] == "core"
    assert nodes["core"]["metadata"]["orchestration_engine"] is True
    assert nodes["core"]["metadata"]["task_delegation"] == "implemented"
    assert nodes["core"]["metadata"]["agent_to_agent_messaging"] == "not_implemented"
    assert nodes[f"agent:{agent_id}"]["category"] == "agent"
    assert nodes[f"agent:{agent_id}"]["metadata"]["enabled"] is True
    assert nodes[f"tool:{tool_id}"]["metadata"]["simulated"] is True
    assert nodes[f"conv:{conv_id}"]["category"] == "task"
    assert nodes[f"conv:{conv_id}"]["metadata"]["record_type"] == "conversation"
    assert nodes["model:qwen3.5:4b"]["metadata"]["installed"] is True
    assert nodes["model:qwen3.5:4b"]["metadata"]["current"] is True
    assert nodes["knowledge_hub"]["metadata"]["rag"] is True
    assert nodes["memory_hub"]["metadata"]["entries"] == 2
    assert nodes["memory_hub"]["metadata"]["semantic_rag"] is False
    assert nodes["skills_hub"]["metadata"]["execution_engine"] is False

    assert f"core->agent:{agent_id}:configured" in edges
    assert f"core->tool:{tool_id}:tool" in edges
    assert f"agent:{agent_id}->tool:{tool_id}:allowed_tool" in edges
    assert f"agent:{agent_id}->model:qwen3.5:4b:uses_model" in edges
    assert f"conv:{conv_id}->model:qwen3.5:4b:uses_model" in edges
    assert f"core->conv:{conv_id}:conversation" in edges
    assert "core->knowledge_hub:indexed" in edges
    assert "core->memory_hub:memory_context" in edges
    assert "core->skills_hub:registered" in edges
    # No synthetic delegation / agent-to-agent edges.
    assert not any("delegat" in e["kind"] or "agent_to_agent" in e["kind"] for e in data["edges"])

    # Events only cover AI-relevant types (project event intentionally omitted).
    assert all(e["type"] != "project" for e in data["events"])
    assert all(e["node_id"] in nodes for e in data["events"])
    tool_event = next(e for e in data["events"] if e["type"] == "tool")
    assert tool_event["node_id"] == f"tool:{tool_id}"
    assert f"core->tool:{tool_id}:tool" in tool_event["route"]

    orch = data["orchestration"]
    assert orch["engine_implemented"] is True
    assert orch["agent_to_agent_messages"] == 0
    assert orch["task_delegation"] == "implemented"
    assert orch["recorded_events_in_window"] == 7  # 8 overview events minus 1 project
    assert orch["recent_tool_executions"] == 1
    assert "orchestration engine" in orch["note"] and "not implemented" in orch["note"]


def test_runtime_unreachable_degrades_without_failing(isolated_db, monkeypatch):
    monkeypatch.setattr(
        viz,
        "_collect_runtime",
        lambda: {
            "ollama_connected": False,
            "ollama_url": "http://127.0.0.1:11434",
            "current_model": "qwen3.5:4b",
            "active_models": [],
            "models": [],
        },
    )
    client = TestClient(app)
    res = client.get("/api/visualizations/overview?window=7d")
    assert res.status_code == 200
    data = res.json()
    assert data["runtime"]["ollama_connected"] is False
    assert data["runtime"]["models"] == []
    topo = client.get("/api/visualizations/topology?window=7d").json()
    assert [n["id"] for n in topo["nodes"]] == ["core"]
    assert topo["nodes"][0]["metadata"]["runtime_connected"] is False
