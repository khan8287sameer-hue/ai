"""OSINT Intelligence Centre API routes.

Provides investigation management, entity/relationship tracking, observation
collection, evidence storage, provider configuration, and monitoring for
passive OSINT intelligence gathering. All operations are local-first,
approval-gated for active validation, and provenance-aware.
"""

from __future__ import annotations

import hashlib
import json
import uuid
from typing import Any, Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.config import settings
from app.db import repositories

router = APIRouter()

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _http_error(status_code: int, message: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={"detail": message, "type": code},
    )


def _now_iso() -> str:
    from datetime import datetime, timezone

    return datetime.now(timezone.utc).replace(tzinfo=None).isoformat()


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _parse_json_list(value: Any, default: Optional[list] = None) -> list:
    if value is None:
        return default if default is not None else []
    if isinstance(value, list):
        return value
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
            if isinstance(parsed, list):
                return parsed
        except json.JSONDecodeError:
            pass
    return default if default is not None else []


_JSON_COLUMN_TYPES = {
    "scope_definition": list,
    "tags": list,
    "metadata": dict,
    "evidence": dict,
    "related_entities": list,
    "collectors": list,
}


def _row_to_dict(row) -> dict:
    if row is None:
        return {}
    data = {key: row[key] for key in row.keys()}
    for field, expected_type in _JSON_COLUMN_TYPES.items():
        value = data.get(field)
        if isinstance(value, str):
            try:
                parsed = json.loads(value)
            except (json.JSONDecodeError, TypeError):
                continue
            if isinstance(parsed, expected_type):
                data[field] = parsed
    return data


# ---------------------------------------------------------------------------
# Pydantic models
# ---------------------------------------------------------------------------


class InvestigationCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    description: str = Field(default="")
    investigation_type: str = Field(default="passive")
    target: str = Field(..., min_length=1)
    target_type: str = Field(default="domain")
    authorization_status: str = Field(default="pending")
    scope_definition: list[str] = Field(default_factory=list)
    collection_mode: str = Field(default="passive")
    owner: str = Field(default="user")
    tags: list[str] = Field(default_factory=list)


class InvestigationUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    investigation_type: Optional[str] = None
    target: Optional[str] = None
    target_type: Optional[str] = None
    authorization_status: Optional[str] = None
    scope_definition: Optional[list[str]] = None
    collection_mode: Optional[str] = None
    status: Optional[str] = None
    owner: Optional[str] = None
    tags: Optional[list[str]] = None


class CollectionJobCreate(BaseModel):
    investigation_id: str
    collector_name: str = Field(..., min_length=1)
    collector_version: str = Field(default="")
    target: str = Field(..., min_length=1)
    target_type: str = Field(default="domain")
    collection_mode: str = Field(default="passive")
    authorization_required: bool = Field(default=True)


class EntityCreate(BaseModel):
    investigation_id: str
    entity_type: str
    entity_value: str = Field(..., min_length=1)
    normalized_value: str = Field(default="")
    metadata: dict[str, Any] = Field(default_factory=dict)


class RelationshipCreate(BaseModel):
    investigation_id: str
    source_entity_id: int
    target_entity_id: int
    relationship_type: str = Field(default="associated_with")
    evidence: dict[str, Any] = Field(default_factory=dict)
    confidence: str = Field(default="medium")
    source: str = Field(default="")


class ObservationCreate(BaseModel):
    investigation_id: str
    collection_job_id: Optional[int] = None
    entity_id: Optional[int] = None
    observation_type: str = Field(default="raw")
    raw_observation: str = Field(default="")
    normalized_observation: str = Field(default="")
    source: str = Field(default="")
    source_url: str = Field(default="")
    collector_name: str = Field(default="")
    collector_version: str = Field(default="")
    confidence: str = Field(default="medium")
    verification_status: str = Field(default="unverified")
    evidence_hash: str = Field(default="")


