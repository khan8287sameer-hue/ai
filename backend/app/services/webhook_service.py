"""Webhook service for elevyn.log.

Manages webhook endpoints and deliveries for event notifications and integrations.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx

from app.db.session import get_connection, transaction


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


# ---------------------------------------------------------------------------
# Webhook Endpoints CRUD
# ---------------------------------------------------------------------------

def create_webhook_endpoint(
    name: str,
    url: str,
    event_types: Optional[List[str]] = None,
    secret: str = "",
    enabled: bool = True,
) -> Dict[str, Any]:
    """Create a new webhook endpoint."""
    # Basic URL validation
    if not url.startswith(("http://", "https://")):
        raise ValueError("URL must start with http:// or https://")

    now = _utc_now()
    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO webhook_endpoints (name, url, event_types, secret, enabled, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (name, url, json.dumps(event_types or ["*"]), secret, 1 if enabled else 0, now, now),
        )
        endpoint_id = cur.lastrowid

    return get_webhook_endpoint(endpoint_id)  # type: ignore[return-value]


def get_webhook_endpoint(endpoint_id: int) -> Optional[Dict[str, Any]]:
    """Get a webhook endpoint by ID (secret masked)."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM webhook_endpoints WHERE id = ?", (endpoint_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["event_types"] = json.loads(result["event_types"] or '["*"]')
    result["enabled"] = bool(result["enabled"])
    # Mask secret
    secret = result.get("secret", "")
    result["secret"] = secret[:4] + "..." + secret[-4:] if len(secret) > 8 else "****"
    return result


def get_webhook_endpoint_raw(endpoint_id: int) -> Optional[Dict[str, Any]]:
    """Get a webhook endpoint with full secret (internal use)."""
    conn = get_connection()
    row = conn.execute("SELECT * FROM webhook_endpoints WHERE id = ?", (endpoint_id,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result["event_types"] = json.loads(result["event_types"] or '["*"]')
    result["enabled"] = bool(result["enabled"])
    return result


def list_webhook_endpoints(enabled: Optional[bool] = None) -> List[Dict[str, Any]]:
    """List webhook endpoints."""
    conn = get_connection()
    where = []
    params: List[Any] = []
    if enabled is not None:
        where.append("enabled = ?")
        params.append(1 if enabled else 0)
    where_sql = f"WHERE {' AND '.join(where)}" if where else ""
    rows = conn.execute(
        f"SELECT * FROM webhook_endpoints {where_sql} ORDER BY created_at DESC", params
    ).fetchall()
    result = [dict(r) for r in rows]
    for r in result:
        r["event_types"] = json.loads(r["event_types"] or '["*"]')
        r["enabled"] = bool(r["enabled"])
        secret = r.get("secret", "")
        r["secret"] = secret[:4] + "..." + secret[-4:] if len(secret) > 8 else "****"
    return result


def update_webhook_endpoint(endpoint_id: int, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Update a webhook endpoint."""
    existing = get_webhook_endpoint_raw(endpoint_id)
    if existing is None:
        return None

    fields = []
    params: List[Any] = []
    for key in ("name", "url", "event_types", "secret", "enabled"):
        if key in payload:
            if key == "event_types":
                if not isinstance(payload[key], list):
                    raise ValueError("event_types must be a list")
                fields.append("event_types = ?")
                params.append(json.dumps(payload[key]))
            elif key == "enabled":
                fields.append("enabled = ?")
                params.append(1 if payload[key] else 0)
            else:
                fields.append(f"{key} = ?")
                params.append(payload[key])

    if not fields:
        return get_webhook_endpoint(endpoint_id)

    fields.append("updated_at = ?")
    params.append(_utc_now())
    params.append(endpoint_id)

    with transaction() as conn:
        conn.execute(f"UPDATE webhook_endpoints SET {', '.join(fields)} WHERE id = ?", params)

    return get_webhook_endpoint(endpoint_id)


def delete_webhook_endpoint(endpoint_id: int) -> bool:
    """Delete a webhook endpoint."""
    with transaction() as conn:
        cur = conn.execute("DELETE FROM webhook_endpoints WHERE id = ?", (endpoint_id,))
    return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Delivery
# ---------------------------------------------------------------------------

def _sign_payload(payload: bytes, secret: str) -> str:
    """Generate HMAC-SHA256 signature for payload."""
    return hmac.new(secret.encode(), payload, hashlib.sha256).hexdigest()


_delivery_lock = threading.Lock()
_delivery_worker: Optional[threading.Thread] = None
_delivery_stop = threading.Event()
_delivery_queue: List[Dict[str, Any]] = []


def deliver_webhook(
    endpoint_id: int,
    event_type: str,
    payload: Dict[str, Any],
    async_delivery: bool = True,
) -> Dict[str, Any]:
    """Deliver a webhook event to an endpoint."""
    endpoint = get_webhook_endpoint_raw(endpoint_id)
    if endpoint is None:
        raise ValueError("Endpoint not found")
    if not endpoint["enabled"]:
        return {"delivered": False, "error": "Endpoint disabled"}

    # Check event type filter
    event_types = endpoint["event_types"]
    if event_types != ["*"] and event_type not in event_types:
        return {"delivered": False, "error": "Event type not subscribed"}

    payload_bytes = json.dumps(payload, separators=(",", ":"), default=str).encode()
    headers = {
        "Content-Type": "application/json",
        "User-Agent": "elevyn.log-webhook/1.0",
        "X-Elevyn-Event": event_type,
        "X-Elevyn-Delivery": f"{endpoint_id}-{int(time.time() * 1000)}",
    }
    if endpoint["secret"]:
        headers["X-Elevyn-Signature"] = f"sha256={_sign_payload(payload_bytes, endpoint['secret'])}"

    delivery_record = {
        "endpoint_id": endpoint_id,
        "event_type": event_type,
        "payload": json.dumps(payload, default=str),
        "delivered": 0,
        "created_at": _utc_now(),
    }

    if async_delivery:
        # Queue for background delivery
        with _delivery_lock:
            _delivery_queue.append({**delivery_record, "headers": headers, "url": endpoint["url"]})
        return {"delivered": True, "queued": True, "delivery_id": None}
    else:
        # Synchronous delivery
        return _deliver_sync(delivery_record, endpoint["url"], headers)


def _deliver_sync(record: Dict[str, Any], url: str, headers: Dict[str, str]) -> Dict[str, Any]:
    """Synchronous webhook delivery."""
    try:
        with httpx.Client(timeout=30.0) as client:
            resp = client.post(url, content=record["payload"], headers=headers)
        status_code = resp.status_code
        error = "" if 200 <= status_code < 300 else f"HTTP {status_code}: {resp.text[:500]}"
    except Exception as e:
        status_code = 0
        error = str(e)

    record.update({
        "status_code": status_code,
        "error": error,
        "delivered": 1 if 200 <= status_code < 300 else 0,
    })

    with transaction() as conn:
        cur = conn.execute(
            """
            INSERT INTO webhook_deliveries (endpoint_id, event_type, payload, status_code, error, delivered, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (record["endpoint_id"], record["event_type"], record["payload"],
             record["status_code"], record["error"], record["delivered"], record["created_at"]),
        )
        delivery_id = cur.lastrowid

    return {"delivered": record["delivered"] == 1, "delivery_id": delivery_id, "status_code": status_code, "error": error}


def start_delivery_worker(poll_interval: float = 1.0, batch_size: int = 10) -> None:
    """Start background webhook delivery worker."""
    global _delivery_worker, _delivery_stop
    if _delivery_worker and _delivery_worker.is_alive():
        return

    _delivery_stop.clear()

    def run():
        while not _delivery_stop.is_set():
            batch = []
            with _delivery_lock:
                batch = _delivery_queue[:batch_size]
                del _delivery_queue[:batch_size]

            for item in batch:
                if _delivery_stop.is_set():
                    break
                url = item.pop("url")
                headers = item.pop("headers")
                _deliver_sync(item, url, headers)

            if not batch:
                time.sleep(poll_interval)

    _delivery_worker = threading.Thread(target=run, daemon=True, name="webhook-delivery")
    _delivery_worker.start()


def stop_delivery_worker() -> None:
    """Stop the background delivery worker."""
    global _delivery_worker, _delivery_stop
    _delivery_stop.set()
    if _delivery_worker:
        _delivery_worker.join(timeout=10.0)
        _delivery_worker = None


# ---------------------------------------------------------------------------
# Delivery History
# ---------------------------------------------------------------------------

def list_webhook_deliveries(
    endpoint_id: Optional[int] = None,
    event_type: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
) -> Dict[str, Any]:
    """List webhook delivery history."""
    conn = get_connection()
    where = []
    params: List[Any] = []
    if endpoint_id is not None:
        where.append("endpoint_id = ?")
        params.append(endpoint_id)
    if event_type:
        where.append("event_type = ?")
        params.append(event_type)
    where_sql = f"WHERE {' AND '.join(where)}" if where else ""
    total = conn.execute(f"SELECT COUNT(*) FROM webhook_deliveries {where_sql}", params).fetchone()[0]
    params.extend([limit, offset])
    rows = conn.execute(
        f"SELECT * FROM webhook_deliveries {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?", params
    ).fetchall()
    deliveries = [dict(r) for r in rows]
    for d in deliveries:
        d["payload"] = json.loads(d["payload"] or "{}")
    return {"deliveries": deliveries, "total": total}