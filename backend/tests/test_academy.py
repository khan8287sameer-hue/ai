"""ELEVYN ACADEMY persistence and API contract tests."""

import sqlite3

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.migrations import (
    get_current_version,
    initialize_database,
    run_migrations,
)
from app.db.session import close_connection
from main import app

client = TestClient(app)


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    """Run Academy API tests against a fresh, isolated SQLite database."""
    db_path = tmp_path / "academy_test.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    yield str(db_path)
    close_connection()


def test_academy_schema_v26_and_upgrade_from_v25(tmp_path, monkeypatch):
    db_path = tmp_path / "academy_migration.db"
    monkeypatch.setattr(settings, "DATABASE_PATH", str(db_path))
    close_connection()
    initialize_database()
    assert get_current_version() == 26
    try:
        # Simulate a version-25 database: remove the v26 rows and tables.
        conn = sqlite3.connect(db_path)
        try:
            conn.execute("DELETE FROM schema_migrations WHERE version = 26")
            for table in (
                "cases",
                "case_items",
                "case_timeline_events",
                "reports",
                "audit_chain_events",
                "automation_schedules",
                "automation_triggers",
                "playbook_runs",
                "prompt_templates",
                "webhook_endpoints",
                "webhook_deliveries",
                "plugin_registry",
                "backup_records",
            ):
                conn.execute(f"DROP TABLE IF EXISTS {table}")
            conn.commit()
        finally:
            conn.close()
        close_connection()
        applied = run_migrations()
        assert applied == [(26, "beginner_security_platform")]
        assert get_current_version() == 26
        conn = sqlite3.connect(db_path)
        try:
            tables = {
                row[0]
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'table'"
                ).fetchall()
            }
        finally:
            conn.close()
        assert {
            "academy_progress",
            "academy_bookmarks",
            "academy_recently_viewed",
            "academy_tours",
            "academy_onboarding",
        } <= tables
    finally:
        close_connection()


def test_academy_state_starts_empty(isolated_db):
    resp = client.get("/api/academy/state")
    assert resp.status_code == 200
    data = resp.json()
    assert data["progress"] == {}
    assert data["bookmarks"] == []
    assert data["recently_viewed"] == []
    assert data["onboarding"]["dismissed"] is False
    assert data["tours"] == {}


