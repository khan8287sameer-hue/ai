import { fetchJson } from "./api";

export interface AuditEventRecord {
  id: number;
  event_type: string;
  category: string;
  actor: string;
  entity_type: string;
  entity_id: string;
  summary: string;
  metadata: Record<string, unknown>;
  prev_hash: string;
  entry_hash: string;
  created_at?: string;
}

export interface AuditStats {
  total_events: number;
  categories: Record<string, number>;
  event_types: Record<string, number>;
  first_event: string | null;
  last_event: string | null;
  last_hash: string | null;
  chain_verified: boolean;
}

export async function listAuditEvents(params?: {
  limit?: number;
  offset?: number;
}): Promise<{ events: AuditEventRecord[]; total: number }> {
  const qs = params ? `?${new URLSearchParams(params as unknown as Record<string, string>).toString()}` : "";
  return fetchJson(`/api/audit-chain${qs}`);
}

export async function appendAuditEvent(payload: {
  event_type: string;
  category?: string;
  actor?: string;
  entity_type?: string;
  entity_id?: string;
  summary?: string;
  metadata?: Record<string, unknown>;
}): Promise<AuditEventRecord> {
  return fetchJson("/api/audit-chain", { method: "POST", body: JSON.stringify(payload) });
}

export async function verifyAuditChain(): Promise<{ verified: boolean }> {
  return fetchJson("/api/audit-chain/verify");
}

export async function getAuditStats(): Promise<AuditStats> {
  return fetchJson("/api/audit-chain/stats");
}

export async function getAuditEvent(eventId: number): Promise<AuditEventRecord> {
  return fetchJson(`/api/audit-chain/${eventId}`);
}
