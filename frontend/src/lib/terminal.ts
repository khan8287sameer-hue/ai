/**
 * API client and types for the Elevyn Integrated Terminal.
 *
 * The browser never executes shell commands itself: every session, input,
 * approval and output comes from the local backend terminal gateway over
 * loopback (http://127.0.0.1:8000). WebSocket streaming is used for live
 * PTY output; manual input and AI-assisted commands are gated by the
 * backend policy and approval queue.
 */

import { fetchJson } from "./api";

export type TerminalApprovalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "executed"
  | "failed"
  | "expired"
  | "cancelled";

export type TerminalRiskLevel = "low" | "medium" | "high" | "critical";

export type TerminalShell = "powershell" | "cmd";

export interface TerminalShellSpec {
  id: TerminalShell;
  label: string;
  description: string;
  available: boolean;
  executable: string | null;
}

export interface TerminalApproval {
  id: number;
  session_id: string | null;
  workspace_root: string | null;
  shell: TerminalShell;
  command: string;
  rationale: string;
  explanation: string | null;
  risk_level: TerminalRiskLevel;
  risk_reasons: string[];
  status: TerminalApprovalStatus;
  source: string;
  created_at: string;
  decided_at: string | null;
  executed_at: string | null;
  exit_code: number | null;
  output: string | null;
  error: string | null;
  executing: boolean;
  decision_note: string | null;
}

export interface TerminalApprovalList {
  approvals: TerminalApproval[];
  total: number;
}

export interface TerminalSession {
  id: string;
  shell: TerminalShell;
  cwd: string;
  workspace_root: string;
  status: string;
  pid: number;
  exit_code: number | null;
  cols: number;
  rows: number;
  command_count: number;
  created_at: string;
  last_activity_at: string;
  closed_at: string | null;
  ended_reason: string;
  is_live: boolean;
  transport: string;
}

export interface TerminalSessionList {
  sessions: TerminalSession[];
  total: number;
  active: number;
  max_sessions: number;
  pty_available: boolean;
  generated_at: string;
}

export interface TerminalInfo {
  platform: string;
  supported: boolean;
  backend: string | null;
  shells: TerminalShellSpec[];
  workspace_roots: Array<{ name: string; path: string }>;
  default_cwd: string;
  workspace_error: string | null;
  limits: {
    max_sessions: number;
    idle_timeout_seconds: number;
    max_lifetime_seconds: number;
    command_timeout_seconds: number;
    max_output_bytes: number;
    input_max_bytes: number;
    ring_bytes: number;
    max_output_chars: number;
    min_cols: number;
    max_cols: number;
    min_rows: number;
    max_rows: number;
  };
  policy: {
    manual_allowed: string;
    approval_required: string;
    always_forbidden: string;
    os_sandbox: boolean;
    auto_elevation: boolean;
    note: string;
  };
  features: {
    pty: boolean;
    websocket_streaming: boolean;
    multiple_sessions: boolean;
    ai_approvals: boolean;
    os_sandbox: boolean;
    auto_elevation: boolean;
    unrestricted_process_api: boolean;
  };
}

export interface TerminalWorkspaceListing {
  cwd: string;
  root: string;
  roots: Array<{ name: string; path: string }>;
  directories: Array<{ name: string; path: string; parent: string }>;
  parent: string | null;
  relative: string;
}

export interface TerminalOutputSnapshot {
  session_id: string;
  session: TerminalSession;
  data: string;
  chars: number;
  live: boolean;
  note?: string;
}

