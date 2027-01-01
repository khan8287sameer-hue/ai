import { fetchJson } from "./api";

export interface PluginRecord {
  id: number;
  name: string;
  version: string;
  description: string;
  kind: string;
  manifest: Record<string, unknown>;
  enabled: boolean;
  installed_at?: string;
  updated_at?: string;
}

export async function listPlugins(params?: { kind?: string; enabled?: boolean }): Promise<PluginRecord[]> {
  const qs = params ? `?${new URLSearchParams(params as unknown as Record<string, string>).toString()}` : "";
  return fetchJson(`/api/plugins${qs}`);
}

export async function getPlugin(pluginId: number): Promise<PluginRecord> {
  return fetchJson(`/api/plugins/${pluginId}`);
}

export async function createPlugin(payload: { name: string; version: string; kind: string; manifest?: Record<string, unknown>; description?: string; enabled?: boolean }): Promise<PluginRecord> {
  return fetchJson("/api/plugins", { method: "POST", body: JSON.stringify(payload) });
}

export async function updatePlugin(pluginId: number, payload: Partial<PluginRecord>): Promise<PluginRecord> {
  return fetchJson(`/api/plugins/${pluginId}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export async function uninstallPlugin(pluginId: number): Promise<{ uninstalled: boolean }> {
  return fetchJson(`/api/plugins/${pluginId}`, { method: "DELETE" });
}

export async function applyPlugin(pluginId: number): Promise<{ created: unknown[]; errors: unknown[] }> {
  return fetchJson(`/api/plugins/${pluginId}/apply`, { method: "POST" });
}

export async function exportPlugin(pluginId: number): Promise<{ plugin_id: number; zip_base64: string; size_bytes: number }> {
  return fetchJson(`/api/plugins/${pluginId}/export`);
}

export async function importPlugin(file: File): Promise<PluginRecord> {
  const base = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";
  const form = new FormData();
  form.append("file", file);
  const response = await fetch(`${base}/api/plugins/import`, { method: "POST", body: form });
  if (!response.ok) {
    throw new Error(`Import failed with status ${response.status}`);
  }
  return (await response.json()) as PluginRecord;
}