class EvidenceCreate(BaseModel):
    investigation_id: str
    observation_id: Optional[int] = None
    evidence_type: str = Field(default="record")
    original_observation: str = Field(default="")
    normalized_observation: str = Field(default="")
    file_path: str = Field(default="")
    source_url: str = Field(default="")
    collector_name: str = Field(default="")
    tags: list[str] = Field(default_factory=list)
    confidence: str = Field(default="medium")
    verification_state: str = Field(default="unverified")
    related_entities: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class MonitoringRuleCreate(BaseModel):
    investigation_id: str
    name: str = Field(..., min_length=1)
    target: str = Field(..., min_length=1)
    target_type: str = Field(default="domain")
    schedule_cron: str = Field(default="0 */6 * * *")
    collectors: list[str] = Field(default_factory=list)
    change_detection: bool = Field(default=True)
    notification_enabled: bool = Field(default=False)


class ProviderConfigCreate(BaseModel):
    provider_name: str = Field(..., min_length=1)
    provider_type: str = Field(default="passive")
    base_url: str = Field(default="")
    api_key_secret_name: str = Field(default="")
    rate_limit_per_minute: int = Field(default=60, ge=1)
    timeout_seconds: int = Field(default=30, ge=1)


# ---------------------------------------------------------------------------
# Investigations
# ---------------------------------------------------------------------------


