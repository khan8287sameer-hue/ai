/**
 * API client helpers for capability tools and skills.
 * All requests go to the local backend (loopback only).
 */

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

export type CapabilityHealthStatus =
  | "operational"
  | "installed_misconfigured"
  | "not_installed"
  | "unsupported"
  | "missing_dependency"
  | "disabled"
  | "failed_health_check"
  | "unknown";

export const CAPABILITY_HEALTH_STATUSES: CapabilityHealthStatus[] = [
  "operational",
  "installed_misconfigured",
  "not_installed",
  "unsupported",
  "missing_dependency",
  "disabled",
  "failed_health_check",
  "unknown",
];

export interface CapabilityTool {
  id: string;
  name: string;
  category: string;
  vendor: string;
  license: string;
  description: string;
  adapter_kind: string;
  binary_name: string;
  version_args: string[];
  install_hint: string;
  requires_network: boolean;
  requires_approval: boolean;
  risk: string;
  timeout_seconds: number;
  permissions: string[];
  input_schema: Record<string, unknown>;
  output_schema: Record<string, unknown>;
  docs: string;
  test_status: string;
  enabled: boolean;
  binary_path: string | null;
  detected_version: string | null;
  health_status: CapabilityHealthStatus;
  last_checked_at: string | null;
}

export interface CapabilitySkill {
  id: string;
  name: string;
  category: string;
  difficulty: string;
  version: string;
  description: string;
  instructions: string;
  required_tools: string[];
  permissions: string[];
  risk: string;
  workflow: unknown;
  input_schema: Record<string, unknown>;
  output_schema: Record<string, unknown>;
  timeout_seconds: number;
  docs: string;
  test_status: string;
  operational: boolean;
  missing_tools: string[];
}

export interface CapabilityExecution {
  id: number;
  kind: string;
  tool_id: string | null;
  skill_id: string | null;
  status: string;
  output: string | null;
  error: string | null;
  approval_id: number | null;
  duration_ms: number | null;
  created_at: string | null;
  completed_at: string | null;
}

export interface CapabilityAgentMapping {
  role: string;
  name: string;
  agent_db_id: number | null;
  tools: string[];
  skills: string[];
}

/** Counts object from GET /api/capabilities/summary (keys vary by build). */
export type CapabilitySummary = Record<string, unknown>;

/** Summary returned by POST /api/capabilities/tools/refresh (shape varies). */
export type CapabilityRefreshResult = Record<string, unknown>;

export interface CapabilityToolExecuteInputs {
  args?: string[];
  host?: string;
  url?: string;
  domain?: string;
  path?: string;
}

export interface CapabilitySkillExecuteInputs {
  target?: string;
  path?: string;
  host?: string;
  url?: string;
  domain?: string;
}

function extractErrorMessage(body: unknown, fallback: string): string {
  if (!body || typeof body !== "object") return fallback;
  const rec = body as Record<string, unknown>;
  const detail = rec.detail;
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => {
        if (item && typeof item === "object") {
          const entry = item as Record<string, unknown>;
          if (typeof entry.msg === "string" && entry.msg.trim()) return entry.msg;
          if (typeof entry.message === "string" && entry.message.trim())
            return entry.message;
        }
        return null;
      })
      .filter((part): part is string => Boolean(part));
    if (parts.length > 0) return parts.join("; ");
  }
  if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    const nested = (detail as Record<string, unknown>).detail;
    if (typeof nested === "string" && nested.trim()) return nested;
    const nestedMessage = (detail as Record<string, unknown>).message;
    if (typeof nestedMessage === "string" && nestedMessage.trim()) return nestedMessage;
  }
  if (typeof rec.message === "string" && rec.message.trim()) return rec.message;
  return fallback;
}

async function capabilitiesRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...((init.headers as Record<string, string> | undefined) || {}),
    },
  });
  // 202 (awaiting approval) is a successful response carrying an execution record.
  if (!res.ok) {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    throw new Error(extractErrorMessage(body, `Request failed (${res.status})`));
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return item;
        if (typeof item === "number" || typeof item === "boolean") return String(item);
        return null;
      })
      .filter((item): item is string => item !== null);
  }
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (Array.isArray(parsed)) return asStringArray(parsed);
    } catch {
      return [value];
    }
  }
  return [];
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function asNullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizeHealthStatus(value: unknown): CapabilityHealthStatus {
  const status = asString(value, "unknown");
  return (CAPABILITY_HEALTH_STATUSES as string[]).includes(status)
    ? (status as CapabilityHealthStatus)
    : "unknown";
}

