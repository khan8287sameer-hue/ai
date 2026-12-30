"""Evidence vault, asset inventory, finding registry, and exploration graph.

Every finding carries real, reproducible evidence; verification requires at
least one attached evidence record. Reports are generated only from stored
data — nothing is invented.
"""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.db.session import get_connection, transaction


class EvidenceError(Exception):
    """Structured error raised by the evidence vault and its API routes."""

    def __init__(
        self,
        message: str,
        code: str = "evidence_error",
        status_code: int = 400,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code


ASSET_TYPES = (
    "host",
    "service",
    "repo",
    "file",
    "dependency",
    "domain",
    "package",
    "endpoint",
    "other",
)
FINDING_SEVERITIES = ("info", "low", "medium", "high", "critical")
FINDING_CONFIDENCES = ("low", "medium", "high")
FINDING_STATUSES = ("hypothesis", "verified", "retest", "resolved", "false_positive")
NODE_TYPES = ("asset", "intent", "fact", "finding", "hint", "artifact")

_SEVERITY_RANK = {"info": 0, "low": 1, "medium": 2, "high": 3, "critical": 4}
_CONFIDENCE_RANK = {"low": 0, "medium": 1, "high": 2}

_FINDING_UPDATE_FIELDS = (
    "title",
    "description",
    "severity",
    "confidence",
    "status",
    "domain",
    "remediation",
    "risk_score",
    "asset_id",
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _row_to_dict(row: Any) -> Optional[dict]:
    if row is None:
        return None
    return {key: row[key] for key in row.keys()}


def _parse_json(raw: Any, default: Any) -> Any:
    if isinstance(raw, (list, dict)):
        return raw
    if not isinstance(raw, str):
        return default
    try:
        value = json.loads(raw)
    except (TypeError, ValueError):
        return default
    if isinstance(default, list):
        return value if isinstance(value, list) else default
    if isinstance(default, dict):
        return value if isinstance(value, dict) else default
    return value


def _truncate(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    marker = "\n...[truncated]"
    keep = max(0, limit - len(marker))
    return text[:keep] + marker


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _validate_choice(value: Any, allowed: tuple, field: str) -> str:
    text = str(value or "").strip().lower()
    if text not in allowed:
        raise EvidenceError(
            f"Invalid {field} '{value}'. Allowed: {', '.join(allowed)}.",
            code="invalid_input",
        )
    return text


def _asset_from_row(row: Any, *, include_count: bool = False) -> Optional[dict]:
    result = _row_to_dict(row)
    if result is None:
        return None
    result["metadata"] = _parse_json(result.get("metadata"), {})
    if include_count:
        try:
            result["finding_count"] = int(result.get("finding_count") or 0)
        except (TypeError, ValueError):
            result["finding_count"] = 0
    return result


def _evidence_from_row(row: Any) -> dict:
    result = _row_to_dict(row) or {}
    result["metadata"] = _parse_json(result.get("metadata"), {})
    return result


# ---------------------------------------------------------------------------
# Assets
# ---------------------------------------------------------------------------


def create_or_update_asset(
    asset_type: str,
    value: str,
    source: str = "manual",
    metadata: Optional[Dict[str, Any]] = None,
) -> dict:
    clean_type = _validate_choice(asset_type, ASSET_TYPES, "asset_type")
    clean_value = str(value or "").strip()
    if not clean_value:
        raise EvidenceError("Asset value is required.", code="invalid_input")
    clean_source = str(source or "").strip() or "manual"
    if metadata is None:
        new_metadata: Dict[str, Any] = {}
    elif isinstance(metadata, dict):
        new_metadata = metadata
    else:
        raise EvidenceError("metadata must be a JSON object.", code="invalid_input")

    now = _utc_now()
    with transaction() as conn:
        existing = conn.execute(
            "SELECT * FROM sec_assets WHERE asset_type = ? AND value = ?",
            (clean_type, clean_value),
        ).fetchone()
        if existing is not None:
            asset_id = int(existing["id"])
            merged = _parse_json(existing["metadata"], {})
            if not isinstance(merged, dict):
                merged = {}
            merged.update(new_metadata)
            conn.execute(
                """
                UPDATE sec_assets
                SET source = ?, metadata = ?, last_seen = ?, updated_at = ?
                WHERE id = ?
                """,
                (clean_source, json.dumps(merged), now, now, asset_id),
            )
        else:
            cur = conn.execute(
                """
                INSERT INTO sec_assets
                (asset_type, value, source, metadata, first_seen, last_seen,
                 created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    clean_type,
                    clean_value,
                    clean_source,
                    json.dumps(new_metadata),
                    now,
                    now,
                    now,
                    now,
                ),
            )
            asset_id = int(cur.lastrowid)
    return get_asset(asset_id)  # type: ignore[return-value]


def _asset_select(where: str = "") -> str:
    return f"""
        SELECT a.*,
               (SELECT COUNT(*) FROM sec_findings f WHERE f.asset_id = a.id)
                   AS finding_count
        FROM sec_assets a
        {where}
    """


def get_asset(asset_id: int) -> Optional[dict]:
    conn = get_connection()
    row = conn.execute(
        _asset_select("WHERE a.id = ?"), (asset_id,)
    ).fetchone()
    return _asset_from_row(row, include_count=True)


def list_assets(
    asset_type: Optional[str] = None,
    query: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
) -> List[dict]:
    conditions: List[str] = []
    params: List[Any] = []
    if asset_type is not None and str(asset_type).strip():
        clean_type = _validate_choice(asset_type, ASSET_TYPES, "asset_type")
        conditions.append("a.asset_type = ?")
        params.append(clean_type)
    if query is not None and str(query).strip():
        like = f"%{str(query).strip()}%"
        conditions.append("(a.value LIKE ? OR a.source LIKE ?)")
        params.extend([like, like])
    where = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    limit_value = max(1, min(int(limit), 500))
    offset_value = max(0, int(offset))
    params.extend([limit_value, offset_value])
    conn = get_connection()
    rows = conn.execute(
        _asset_select(where)
        + " ORDER BY a.last_seen DESC, a.id DESC LIMIT ? OFFSET ?",
        params,
    ).fetchall()
    return [_asset_from_row(row, include_count=True) for row in rows]


def update_asset(
    asset_id: int,
    metadata: Optional[Dict[str, Any]] = None,
    source: Optional[str] = None,
) -> dict:
    existing = get_asset(asset_id)
    if existing is None:
        raise EvidenceError("Asset not found.", code="not_found", status_code=404)
    if metadata is not None and not isinstance(metadata, dict):
        raise EvidenceError("metadata must be a JSON object.", code="invalid_input")

    updates: List[str] = []
    params: List[Any] = []
    if metadata is not None:
        merged = dict(existing.get("metadata") or {})
        merged.update(metadata)
        updates.append("metadata = ?")
        params.append(json.dumps(merged))
    if source is not None and str(source).strip():
        updates.append("source = ?")
        params.append(str(source).strip())
    if not updates:
        return existing
    now = _utc_now()
    updates.append("updated_at = ?")
    params.append(now)
    params.append(asset_id)
    with transaction() as conn:
        conn.execute(
            f"UPDATE sec_assets SET {', '.join(updates)} WHERE id = ?", params
        )
    return get_asset(asset_id)  # type: ignore[return-value]


def delete_asset(asset_id: int) -> bool:
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM sec_assets WHERE id = ?", (asset_id,)
    ).fetchone()
    if row is None:
        return False
    with transaction() as conn:
        conn.execute("DELETE FROM sec_assets WHERE id = ?", (asset_id,))
    return True


# ---------------------------------------------------------------------------
# Evidence
# ---------------------------------------------------------------------------


def _prepare_evidence(evidence: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(evidence, dict):
        raise EvidenceError(
            "Evidence must be a JSON object.", code="invalid_evidence"
        )

    command = str(evidence.get("command") or "")
    reproducible_command = str(evidence.get("reproducible_command") or "")
    tool_name = str(evidence.get("tool_name") or "")
    tool_version = str(evidence.get("tool_version") or "")
    target = str(evidence.get("target") or "")

    raw_output = evidence.get("output")
    if raw_output is not None:
        output_text = str(raw_output)
    else:
        excerpt_input = evidence.get("output_excerpt")
        output_text = "" if excerpt_input is None else str(excerpt_input)

    if not (
        command.strip()
        or reproducible_command.strip()
        or output_text.strip()
    ):
        raise EvidenceError(
            "Evidence must include a command, reproducible command, or output.",
            code="invalid_evidence",
        )

    exit_code: Optional[int] = None
    raw_exit = evidence.get("exit_code")
    if raw_exit is not None and raw_exit != "":
        if isinstance(raw_exit, bool):
            raise EvidenceError("exit_code must be an integer.", code="invalid_evidence")
        try:
            exit_code = int(raw_exit)
        except (TypeError, ValueError):
            raise EvidenceError(
                "exit_code must be an integer.", code="invalid_evidence"
            )

    metadata = evidence.get("metadata")
    if metadata is None:
        clean_metadata: Dict[str, Any] = {}
    elif isinstance(metadata, dict):
        clean_metadata = metadata
    else:
        raise EvidenceError("Evidence metadata must be a JSON object.", code="invalid_evidence")

    observed_at = evidence.get("observed_at")
    clean_observed = (
        str(observed_at).strip() if observed_at is not None and str(observed_at).strip() else None
    )

    stderr_raw = evidence.get("stderr_excerpt")
    stderr_text = "" if stderr_raw is None else str(stderr_raw)

    return {
        "command": command,
        "reproducible_command": reproducible_command,
        "tool_name": tool_name,
        "tool_version": tool_version,
        "target": target,
        "exit_code": exit_code,
        "output_excerpt": _truncate(output_text, 4000),
        "output_sha256": _sha256_text(output_text),
        "stderr_excerpt": _truncate(stderr_text, 1000),
        "observed_at": clean_observed,
        "metadata": clean_metadata,
    }


def add_evidence(finding_id: str, evidence: Dict[str, Any]) -> dict:
    conn = get_connection()
    finding_row = conn.execute(
        "SELECT id FROM sec_findings WHERE id = ?", (finding_id,)
    ).fetchone()
    if finding_row is None:
        raise EvidenceError("Finding not found.", code="not_found", status_code=404)

    prepared = _prepare_evidence(evidence)
    now = _utc_now()
    observed_at = prepared["observed_at"] or now
    with transaction() as txn:
        cur = txn.execute(
            """
            INSERT INTO sec_evidence
            (finding_id, command, reproducible_command, tool_name, tool_version,
             target, exit_code, output_excerpt, output_sha256, stderr_excerpt,
             observed_at, metadata, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                finding_id,
                prepared["command"],
                prepared["reproducible_command"],
                prepared["tool_name"],
                prepared["tool_version"],
                prepared["target"],
                prepared["exit_code"],
                prepared["output_excerpt"],
                prepared["output_sha256"],
                prepared["stderr_excerpt"],
                observed_at,
                json.dumps(prepared["metadata"]),
                now,
            ),
        )
        evidence_id = int(cur.lastrowid)
        txn.execute(
            "UPDATE sec_findings SET updated_at = ? WHERE id = ?",
            (now, finding_id),
        )
    row = conn.execute(
        "SELECT * FROM sec_evidence WHERE id = ?", (evidence_id,)
    ).fetchone()
    return _evidence_from_row(row)


# ---------------------------------------------------------------------------
# Findings
# ---------------------------------------------------------------------------


def _default_dedup_key(source_tool: str, domain: str, title: str) -> str:
    raw = f"{source_tool}|{domain}|{title}".lower()
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def create_finding(
    title: str,
    description: str = "",
    severity: str = "medium",
    domain: str = "other",
    source_tool: str = "",
    deduplication_key: Optional[str] = None,
    asset_id: Optional[int] = None,
    remediation: str = "",
    confidence: str = "medium",
    evidence: Optional[List[Dict[str, Any]]] = None,
    status: str = "hypothesis",
    risk_score: Optional[float] = None,
) -> dict:
    clean_title = str(title or "").strip()
    if not clean_title:
        raise EvidenceError("Finding title is required.", code="invalid_input")
    clean_severity = _validate_choice(severity, FINDING_SEVERITIES, "severity")
    clean_confidence = _validate_choice(confidence, FINDING_CONFIDENCES, "confidence")
    clean_status = _validate_choice(status, FINDING_STATUSES, "status")
    clean_domain = str(domain or "").strip()
    if not clean_domain:
        raise EvidenceError("Finding domain is required.", code="invalid_input")
    clean_source_tool = str(source_tool or "").strip()
    clean_description = str(description or "")
    clean_remediation = str(remediation or "")

    if asset_id is not None:
        if get_asset(int(asset_id)) is None:
            raise EvidenceError("Asset not found.", code="not_found", status_code=404)

    clean_risk: Optional[float] = None
    if risk_score is not None:
        if isinstance(risk_score, bool):
            raise EvidenceError("risk_score must be a number.", code="invalid_input")
        try:
            clean_risk = float(risk_score)
        except (TypeError, ValueError):
            raise EvidenceError("risk_score must be a number.", code="invalid_input")

    if deduplication_key is not None and str(deduplication_key).strip():
        clean_dedup = str(deduplication_key).strip()
    else:
        clean_dedup = _default_dedup_key(clean_source_tool, clean_domain, clean_title)

    evidence_items: List[Dict[str, Any]] = []
    if evidence is not None:
        if not isinstance(evidence, list):
            raise EvidenceError("evidence must be a list of objects.", code="invalid_input")
        for item in evidence:
            # Validate up-front so a bad item never leaves a partial finding.
            _prepare_evidence(item)
            evidence_items.append(item)

    now = _utc_now()
    conn = get_connection()
    existing_row = conn.execute(
        "SELECT * FROM sec_findings WHERE deduplication_key = ?", (clean_dedup,)
    ).fetchone()

    if existing_row is not None:
        existing_id = existing_row["id"]
        updates: List[str] = []
        params: List[Any] = []

        existing_description = existing_row["description"] or ""
        if clean_description and len(clean_description) > len(existing_description):
            updates.append("description = ?")
            params.append(clean_description)

        existing_severity = existing_row["severity"] or "medium"
        if _SEVERITY_RANK.get(clean_severity, 0) > _SEVERITY_RANK.get(existing_severity, 0):
            updates.append("severity = ?")
            params.append(clean_severity)

        existing_confidence = existing_row["confidence"] or "medium"
        if _CONFIDENCE_RANK.get(clean_confidence, 0) > _CONFIDENCE_RANK.get(
            existing_confidence, 0
        ):
            updates.append("confidence = ?")
            params.append(clean_confidence)

        if clean_remediation and not (existing_row["remediation"] or "").strip():
            updates.append("remediation = ?")
            params.append(clean_remediation)

        if existing_row["asset_id"] is None and asset_id is not None:
            updates.append("asset_id = ?")
            params.append(int(asset_id))

        if clean_risk is not None and existing_row["risk_score"] is None:
            updates.append("risk_score = ?")
            params.append(clean_risk)

        if clean_source_tool and not (existing_row["source_tool"] or "").strip():
            updates.append("source_tool = ?")
            params.append(clean_source_tool)

        updates.append("updated_at = ?")
        params.append(now)
        params.append(existing_id)
        with transaction() as txn:
            txn.execute(
                f"UPDATE sec_findings SET {', '.join(updates)} WHERE id = ?",
                params,
            )
        for item in evidence_items:
            add_evidence(existing_id, item)
        return get_finding(existing_id)  # type: ignore[return-value]

    finding_id = str(uuid.uuid4())
    verified_at = now if clean_status == "verified" else None
    resolved_at = now if clean_status in ("resolved", "false_positive") else None
    with transaction() as txn:
        txn.execute(
            """
            INSERT INTO sec_findings
            (id, asset_id, title, description, severity, confidence, status,
             domain, source_tool, deduplication_key, remediation, risk_score,
             created_at, updated_at, verified_at, resolved_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                finding_id,
                int(asset_id) if asset_id is not None else None,
                clean_title,
                clean_description,
                clean_severity,
                clean_confidence,
                clean_status,
                clean_domain,
                clean_source_tool,
                clean_dedup,
                clean_remediation,
                clean_risk,
                now,
                now,
                verified_at,
                resolved_at,
            ),
        )
    for item in evidence_items:
        add_evidence(finding_id, item)
    return get_finding(finding_id)  # type: ignore[return-value]


def get_finding(finding_id: str) -> Optional[dict]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM sec_findings WHERE id = ?", (finding_id,)
    ).fetchone()
    if row is None:
        return None
    result = _row_to_dict(row) or {}

    asset = None
    if result.get("asset_id") is not None:
        asset_row = conn.execute(
            "SELECT * FROM sec_assets WHERE id = ?", (result["asset_id"],)
        ).fetchone()
        if asset_row is not None:
            asset = _asset_from_row(asset_row)
    result["asset"] = asset

    evidence_rows = conn.execute(
        """
        SELECT * FROM sec_evidence
        WHERE finding_id = ?
        ORDER BY created_at DESC, id DESC
        """,
        (finding_id,),
    ).fetchall()
    result["evidence"] = [_evidence_from_row(ev) for ev in evidence_rows]
    result["evidence_count"] = len(result["evidence"])
    return result


def list_findings(
    severity: Optional[str] = None,
    status: Optional[str] = None,
    domain: Optional[str] = None,
    query: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
) -> List[dict]:
    conditions: List[str] = []
    params: List[Any] = []
    if severity is not None and str(severity).strip():
        conditions.append("f.severity = ?")
        params.append(_validate_choice(severity, FINDING_SEVERITIES, "severity"))
    if status is not None and str(status).strip():
        conditions.append("f.status = ?")
        params.append(_validate_choice(status, FINDING_STATUSES, "status"))
    if domain is not None and str(domain).strip():
        conditions.append("f.domain = ?")
        params.append(str(domain).strip())
    if query is not None and str(query).strip():
        like = f"%{str(query).strip()}%"
        conditions.append(
            "(f.title LIKE ? OR f.description LIKE ? OR f.source_tool LIKE ?)"
        )
        params.extend([like, like, like])

    where = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    limit_value = max(1, min(int(limit), 500))
    offset_value = max(0, int(offset))
    params.extend([limit_value, offset_value])
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT f.*,
               (SELECT COUNT(*) FROM sec_evidence e WHERE e.finding_id = f.id)
                   AS evidence_count,
               a.value AS asset_value,
               a.asset_type AS asset_type
        FROM sec_findings f
        LEFT JOIN sec_assets a ON a.id = f.asset_id
        {where}
        ORDER BY f.updated_at DESC, f.created_at DESC, f.id DESC
        LIMIT ? OFFSET ?
        """,
        params,
    ).fetchall()
    results: List[dict] = []
    for row in rows:
        item = _row_to_dict(row) or {}
        try:
            item["evidence_count"] = int(item.get("evidence_count") or 0)
        except (TypeError, ValueError):
            item["evidence_count"] = 0
        results.append(item)
    return results


def update_finding(finding_id: str, **fields: Any) -> dict:
    conn = get_connection()
    existing_row = conn.execute(
        "SELECT * FROM sec_findings WHERE id = ?", (finding_id,)
    ).fetchone()
    if existing_row is None:
        raise EvidenceError("Finding not found.", code="not_found", status_code=404)

    unknown = [key for key in fields.keys() if key not in _FINDING_UPDATE_FIELDS]
    if unknown:
        raise EvidenceError(
            f"Unsupported finding field(s): {', '.join(sorted(unknown))}.",
            code="invalid_input",
        )
    if not fields:
        return get_finding(finding_id)  # type: ignore[return-value]

    now = _utc_now()
    updates: List[str] = []
    params: List[Any] = []
    status_changed_to: Optional[str] = None

    if "title" in fields and fields["title"] is not None:
        title = str(fields["title"]).strip()
        if not title:
            raise EvidenceError("Finding title cannot be empty.", code="invalid_input")
        updates.append("title = ?")
        params.append(title)

    if "description" in fields and fields["description"] is not None:
        updates.append("description = ?")
        params.append(str(fields["description"]))

    if "severity" in fields and fields["severity"] is not None:
        severity = _validate_choice(fields["severity"], FINDING_SEVERITIES, "severity")
        updates.append("severity = ?")
        params.append(severity)

    if "confidence" in fields and fields["confidence"] is not None:
        confidence = _validate_choice(
            fields["confidence"], FINDING_CONFIDENCES, "confidence"
        )
        updates.append("confidence = ?")
        params.append(confidence)

    if "domain" in fields and fields["domain"] is not None:
        domain = str(fields["domain"]).strip()
        if not domain:
            raise EvidenceError("Finding domain cannot be empty.", code="invalid_input")
        updates.append("domain = ?")
        params.append(domain)

    if "remediation" in fields and fields["remediation"] is not None:
        updates.append("remediation = ?")
        params.append(str(fields["remediation"]))

    if "risk_score" in fields:
        raw_risk = fields["risk_score"]
        if raw_risk is None:
            updates.append("risk_score = NULL")
        else:
            if isinstance(raw_risk, bool):
                raise EvidenceError("risk_score must be a number.", code="invalid_input")
            try:
                risk_value = float(raw_risk)
            except (TypeError, ValueError):
                raise EvidenceError("risk_score must be a number.", code="invalid_input")
            updates.append("risk_score = ?")
            params.append(risk_value)

    if "asset_id" in fields:
        raw_asset = fields["asset_id"]
        if raw_asset is None:
            updates.append("asset_id = NULL")
        else:
            try:
                asset_id = int(raw_asset)
            except (TypeError, ValueError):
                raise EvidenceError("asset_id must be an integer.", code="invalid_input")
            if get_asset(asset_id) is None:
                raise EvidenceError("Asset not found.", code="not_found", status_code=404)
            updates.append("asset_id = ?")
            params.append(asset_id)

    if "status" in fields and fields["status"] is not None:
        new_status = _validate_choice(fields["status"], FINDING_STATUSES, "status")
        updates.append("status = ?")
        params.append(new_status)
        status_changed_to = new_status

        existing_status = existing_row["status"]
        if new_status == "verified":
            if existing_status != "verified" or not existing_row["verified_at"]:
                updates.append("verified_at = ?")
                params.append(now)
            updates.append("resolved_at = NULL")
        elif new_status in ("resolved", "false_positive"):
            if existing_status != new_status or not existing_row["resolved_at"]:
                updates.append("resolved_at = ?")
                params.append(now)
        elif new_status in ("hypothesis", "retest"):
            updates.append("resolved_at = NULL")
            if new_status == "hypothesis":
                updates.append("verified_at = NULL")

    if not updates:
        return get_finding(finding_id)  # type: ignore[return-value]

    updates.append("updated_at = ?")
    params.append(now)
    params.append(finding_id)
    with transaction() as txn:
        txn.execute(
            f"UPDATE sec_findings SET {', '.join(updates)} WHERE id = ?",
            params,
        )
    _ = status_changed_to
    return get_finding(finding_id)  # type: ignore[return-value]


def verify_finding(finding_id: str) -> dict:
    conn = get_connection()
    row = conn.execute(
        "SELECT id, status, verified_at FROM sec_findings WHERE id = ?",
        (finding_id,),
    ).fetchone()
    if row is None:
        raise EvidenceError("Finding not found.", code="not_found", status_code=404)
    evidence_count = conn.execute(
        "SELECT COUNT(*) AS count FROM sec_evidence WHERE finding_id = ?",
        (finding_id,),
    ).fetchone()["count"]
    if not evidence_count:
        raise EvidenceError(
            "A finding requires at least one evidence record before verification.",
            code="evidence_required",
            status_code=400,
        )
    now = _utc_now()
    verified_at = row["verified_at"]
    if row["status"] != "verified" or not verified_at:
        verified_at = now
    with transaction() as txn:
        txn.execute(
            """
            UPDATE sec_findings
            SET status = 'verified', verified_at = ?, resolved_at = NULL,
                updated_at = ?
            WHERE id = ?
            """,
            (verified_at, now, finding_id),
        )
    return get_finding(finding_id)  # type: ignore[return-value]


def set_finding_status(finding_id: str, status: str) -> dict:
    clean_status = _validate_choice(status, FINDING_STATUSES, "status")
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM sec_findings WHERE id = ?", (finding_id,)
    ).fetchone()
    if row is None:
        raise EvidenceError("Finding not found.", code="not_found", status_code=404)
    if clean_status == "verified":
        return verify_finding(finding_id)
    return update_finding(finding_id, status=clean_status)


def delete_finding(finding_id: str) -> bool:
    conn = get_connection()
    row = conn.execute(
        "SELECT id FROM sec_findings WHERE id = ?", (finding_id,)
    ).fetchone()
    if row is None:
        return False
    with transaction() as conn_txn:
        conn_txn.execute("DELETE FROM sec_findings WHERE id = ?", (finding_id,))
    return True


# ---------------------------------------------------------------------------
# Reports
# ---------------------------------------------------------------------------


def _md_cell(value: Any) -> str:
    if value is None:
        return "—"
    text = str(value).replace("\r", " ").replace("\n", " ").strip()
    if not text:
        return "—"
    return text.replace("|", "\\|")


def _fenced_block(text: str) -> str:
    longest = 0
    for match in re.finditer(r"`+", text):
        longest = max(longest, len(match.group(0)))
    fence = "`" * max(3, longest + 1)
    body = text if text else "(no output captured)"
    return f"{fence}text\n{body}\n{fence}"


def _render_evidence_markdown(evidence: dict, index: int) -> List[str]:
    tool = " ".join(
        part for part in (str(evidence.get("tool_name") or "").strip(),
                          str(evidence.get("tool_version") or "").strip())
        if part
    )
    exit_code = evidence.get("exit_code")
    lines = [
        f"#### Evidence {index}",
        "",
        f"- **Command:** {evidence.get('command') or '—'}",
        f"- **Reproducible command:** {evidence.get('reproducible_command') or '—'}",
        f"- **Tool:** {tool or '—'}",
        f"- **Target:** {evidence.get('target') or '—'}",
        f"- **Exit code:** {exit_code if exit_code is not None else '—'}",
        f"- **Observed at:** {evidence.get('observed_at') or '—'}",
        f"- **Output SHA-256:** `{evidence.get('output_sha256') or ''}`",
    ]
    stderr = str(evidence.get("stderr_excerpt") or "")
    if stderr.strip():
        lines.extend(
            [
                "- **Stderr excerpt:**",
                "",
                _fenced_block(stderr),
            ]
        )
    lines.extend(
        [
            "- **Output excerpt:**",
            "",
            _fenced_block(str(evidence.get("output_excerpt") or "")),
            "",
        ]
    )
    return lines


def _render_finding_markdown(finding: dict, include_summary: bool = True) -> List[str]:
    lines: List[str] = []
    if include_summary:
        lines.extend(
            [
                "## Summary",
                "",
                "| Severity | Status | Title | Source |",
                "| --- | --- | --- | --- |",
                "| {} | {} | {} | {} |".format(
                    _md_cell(finding.get("severity")),
                    _md_cell(finding.get("status")),
                    _md_cell(finding.get("title")),
                    _md_cell(finding.get("source_tool")),
                ),
                "",
            ]
        )

    lines.extend(
        [
            f"## Finding: {finding.get('title') or 'Untitled'}",
            "",
            f"- **ID:** {finding.get('id') or '—'}",
            f"- **Severity:** {finding.get('severity') or '—'}",
            f"- **Confidence:** {finding.get('confidence') or '—'}",
            f"- **Status:** {finding.get('status') or '—'}",
            f"- **Domain:** {finding.get('domain') or '—'}",
            f"- **Source tool:** {finding.get('source_tool') or '—'}",
            f"- **Risk score:** "
            f"{finding.get('risk_score') if finding.get('risk_score') is not None else '—'}",
            f"- **Deduplication key:** {finding.get('deduplication_key') or '—'}",
            f"- **Created:** {finding.get('created_at') or '—'}",
            f"- **Updated:** {finding.get('updated_at') or '—'}",
            f"- **Verified:** {finding.get('verified_at') or '—'}",
            f"- **Resolved:** {finding.get('resolved_at') or '—'}",
        ]
    )
    asset = finding.get("asset")
    if asset:
        lines.append(
            f"- **Asset:** {asset.get('asset_type') or '—'} — {asset.get('value') or '—'}"
        )
    else:
        lines.append("- **Asset:** not linked")

    lines.extend(
        [
            "",
            "### Description",
            "",
            str(finding.get("description") or "").strip() or "Not provided.",
            "",
            "### Remediation",
            "",
            str(finding.get("remediation") or "").strip() or "Not provided.",
            "",
            f"### Evidence ({len(finding.get('evidence') or [])})",
            "",
        ]
    )
    evidence_list = finding.get("evidence") or []
    if not evidence_list:
        lines.extend(["_No evidence attached._", ""])
    else:
        for index, item in enumerate(evidence_list, start=1):
            lines.extend(_render_evidence_markdown(item, index))
    return lines


def _normalize_format(fmt: str) -> str:
    normalized = str(fmt or "markdown").strip().lower()
    if normalized in ("md", "markdown"):
        return "markdown"
    if normalized == "json":
        return "json"
    raise EvidenceError(
        f"Unsupported report format '{fmt}'. Use 'markdown' or 'json'.",
        code="invalid_format",
        status_code=400,
    )


def export_finding_report(finding_id: str, fmt: str = "markdown") -> str:
    report_format = _normalize_format(fmt)
    finding = get_finding(finding_id)
    if finding is None:
        raise EvidenceError("Finding not found.", code="not_found", status_code=404)
    generated_at = _utc_now()
    if report_format == "json":
        return json.dumps(
            {"generated_at": generated_at, "findings": [finding]},
            indent=2,
            ensure_ascii=False,
            default=str,
        )
    lines = [
        "# ELEVYN.LOG Evidence Report",
        "",
        f"Generated: {generated_at}",
        "",
    ]
    lines.extend(_render_finding_markdown(finding, include_summary=True))
    return "\n".join(lines).rstrip() + "\n"


def export_report(
    fmt: str = "markdown",
    severity: Optional[str] = None,
    status: Optional[str] = None,
) -> str:
    report_format = _normalize_format(fmt)
    generated_at = _utc_now()
    rows = list_findings(
        severity=severity, status=status, limit=500, offset=0
    )
    findings: List[dict] = []
    for row in rows:
        full = get_finding(row["id"])
        if full is not None:
            findings.append(full)

    if report_format == "json":
        return json.dumps(
            {"generated_at": generated_at, "findings": findings},
            indent=2,
            ensure_ascii=False,
            default=str,
        )

    lines = [
        "# ELEVYN.LOG Evidence Report",
        "",
        f"Generated: {generated_at}",
        "",
        "## Summary",
        "",
        "| Severity | Status | Title | Source |",
        "| --- | --- | --- | --- |",
    ]
    if findings:
        for finding in findings:
            lines.append(
                "| {} | {} | {} | {} |".format(
                    _md_cell(finding.get("severity")),
                    _md_cell(finding.get("status")),
                    _md_cell(finding.get("title")),
                    _md_cell(finding.get("source_tool")),
                )
            )
    else:
        lines.append("| — | — | No findings matched the filters | — |")
    lines.append("")
    for finding in findings:
        lines.extend(_render_finding_markdown(finding, include_summary=False))
    return "\n".join(lines).rstrip() + "\n"


# ---------------------------------------------------------------------------
# Exploration graph
# ---------------------------------------------------------------------------


def _node_from_row(row: Any) -> Optional[dict]:
    result = _row_to_dict(row)
    if result is None:
        return None
    result["data"] = _parse_json(result.get("data"), {})
    return result


def get_node(node_id: int) -> Optional[dict]:
    conn = get_connection()
    row = conn.execute(
        "SELECT * FROM exploration_nodes WHERE id = ?", (node_id,)
    ).fetchone()
    return _node_from_row(row)


def upsert_node(
    run_id: str,
    node_type: str,
    title: str,
    key: str = "",
    summary: str = "",
    data: Optional[Dict[str, Any]] = None,
    parent_id: Optional[int] = None,
    status: str = "open",
) -> dict:
    clean_run = str(run_id or "").strip()
    if not clean_run:
        raise EvidenceError("run_id is required.", code="invalid_input")
    clean_type = _validate_choice(node_type, NODE_TYPES, "node_type")
    clean_title = str(title or "").strip()
    if not clean_title:
        raise EvidenceError("Node title is required.", code="invalid_input")
    clean_key = str(key or "").strip()
    clean_summary = str(summary or "")
    clean_status = str(status or "open").strip() or "open"
    if data is None:
        clean_data: Dict[str, Any] = {}
    elif isinstance(data, dict):
        clean_data = data
    else:
        raise EvidenceError("Node data must be a JSON object.", code="invalid_input")

    if parent_id is not None:
        try:
            parent_id_int = int(parent_id)
        except (TypeError, ValueError):
            raise EvidenceError("parent_id must be an integer.", code="invalid_input")
        conn = get_connection()
        parent_row = conn.execute(
            "SELECT id, run_id FROM exploration_nodes WHERE id = ?",
            (parent_id_int,),
        ).fetchone()
        if parent_row is None:
            raise EvidenceError("Parent node not found.", code="not_found", status_code=404)
        if parent_row["run_id"] != clean_run:
            raise EvidenceError(
                "Parent node belongs to a different run.", code="invalid_input"
            )
        parent_id = parent_id_int

    now = _utc_now()
    conn = get_connection()
    existing_row = None
    if clean_key:
        existing_row = conn.execute(
            """
            SELECT * FROM exploration_nodes
            WHERE run_id = ? AND node_type = ? AND key = ?
            """,
            (clean_run, clean_type, clean_key),
        ).fetchone()

    if existing_row is not None:
        node_id = int(existing_row["id"])
        effective_parent = parent_id if parent_id is not None else existing_row["parent_id"]
        with transaction() as txn:
            txn.execute(
                """
                UPDATE exploration_nodes
                SET title = ?, summary = ?, data = ?, parent_id = ?,
                    status = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    clean_title,
                    clean_summary,
                    json.dumps(clean_data),
                    effective_parent,
                    clean_status,
                    now,
                    node_id,
                ),
            )
    else:
        with transaction() as txn:
            cur = txn.execute(
                """
                INSERT INTO exploration_nodes
                (run_id, parent_id, node_type, key, title, summary, data,
                 status, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    clean_run,
                    parent_id,
                    clean_type,
                    clean_key,
                    clean_title,
                    clean_summary,
                    json.dumps(clean_data),
                    clean_status,
                    now,
                    now,
                ),
            )
            node_id = int(cur.lastrowid)
    return get_node(node_id)  # type: ignore[return-value]


def list_nodes(run_id: str, node_type: Optional[str] = None) -> List[dict]:
    conditions = ["run_id = ?"]
    params: List[Any] = [run_id]
    if node_type is not None and str(node_type).strip():
        clean_type = _validate_choice(node_type, NODE_TYPES, "node_type")
        conditions.append("node_type = ?")
        params.append(clean_type)
    conn = get_connection()
    rows = conn.execute(
        f"""
        SELECT * FROM exploration_nodes
        WHERE {' AND '.join(conditions)}
        ORDER BY id ASC
        """,
        params,
    ).fetchall()
    return [_node_from_row(row) for row in rows]


def get_graph(run_id: str) -> dict:
    nodes = list_nodes(run_id)
    counts = {node_type: 0 for node_type in NODE_TYPES}
    for node in nodes:
        node_type = node.get("node_type")
        if node_type in counts:
            counts[node_type] += 1
    edges = [
        {"source": node["parent_id"], "target": node["id"]}
        for node in nodes
        if node.get("parent_id") is not None
    ]
    return {
        "run_id": run_id,
        "nodes": nodes,
        "edges": edges,
        "counts": counts,
    }
