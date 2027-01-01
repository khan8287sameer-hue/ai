import { fetchJson } from "./api";

export interface MonitorWatch {
  id: number;
  name: string;
  kind: "domain" | "path";
  target: string;
  enabled: boolean;
  last_checked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MonitorSnapshot {
  id: number;
  watch_id: number;
  status: string;
  summary: Record<string, unknown>;
  changes: string[];
  created_at: string;
}

export async function createWatch(payload: { name: string; kind: "domain" | "path"; target: string; enabled?: boolean }): Promise<MonitorWatch> {
  return fetchJson("/api/monitoring/watches", { method: "POST", body: JSON.stringify(payload) });
}

export async function listWatches(enabled?: boolean): Promise<MonitorWatch[]> {
  const params = enabled !== undefined ? `?enabled=${enabled}` : "";
  return fetchJson(`/api/monitoring/watches${params}`);
}

export async function getWatch(watchId: number): Promise<MonitorWatch> {
  return fetchJson(`/api/monitoring/watches/${watchId}`);
}

export async function updateWatch(watchId: number, payload: { name?: string; enabled?: boolean }): Promise<MonitorWatch> {
  return fetchJson(`/api/monitoring/watches/${watchId}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export async function deleteWatch(watchId: number): Promise<{ deleted: boolean }> {
  return fetchJson(`/api/monitoring/watches/${watchId}`, { method: "DELETE" });
}

export async function checkWatch(watchId: number): Promise<any> {
  return fetchJson(`/api/monitoring/watches/${watchId}/check`, { method: "POST" });
}

export async function listSnapshots(watchId: number, limit = 20): Promise<MonitorSnapshot[]> {
  return fetchJson(`/api/monitoring/watches/${watchId}/snapshots?limit=${limit}`);
}