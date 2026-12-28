/**
 * API client and types for the Dashboard Command Centre.
 *
 * Every value returned by these endpoints is measured locally by the backend
 * (psutil + fixed loopback Ollama probe) or validated against Ollama. No
 * synthetic values exist in this module.
 */

import { fetchJson } from "./api";

export interface SystemCpu {
  percent: number;
  per_core: number[];
  logical_cores: number;
  physical_cores: number;
  frequency_mhz: number | null;
  load_avg: number[] | null;
  processor: string;
}

export interface SystemMemory {
  percent: number;
  total_bytes: number;
  used_bytes: number;
  available_bytes: number;
  total_gib: number;
  used_gib: number;
  available_gib: number;
  swap_percent: number;
  swap_total_gib: number;
  swap_used_gib: number;
}

export interface SystemDisk {
  path: string;
  percent: number;
  total_bytes: number;
  used_bytes: number;
  free_bytes: number;
  total_gib: number;
  used_gib: number;
  free_gib: number;
}

export interface SystemGpu {
  supported: boolean;
  percent: number | null;
  source: string | null;
  reason: string | null;
}

export interface SystemServiceStatus {
  id: string;
  label: string;
  status: "ok" | "offline" | "degraded" | string;
  detail: string;
}

export interface SystemTelemetry {
  generated_at: string;
  data_source: string;
  cpu: SystemCpu;
  memory: SystemMemory;
  disk: SystemDisk;
  gpu: SystemGpu;
  process: {
    pid: number;
    rss_mb: number;
    threads: number;
    python: string;
    platform: string;
  };
  uptime: {
    system_seconds: number;
    backend_seconds: number;
    boot_time: string;
    backend_started_at: string;
  };
  backend: {
    status: string;
    version: string;
    environment: string;
    db_path: string;
    db_exists: boolean;
    db_size_bytes: number;
  };
  ollama: {
    connected: boolean;
    url: string | null;
    installed_models: number;
    running_models: string[];
    error: string | null;
    checked_at: string | null;
    active_model: string;
    control: {
      managed_process: boolean;
      pid: number | null;
      executable_available: boolean;
    };
  };
  services: SystemServiceStatus[];
}

export interface PulseSample {
  t: string;
  cpu: number;
  ram: number;
  disk: number;
  gpu: number | null;
  ollama_connected: boolean;
}

export interface SystemPulse {
  generated_at: string;
  interval_seconds: number;
  history_capacity: number;
  history_total: number;
  started_at: string;
  gpu_supported: boolean;
  gpu_reason: string;
  samples: PulseSample[];
  snapshot: SystemTelemetry;
}

export interface ActiveModelResult {
  model: string;
  installed: boolean;
  ollama_connected: boolean;
  persisted: boolean;
}

export interface OllamaControlResult {
  status: "already_running" | "started" | "starting" | "stopped" | string;
  connected: boolean;
  managed: boolean;
  pid: number | null;
  message: string;
}

export async function getSystemTelemetry(
  signal?: AbortSignal
): Promise<SystemTelemetry> {
  return fetchJson<SystemTelemetry>("/api/system/telemetry", { signal });
}

export async function getSystemPulse(
  limit = 180,
  signal?: AbortSignal
): Promise<SystemPulse> {
  return fetchJson<SystemPulse>(`/api/system/pulse?limit=${limit}`, { signal });
}

export async function setActiveModel(model: string): Promise<ActiveModelResult> {
  return fetchJson<ActiveModelResult>("/api/system/model", {
    method: "PUT",
    body: JSON.stringify({ model }),
  });
}

export async function startOllama(): Promise<OllamaControlResult> {
  return fetchJson<OllamaControlResult>("/api/system/ollama/start", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function stopOllama(): Promise<OllamaControlResult> {
  return fetchJson<OllamaControlResult>("/api/system/ollama/stop", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export interface AgentActivityItem {
  id: number;
  agent_id: number;
  action: string;
  input_data: Record<string, unknown>;
  output_data: Record<string, unknown>;
  status: string;
  created_at: string;
  completed_at: string | null;
}

export async function getAgentActivity(
  agentId: number,
  limit = 50,
  signal?: AbortSignal
): Promise<AgentActivityItem[]> {
  return fetchJson<AgentActivityItem[]>(
    `/api/agents/${agentId}/activity?limit=${limit}`,
    { signal }
  );
}
