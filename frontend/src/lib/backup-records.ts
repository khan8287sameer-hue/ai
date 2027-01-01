import { fetchJson } from "./api";

export interface BackupRecord {
  id: number;
  filename: string;
  encrypted: boolean;
  trigger_type: string;
  status: string;
  size_bytes: number;
  sha256: string;
  error: string;
  created_at?: string;
}

export interface SchedulerStatus {
  enabled: boolean;
  interval_hours: number;
  retention_count: number;
  last_run_at: string;
}

export async function listBackupRecords(params?: { status?: string; trigger_type?: string; limit?: number; offset?: number }): Promise<{ records: BackupRecord[]; total: number }> {
  const qs = params ? `?${new URLSearchParams(params as unknown as Record<string, string>).toString()}` : "";
  return fetchJson(`/api/backup-records${qs}`);
}

export async function getBackupRecord(recordId: number): Promise<BackupRecord> {
  return fetchJson(`/api/backup-records/${recordId}`);
}

export async function runBackupNow(): Promise<Record<string, unknown>> {
  return fetchJson("/api/backup-records/run", { method: "POST" });
}

export async function cleanupBackups(retentionCount = 10): Promise<{ removed: number }> {
  return fetchJson(`/api/backup-records/cleanup?retention_count=${retentionCount}`, { method: "POST" });
}

export async function startBackupScheduler(config: { interval_hours: number; retention_count: number }): Promise<Record<string, unknown>> {
  return fetchJson("/api/backup-records/scheduler/start", { method: "POST", body: JSON.stringify(config) });
}

export async function stopBackupScheduler(): Promise<{ stopped: boolean }> {
  return fetchJson("/api/backup-records/scheduler/stop", { method: "POST" });
}

export async function getSchedulerStatus(): Promise<SchedulerStatus> {
  return fetchJson("/api/backup-records/scheduler/status");
}
