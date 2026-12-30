# ELEVYN.LOG — OSINT API Reference

**Base URL:** `http://127.0.0.1:8000` (loopback only)
**Prefix:** `/api/osint`
**Errors:** `{"detail": {"detail": "<message>", "type": "<code>"}}`
**Auth:** none (local-only; protected by loopback Origin/Host guard + CORS)

## Investigations

| Method | Path | Description |
|---|---|---|
| GET | `/api/osint/investigations?status=&target_type=&limit=50&offset=0` | List → `{investigations, total}` |
| POST | `/api/osint/investigations` | Create (201). Body: `{name, description?, investigation_type?, target, target_type?, authorization_status?, scope_definition?, collection_mode?, owner?, tags?}` |
| GET | `/api/osint/investigations/{id}` | Get one (404 if missing) |
| PATCH | `/api/osint/investigations/{id}` | Update provided fields (400 if none) |
| DELETE | `/api/osint/investigations/{id}` | Deletes metadata only → `{deleted: true, id}` |

## Collection Jobs

| Method | Path | Description |
|---|---|---|
| GET | `/api/osint/collection-jobs?investigation_id=&status=&limit=&offset=` | List → `{jobs, total}` |
| POST | `/api/osint/collection-jobs` | Create (201). Active mode on an unauthorized investigation is parked in status `authorized` with `authorization_granted = 0` |
| POST | `/api/osint/collection-jobs/{id}/authorize` | Grant active authorization. Rejects passive jobs (400) |

## Entities / Relationships

| Method | Path | Description |
|---|---|---|
| GET | `/api/osint/entities?investigation_id=&entity_type=&limit=&offset=` | List → `{entities, total}` |
| POST | `/api/osint/entities` | Create (201); duplicate `(investigation,type,normalized)` → 409 |
| GET | `/api/osint/relationships?investigation_id=&source_entity_id=&target_entity_id=&limit=&offset=` | List → `{relationships, total}` |
| POST | `/api/osint/relationships` | Create (201); duplicate edge → 409 |

## Observations / Evidence

| Method | Path | Description |
|---|---|---|
| GET | `/api/osint/observations?investigation_id=&entity_id=&source=&limit=&offset=` | List → `{observations, total}` |
| POST | `/api/osint/observations` | Create (201); server computes `evidence_hash` (SHA-256) |
| GET | `/api/osint/evidence?investigation_id=&limit=&offset=` | List → `{evidence, total}` |
| POST | `/api/osint/evidence` | Create (201); server computes `content_hash` (SHA-256) |

## Providers / Audit / Dashboard

| Method | Path | Description |
|---|---|---|
| GET | `/api/osint/provider-configs` | List → `{providers, total}` (secret names only, never keys) |
| POST | `/api/osint/provider-configs` | Create (201); duplicate name → 409 |
| GET | `/api/osint/audit-events?investigation_id=&limit=&offset=` | List → `{events, total}` |
| POST | `/api/osint/audit-events?action_type=...&actor=user&decision=allow&...` | Append audit event (201) |
| GET | `/api/osint/dashboard` | Real counts: total/active investigations, entities, observations, evidence, pending jobs |

## Response Shape Notes

- List endpoints return resource-named keys (`investigations`, `entities`, …),
  not `items`. The frontend client (`frontend/src/lib/osint.ts`) normalizes them
  to `{items, total}` and parses JSON-string columns (`tags`,
  `scope_definition`, `metadata`, `evidence`, `reasons`,
  `related_entities`) into arrays/objects.
- IDs: investigations use UUID TEXT PKs; entities, relationships, observations,
  evidence, jobs, providers and audit events use INTEGER AUTOINCREMENT PKs.