def test_academy_progress_persists_and_validates(isolated_db):
    resp = client.put(
        "/api/academy/progress/tools-academy",
        json={"lesson_id": "tools-inventory", "completed": True, "time_spent_seconds": 42},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["completed"] is True
    assert data["completed_lesson_ids"] == ["tools-inventory"]
    assert data["completed_count"] == 1

    # Updating the same lesson is idempotent and preserves accumulated time.
    again = client.put(
        "/api/academy/progress/tools-academy",
        json={"lesson_id": "tools-inventory", "completed": True, "time_spent_seconds": 8},
    )
    assert again.status_code == 200
    lesson = again.json()["lessons"][0]
    assert lesson["time_spent_seconds"] == 42

    # Reopening a lesson resets its completion flag.
    reopened = client.put(
        "/api/academy/progress/tools-academy",
        json={"lesson_id": "tools-inventory", "completed": False},
    )
    assert reopened.status_code == 200
    assert reopened.json()["completed_lesson_ids"] == []

    # Deleting recorded progress works and is reported honestly when missing.
    assert client.delete("/api/academy/progress/tools-academy/tools-inventory").status_code == 200
    missing = client.delete("/api/academy/progress/tools-academy/tools-inventory")
    assert missing.status_code == 404
    assert missing.json()["detail"]["type"] == "academy_progress_not_found"


def test_academy_progress_rejects_invalid_inputs(isolated_db):
    unknown = client.get("/api/academy/progress/not-a-module")
    assert unknown.status_code == 404
    assert unknown.json()["detail"]["type"] == "academy_module_not_found"

    bad_lesson = client.put(
        "/api/academy/progress/getting-started",
        json={"lesson_id": "Bad Lesson!", "completed": True},
    )
    assert bad_lesson.status_code == 422
    assert bad_lesson.json()["detail"]["type"] == "invalid_lesson_id"

    negative_time = client.put(
        "/api/academy/progress/getting-started",
        json={"lesson_id": "welcome", "completed": True, "time_spent_seconds": -1},
    )
    assert negative_time.status_code == 422

    unknown_post = client.put(
        "/api/academy/bookmarks/not-a-module",
        json={},
    )
    assert unknown_post.status_code == 404


def test_academy_bookmarks_are_idempotent(isolated_db):
    added = client.put("/api/academy/bookmarks/osint-academy")
    assert added.status_code == 200
    assert added.json()["bookmarked"] is True
    # Repeating the add is safe and does not duplicate the bookmark.
    client.put("/api/academy/bookmarks/osint-academy")
    client.put("/api/academy/bookmarks/tools-academy")
    listing = client.get("/api/academy/bookmarks").json()
    assert set(listing["bookmarked_ids"]) == {"osint-academy", "tools-academy"}
    assert len(listing["bookmarks"]) == 2

    removed = client.delete("/api/academy/bookmarks/osint-academy")
    assert removed.status_code == 200
    assert removed.json()["bookmarked"] is False
    assert client.get("/api/academy/bookmarks").json()["bookmarked_ids"] == [
        "tools-academy"
    ]


def test_academy_recently_viewed_order_cap_and_persistence(isolated_db):
    modules = [
        "getting-started",
        "dashboard-guide",
        "intelligence-centre",
        "chat-ai-workspace",
        "projects-git",
        "tools-academy",
    ]
    for module_id in modules:
        resp = client.put(f"/api/academy/recently-viewed/{module_id}")
        assert resp.status_code == 200

    content = client.get("/api/academy/recently-viewed").json()
    assert len(content["recently_viewed"]) == 5
    assert content["recently_viewed"][0] == "tools-academy"
    assert "getting-started" not in content["recently_viewed"]

    # Viewing an older entry moves it to the front without duplicating it.
    moved = client.put("/api/academy/recently-viewed/dashboard-guide").json()
    assert moved["recently_viewed"][0] == "dashboard-guide"
    assert len(moved["recently_viewed"]) == 5

    # Simulate a backend restart by closing and re-opening the SQLite handle.
    close_connection()
    initialize_database()
    persisted = client.get("/api/academy/recently-viewed").json()
    assert persisted["recently_viewed"][0] == "dashboard-guide"
    assert len(persisted["recently_viewed"]) == 5


def test_academy_onboarding_dismissal_persists(isolated_db):
    initial = client.get("/api/academy/onboarding").json()
    assert initial["dismissed"] is False

    dismissed = client.post(
        "/api/academy/onboarding/dismiss", json={"reason": "maybe_later"}
    )
    assert dismissed.status_code == 200
    assert dismissed.json()["dismissed"] is True
    assert dismissed.json()["dismissed_by"] == "maybe_later"
    assert dismissed.json()["dismissed_at"]

    close_connection()
    initialize_database()
    persisted = client.get("/api/academy/onboarding").json()
    assert persisted["dismissed"] is True
    assert persisted["dismissed_by"] == "maybe_later"

    reset = client.post("/api/academy/onboarding/reset").json()
    assert reset["dismissed"] is False
    assert reset["dismissed_at"] is None


def test_academy_tours_start_update_and_restart(isolated_db):
    start = client.post(
        "/api/academy/tours/dashboard-onboarding/start", json={"total_steps": 4}
    )
    assert start.status_code == 200
    data = start.json()
    assert data["tour_id"] == "dashboard-onboarding"
    assert data["status"] == "in_progress"
    assert data["current_step"] == 0
    assert data["total_steps"] == 4
    assert data["started_at"]

    updated = client.put(
        "/api/academy/tours/dashboard-onboarding",
        json={"status": "in_progress", "current_step": 2},
    )
    assert updated.status_code == 200
    assert updated.json()["current_step"] == 2
    assert updated.json()["total_steps"] == 4
    assert updated.json()["started_at"] == data["started_at"]

    completed = client.put(
        "/api/academy/tours/dashboard-onboarding",
        json={"status": "completed", "current_step": 3},
    )
    assert completed.status_code == 200
    assert completed.json()["status"] == "completed"
    assert completed.json()["completed_at"]

    invalid_step = client.put(
        "/api/academy/tours/dashboard-onboarding",
        json={"status": "in_progress", "current_step": 9},
    )
    assert invalid_step.status_code == 422
    assert invalid_step.json()["detail"]["type"] == "invalid_tour_step"

    restarted = client.post(
        "/api/academy/tours/dashboard-onboarding/start", json={"total_steps": 4}
    )
    assert restarted.status_code == 200
    assert restarted.json()["current_step"] == 0
    assert restarted.json()["status"] == "in_progress"
    assert restarted.json()["completed_at"] is None

    # Unknown tour returns a not_started default rather than a 404.
    default = client.get("/api/academy/tours/academy-tour")
    assert default.status_code == 200
    assert default.json()["status"] == "not_started"

    listed = client.get("/api/academy/tours").json()
    assert listed["total"] == 1
    assert "dashboard-onboarding" in listed["tours"]


def test_academy_state_aggregates_persisted_records(isolated_db):
    client.put(
        "/api/academy/progress/artex-academy",
        json={"lesson_id": "artex-overview", "completed": True},
    )
    client.put("/api/academy/bookmarks/artex-academy")
    client.put("/api/academy/recently-viewed/artex-academy")
    client.post("/api/academy/onboarding/dismiss", json={"reason": "start_tour"})
    client.post("/api/academy/tours/academy-tour/start", json={"total_steps": 3})
    client.put(
        "/api/academy/tours/academy-tour",
        json={"status": "in_progress", "current_step": 1},
    )

    state = client.get("/api/academy/state").json()
    assert state["progress"]["artex-academy"]["completed_lesson_ids"] == [
        "artex-overview"
    ]
    assert state["bookmarks"] == ["artex-academy"]
    assert state["recently_viewed"] == ["artex-academy"]
    assert state["onboarding"]["dismissed"] is True
    assert state["onboarding"]["dismissed_by"] == "start_tour"
    assert state["tours"]["academy-tour"]["current_step"] == 1