@router.get("/osint/investigations", summary="List OSINT investigations")
def list_investigations(
    status: Optional[str] = Query(None),
    target_type: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    """List investigations with optional filters."""
    conn = repositories.get_connection()
    query = "SELECT * FROM osint_investigations WHERE 1=1"
    params: list[Any] = []
    if status:
        query += " AND status = ?"
        params.append(status)
    if target_type:
        query += " AND target_type = ?"
        params.append(target_type)
    query += " ORDER BY updated_at DESC LIMIT ? OFFSET ?"
    params.extend([limit, offset])
    rows = conn.execute(query, params).fetchall()
    total = conn.execute(
        "SELECT COUNT(*) FROM osint_investigations WHERE 1=1"
        + (" AND status = ?" if status else "")
        + (" AND target_type = ?" if target_type else ""),
        params[:-2] if params else [],
    ).fetchone()[0]
    return {
        "investigations": [_row_to_dict(r) for r in rows],
        "total": total,
    }


@router.post("/osint/investigations", status_code=status.HTTP_201_CREATED, summary="Create an OSINT investigation")
def create_investigation(payload: InvestigationCreate) -> dict[str, Any]:
    """Create a new OSINT investigation. Passive by default; active requires
    explicit authorization."""
    inv_id = str(uuid.uuid4())
    now = _now_iso()
    conn = repositories.get_connection()
    try:
        conn.execute(
            """
            INSERT INTO osint_investigations
            (id, name, description, investigation_type, target, target_type,
             authorization_status, scope_definition, collection_mode, owner,
             tags, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                inv_id,
                payload.name,
                payload.description,
                payload.investigation_type,
                payload.target,
                payload.target_type,
                payload.authorization_status,
                json.dumps(payload.scope_definition),
                payload.collection_mode,
                payload.owner,
                json.dumps(payload.tags),
                now,
                now,
            ),
        )
        conn.commit()
    except Exception as exc:
        raise _http_error(400, str(exc), "create_failed")
    return _row_to_dict(
        conn.execute(
            "SELECT * FROM osint_investigations WHERE id = ?", (inv_id,)
        ).fetchone()
    )


@router.get("/osint/investigations/{inv_id}", summary="Get an OSINT investigation")
def get_investigation(inv_id: str) -> dict[str, Any]:
    conn = repositories.get_connection()
    row = conn.execute(
        "SELECT * FROM osint_investigations WHERE id = ?", (inv_id,)
    ).fetchone()
    if row is None:
        raise _http_error(404, "Investigation not found", "not_found")
    return _row_to_dict(row)


@router.patch("/osint/investigations/{inv_id}", summary="Update an OSINT investigation")
def update_investigation(inv_id: str, payload: InvestigationUpdate) -> dict[str, Any]:
    conn = repositories.get_connection()
    row = conn.execute(
        "SELECT * FROM osint_investigations WHERE id = ?", (inv_id,)
    ).fetchone()
    if row is None:
        raise _http_error(404, "Investigation not found", "not_found")
    updates: list[str] = []
    params: list[Any] = []
    for field in (
        "name",
        "description",
        "investigation_type",
        "target",
        "target_type",
        "authorization_status",
        "collection_mode",
        "owner",
        "status",
    ):
        val = getattr(payload, field)
        if val is not None:
            updates.append(f"{field} = ?")
            params.append(val)
    if payload.scope_definition is not None:
        updates.append("scope_definition = ?")
        params.append(json.dumps(payload.scope_definition))
    if payload.tags is not None:
        updates.append("tags = ?")
        params.append(json.dumps(payload.tags))
    if not updates:
        raise _http_error(400, "No fields to update", "no_fields")
    updates.append("updated_at = ?")
    params.append(_now_iso())
    params.append(inv_id)
    conn.execute(
        f"UPDATE osint_investigations SET {', '.join(updates)} WHERE id = ?",
        params,
    )
    conn.commit()
    return _row_to_dict(
        conn.execute(
            "SELECT * FROM osint_investigations WHERE id = ?", (inv_id,)
        ).fetchone()
    )


@router.delete("/osint/investigations/{inv_id}", summary="Delete an OSINT investigation")
def delete_investigation(inv_id: str) -> dict[str, Any]:
    """Delete investigation metadata only; source files and unrelated data are
    preserved."""
    conn = repositories.get_connection()
    row = conn.execute(
        "SELECT id FROM osint_investigations WHERE id = ?", (inv_id,)
    ).fetchone()
    if row is None:
        raise _http_error(404, "Investigation not found", "not_found")
    conn.execute("DELETE FROM osint_investigations WHERE id = ?", (inv_id,))
    conn.commit()
    return {"deleted": True, "id": inv_id}


# ---------------------------------------------------------------------------
# Collection Jobs
# ---------------------------------------------------------------------------


@router.get("/osint/collection-jobs", summary="List collection jobs")
def list_collection_jobs(
    investigation_id: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    conn = repositories.get_connection()
    query = "SELECT * FROM osint_collection_jobs WHERE 1=1"
    params: list[Any] = []
    if investigation_id:
        query += " AND investigation_id = ?"
        params.append(investigation_id)
    if status:
        query += " AND status = ?"
        params.append(status)
    query += " ORDER BY created_at DESC LIMIT ? OFFSET ?"
    params.extend([limit, offset])
    rows = conn.execute(query, params).fetchall()
    return {"jobs": [_row_to_dict(r) for r in rows], "total": len(rows)}


@router.post("/osint/collection-jobs", status_code=status.HTTP_201_CREATED, summary="Create a collection job")
def create_collection_job(payload: CollectionJobCreate) -> dict[str, Any]:
    """Create a collection job. Active collection requires explicit
    authorization; passive jobs are created as pending."""
    now = _now_iso()
    conn = repositories.get_connection()
    # Verify investigation exists
    inv = conn.execute(
        "SELECT id, authorization_status, collection_mode FROM osint_investigations WHERE id = ?",
        (payload.investigation_id,),
    ).fetchone()
    if inv is None:
        raise _http_error(404, "Investigation not found", "not_found")
    # Active mode requires authorization
    status_val = "pending"
    if payload.collection_mode == "authorized_active":
        if inv["authorization_status"] != "authorized":
            status_val = "authorized"  # awaiting explicit human approval
        else:
            status_val = "pending"
    conn.execute(
        """
        INSERT INTO osint_collection_jobs
        (investigation_id, collector_name, collector_version, target,
         target_type, collection_mode, status, authorization_required,
         authorization_granted, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            payload.investigation_id,
            payload.collector_name,
            payload.collector_version,
            payload.target,
            payload.target_type,
            payload.collection_mode,
            status_val,
            1 if payload.authorization_required else 0,
            0,
            now,
            now,
        ),
    )
    conn.commit()
    row = conn.execute(
        "SELECT * FROM osint_collection_jobs WHERE id = ?",
        (conn.execute("SELECT last_insert_rowid()").fetchone()[0],),
    ).fetchone()
    return _row_to_dict(row)


@router.post(
    "/osint/collection-jobs/{job_id}/authorize",
    summary="Authorize a collection job",
)
def authorize_collection_job(job_id: int) -> dict[str, Any]:
    """Mark a collection job as authorized for active execution. Only passive
    collection runs automatically; active requires human approval via the
    approval gateway."""
    conn = repositories.get_connection()
    row = conn.execute(
        "SELECT * FROM osint_collection_jobs WHERE id = ?", (job_id,)
    ).fetchone()
    if row is None:
        raise _http_error(404, "Collection job not found", "not_found")
    if row["collection_mode"] != "authorized_active":
        raise _http_error(400, "Job does not require active authorization", "not_active_mode")
    conn.execute(
        "UPDATE osint_collection_jobs SET authorization_granted = 1, status = 'pending', updated_at = ? WHERE id = ?",
        (_now_iso(), job_id),
    )
    conn.commit()
    return _row_to_dict(
        conn.execute(
            "SELECT * FROM osint_collection_jobs WHERE id = ?", (job_id,)
        ).fetchone()
    )


# ---------------------------------------------------------------------------
# Entities
# ---------------------------------------------------------------------------


@router.get("/osint/entities", summary="List OSINT entities")
def list_entities(
    investigation_id: Optional[str] = Query(None),
    entity_type: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    conn = repositories.get_connection()
    query = "SELECT * FROM osint_entities WHERE 1=1"
    params: list[Any] = []
    if investigation_id:
        query += " AND investigation_id = ?"
        params.append(investigation_id)
    if entity_type:
        query += " AND entity_type = ?"
        params.append(entity_type)
    query += " ORDER BY last_seen DESC LIMIT ? OFFSET ?"
    params.extend([limit, offset])
    rows = conn.execute(query, params).fetchall()
    return {"entities": [_row_to_dict(r) for r in rows], "total": len(rows)}


@router.post("/osint/entities", status_code=status.HTTP_201_CREATED, summary="Create an OSINT entity")
def create_entity(payload: EntityCreate) -> dict[str, Any]:
    conn = repositories.get_connection()
    inv = conn.execute(
        "SELECT id FROM osint_investigations WHERE id = ?", (payload.investigation_id,)
    ).fetchone()
    if inv is None:
        raise _http_error(404, "Investigation not found", "not_found")
    normalized = payload.normalized_value or payload.entity_value.lower().strip()
    now = _now_iso()
    try:
        conn.execute(
            """
            INSERT INTO osint_entities
            (investigation_id, entity_type, entity_value, normalized_value,
             metadata, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.investigation_id,
                payload.entity_type,
                payload.entity_value,
                normalized,
                json.dumps(payload.metadata),
                now,
                now,
            ),
        )
        conn.commit()
    except Exception as exc:
        if "UNIQUE" in str(exc):
            raise _http_error(409, "Entity already exists", "duplicate_entity")
        raise _http_error(400, str(exc), "create_failed")
    row = conn.execute(
        "SELECT * FROM osint_entities WHERE id = ?",
        (conn.execute("SELECT last_insert_rowid()").fetchone()[0],),
    ).fetchone()
    return _row_to_dict(row)


# ---------------------------------------------------------------------------
# Relationships
# ---------------------------------------------------------------------------


@router.get("/osint/relationships", summary="List OSINT relationships")
def list_relationships(
    investigation_id: Optional[str] = Query(None),
    source_entity_id: Optional[int] = Query(None),
    target_entity_id: Optional[int] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    conn = repositories.get_connection()
    query = "SELECT * FROM osint_relationships WHERE 1=1"
    params: list[Any] = []
    if investigation_id:
        query += " AND investigation_id = ?"
        params.append(investigation_id)
    if source_entity_id:
        query += " AND source_entity_id = ?"
        params.append(source_entity_id)
    if target_entity_id:
        query += " AND target_entity_id = ?"
        params.append(target_entity_id)
    query += " ORDER BY created_at DESC LIMIT ? OFFSET ?"
    params.extend([limit, offset])
    rows = conn.execute(query, params).fetchall()
    return {"relationships": [_row_to_dict(r) for r in rows], "total": len(rows)}


@router.post("/osint/relationships", status_code=status.HTTP_201_CREATED, summary="Create an OSINT relationship")
def create_relationship(payload: RelationshipCreate) -> dict[str, Any]:
    conn = repositories.get_connection()
    inv = conn.execute(
        "SELECT id FROM osint_investigations WHERE id = ?", (payload.investigation_id,)
    ).fetchone()
    if inv is None:
        raise _http_error(404, "Investigation not found", "not_found")
    rel_id = str(uuid.uuid4())
    now = _now_iso()
    try:
        conn.execute(
            """
            INSERT INTO osint_relationships
            (investigation_id, source_entity_id, target_entity_id,
             relationship_type, evidence, confidence, source, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.investigation_id,
                payload.source_entity_id,
                payload.target_entity_id,
                payload.relationship_type,
                json.dumps(payload.evidence),
                payload.confidence,
                payload.source,
                now,
                now,
            ),
        )
        conn.commit()
    except Exception as exc:
        if "UNIQUE" in str(exc):
            raise _http_error(409, "Relationship already exists", "duplicate_relationship")
        raise _http_error(400, str(exc), "create_failed")
    row = conn.execute(
        "SELECT * FROM osint_relationships WHERE id = ?",
        (conn.execute("SELECT last_insert_rowid()").fetchone()[0],),
    ).fetchone()
    return _row_to_dict(row)


# ---------------------------------------------------------------------------
# Observations
# ---------------------------------------------------------------------------


@router.get("/osint/observations", summary="List OSINT observations")
def list_observations(
    investigation_id: Optional[str] = Query(None),
    entity_id: Optional[int] = Query(None),
    source: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    conn = repositories.get_connection()
    query = "SELECT * FROM osint_observations WHERE 1=1"
    params: list[Any] = []
    if investigation_id:
        query += " AND investigation_id = ?"
        params.append(investigation_id)
    if entity_id:
        query += " AND entity_id = ?"
        params.append(entity_id)
    if source:
        query += " AND source = ?"
        params.append(source)
    query += " ORDER BY created_at DESC LIMIT ? OFFSET ?"
    params.extend([limit, offset])
    rows = conn.execute(query, params).fetchall()
    return {"observations": [_row_to_dict(r) for r in rows], "total": len(rows)}


@router.post("/osint/observations", status_code=status.HTTP_201_CREATED, summary="Create an OSINT observation")
def create_observation(payload: ObservationCreate) -> dict[str, Any]:
    conn = repositories.get_connection()
    inv = conn.execute(
        "SELECT id FROM osint_investigations WHERE id = ?", (payload.investigation_id,)
    ).fetchone()
    if inv is None:
        raise _http_error(404, "Investigation not found", "not_found")
    obs_id = str(uuid.uuid4())
    now = _now_iso()
    evidence_hash = _sha256(payload.raw_observation + payload.source + _now_iso())
    conn.execute(
        """
        INSERT INTO osint_observations
        (investigation_id, collection_job_id, entity_id, observation_type,
         raw_observation, normalized_observation, source, source_url,
          collector_name, collector_version, confidence, verification_status,
          evidence_hash, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            payload.investigation_id,
            payload.collection_job_id,
            payload.entity_id,
            payload.observation_type,
            payload.raw_observation,
            payload.normalized_observation,
            payload.source,
            payload.source_url,
            payload.collector_name,
            payload.collector_version,
            payload.confidence,
            payload.verification_status,
            evidence_hash,
            now,
            now,
        ),
    )
    conn.commit()
    row = conn.execute(
        "SELECT * FROM osint_observations WHERE id = ?",
        (conn.execute("SELECT last_insert_rowid()").fetchone()[0],),
    ).fetchone()
    return _row_to_dict(row)


# ---------------------------------------------------------------------------
# Evidence
# ---------------------------------------------------------------------------


@router.get("/osint/evidence", summary="List OSINT evidence items")
def list_evidence(
    investigation_id: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    conn = repositories.get_connection()
    query = "SELECT * FROM osint_evidence_items WHERE 1=1"
    params: list[Any] = []
    if investigation_id:
        query += " AND investigation_id = ?"
        params.append(investigation_id)
    query += " ORDER BY created_at DESC LIMIT ? OFFSET ?"
    params.extend([limit, offset])
    rows = conn.execute(query, params).fetchall()
    return {"evidence": [_row_to_dict(r) for r in rows], "total": len(rows)}


@router.post("/osint/evidence", status_code=status.HTTP_201_CREATED, summary="Create an OSINT evidence item")
def create_evidence(payload: EvidenceCreate) -> dict[str, Any]:
    conn = repositories.get_connection()
    inv = conn.execute(
        "SELECT id FROM osint_investigations WHERE id = ?", (payload.investigation_id,)
    ).fetchone()
    if inv is None:
        raise _http_error(404, "Investigation not found", "not_found")
    now = _now_iso()
    content_hash = _sha256(
        (payload.original_observation + payload.source_url + payload.collector_name + now)
    )
    conn.execute(
        """
        INSERT INTO osint_evidence_items
        (investigation_id, observation_id, evidence_type,
         original_observation, normalized_observation, file_path, source_url,
         content_hash, collected_at, collector_name, tags, confidence,
         verification_state, related_entities, metadata, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            payload.investigation_id,
            payload.observation_id,
            payload.evidence_type,
            payload.original_observation,
            payload.normalized_observation,
            payload.file_path,
            payload.source_url,
            content_hash,
            now,
            payload.collector_name,
            json.dumps(payload.tags),
            payload.confidence,
            payload.verification_state,
            json.dumps(payload.related_entities),
            json.dumps(payload.metadata),
            now,
            now,
        ),
    )
    conn.commit()
    row = conn.execute(
        "SELECT * FROM osint_evidence_items WHERE id = ?",
        (conn.execute("SELECT last_insert_rowid()").fetchone()[0],),
    ).fetchone()
    return _row_to_dict(row)


# ---------------------------------------------------------------------------
# Provider configs
# ---------------------------------------------------------------------------


@router.get("/osint/provider-configs", summary="List OSINT provider configurations")
def list_provider_configs() -> dict[str, Any]:
    conn = repositories.get_connection()
    rows = conn.execute(
        "SELECT * FROM osint_provider_configs ORDER BY provider_name"
    ).fetchall()
    return {"providers": [_row_to_dict(r) for r in rows], "total": len(rows)}


@router.post("/osint/provider-configs", status_code=status.HTTP_201_CREATED, summary="Create an OSINT provider config")
def create_provider_config(payload: ProviderConfigCreate) -> dict[str, Any]:
    conn = repositories.get_connection()
    now = _now_iso()
    try:
        conn.execute(
            """
            INSERT INTO osint_provider_configs
            (provider_name, provider_type, base_url, api_key_secret_name,
             rate_limit_per_minute, timeout_seconds, enabled, health_status,
             created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.provider_name,
                payload.provider_type,
                payload.base_url,
                payload.api_key_secret_name,
                payload.rate_limit_per_minute,
                payload.timeout_seconds,
                1,
                "unknown",
                now,
                now,
            ),
        )
        conn.commit()
    except Exception as exc:
        if "UNIQUE" in str(exc):
            raise _http_error(409, "Provider already exists", "duplicate_provider")
        raise _http_error(400, str(exc), "create_failed")
    return _row_to_dict(
        conn.execute(
            "SELECT * FROM osint_provider_configs WHERE provider_name = ?",
            (payload.provider_name,),
        ).fetchone()
    )


# ---------------------------------------------------------------------------
# Audit events
# ---------------------------------------------------------------------------


@router.get("/osint/audit-events", summary="List OSINT audit events")
def list_audit_events(
    investigation_id: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    conn = repositories.get_connection()
    query = "SELECT * FROM osint_audit_events WHERE 1=1"
    params: list[Any] = []
    if investigation_id:
        query += " AND investigation_id = ?"
        params.append(investigation_id)
    query += " ORDER BY created_at DESC LIMIT ? OFFSET ?"
    params.extend([limit, offset])
    rows = conn.execute(query, params).fetchall()
    return {"events": [_row_to_dict(r) for r in rows], "total": len(rows)}


@router.post("/osint/audit-events", status_code=status.HTTP_201_CREATED, summary="Log an OSINT audit event")
def log_audit_event(
    investigation_id: Optional[str] = None,
    actor: str = Query("user"),
    action_type: str = Query(..., min_length=1),
    target_type: str = Query(""),
    target_value: str = Query(""),
    decision: str = Query("allow"),
    reasons: str = Query("[]"),
    metadata: str = Query("{}"),
) -> dict[str, Any]:
    now = _now_iso()
    conn = repositories.get_connection()
    conn.execute(
        """
        INSERT INTO osint_audit_events
        (investigation_id, actor, action_type, target_type, target_value,
         decision, reasons, metadata, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            investigation_id,
            actor,
            action_type,
            target_type,
            target_value,
            decision,
            reasons,
            metadata,
            now,
        ),
    )
    conn.commit()
    row = conn.execute(
        "SELECT * FROM osint_audit_events WHERE id = ?",
        (conn.execute("SELECT last_insert_rowid()").fetchone()[0],),
    ).fetchone()
    return _row_to_dict(row)


# ---------------------------------------------------------------------------
# Dashboard summary
# ---------------------------------------------------------------------------


@router.get("/osint/dashboard", summary="OSINT dashboard summary")
def get_osint_dashboard() -> dict[str, Any]:
    conn = repositories.get_connection()
    total_inv = conn.execute(
        "SELECT COUNT(*) FROM osint_investigations"
    ).fetchone()[0]
    active_inv = conn.execute(
        "SELECT COUNT(*) FROM osint_investigations WHERE status = 'active'"
    ).fetchone()[0]
    total_entities = conn.execute(
        "SELECT COUNT(*) FROM osint_entities"
    ).fetchone()[0]
    total_observations = conn.execute(
        "SELECT COUNT(*) FROM osint_observations"
    ).fetchone()[0]
    total_evidence = conn.execute(
        "SELECT COUNT(*) FROM osint_evidence_items"
    ).fetchone()[0]
    pending_jobs = conn.execute(
        "SELECT COUNT(*) FROM osint_collection_jobs WHERE status IN ('pending', 'authorized', 'running')"
    ).fetchone()[0]
    return {
        "total_investigations": total_inv,
        "active_investigations": active_inv,
        "total_entities": total_entities,
        "total_observations": total_observations,
        "total_evidence": total_evidence,
        "pending_collection_jobs": pending_jobs,
    }
