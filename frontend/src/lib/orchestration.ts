/**
 * Typed client for the elevyn.log multi-agent orchestration and learning lab APIs.
 *
 * All requests go to the loopback backend. No external network calls are made.
 */

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export interface Job {
  id: number;
  title: string;
  goal: string;
  project_id: number | null;
  workflow_id: number | null;
  provider_id: number | null;
  model: string;
  status: string;
  priority: number;
  budget: Record<string, Json>;
  context: Record<string, Json>;
  result: string;
  error: string;
  tokens_in: number;
  tokens_out: number;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
  tasks: JobTask[];
  events: JobEvent[];
  artifacts: Artifact[];
  exploration_nodes: ExplorationNode[];
  task_counts: Record<string, number>;
}

export interface JobTask {
  id: number;
  job_id: number;
  parent_id: number | null;
  agent_id: number | null;
  role: string;
  title: string;
  instruction: string;
  tool: string;
  tool_input: Record<string, Json>;
  status: string;
  order_index: number;
  depends_on: Json[];
  output: string;
  error: string;
  exit_code: number | null;
  approval_id: number | null;
  tokens_in: number;
  tokens_out: number;
  attempts: number;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobEvent {
  id: number;
  job_id: number;
  task_id: number | null;
  event_type: string;
  actor: string;
  summary: string;
  data: Record<string, Json>;
  created_at: string;
}

export interface Artifact {
  id: number;
  job_id: number;
  task_id: number | null;
  kind: string;
  path: string;
  content: string;
  sha256: string;
  metadata: Record<string, Json>;
  created_at: string;
}

export interface ExplorationNode {
  id: number;
  run_id: string;
  parent_id: number | null;
  node_type: string;
  key: string;
  title: string;
  summary: string;
  data: Record<string, Json>;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface Workflow {
  id: number;
  name: string;
  description: string;
  definition: Record<string, Json>;
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
}

export interface EvalRun {
  id: number;
  name: string;
  description: string;
  dataset: Json[];
  models: Json[];
  status: string;
  metrics: Record<string, Json>;
  error: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  results: EvalResult[];
  result_count: number;
}

export interface EvalResult {
  id: number;
  run_id: number;
  case_index: number;
  case_name: string;
  provider_id: number | null;
  model: string;
  prompt: string;
  output: string;
  latency_ms: number | null;
  tokens_in: number | null;
  tokens_out: number | null;
  error: string;
  created_at: string;
}

export interface ChatModelOption {
  provider_id: number | null;
  provider_name: string;
  kind: string;
  model: string;
  label: string;
  available: boolean;
}

export interface ListJobsResponse {
  jobs: Job[];
  total: number;
}

export interface ListWorkflowsResponse {
  workflows: Workflow[];
  total: number;
}

export interface ListEvalRunsResponse {
  runs: EvalRun[];
  total: number;
}

export interface LocalProject {
  id: number;
  name: string;
  absolute_path: string;
}

export interface ChatModelsResponse {
  models: ChatModelOption[];
  ollama_connected: boolean;
  default_model: string | null;
}

// ---------------------------------------------------------------------------
// Request helper
// ---------------------------------------------------------------------------

async function request<T>(input: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BACKEND_URL}${input}`, {
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    ...init,
  });
  let body: unknown = null;
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      body = await res.json();
    } catch {
      body = null;
    }
  }
  if (!res.ok) {
    const detail =
      body && typeof body === "object" && "detail" in body
        ? (body as { detail?: unknown }).detail
        : res.statusText;
    const message =
      typeof detail === "string"
        ? detail
        : detail && typeof detail === "object" && "detail" in detail
        ? String((detail as { detail?: unknown }).detail)
        : `Request failed with status ${res.status}`;
    throw new Error(message);
  }
  return body as T;
}

function isApiError(err: unknown): { message: string; type?: string } {
  if (err instanceof Error) {
    return { message: err.message };
  }
  return { message: String(err) };
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

export async function listJobs(params?: {
  status?: string;
  limit?: number;
  offset?: number;
}): Promise<ListJobsResponse> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.limit !== undefined) qs.set("limit", String(params.limit));
  if (params?.offset !== undefined) qs.set("offset", String(params.offset));
  const input = qs.toString() ? `/api/jobs?${qs.toString()}` : "/api/jobs";
  return request<ListJobsResponse>(input);
}

export async function createJob(payload: {
  title?: string;
  goal: string;
  project_id?: number | null;
  workflow_id?: number | null;
  provider_id?: number | null;
  model?: string;
  budget?: Record<string, unknown>;
}): Promise<Job> {
  return request<Job>("/api/jobs", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getJob(jobId: number): Promise<Job> {
  return request<Job>(`/api/jobs/${jobId}`);
}

export async function cancelJob(jobId: number): Promise<Job> {
  return request<Job>(`/api/jobs/${jobId}/cancel`, { method: "POST" });
}

export async function deleteJob(jobId: number): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/api/jobs/${jobId}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Workflows
// ---------------------------------------------------------------------------

export async function listWorkflows(): Promise<ListWorkflowsResponse> {
  return request<ListWorkflowsResponse>("/api/workflows");
}

export async function createWorkflow(payload: {
  name: string;
  description?: string;
  definition?: Record<string, unknown>;
}): Promise<Workflow> {
  return request<Workflow>("/api/workflows", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteWorkflow(workflowId: number): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/api/workflows/${workflowId}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Eval runs
// ---------------------------------------------------------------------------

export async function listEvalRuns(params?: {
  status?: string;
  limit?: number;
  offset?: number;
}): Promise<ListEvalRunsResponse> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.limit !== undefined) qs.set("limit", String(params.limit));
  if (params?.offset !== undefined) qs.set("offset", String(params.offset));
  const input = qs.toString()
    ? `/api/learning/runs?${qs.toString()}`
    : "/api/learning/runs";
  return request<ListEvalRunsResponse>(input);
}

export async function createEvalRun(payload: {
  name: string;
  description?: string;
  dataset: unknown[];
  models: unknown[];
  temperature?: number;
  max_tokens?: number;
}): Promise<EvalRun> {
  return request<EvalRun>("/api/learning/runs", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getEvalRun(runId: number): Promise<EvalRun> {
  return request<EvalRun>(`/api/learning/runs/${runId}`);
}

export async function cancelEvalRun(runId: number): Promise<EvalRun> {
  return request<EvalRun>(`/api/learning/runs/${runId}/cancel`, {
    method: "POST",
  });
}

export async function deleteEvalRun(runId: number): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/api/learning/runs/${runId}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Chat models (provider gateway)
// ---------------------------------------------------------------------------

export async function getChatModels(): Promise<ChatModelsResponse> {
  return request<ChatModelsResponse>("/api/providers/chat-models");
}

export async function getLocalProjects(): Promise<LocalProject[]> {
  const res = await request<{ projects: LocalProject[]; total: number }>(
    "/api/local-projects"
  );
  return res.projects;
}

export { isApiError };
