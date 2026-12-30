/**
 * API client helpers for the OSINT Intelligence Centre.
 * All requests go to the local backend (loopback only).
 */

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

export interface Investigation {
  id: string;
  name: string;
  description: string;
  investigation_type: "passive" | "authorized_active";
  target: string;
  target_type: string;
  authorization_status: string;
  scope_definition: string[];
  collection_mode: "passive" | "authorized_active";
  status: string;
  owner: string;
  tags: string[];
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  completed_at: string | null;
}

export interface InvestigationCreate {
  name: string;
  description?: string;
  investigation_type?: "passive" | "authorized_active";
  target: string;
  target_type?: string;
  authorization_status?: string;
  scope_definition?: string[];
  collection_mode?: "passive" | "authorized_active";
  owner?: string;
  tags?: string[];
}

export interface InvestigationUpdate {
  name?: string;
  description?: string;
  investigation_type?: string;
  target?: string;
  target_type?: string;
  authorization_status?: string;
  scope_definition?: string[];
  collection_mode?: string;
  status?: string;
  owner?: string;
  tags?: string[];
}

export interface Entity {
  id: number;
  investigation_id: string;
  entity_type: string;
  entity_value: string;
  normalized_value: string;
  first_seen: string;
  last_seen: string;
  is_active: boolean;
  metadata: Record<string, unknown>;
}

export interface EntityCreate {
  investigation_id: string;
  entity_type: string;
  entity_value: string;
  normalized_value?: string;
  metadata?: Record<string, unknown>;
}

export interface Relationship {
  id: number;
  investigation_id: string;
  source_entity_id: number;
  target_entity_id: number;
  relationship_type: string;
  evidence: Record<string, unknown>;
  confidence: string;
  source: string;
  created_at: string;
}

export interface RelationshipCreate {
  investigation_id: string;
  source_entity_id: number;
  target_entity_id: number;
  relationship_type?: string;
  evidence?: Record<string, unknown>;
  confidence?: string;
  source?: string;
}

export interface Observation {
  id: string;
  investigation_id: string;
  collection_job_id: number | null;
  entity_id: number | null;
  observation_type: string;
  raw_observation: string;
  normalized_observation: string;
  source: string;
  source_url: string;
  collector_name: string;
  collector_version: string;
  confidence: string;
  verification_status: string;
  evidence_hash: string;
  created_at: string;
  updated_at: string;
}

export interface ObservationCreate {
  investigation_id: string;
  collection_job_id?: number | null;
  entity_id?: number | null;
  observation_type?: string;
  raw_observation?: string;
  normalized_observation?: string;
  source?: string;
  source_url?: string;
  collector_name?: string;
  collector_version?: string;
  confidence?: string;
  verification_status?: string;
  evidence_hash?: string;
}

export interface EvidenceItem {
  id: string;
  investigation_id: string;
  observation_id: number | null;
  evidence_type: string;
  original_observation: string;
  normalized_observation: string;
  file_path: string;
  source_url: string;
  content_hash: string;
  collected_at: string;
  collector_name: string;
  tags: string[];
  confidence: string;
  verification_state: string;
  related_entities: string[];
  metadata: Record<string, unknown>;
}

export interface EvidenceCreate {
  investigation_id: string;
  observation_id?: number | null;
  evidence_type?: string;
  original_observation?: string;
  normalized_observation?: string;
  file_path?: string;
  source_url?: string;
  collector_name?: string;
  tags?: string[];
  confidence?: string;
  verification_state?: string;
  related_entities?: string[];
  metadata?: Record<string, unknown>;
}

