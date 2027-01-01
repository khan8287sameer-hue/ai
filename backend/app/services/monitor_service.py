"""Continuous passive monitoring for beginner users.

Watch a domain or a workspace folder; each check stores a snapshot and diffs it
against the previous one (DNS IPs, certificate expiry, HTTP status, file/secret
counts) so changes surface as plain-language alerts instead of silent drift.
"""

from __future__ import annotations

import json
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.config import settings
from app.db import repositories
from app.db.session import get_connection, transaction
from app.services import safe_check_service


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


# ---------------------------------------------------------------------------
# Watches CRUD
# ---------------------------------------------------------------------------

def create_watch(name: str, kind: str, target: str, enabled: bool = True) -> Dict[str, Any]:
    if kind not in ("domain", "path"):
        raise ValueError("kind must be 'domain' or 'path'")
    clean_target = safe_check_service.normalize_domain(target) if kind == "domain" else str(safe_check_service.resolve_target_path(target))
    now = _utc_now()
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO monitor_watches (name, kind, target, enabled, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (name.strip() or clean_target, kind, clean_target, 1 if enabled else 0, now, now),
        )
        watch_id = cur.lastrowid
    return get_watch(int(watch_id))  # type: ignore[return-value]


def get_watch(watch_id: int) -> Optional[Dict[str, Any]]:
    conn = get_connection()
    row = conn.execute("SELECT * FROM monitor_watches WHERE id = ?", (watch_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["enabled"] = bool(result["enabled"])
    return result


def list_watches(enabled: Optional[bool] = None) -> List[Dict[str, Any]]:
    conn = get_connection()
    if enabled is None:
        rows = conn.execute("SELECT * FROM monitor_watches ORDER BY created_at DESC").fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM monitor_watches WHERE enabled = ? ORDER BY created_at DESC",
            (1 if enabled else 0,),
        ).fetchall()
    result = [dict(r) for r in rows]
    for r in result:
        r["enabled"] = bool(r["enabled"])
    return result


def update_watch(watch_id: int, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    existing = get_watch(watch_id)
    if existing is None:
        return None
    fields: List[str] = []
    params: List[Any] = []
    for key in ("name", "enabled"):
        if key in payload:
            fields.append(f"{key} = ?")
            params.append((1 if payload[key] else 0) if key == "enabled" else payload[key])
    if not fields:
        return existing
    fields.append("updated_at = ?")
    params.append(_utc_now())
    params.append(watch_id)
    with transaction() as conn:
        conn.execute(f"UPDATE monitor_watches SET {', '.join(fields)} WHERE id = ?", params)
    return get_watch(watch_id)


def delete_watch(watch_id: int) -> bool:
    with transaction() as conn:
        cur = conn.execute("DELETE FROM monitor_watches WHERE id = ?", (watch_id,))
    return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Checks + diffs
# ---------------------------------------------------------------------------

def _current_summary(watch: Dict[str, Any]) -> Dict[str, Any]:
    if watch["kind"] == "domain":
        result = safe_check_service.check_domain(watch["target"])
        summary = dict(result["summary"])
        summary["finding_count"] = len(result["findings"])
        summary["finding_ids"] = sorted(f["id"] for f in result["findings"])
        return summary
    result = safe_check_service.scan_secrets(watch["target"])
    summary = dict(result["summary"])
    summary["finding_count"] = len(result["findings"])
    summary["finding_ids"] = sorted({f["id"] for f in result["findings"]})
    return summary


def _diff(previous: Dict[str, Any], current: Dict[str, Any]) -> List[str]:
    changes: List[str] = []
    if previous.get("ips") != current.get("ips"):
        if previous.get("ips") and current.get("ips"):
            changes.append("DNS addresses changed — the server behind this domain moved.")
    if previous.get("http_status") != current.get("http_status"):
        changes.append(f"Website response changed ({previous.get('http_status')} → {current.get('http_status')}).")
    prev_days = previous.get("cert_days_left")
    cur_days = current.get("cert_days_left")
    if isinstance(prev_days, int) and isinstance(cur_days, int) and cur_days < prev_days:
        changes.append(f"HTTPS certificate lifetime decreased ({prev_days} → {cur_days} days left).")
    prev_ids = set(previous.get("finding_ids") or [])
    cur_ids = set(current.get("finding_ids") or [])
    for new_id in sorted(cur_ids - prev_ids):
        changes.append(f"New security finding: {new_id.replace('_', ' ')}.")
    for gone_id in sorted(prev_ids - cur_ids):
        changes.append(f"Resolved finding: {gone_id.replace('_', ' ')}.")
    if previous.get("files_scanned") != current.get("files_scanned") and "files_scanned" in current:
        changes.append(f"Scanned files changed ({previous.get('files_scanned')} → {current.get('files_scanned')}).")
    return changes


def check_watch(watch_id: int) -> Dict[str, Any]:
    watch = get_watch(watch_id)
    if watch is None:
        raise ValueError("Watch not found")
    now = _utc_now()
    try:
        summary = _current_summary(watch)
        status = "ok"
    except Exception as exc:  # noqa: BLE001
        summary = {"error": str(exc)[:300]}
        status = "error"

    conn = get_connection()
    prev = conn.execute(
        "SELECT summary FROM monitor_snapshots WHERE watch_id = ? ORDER BY id DESC LIMIT 1", (watch_id,)
    ).fetchone()
    changes: List[str] = []
    if prev is not None and status == "ok":
        try:
            changes = _diff(json.loads(prev["summary"] or "{}"), summary)
        except Exception:
            changes = []

    with transaction() as conn2:
        cur = conn2.execute(
            """
            INSERT INTO monitor_snapshots (watch_id, status, summary, changes, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (watch_id, status, json.dumps(summary), json.dumps(changes), now),
        )
        snapshot_id = cur.lastrowid
        conn2.execute("UPDATE monitor_watches SET last_checked_at = ?, updated_at = ? WHERE id = ?", (now, now, watch_id))

    return get_snapshot(int(snapshot_id))  # type: ignore[return-value]


def get_snapshot(snapshot_id: int) -> Optional[Dict[str, Any]]:
    conn = get_connection()
    row = conn.execute("SELECT * FROM monitor_snapshots WHERE id = ?", (snapshot_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["summary"] = json.loads(result["summary"] or "{}")
    result["changes"] = json.loads(result["changes"] or "[]")
    return result


def list_snapshots(watch_id: int, limit: int = 20) -> List[Dict[str, Any]]:
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM monitor_snapshots WHERE watch_id = ? ORDER BY created_at DESC LIMIT ?",
        (watch_id, limit),
    ).fetchall()
    result = [dict(r) for r in rows]
    for r in result:
        r["summary"] = json.loads(r["summary"] or "{}")
        r["changes"] = json.loads(r["changes"] or "[]")
    return result


# ---------------------------------------------------------------------------
# Background worker (enabled via the monitoring_enabled setting)
# ---------------------------------------------------------------------------

_worker: Optional[threading.Thread] = None
_stop = threading.Event()


def _monitoring_enabled() -> bool:
    try:
        return repositories.get_all_settings().get("monitoring_enabled", "false") == "true"
    except Exception:
        return False


def _worker_loop(interval_seconds: int = 3600) -> None:
    while not _stop.is_set():
        try:
            if _monitoring_enabled():
                for watch in list_watches(enabled=True):
                    if _stop.is_set():
                        break
                    try:
                        check_watch(int(watch["id"]))
                    except Exception:
                        pass
        except Exception:
            pass
        # Sleep in short slices so shutdown stays responsive.
        slept = 0
        while slept < interval_seconds and not _stop.is_set():
            time.sleep(5)
            slept += 5


def start_monitor_worker() -> None:
    global _worker, _stop
    if _worker and _worker.is_alive():
        return
    _stop.clear()
    _worker = threading.Thread(target=_worker_loop, daemon=True, name="elevyn-monitor")
    _worker.start()


def stop_monitor_worker() -> None:
    global _worker, _stop
    _stop.set()
    if _worker:
        _worker.join(timeout=5.0)
        _worker = None
