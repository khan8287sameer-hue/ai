import { fetchJson } from "./api";

export interface CaseRecord {
  id: number;
  title: string;
  description: string;
  status: string;
  severity: string;
  owner: string;
  tags: string[];
  created_at?: string;
  updated_at?: string;
  closed_at?: string | null;
}

export interface CaseItemRecord {
  id: number;
  case_id: number;
  item_type: string;
  item_id: string;
  title: string;
  summary: string;
  metadata: Record<string, unknown>;
  sha256: string;
  created_at?: string;
}

export interface TimelineEventRecord {
  id: number;
  case_id: number;
  event_type: string;
  actor: string;
  summary: string;
  metadata: Record<string, unknown>;
  created_at?: string;
}

export interface CaseCreateInput {
  title: string;
  description?: string;
  severity?: string;
  owner?: string;
  tags?: string[];
}

export async function getCases(params?: {
  status?: string;
  severity?: string;
  limit?: number;
  offset?: number;
}): Promise<{ cases: CaseRecord[]; total: number }> {
  const qs = params ? `?${new URLSearchParams(params as Record<string, string>).toString()}` : "";
  return fetchJson(`/api/cases${qs}`);
}

export async function getCase(caseId: number): Promise<CaseRecord> {
  return fetchJson(`/api/cases/${caseId}`);
}

export async function createCase(payload: CaseCreateInput): Promise<CaseRecord> {
  return fetchJson("/api/cases", { method: "POST", body: JSON.stringify(payload) });
}

export async function updateCase(caseId: number, payload: Partial<CaseCreateInput> & { status?: string }): Promise<CaseRecord> {
  return fetchJson(`/api/cases/${caseId}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export async function closeCase(caseId: number): Promise<CaseRecord> {
  return fetchJson(`/api/cases/${caseId}/close`, { method: "POST" });
}

export async function deleteCase(caseId: number): Promise<{ deleted: boolean }> {
  return fetchJson(`/api/cases/${caseId}`, { method: "DELETE" });
}

export async function addCaseItem(
  caseId: number,
  payload: { item_type: string; item_id: string; title: string; summary?: string; metadata?: Record<string, unknown> }
): Promise<CaseItemRecord> {
  return fetchJson(`/api/cases/${caseId}/items`, { method: "POST", body: JSON.stringify(payload) });
}

export async function listCaseItems(caseId: number, itemType?: string): Promise<CaseItemRecord[]> {
  const qs = itemType ? `?item_type=${encodeURIComponent(itemType)}` : "";
  return fetchJson(`/api/cases/${caseId}/items${qs}`);
}

export async function removeCaseItem(caseId: number, itemId: number): Promise<{ deleted: boolean }> {
  return fetchJson(`/api/cases/${caseId}/items/${itemId}`, { method: "DELETE" });
}

export async function addTimelineEvent(
  caseId: number,
  payload: { event_type: string; actor?: string; summary?: string; metadata?: Record<string, unknown> }
): Promise<TimelineEventRecord> {
  return fetchJson(`/api/cases/${caseId}/timeline`, { method: "POST", body: JSON.stringify(payload) });
}

export async function listTimelineEvents(caseId: number, limit = 100): Promise<TimelineEventRecord[]> {
  return fetchJson(`/api/cases/${caseId}/timeline?limit=${limit}`);
}