function normalizeTool(raw: CapabilityTool): CapabilityTool {
  const tool = raw as unknown as Record<string, unknown>;
  return {
    id: asString(tool.id),
    name: asString(tool.name),
    category: asString(tool.category),
    vendor: asString(tool.vendor),
    license: asString(tool.license),
    description: asString(tool.description),
    adapter_kind: asString(tool.adapter_kind),
    binary_name: asString(tool.binary_name),
    version_args: asStringArray(tool.version_args),
    install_hint: asString(tool.install_hint),
    requires_network: Boolean(tool.requires_network),
    requires_approval: Boolean(tool.requires_approval),
    risk: asString(tool.risk),
    timeout_seconds: asNumber(tool.timeout_seconds),
    permissions: asStringArray(tool.permissions),
    input_schema: asRecord(tool.input_schema),
    output_schema: asRecord(tool.output_schema),
    docs: asString(tool.docs),
    test_status: asString(tool.test_status, "not_tested"),
    enabled: Boolean(tool.enabled),
    binary_path: asNullableString(tool.binary_path),
    detected_version: asNullableString(tool.detected_version),
    health_status: normalizeHealthStatus(tool.health_status),
    last_checked_at: asNullableString(tool.last_checked_at),
  };
}

function normalizeSkill(raw: CapabilitySkill): CapabilitySkill {
  const skill = raw as unknown as Record<string, unknown>;
  return {
    id: asString(skill.id),
    name: asString(skill.name),
    category: asString(skill.category),
    difficulty: asString(skill.difficulty),
    version: asString(skill.version),
    description: asString(skill.description),
    instructions: asString(skill.instructions),
    required_tools: asStringArray(skill.required_tools),
    permissions: asStringArray(skill.permissions),
    risk: asString(skill.risk),
    workflow: skill.workflow ?? null,
    input_schema: asRecord(skill.input_schema),
    output_schema: asRecord(skill.output_schema),
    timeout_seconds: asNumber(skill.timeout_seconds, 60),
    docs: asString(skill.docs),
    test_status: asString(skill.test_status, "not_tested"),
    operational: Boolean(skill.operational),
    missing_tools: asStringArray(skill.missing_tools),
  };
}

