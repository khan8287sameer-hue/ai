import { fetchJson } from "./api";

export interface AutomationSchedule {
  id: number;
  playbook_id: number;
  name: string;
  interval_minutes: number;
  enabled: boolean;
  next_run_at?: string | null;
  last_run_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface AutomationTrigger {
  id: number;
  playbook_id: number;
  event_name: string;
  enabled: boolean;
  created_at?: string;
}

export interface PlaybookRun {
  id: number;
  playbook_id: number;
  playbook_name: string;
  trigger_type: string;
  status: string;
  inputs: Record<string, unknown>;
  compiled_steps: unknown[];
  step_results: unknown[];
  result_markdown: string;
  error: string;
  agent_job_id: number | null;
  case_id: number | null;
  created_at?: string;
  started_at?: string | null;
  completed_at?: string | null;
}

export async function listSchedules(params?: { enabled?: boolean; playbook_id?: number }): Promise<AutomationSchedule[]> {
  const qs = params ? `?${new URLSearchParams(params as unknown as Record<string, string>).toString()}` : "";
  return fetchJson(`/api/automation/schedules${qs}`);
}

export async function createSchedule(payload: { playbook_id: number; name?: string; interval_minutes?: number; enabled?: boolean }): Promise<AutomationSchedule> {
  return fetchJson("/api/automation/schedules", { method: "POST", body: JSON.stringify(payload) });
}

export async function updateSchedule(scheduleId: number, payload: Partial<AutomationSchedule>): Promise<AutomationSchedule> {
  return fetchJson(`/api/automation/schedules/${scheduleId}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export async function deleteSchedule(scheduleId: number): Promise<{ deleted: boolean }> {
  return fetchJson(`/api/automation/schedules/${scheduleId}`, { method: "DELETE" });
}

export async function listTriggers(params?: { playbook_id?: number; event_name?: string }): Promise<AutomationTrigger[]> {
  const qs = params ? `?${new URLSearchParams(params as unknown as Record<string, string>).toString()}` : "";
  return fetchJson(`/api/automation/triggers${qs}`);
}

export async function createTrigger(payload: { playbook_id: number; event_name: string; enabled?: boolean }): Promise<AutomationTrigger> {
  return fetchJson("/api/automation/triggers", { method: "POST", body: JSON.stringify(payload) });
}

export async function deleteTrigger(triggerId: number): Promise<{ deleted: boolean }> {
  return fetchJson(`/api/automation/triggers/${triggerId}`, { method: "DELETE" });
}

export async function listValidEvents(): Promise<{ events: string[] }> {
  return fetchJson("/api/automation/triggers/events");
}

export async function createPlaybookRun(payload: { playbook_id: number; trigger_type?: string; inputs?: Record<string, unknown>; case_id?: number | null; agent_job_id?: number | null }): Promise<PlaybookRun> {
  return fetchJson("/api/automation/runs", { method: "POST", body: JSON.stringify(payload) });
}

export async function listPlaybookRuns(params?: { playbook_id?: number; status?: string; trigger_type?: string; limit?: number; offset?: number }): Promise<{ runs: PlaybookRun[]; total: number }> {
  const qs = params ? `?${new URLSearchParams(params as unknown as Record<string, string>).toString()}` : "";
  return fetchJson(`/api/automation/runs${qs}`);
}

export async function fireAutomationEvent(payload: { event_name: string; payload?: Record<string, unknown> }): Promise<{ triggered_runs: number[] }> {
  return fetchJson("/api/automation/fire", { method: "POST", body: JSON.stringify(payload) });
}
