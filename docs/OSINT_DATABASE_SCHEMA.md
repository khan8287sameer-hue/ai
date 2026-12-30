# ELEVYN.LOG — OSINT Database Schema

**Date:** 2026-12-30
**Schema version:** 20 (`osint_intelligence_centre`)
**Migrations:** idempotent `CREATE TABLE IF NOT EXISTS` via `backend/app/db/migrations.py`

All timestamps are UTC ISO-8601 text. Foreign keys are enforced
(`PRAGMA foreign_keys=ON` in `app/db/session.py`). JSON columns store text and
are parsed by the frontend client (`frontend/src/lib/osint.ts`).

## Tables

### osint_investigations
| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | UUID |
| name, description | TEXT | |
| investigation_type | TEXT | `passive` \| `authorized_active` |
| target, target_type | TEXT | target_type: domain/ip/asn/organization/repository/url/certificate_fingerprint/hash_ioc |
| authorization_status | TEXT | pending/authorized/revoked/expired (default pending) |
| scope_definition | TEXT JSON | list of authorized scope entries |
| collection_mode | TEXT | passive/authorized_active |
| status | TEXT | draft/active/paused/completed/archived/cancelled |
| owner, tags | TEXT | tags is JSON list |
| created_at, updated_at, archived_at, completed_at | TEXT | |

### osint_collection_jobs
| Column | Type | Notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| investigation_id | TEXT FK → osint_investigations (CASCADE) | |
| collector_name, collector_version | TEXT | |
| target, target_type | TEXT | |
| collection_mode | TEXT | |
| status | TEXT | pending/authorized/running/completed/failed/cancelled/skipped |
| authorization_required, authorization_granted | INTEGER 0/1 | gate for active mode |
| authorization_id | INTEGER NULL | future link to terminal_approvals |
| error, result_count | TEXT/INTEGER | |
| started_at, completed_at, created_at, updated_at | TEXT | |

### osint_entities
Unique per `(investigation_id, entity_type, normalized_value)`.
entity_type ∈ domain/subdomain/ip/asn/organization/repository/certificate/url/ioc/technology/public_source.
`is_active` 0/1, `metadata` JSON, first_seen/last_seen + created_at/updated_at.

### osint_relationships
Unique per `(investigation_id, source_entity_id, target_entity_id, relationship_type)`.
Stores `evidence` JSON, `confidence` (low/medium/high), and `source`
(provenance reference). Both entity FKs cascade on entity delete.

### osint_observations
Raw + normalized observation text, `source`, `source_url`, collector name/version,
confidence, verification_status (unverified/verified/false_positive/conflicting),
`evidence_hash` (SHA-256), collection_job_id + entity_id FKs (SET NULL).

### osint_evidence_items
Investigation-scoped evidence vault rows: original/normalized observation,
`content_hash` SHA-256, `source_url`, `file_path`, tags JSON, confidence,
verification_state, related_entities JSON, metadata JSON,
collected_at + created_at/updated_at.

### osint_monitoring_rules / osint_monitoring_events
Scheduled monitoring configuration (cron text, collectors JSON, change detection
and notification flags, last/next run) and detected-change events.
Rules are stored; the background scheduler is not yet wired (see limitations).

### osint_provider_configs
Provider registry: unique `provider_name`, provider_type
(passive/active/threat_intel/certificate_transparency), base_url,
`api_key_secret_name` (vault reference only — never the key), rate limit,
timeout, enabled flag, health_status, usage_count.

### osint_audit_events
Append-only audit trail: actor, action_type, target_type/value, decision
(allow/deny/require_approval), reasons JSON, metadata JSON.

## Indexes
20 indexes covering investigation status/target/type/created_at, job
investigation/status, entity investigation + (type, normalized_value),
relationship investigation/source/target, observation investigation/entity/source,
evidence investigation, monitoring rule investigation/enabled, monitoring event
rule, provider enabled, audit investigation.

## Migration Notes
- Existing databases at v19 migrate to v20 by applying the idempotent CREATE
  statements; no existing tables are altered or dropped.
- Live DB backup was taken before Power Pack work
  (`backend/workspace/backups/elevyn_backup_pre_powerpack_20261229.db`).