export interface CollectionJob {
  id: string;
  investigation_id: string;
  collector_name: string;
  collector_version: string;
  target: string;
  target_type: string;
  collection_mode: string;
  status: string;
  authorization_required: boolean;
  authorization_granted: boolean;
  authorization_id: number | null;
  error: string;
  result_count: number;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CollectionJobCreate {
  investigation_id: string;
  collector_name: string;
  collector_version?: string;
  target: string;
  target_type?: string;
  collection_mode?: string;
  authorization_required?: boolean;
}

export interface ProviderConfig {
  id: number;
  provider_name: string;
  provider_type: string;
  base_url: string;
  api_key_secret_name: string;
  rate_limit_per_minute: number;
  timeout_seconds: number;
  enabled: boolean;
  health_status: string;
  last_checked_at: string | null;
  last_error: string;
  usage_count: number;
  created_at: string;
  updated_at: string;
}

export interface ProviderConfigCreate {
  provider_name: string;
  provider_type?: string;
  base_url?: string;
  api_key_secret_name?: string;
  rate_limit_per_minute?: number;
  timeout_seconds?: number;
}

export interface AuditEvent {
  id: string;
  investigation_id: string | null;
  actor: string;
  action_type: string;
  target_type: string;
  target_value: string;
  decision: string;
  reasons: string[];
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface OsintDashboard {
  total_investigations: number;
  active_investigations: number;
  total_entities: number;
  total_observations: number;
  total_evidence: number;
  pending_collection_jobs: number;
}

export interface ListResponse<T> {
  items: T[];
  total: number;
}

function extractErrorMessage(errorBody: unknown, fallback: string): string {
  if (errorBody && typeof errorBody === "object") {
    const body = errorBody as Record<string, unknown>;
    const detail = body.detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }
    if (detail && typeof detail === "object" && !Array.isArray(detail)) {
      const nested = (detail as Record<string, unknown>).detail;
      if (typeof nested === "string" && nested.trim()) {
        return nested;
      }
    }
    if (typeof body.message === "string" && body.message.trim()) {
      return body.message;
    }
  }
  return fallback;
}

async function readErrorBody(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => "");
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function osintRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...((options.headers as Record<string, string> | undefined) ?? {}),
  };

  const response = await fetch(`${BACKEND_URL}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorBody = await readErrorBody(response);
    throw new Error(
      extractErrorMessage(
        errorBody,
        `Request failed with status ${response.status}`
      )
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

/* ------------------------------------------------------------------ */
/* Investigations                                                     */
/* ------------------------------------------------------------------ */

export async function listOsintInvestigations(
  status?: string,
  targetType?: string,
  limit?: number,
  offset?: number
): Promise<ListResponse<Investigation>> {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (targetType) params.set("target_type", targetType);
  if (limit !== undefined) params.set("limit", String(limit));
  if (offset !== undefined) params.set("offset", String(offset));
  const query = params.toString() ? `?${params.toString()}` : "";
  const data = await osintRequest<{
    investigations?: Investigation[];
    items?: Investigation[];
    total: number;
  }>(`/api/osint/investigations${query}`);
  return {
    items: (data.investigations || data.items || []).map(normalizeInvestigation),
    total: data.total || 0,
  };
}

function asArray<T>(value: T[] | string | null | undefined): T[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function asObject(value: Record<string, unknown> | string | null | undefined): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

function normalizeInvestigation(inv: Investigation): Investigation {
  return {
    ...inv,
    scope_definition: asArray<string>(inv.scope_definition as unknown as string[] | string),
    tags: asArray<string>(inv.tags as unknown as string[] | string),
  };
}

function normalizeEntity(e: Entity): Entity {
  return {
    ...e,
    is_active: Boolean((e as { is_active?: unknown }).is_active),
    metadata: asObject(e.metadata as unknown as Record<string, unknown> | string),
  };
}

function normalizeRelationship(r: Relationship): Relationship {
  return {
    ...r,
    evidence: asObject(r.evidence as unknown as Record<string, unknown> | string),
  };
}

function normalizeEvidence(ev: EvidenceItem): EvidenceItem {
  return {
    ...ev,
    tags: asArray<string>(ev.tags as unknown as string[] | string),
    related_entities: asArray<string>(
      ev.related_entities as unknown as string[] | string
    ),
    metadata: asObject(ev.metadata as unknown as Record<string, unknown> | string),
  };
}

function normalizeAuditEvent(ev: AuditEvent): AuditEvent {
  return {
    ...ev,
    reasons: asArray<string>(ev.reasons as unknown as string[] | string),
    metadata: asObject(ev.metadata as unknown as Record<string, unknown> | string),
  };
}

export async function createOsintInvestigation(
  input: InvestigationCreate
): Promise<Investigation> {
  const inv = await osintRequest<Investigation>("/api/osint/investigations", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return normalizeInvestigation(inv);
}

export async function getOsintInvestigation(id: string): Promise<Investigation> {
  const inv = await osintRequest<Investigation>(`/api/osint/investigations/${id}`);
  return normalizeInvestigation(inv);
}

export async function updateOsintInvestigation(
  id: string,
  input: InvestigationUpdate
): Promise<Investigation> {
  return osintRequest<Investigation>(`/api/osint/investigations/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteOsintInvestigation(id: string): Promise<{
  deleted: boolean;
  id: string;
}> {
  return osintRequest<{ deleted: boolean; id: string }>(
    `/api/osint/investigations/${id}`,
    { method: "DELETE" }
  );
}

/* ------------------------------------------------------------------ */
/* Collection jobs                                                      */
/* ------------------------------------------------------------------ */

export async function listOsintCollectionJobs(
  investigationId?: string,
  status?: string,
  limit?: number,
  offset?: number
): Promise<ListResponse<CollectionJob>> {
  const params = new URLSearchParams();
  if (investigationId) params.set("investigation_id", investigationId);
  if (status) params.set("status", status);
  if (limit !== undefined) params.set("limit", String(limit));
  if (offset !== undefined) params.set("offset", String(offset));
  const query = params.toString() ? `?${params.toString()}` : "";
  const data = await osintRequest<{
    jobs?: CollectionJob[];
    items?: CollectionJob[];
    total: number;
  }>(`/api/osint/collection-jobs${query}`);
  return { items: data.jobs || data.items || [], total: data.total || 0 };
}

export async function createOsintCollectionJob(
  input: CollectionJobCreate
): Promise<CollectionJob> {
  return osintRequest<CollectionJob>("/api/osint/collection-jobs", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function authorizeOsintCollectionJob(
  jobId: number
): Promise<CollectionJob> {
  return osintRequest<CollectionJob>(
    `/api/osint/collection-jobs/${jobId}/authorize`,
    { method: "POST" }
  );
}

/* ------------------------------------------------------------------ */
/* Entities                                                             */
/* ------------------------------------------------------------------ */

export async function listOsintEntities(
  investigationId?: string,
  entityType?: string,
  limit?: number,
  offset?: number
): Promise<ListResponse<Entity>> {
  const params = new URLSearchParams();
  if (investigationId) params.set("investigation_id", investigationId);
  if (entityType) params.set("entity_type", entityType);
  if (limit !== undefined) params.set("limit", String(limit));
  if (offset !== undefined) params.set("offset", String(offset));
  const query = params.toString() ? `?${params.toString()}` : "";
  const data = await osintRequest<{
    entities?: Entity[];
    items?: Entity[];
    total: number;
  }>(`/api/osint/entities${query}`);
  return {
    items: (data.entities || data.items || []).map(normalizeEntity),
    total: data.total || 0,
  };
}

export async function createOsintEntity(
  input: EntityCreate
): Promise<Entity> {
  return osintRequest<Entity>("/api/osint/entities", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/* ------------------------------------------------------------------ */
/* Relationships                                                        */
/* ------------------------------------------------------------------ */

export async function listOsintRelationships(
  investigationId?: string,
  sourceEntityId?: number,
  targetEntityId?: number,
  limit?: number,
  offset?: number
): Promise<ListResponse<Relationship>> {
  const params = new URLSearchParams();
  if (investigationId) params.set("investigation_id", investigationId);
  if (sourceEntityId !== undefined)
    params.set("source_entity_id", String(sourceEntityId));
  if (targetEntityId !== undefined)
    params.set("target_entity_id", String(targetEntityId));
  if (limit !== undefined) params.set("limit", String(limit));
  if (offset !== undefined) params.set("offset", String(offset));
  const query = params.toString() ? `?${params.toString()}` : "";
  const data = await osintRequest<{
    relationships?: Relationship[];
    items?: Relationship[];
    total: number;
  }>(`/api/osint/relationships${query}`);
  return {
    items: (data.relationships || data.items || []).map(normalizeRelationship),
    total: data.total || 0,
  };
}

export async function createOsintRelationship(
  input: RelationshipCreate
): Promise<Relationship> {
  return osintRequest<Relationship>("/api/osint/relationships", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/* ------------------------------------------------------------------ */
/* Observations                                                         */
/* ------------------------------------------------------------------ */

export async function listOsintObservations(
  investigationId?: string,
  entityId?: number,
  source?: string,
  limit?: number,
  offset?: number
): Promise<ListResponse<Observation>> {
  const params = new URLSearchParams();
  if (investigationId) params.set("investigation_id", investigationId);
  if (entityId !== undefined) params.set("entity_id", String(entityId));
  if (source) params.set("source", source);
  if (limit !== undefined) params.set("limit", String(limit));
  if (offset !== undefined) params.set("offset", String(offset));
  const query = params.toString() ? `?${params.toString()}` : "";
  const data = await osintRequest<{
    observations?: Observation[];
    items?: Observation[];
    total: number;
  }>(`/api/osint/observations${query}`);
  return { items: data.observations || data.items || [], total: data.total || 0 };
}

export async function createOsintObservation(
  input: ObservationCreate
): Promise<Observation> {
  return osintRequest<Observation>("/api/osint/observations", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/* ------------------------------------------------------------------ */
/* Evidence                                                             */
/* ------------------------------------------------------------------ */

export async function listOsintEvidence(
  investigationId?: string,
  limit?: number,
  offset?: number
): Promise<ListResponse<EvidenceItem>> {
  const params = new URLSearchParams();
  if (investigationId) params.set("investigation_id", investigationId);
  if (limit !== undefined) params.set("limit", String(limit));
  if (offset !== undefined) params.set("offset", String(offset));
  const query = params.toString() ? `?${params.toString()}` : "";
  const data = await osintRequest<{
    evidence?: EvidenceItem[];
    items?: EvidenceItem[];
    total: number;
  }>(`/api/osint/evidence${query}`);
  return {
    items: (data.evidence || data.items || []).map(normalizeEvidence),
    total: data.total || 0,
  };
}

export async function createOsintEvidence(
  input: EvidenceCreate
): Promise<EvidenceItem> {
  return osintRequest<EvidenceItem>("/api/osint/evidence", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/* ------------------------------------------------------------------ */
/* Provider configs                                                     */
/* ------------------------------------------------------------------ */

export async function listOsintProviderConfigs(): Promise<{
  providers: ProviderConfig[];
  total: number;
}> {
  return osintRequest<{ providers: ProviderConfig[]; total: number }>(
    "/api/osint/provider-configs"
  );
}

export async function createOsintProviderConfig(
  input: ProviderConfigCreate
): Promise<ProviderConfig> {
  return osintRequest<ProviderConfig>("/api/osint/provider-configs", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/* ------------------------------------------------------------------ */
/* Audit events                                                         */
/* ------------------------------------------------------------------ */

export async function listOsintAuditEvents(
  investigationId?: string,
  limit?: number,
  offset?: number
): Promise<ListResponse<AuditEvent>> {
  const params = new URLSearchParams();
  if (investigationId) params.set("investigation_id", investigationId);
  if (limit !== undefined) params.set("limit", String(limit));
  if (offset !== undefined) params.set("offset", String(offset));
  const query = params.toString() ? `?${params.toString()}` : "";
  const data = await osintRequest<{
    events?: AuditEvent[];
    items?: AuditEvent[];
    total: number;
  }>(`/api/osint/audit-events${query}`);
  return {
    items: (data.events || data.items || []).map(normalizeAuditEvent),
    total: data.total || 0,
  };
}

export async function logOsintAuditEvent({
  investigationId,
  actor,
  actionType,
  targetType,
  targetValue,
  decision,
  reasons,
  metadata,
}: {
  investigationId?: string;
  actor?: string;
  actionType: string;
  targetType?: string;
  targetValue?: string;
  decision?: string;
  reasons?: string[];
  metadata?: Record<string, unknown>;
}): Promise<AuditEvent> {
  const params = new URLSearchParams();
  params.set("actor", actor ?? "user");
  params.set("action_type", actionType);
  if (targetType) params.set("target_type", targetType);
  if (targetValue) params.set("target_value", targetValue);
  if (decision) params.set("decision", decision);
  if (reasons) params.set("reasons", JSON.stringify(reasons));
  if (metadata) params.set("metadata", JSON.stringify(metadata));
  if (investigationId) params.set("investigation_id", investigationId);
  return osintRequest<AuditEvent>(
    `/api/osint/audit-events?${params.toString()}`,
    { method: "POST" }
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                            */
/* ------------------------------------------------------------------ */

export async function getOsintDashboard(): Promise<OsintDashboard> {
  return osintRequest<OsintDashboard>("/api/osint/dashboard");
}
