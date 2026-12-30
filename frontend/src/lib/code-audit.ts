/**
 * Typed API helpers for the Code Security Analysis (Code Audit) module.
 *
 * All requests go to the loopback backend. No external network calls are made
 * by this module; network-dependent scanners (pip-audit, npm audit, trivy)
 * only run when the user explicitly enables "Allow network vulnerability
 * lookup" and the backend approves the command through the terminal approval
 * queue.
 *
 * The error detail shape returned by FastAPI is { detail, type }.
 */

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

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

export interface AuditTool {
  id: string;
  name: string;
  installed: boolean;
  version: string | null;
  categories: string[];
  requires_network: boolean;
  description: string;
  install_hint: string | null;
}

export interface ToolsResponse {
  tools: AuditTool[];
  installed_count: number;
  any_installed: boolean;
}

export interface AuditScanStep {
  tool: string;
  command: string | null;
  approval_id: number | null;
  status: string;
  requires_network: boolean;
  cwd: string;
  output_file: string | null;
  exit_code: number | null;
  output: string | null;
  error: string | null;
  duration_ms: number | null;
  processed: boolean;
  counts: Record<string, number>;
  reason: string | null;
}

export interface AuditScanSummary {
  project_id: number;
  project_name: string;
  target_path: string;
  allow_network: boolean;
  steps: AuditScanStep[];
  skipped: Array<{ tool: string; reason: string }>;
  tools_used: string[];
  tools_skipped: string[];
  tool_errors: Record<string, string>;
  total_findings: number;
  severity_counts: Record<string, number>;
  started_at: string | null;
  completed_at: string | null;
}

export interface AuditScan {
  id: string;
  name: string;
  project_id: number;
  target_path: string;
  tools: string;
  allow_network: boolean;
  status: string;
  summary: AuditScanSummary;
  error: string;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface AuditScanListResponse {
  scans: AuditScan[];
  total: number;
}

export interface AuditScanCreateInput {
  name?: string;
  project_id: number;
  tools?: string[];
  allow_network?: boolean;
}

export interface AuditFinding {
  id: number;
  scan_id: string;
  fingerprint: string;
  tool: string;
  rule_id: string;
  category: string;
  severity: string;
  title: string;
  description: string;
  file_path: string;
  line_start: number | null;
  line_end: number | null;
  package_name: string;
  package_version: string;
  fixed_version: string;
  cwe: string;
  cve: string;
  remediation: string;
  raw: unknown;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface AuditFindingsResponse {
  findings: AuditFinding[];
  total: number;
  severity_counts: Record<string, number>;
}

export interface FindingStatusInput {
  status: "open" | "false_positive" | "resolved" | "accepted";
}

export interface AuditReportResult {
  content: string;
  mime_type: string;
  filename: string;
}

// ---------------------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------------------

export async function getAuditTools(): Promise<ToolsResponse> {
  return request<ToolsResponse>("/api/code-audit/tools");
}

export async function createAuditScan(
  input: AuditScanCreateInput
): Promise<{ scan: AuditScan; status: string }> {
  return request<{ scan: AuditScan; status: string }>("/api/code-audit/scans", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listAuditScans(params?: {
  project_id?: number;
  status?: string;
  limit?: number;
  offset?: number;
}): Promise<AuditScanListResponse> {
  return request<AuditScanListResponse>(
    `/api/code-audit/scans${toQuery(params ?? {})}`
  );
}

export async function getAuditScan(scanId: string): Promise<{ scan: AuditScan }> {
  return request<{ scan: AuditScan }>(`/api/code-audit/scans/${scanId}`);
}

export async function getAuditFindings(
  scanId: string,
  params?: { severity?: string; tool?: string; status?: string }
): Promise<AuditFindingsResponse> {
  return request<AuditFindingsResponse>(
    `/api/code-audit/scans/${scanId}/findings${toQuery(params ?? {})}`
  );
}

export async function updateAuditFinding(
  findingId: number,
  input: FindingStatusInput
): Promise<{ finding: AuditFinding }> {
  return request<{ finding: AuditFinding }>(
    `/api/code-audit/findings/${findingId}`,
    { method: "PATCH", body: JSON.stringify(input) }
  );
}

export async function cancelAuditScan(scanId: string): Promise<{ scan: AuditScan }> {
  return request<{ scan: AuditScan }>(
    `/api/code-audit/scans/${scanId}/cancel`,
    { method: "POST" }
  );
}

export async function deleteAuditScan(scanId: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/api/code-audit/scans/${scanId}`, {
    method: "DELETE",
  });
}

export type ReportFormat = "markdown" | "json";

export async function getAuditReport(
  scanId: string,
  format: ReportFormat = "markdown"
): Promise<{ content: string; mimeType: string; filename: string }> {
  const result = await request<AuditReportResult>(
    `/api/code-audit/scans/${scanId}/report?format=${encodeURIComponent(format)}`
  );
  return {
    content: result.content,
    mimeType: result.mime_type,
    filename: result.filename,
  };
}

export async function downloadAuditReport(
  scanId: string,
  format: ReportFormat = "markdown"
): Promise<string> {
  const result = await getAuditReport(scanId, format);
  const extension = format === "json" ? "json" : "md";
  const response = await fetch(
    `${BACKEND_URL}/api/code-audit/scans/${scanId}/report?format=${encodeURIComponent(format)}`
  );
  if (!response.ok) {
    throw new Error(
      `Download failed with status ${response.status}`
    );
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = result.filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
  return result.filename;
}

// ---------------------------------------------------------------------------
// Local projects (reused for the scan target picker)
// ---------------------------------------------------------------------------

export interface LocalProject {
  id: number;
  name: string;
  absolute_path: string;
  detected_tech: string[];
  package_manager: string;
  git_repository: boolean;
  status: string;
}

export async function getLocalProjectsForAudit(): Promise<LocalProject[]> {
  const res = await request<{ projects: LocalProject[]; total: number }>(
    "/api/local-projects"
  );
  return res.projects;
}