function formatExecutionOutput(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return null;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function normalizeExecution(raw: CapabilityExecution): CapabilityExecution {
  const exec = raw as unknown as Record<string, unknown>;
  const rawError = exec.error;
  return {
    id: asNumber(exec.id),
    kind: asString(exec.kind),
    tool_id: asNullableString(exec.tool_id),
    skill_id: asNullableString(exec.skill_id),
    status: asString(exec.status),
    output: formatExecutionOutput(exec.output),
    error: typeof rawError === "string" ? rawError : formatExecutionOutput(rawError) ?? "",
    approval_id: asNullableNumber(exec.approval_id),
    duration_ms: asNullableNumber(exec.duration_ms),
    created_at: asNullableString(exec.created_at),
    completed_at: asNullableString(exec.completed_at),
  };
}

function normalizeAgent(raw: CapabilityAgentMapping): CapabilityAgentMapping {
  const agent = raw as unknown as Record<string, unknown>;
  return {
    role: asString(agent.role),
    name: asString(agent.name) || asString(agent.role),
    agent_db_id: asNullableNumber(agent.agent_db_id),
    tools: asStringArray(agent.tools),
    skills: asStringArray(agent.skills),
  };
}

/* ------------------------------------------------------------------ */
/* Tools                                                              */
/* ------------------------------------------------------------------ */

export async function listCapabilityTools(params?: {
  category?: string;
  health?: string;
  q?: string;
}): Promise<{ tools: CapabilityTool[]; total: number }> {
  const query = new URLSearchParams();
  if (params?.category) query.set("category", params.category);
  if (params?.health) query.set("health", params.health);
  if (params?.q) query.set("q", params.q);
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const data = await capabilitiesRequest<{ tools?: CapabilityTool[]; total?: number }>(
    `/api/capabilities/tools${suffix}`
  );
  const tools = Array.isArray(data.tools) ? data.tools.map(normalizeTool) : [];
  return { tools, total: typeof data.total === "number" ? data.total : tools.length };
}

export async function refreshCapabilityTools(): Promise<CapabilityRefreshResult> {
  const data = await capabilitiesRequest<unknown>("/api/capabilities/tools/refresh", {
    method: "POST",
  });
  if (data && typeof data === "object" && !Array.isArray(data)) {
    return data as Record<string, unknown>;
  }
  return { result: data };
}

export async function checkCapabilityToolHealth(id: string): Promise<CapabilityTool> {
  const tool = await capabilitiesRequest<CapabilityTool>(
    `/api/capabilities/tools/${id}/health`,
    { method: "POST" }
  );
  return normalizeTool(tool);
}

export async function executeCapabilityTool(
  id: string,
  input: { inputs: CapabilityToolExecuteInputs; approval_id?: number | null }
): Promise<CapabilityExecution> {
  const execution = await capabilitiesRequest<CapabilityExecution>(
    `/api/capabilities/tools/${id}/execute`,
    {
      method: "POST",
      body: JSON.stringify({
        inputs: input.inputs,
        approval_id: input.approval_id ?? null,
      }),
    }
  );
  return normalizeExecution(execution);
}

/* ------------------------------------------------------------------ */
/* Skills                                                             */
/* ------------------------------------------------------------------ */

export async function listCapabilitySkills(params?: {
  category?: string;
  q?: string;
}): Promise<{ skills: CapabilitySkill[]; total: number }> {
  const query = new URLSearchParams();
  if (params?.category) query.set("category", params.category);
  if (params?.q) query.set("q", params.q);
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const data = await capabilitiesRequest<{ skills?: CapabilitySkill[]; total?: number }>(
    `/api/capabilities/skills${suffix}`
  );
  const skills = Array.isArray(data.skills) ? data.skills.map(normalizeSkill) : [];
  return { skills, total: typeof data.total === "number" ? data.total : skills.length };
}

export async function executeCapabilitySkill(
  id: string,
  input: { inputs: CapabilitySkillExecuteInputs }
): Promise<CapabilityExecution> {
  const execution = await capabilitiesRequest<CapabilityExecution>(
    `/api/capabilities/skills/${id}/execute`,
    {
      method: "POST",
      body: JSON.stringify({ inputs: input.inputs }),
    }
  );
  return normalizeExecution(execution);
}

/* ------------------------------------------------------------------ */
/* Executions, agents, summary                                        */
/* ------------------------------------------------------------------ */

export async function listCapabilityExecutions(params?: {
  kind?: string;
  tool_id?: string;
  skill_id?: string;
  limit?: number;
}): Promise<{ executions: CapabilityExecution[]; total: number }> {
  const query = new URLSearchParams();
  if (params?.kind) query.set("kind", params.kind);
  if (params?.tool_id !== undefined) query.set("tool_id", String(params.tool_id));
  if (params?.skill_id !== undefined) query.set("skill_id", String(params.skill_id));
  if (params?.limit !== undefined) query.set("limit", String(params.limit));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const data = await capabilitiesRequest<{
    executions?: CapabilityExecution[];
    total?: number;
  }>(`/api/capabilities/executions${suffix}`);
  const executions = Array.isArray(data.executions)
    ? data.executions.map(normalizeExecution)
    : [];
  return {
    executions,
    total: typeof data.total === "number" ? data.total : executions.length,
  };
}

export async function listCapabilityAgents(): Promise<{
  agents: CapabilityAgentMapping[];
  total: number;
}> {
  const data = await capabilitiesRequest<{
    agents?: CapabilityAgentMapping[];
    total?: number;
  }>("/api/capabilities/agents");
  const agents = Array.isArray(data.agents) ? data.agents.map(normalizeAgent) : [];
  return { agents, total: typeof data.total === "number" ? data.total : agents.length };
}

export async function getCapabilitySummary(): Promise<CapabilitySummary> {
  const data = await capabilitiesRequest<unknown>("/api/capabilities/summary");
  if (data && typeof data === "object" && !Array.isArray(data)) {
    return data as Record<string, unknown>;
  }
  return {};
}

/** Read a numeric count from a summary object, trying several key spellings. */
export function pickSummaryNumber(
  summary: CapabilitySummary | null,
  candidates: string[]
): number | null {
  if (!summary) return null;
  const sources: Record<string, unknown>[] = [summary];
  const nested = summary.tools;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    sources.push(nested as Record<string, unknown>);
  }
  for (const source of sources) {
    for (const key of candidates) {
      const value = source[key];
      if (typeof value === "number" && Number.isFinite(value)) return value;
    }
  }
  return null;
}