export interface TerminalAuditEvent {
  id: number;
  event_type: string;
  session_id: string | null;
  approval_id: number | null;
  actor: string;
  summary: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface TerminalAuditList {
  events: TerminalAuditEvent[];
  total: number;
}

export interface TerminalProposal {
  command: string;
  rationale: string;
  risk_level: TerminalRiskLevel;
  risk_reasons: string[];
  forbidden: boolean;
  requires_approval: boolean;
}

export interface TerminalAssistResponse {
  model: string;
  shell: TerminalShell;
  cwd: string;
  explanation: string;
  proposals: TerminalProposal[];
  executed: boolean;
  note: string;
}

export interface TerminalDiagnoseResponse {
  approval_id: number;
  model: string;
  diagnosis: string;
  suggestions: TerminalProposal[];
  based_on_status: string;
  exit_code: number | null;
  note: string;
}

export interface TerminalCreateSessionPayload {
  shell: TerminalShell;
  cwd?: string | null;
  cols?: number;
  rows?: number;
}

export interface TerminalCreateApprovalPayload {
  command: string;
  rationale?: string;
  explanation?: string | null;
  shell?: TerminalShell | null;
  session_id?: string | null;
  workspace_root?: string | null;
  source?: "ai" | "manual";
}

export interface TerminalApprovalDecision {
  note?: string;
  execute?: boolean;
}

export interface TerminalWSMessage {
  type: "input" | "resize" | "cancel" | "ping";
  data?: string;
  cols?: number;
  rows?: number;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

export function terminalWsUrl(sessionId: string): string {
  const backend = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";
  const ws = backend.replace(/^http/, "ws");
  return `${ws}/api/terminal/sessions/${encodeURIComponent(sessionId)}/stream`;
}

/* ------------------------------------------------------------------ */
/* Info / workspace / sessions                                        */
/* ------------------------------------------------------------------ */

export async function getTerminalInfo(signal?: AbortSignal): Promise<TerminalInfo> {
  return fetchJson<TerminalInfo>("/api/terminal/info", { signal });
}

export async function getTerminalWorkspace(
  path?: string | null,
  signal?: AbortSignal
): Promise<TerminalWorkspaceListing> {
  const params = new URLSearchParams();
  if (path) params.set("path", path);
  const query = params.toString() ? `?${params.toString()}` : "";
  return fetchJson<TerminalWorkspaceListing>(`/api/terminal/workspace${query}`, {
    signal,
  });
}

export async function getTerminalSessions(
  all = false,
  limit = 50,
  signal?: AbortSignal
): Promise<TerminalSessionList> {
  const params = new URLSearchParams();
  if (all) params.set("all", "true");
  params.set("limit", String(limit));
  return fetchJson<TerminalSessionList>(`/api/terminal/sessions?${params.toString()}`, {
    signal,
  });
}

export async function createTerminalSession(
  payload: TerminalCreateSessionPayload,
  signal?: AbortSignal
): Promise<TerminalSession> {
  return fetchJson<TerminalSession>("/api/terminal/sessions", {
    method: "POST",
    signal,
    body: JSON.stringify({
      shell: payload.shell,
      cwd: payload.cwd ?? null,
      cols: payload.cols ?? 100,
      rows: payload.rows ?? 28,
    }),
  });
}

export async function getTerminalSession(
  sessionId: string,
  signal?: AbortSignal
): Promise<TerminalSession> {
  return fetchJson<TerminalSession>(
    `/api/terminal/sessions/${encodeURIComponent(sessionId)}`,
    { signal }
  );
}

export async function closeTerminalSession(sessionId: string): Promise<TerminalSession> {
  return fetchJson<TerminalSession>(
    `/api/terminal/sessions/${encodeURIComponent(sessionId)}`,
    { method: "DELETE" }
  );
}

export interface TerminalInputResult {
  session_id: string;
  accepted: boolean;
  bytes_written: number;
  cancelled?: boolean;
}

export async function writeTerminalInput(
  sessionId: string,
  data: string,
  signal?: AbortSignal
): Promise<TerminalInputResult> {
  return fetchJson<TerminalInputResult>(
    `/api/terminal/sessions/${encodeURIComponent(sessionId)}/input`,
    {
      method: "POST",
      signal,
      body: JSON.stringify({ data }),
    }
  );
}

export async function resizeTerminalSession(
  sessionId: string,
  cols: number,
  rows: number,
  signal?: AbortSignal
): Promise<TerminalSession> {
  return fetchJson<TerminalSession>(
    `/api/terminal/sessions/${encodeURIComponent(sessionId)}/resize`,
    {
      method: "POST",
      signal,
      body: JSON.stringify({ cols, rows }),
    }
  );
}

export interface TerminalCancelResult {
  session_id: string;
  cancelled: boolean;
  interrupted_command?: boolean;
}

export async function cancelTerminalInput(
  sessionId: string,
  signal?: AbortSignal
): Promise<TerminalCancelResult> {
  return fetchJson<TerminalCancelResult>(
    `/api/terminal/sessions/${encodeURIComponent(sessionId)}/cancel`,
    {
      method: "POST",
      signal,
    }
  );
}

export async function getTerminalSessionOutput(
  sessionId: string,
  signal?: AbortSignal
): Promise<TerminalOutputSnapshot> {
  return fetchJson<TerminalOutputSnapshot>(
    `/api/terminal/sessions/${encodeURIComponent(sessionId)}/output`,
    { signal }
  );
}

export async function getTerminalAudit(
  limit = 100,
  sessionId?: string | null,
  approvalId?: number | null,
  signal?: AbortSignal
): Promise<TerminalAuditList> {
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  if (sessionId) params.set("session_id", sessionId);
  if (approvalId !== undefined && approvalId !== null)
    params.set("approval_id", String(approvalId));
  return fetchJson<TerminalAuditList>(`/api/terminal/audit?${params.toString()}`, {
    signal,
  });
}

/* ------------------------------------------------------------------ */
/* Approvals                                                          */
/* ------------------------------------------------------------------ */

export async function getTerminalApprovals(
  status = "pending",
  limit = 50,
  signal?: AbortSignal
): Promise<TerminalApprovalList> {
  const params = new URLSearchParams();
  params.set("status", status);
  params.set("limit", String(limit));
  return fetchJson<TerminalApprovalList>(
    `/api/terminal/approvals?${params.toString()}`,
    { signal }
  );
}

export async function createTerminalApproval(
  payload: TerminalCreateApprovalPayload,
  signal?: AbortSignal
): Promise<TerminalApproval> {
  return fetchJson<TerminalApproval>("/api/terminal/approvals", {
    method: "POST",
    signal,
    body: JSON.stringify({
      command: payload.command,
      rationale: payload.rationale ?? "",
      explanation: payload.explanation ?? null,
      shell: payload.shell ?? null,
      session_id: payload.session_id ?? null,
      workspace_root: payload.workspace_root ?? null,
      source: payload.source ?? "ai",
    }),
  });
}

export async function getTerminalApproval(
  id: number,
  signal?: AbortSignal
): Promise<TerminalApproval> {
  return fetchJson<TerminalApproval>(`/api/terminal/approvals/${id}`, { signal });
}

export async function decideTerminalApproval(
  id: number,
  action: "approve" | "reject",
  payload?: TerminalApprovalDecision,
  signal?: AbortSignal
): Promise<TerminalApproval> {
  return fetchJson<TerminalApproval>(
    `/api/terminal/approvals/${id}/${action}`,
    {
      method: "POST",
      signal,
      body: JSON.stringify({
        note: payload?.note ?? "",
        execute: action === "approve" && (payload?.execute ?? true),
      }),
    }
  );
}

export async function approveTerminalApproval(
  id: number,
  note?: string,
  execute = true,
  signal?: AbortSignal
): Promise<TerminalApproval> {
  return decideTerminalApproval(id, "approve", { note, execute }, signal);
}

export async function rejectTerminalApproval(
  id: number,
  reason?: string,
  signal?: AbortSignal
): Promise<TerminalApproval> {
  return decideTerminalApproval(id, "reject", { note: reason }, signal);
}

export async function executeTerminalApproval(
  id: number,
  note?: string,
  signal?: AbortSignal
): Promise<TerminalApproval> {
  return fetchJson<TerminalApproval>(
    `/api/terminal/approvals/${id}/execute`,
    {
      method: "POST",
      signal,
      body: JSON.stringify({ note: note ?? "" }),
    }
  );
}

export async function cancelTerminalApproval(
  id: number,
  reason?: string,
  signal?: AbortSignal
): Promise<TerminalApproval> {
  return fetchJson<TerminalApproval>(
    `/api/terminal/approvals/${id}/cancel`,
    {
      method: "POST",
      signal,
      body: JSON.stringify({ reason: reason ?? "" }),
    }
  );
}

export async function diagnoseTerminalApproval(
  id: number,
  signal?: AbortSignal
): Promise<TerminalDiagnoseResponse> {
  return fetchJson<TerminalDiagnoseResponse>(
    `/api/terminal/approvals/${id}/diagnose`,
    { method: "POST", signal }
  );
}

/* ------------------------------------------------------------------ */
/* AI assistance                                                      */
/* ------------------------------------------------------------------ */

export interface TerminalAssistRequest {
  prompt: string;
  shell?: TerminalShell | null;
  cwd?: string | null;
  session_id?: string | null;
}

export async function terminalAssist(
  payload: TerminalAssistRequest,
  signal?: AbortSignal
): Promise<TerminalAssistResponse> {
  return fetchJson<TerminalAssistResponse>("/api/terminal/assist", {
    method: "POST",
    signal,
    body: JSON.stringify({
      prompt: payload.prompt,
      shell: payload.shell ?? null,
      cwd: payload.cwd ?? null,
      session_id: payload.session_id ?? null,
    }),
  });
}
