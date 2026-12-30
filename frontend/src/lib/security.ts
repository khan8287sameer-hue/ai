/**
 * Typed API helpers for the Guard Engine, Evidence Vault and Exploration Graph.
 *
 * All requests go to the loopback backend. No external network calls are made.
 * The error detail shape returned by FastAPI is { detail, type }.
 */

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

interface ErrorBody {
  detail?: unknown;
  type?: string;
}

function extractMessage(body: unknown, fallback: string): string {
  const obj = body && typeof body === "object" ? (body as ErrorBody) : undefined;
  if (!obj) return fallback;
  const detail = obj.detail;
  if (typeof detail === "string" && detail.trim()) return detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    const nested = (detail as ErrorBody).detail;
    if (typeof nested === "string" && nested.trim()) return nested;
  }
  return fallback;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${BACKEND_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...init.headers,
    },
    ...init,
  });

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    try {
      const body = await response.json();
      message = extractMessage(body, message);
    } catch {
      // Ignore non-JSON error bodies.
    }
    throw new Error(message);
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

function toQuery(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    search.append(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Policy {
  id: number;
  name: string;
  description: string;
  scope: string;
  enabled: boolean;
  allow_network: boolean;
  allowed_tools: string[];
  blocked_tools: string[];
  allowed_paths: string[];
  require_approval: boolean;
  max_runtime_seconds: number;
  max_turns: number;
  max_tokens: number;
  max_requests_per_minute: number;
  rules: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface PolicyCreateInput {
  name: string;
  description?: string;
  scope?: string;
  enabled?: boolean;
  allow_network?: boolean;
  allowed_tools?: string[];
  blocked_tools?: string[];
  allowed_paths?: string[];
  require_approval?: boolean;
  max_runtime_seconds?: number;
  max_turns?: number;
  max_tokens?: number;
  max_requests_per_minute?: number;
  rules?: Record<string, unknown>;
}

export interface PolicyUpdateInput {
  name?: string;
  description?: string;
  scope?: string;
  enabled?: boolean;
  allow_network?: boolean;
  allowed_tools?: string[];
  blocked_tools?: string[];
  allowed_paths?: string[];
  require_approval?: boolean;
  max_runtime_seconds?: number;
  max_turns?: number;
  max_tokens?: number;
  max_requests_per_minute?: number;
  rules?: Record<string, unknown>;
}

export interface Task {
  id: number;
  name: string;
  kind: string;
  status: string;
  policy_id: number | null;
  max_turns: number;
  max_tokens: number;
  max_runtime_seconds: number;
  max_requests_per_minute: number;
  used_turns: number;
  used_tokens: number;
  request_timestamps: number[];
  started_at: string | null;
  ended_at: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface TaskCreateInput {
  name: string;
  kind?: string;
  policy_id?: number | null;
  max_turns?: number | null;
  max_tokens?: number | null;
  max_runtime_seconds?: number | null;
  max_requests_per_minute?: number | null;
  metadata?: Record<string, unknown>;
}

export interface TaskUpdateInput {
  name?: string;
  kind?: string;
  status?: string;
  policy_id?: number | null;
  max_turns?: number | null;
  max_tokens?: number | null;
  max_runtime_seconds?: number | null;
  max_requests_per_minute?: number | null;
  metadata?: Record<string, unknown>;
}

export interface UsageInput {
  turns?: number;
  tokens?: number;
}

export interface BudgetResult {
  allowed: boolean;
  reasons: string[];
  task: Task;
}

export interface Decision {
  id: number;
  task_id: number | null;
  policy_id: number | null;
  actor: string;
  action_type: string;
  tool_name: string;
  payload_summary: string;
  payload_hash: string;
  decision: string;
  reasons: string[];
  latency_ms: number;
  created_at: string;
}

export interface EvaluateInput {
  actor: string;
  action_type: string;
  tool_name?: string;
  payload?: unknown;
  task_id?: number | null;
  policy_id?: number | null;
}

export interface EvaluateResult {
  decision: string;
  reasons: string[];
  policy_id: number | null;
  decision_id: number;
  latency_ms: number;
  budget?: BudgetResult;
}

export interface ListResponse<T> {
  items: T[];
  total: number;
}

// ---------------------------------------------------------------------------
// Evidence vault types
// ---------------------------------------------------------------------------

export interface Asset {
  id: number;
  asset_type: string;
  value: string;
  source: string;
  metadata: Record<string, unknown>;
  first_seen: string;
  last_seen: string;
  created_at: string;
  updated_at: string;
  finding_count: number;
}

export interface AssetInput {
  asset_type: string;
  value: string;
  source?: string;
  metadata?: Record<string, unknown>;
}

export interface AssetUpdateInput {
  metadata?: Record<string, unknown>;
  source?: string;
}

export interface EvidenceRecord {
  id: number;
  finding_id: string;
  command: string;
  reproducible_command: string;
  tool_name: string;
  tool_version: string;
  target: string;
  exit_code: number | null;
  output_excerpt: string;
  output_sha256: string;
  stderr_excerpt: string;
  observed_at: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface EvidenceInput {
  command?: string;
  reproducible_command?: string;
  tool_name?: string;
  tool_version?: string;
  target?: string;
  exit_code?: number | null;
  output?: string;
  output_excerpt?: string;
  stderr_excerpt?: string;
  observed_at?: string | null;
  metadata?: Record<string, unknown>;
}

export interface Finding {
  id: string;
  asset_id: number | null;
  title: string;
  description: string;
  severity: string;
  confidence: string;
  status: string;
  domain: string;
  source_tool: string;
  deduplication_key: string;
  remediation: string;
  risk_score: number | null;
  created_at: string;
  updated_at: string;
  verified_at: string | null;
  resolved_at: string | null;
  asset: Asset | null;
  evidence: EvidenceRecord[];
  evidence_count: number;
}

export interface FindingListItem {
  id: string;
  asset_id: number | null;
  title: string;
  description: string;
  severity: string;
  confidence: string;
  status: string;
  domain: string;
  source_tool: string;
  deduplication_key: string;
  remediation: string;
  risk_score: number | null;
  created_at: string;
  updated_at: string;
  verified_at: string | null;
  resolved_at: string | null;
  evidence_count: number;
  asset_value: string | null;
  asset_type: string | null;
}

export interface FindingCreateInput {
  title: string;
  description?: string;
  severity?: string;
  domain?: string;
  source_tool?: string;
  deduplication_key?: string | null;
  asset_id?: number | null;
  remediation?: string;
  confidence?: string;
  evidence?: EvidenceInput[];
  status?: string;
  risk_score?: number | null;
}

export interface FindingUpdateInput {
  title?: string;
  description?: string;
  severity?: string;
  confidence?: string;
  status?: string;
  domain?: string;
  remediation?: string;
  risk_score?: number | null;
  asset_id?: number | null;
}

export interface StatusInput {
  status: string;
}

export interface Node {
  id: number;
  run_id: string;
  parent_id: number | null;
  node_type: string;
  key: string;
  title: string;
  summary: string;
  data: Record<string, unknown>;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface NodeInput {
  node_type: string;
  title: string;
  key?: string;
  summary?: string;
  data?: Record<string, unknown>;
  parent_id?: number | null;
  status?: string;
}

export interface Graph {
  run_id: string;
  nodes: Node[];
  edges: Array<{ source: number | null; target: number }>;
  counts: Record<string, number>;
}

// ---------------------------------------------------------------------------
// Guard
// ---------------------------------------------------------------------------

export async function listPolicies(): Promise<ListResponse<Policy>> {
  const data = await request<{ policies: Policy[]; total: number }>(
    "/api/guard/policies"
  );
  return { items: data.policies, total: data.total };
}

export async function getPolicy(id: number): Promise<Policy> {
  return request<Policy>(`/api/guard/policies/${id}`);
}

export async function createPolicy(input: PolicyCreateInput): Promise<Policy> {
  return request<Policy>("/api/guard/policies", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updatePolicy(
  id: number,
  input: PolicyUpdateInput
): Promise<Policy> {
  return request<Policy>(`/api/guard/policies/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deletePolicy(id: number): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/api/guard/policies/${id}`, {
    method: "DELETE",
  });
}

export async function listTasks(params?: {
  status?: string;
  limit?: number;
}): Promise<ListResponse<Task>> {
  const data = await request<{ tasks: Task[]; total: number }>(
    `/api/guard/tasks${toQuery(params ?? {})}`
  );
  return { items: data.tasks, total: data.total };
}

export async function getTask(id: number): Promise<Task> {
  return request<Task>(`/api/guard/tasks/${id}`);
}

export async function createTask(input: TaskCreateInput): Promise<Task> {
  return request<Task>("/api/guard/tasks", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateTask(
  id: number,
  input: TaskUpdateInput
): Promise<Task> {
  return request<Task>(`/api/guard/tasks/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function recordTaskUsage(
  id: number,
  input: UsageInput
): Promise<Task> {
  return request<Task>(`/api/guard/tasks/${id}/usage`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getTaskBudget(id: number): Promise<BudgetResult> {
  return request<BudgetResult>(`/api/guard/tasks/${id}/budget`);
}

export async function listDecisions(params?: {
  task_id?: number;
  decision?: string;
  action_type?: string;
  limit?: number;
}): Promise<ListResponse<Decision>> {
  const data = await request<{ decisions: Decision[]; total: number }>(
    `/api/guard/decisions${toQuery(params ?? {})}`
  );
  return { items: data.decisions, total: data.total };
}

export async function evaluateAction(input: EvaluateInput): Promise<EvaluateResult> {
  return request<EvaluateResult>("/api/guard/evaluate", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------------------
// Evidence vault
// ---------------------------------------------------------------------------

export async function listAssets(params?: {
  asset_type?: string;
  query?: string;
  limit?: number;
  offset?: number;
}): Promise<ListResponse<Asset>> {
  const data = await request<{ assets: Asset[]; total: number }>(
    `/api/evidence/assets${toQuery(params ?? {})}`
  );
  return { items: data.assets, total: data.total };
}

export async function createAsset(input: AssetInput): Promise<Asset> {
  return request<Asset>("/api/evidence/assets", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getAsset(id: number): Promise<Asset> {
  return request<Asset>(`/api/evidence/assets/${id}`);
}

export async function updateAsset(
  id: number,
  input: AssetUpdateInput
): Promise<Asset> {
  return request<Asset>(`/api/evidence/assets/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteAsset(id: number): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/api/evidence/assets/${id}`, {
    method: "DELETE",
  });
}

export async function listFindings(params?: {
  severity?: string;
  status?: string;
  domain?: string;
  query?: string;
  limit?: number;
  offset?: number;
}): Promise<ListResponse<FindingListItem>> {
  const data = await request<{ findings: FindingListItem[]; total: number }>(
    `/api/evidence/findings${toQuery(params ?? {})}`
  );
  return { items: data.findings, total: data.total };
}

export async function createFinding(input: FindingCreateInput): Promise<Finding> {
  return request<Finding>("/api/evidence/findings", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getFinding(id: string): Promise<Finding> {
  return request<Finding>(`/api/evidence/findings/${id}`);
}

export async function updateFinding(
  id: string,
  input: FindingUpdateInput
): Promise<Finding> {
  return request<Finding>(`/api/evidence/findings/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteFinding(id: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/api/evidence/findings/${id}`, {
    method: "DELETE",
  });
}

export async function addFindingEvidence(
  findingId: string,
  input: EvidenceInput
): Promise<EvidenceRecord> {
  return request<EvidenceRecord>(
    `/api/evidence/findings/${findingId}/evidence`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export async function verifyFinding(id: string): Promise<Finding> {
  return request<Finding>(`/api/evidence/findings/${id}/verify`, {
    method: "POST",
  });
}

export async function setFindingStatus(
  id: string,
  input: StatusInput
): Promise<Finding> {
  return request<Finding>(`/api/evidence/findings/${id}/status`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export async function getFindingReportUrl(
  findingId: string,
  format: "markdown" | "json" = "markdown"
): Promise<string> {
  return `${BACKEND_URL}/api/evidence/findings/${findingId}/report?format=${encodeURIComponent(format)}`;
}

export async function getReportUrl(params?: {
  format?: string;
  severity?: string;
  status?: string;
}): Promise<string> {
  return `${BACKEND_URL}/api/evidence/report${toQuery(params ?? {})}`;
}

/**
 * Download a report as a file and return the filename used.
 */
export async function downloadReport(
  path: string,
  filename: string
): Promise<string> {
  const response = await fetch(`${BACKEND_URL}${path}`);
  if (!response.ok) {
    let message = `Download failed with status ${response.status}`;
    try {
      const body = await response.json();
      message = extractMessage(body, message);
    } catch {
      // Ignore non-JSON error bodies.
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
  return filename;
}

export async function downloadFindingReport(
  findingId: string,
  format: "markdown" | "json" = "markdown"
): Promise<string> {
  const extension = format === "json" ? "json" : "md";
  return downloadReport(
    `/api/evidence/findings/${findingId}/report?format=${encodeURIComponent(format)}`,
    `finding-${findingId}.${extension}`
  );
}

export async function downloadFullReport(params?: {
  format?: string;
  severity?: string;
  status?: string;
}): Promise<string> {
  const format = (params?.format ?? "markdown") as "markdown" | "json";
  const extension = format === "json" ? "json" : "md";
  return downloadReport(
    `/api/evidence/report${toQuery(params ?? {})}`,
    `elevyn-evidence-report.${extension}`
  );
}

// ---------------------------------------------------------------------------
// Exploration graph
// ---------------------------------------------------------------------------

export async function getGraph(runId: string): Promise<Graph> {
  return request<Graph>(`/api/graph/${encodeURIComponent(runId)}`);
}

export async function createGraphNode(
  runId: string,
  input: NodeInput
): Promise<Node> {
  return request<Node>(
    `/api/graph/${encodeURIComponent(runId)}/nodes`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export async function listGraphNodes(
  runId: string,
  nodeType?: string
): Promise<Node[]> {
  return request<Node[]>(
    `/api/graph/${encodeURIComponent(runId)}/nodes${toQuery(
      nodeType ? { node_type: nodeType } : {}
    )}`
  );
}
