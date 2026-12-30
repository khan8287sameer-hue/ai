/**
 * API client helpers for local MCP (Model Context Protocol) servers.
 * All requests go to the local backend (loopback only).
 * MCP servers are local stdio processes launched only when you connect/call;
 * tool calls are approval-gated and secrets are referenced from the Vault.
 */

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

export interface McpServer {
  id: number;
  name: string;
  description: string;
  command: string;
  args: string[];
  env_keys: string[];
  secret_refs: Record<string, string>;
  enabled: boolean;
  requires_approval: boolean;
  status: "disconnected" | "connected" | "error";
  tools: McpTool[];
  last_error: string;
  last_connected_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpServersResponse {
  servers: McpServer[];
  total: number;
}

export interface McpToolCall {
  id: number;
  server_id: number;
  server_name: string | null;
  tool_name: string;
  arguments: Record<string, unknown>;
  status:
    | "pending_approval"
    | "approved"
    | "denied"
    | "completed"
    | "failed"
    | "cancelled";
  result: string;
  error: string;
  approved_at: string | null;
  executed_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface McpCallsResponse {
  calls: McpToolCall[];
  total: number;
}

export interface McpToolCallCreate {
  tool_name: string;
  arguments?: Record<string, unknown>;
  confirm?: boolean;
}

export interface McpServerCreate {
  name: string;
  description?: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  secret_refs?: Record<string, string>;
  enabled?: boolean;
  requires_approval?: boolean;
}

export interface McpServerUpdate {
  name?: string;
  description?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  secret_refs?: Record<string, string>;
  enabled?: boolean;
  requires_approval?: boolean;
}

export interface McpErrorDetail {
  detail: string;
  type: string;
}

function extractErrorMessage(errorBody: unknown, fallback: string): string {
  if (errorBody && typeof errorBody === "object") {
    const body = errorBody as Record<string, unknown>;
    const detail = body.detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }
    if (detail && typeof detail === "object" && !Array.isArray(detail)) {
      const nested = (detail as Record<string, unknown>).detail;
      if (typeof nested === "string" && nested.trim()) {
        return nested;
      }
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as Record<string, unknown> | undefined;
      if (first && typeof first.msg === "string") {
        return first.msg;
      }
    }
    if (typeof body.message === "string" && body.message.trim()) {
      return body.message;
    }
  }
  return fallback;
}

async function readErrorBody(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => "");
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function integrationsRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...((options.headers as Record<string, string> | undefined) ?? {}),
  };

  const response = await fetch(`${BACKEND_URL}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorBody = await readErrorBody(response);
    throw new Error(
      extractErrorMessage(
        errorBody,
        `Request failed with status ${response.status}`
      )
    );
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

/* ------------------------------------------------------------------ */
/* MCP Servers                                                        */
/* ------------------------------------------------------------------ */

export async function listMcpServers(): Promise<McpServersResponse> {
  return integrationsRequest<McpServersResponse>("/api/mcp/servers");
}

export async function createMcpServer(
  input: McpServerCreate
): Promise<McpServer> {
  return integrationsRequest<McpServer>("/api/mcp/servers", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateMcpServer(
  id: number,
  input: McpServerUpdate
): Promise<McpServer> {
  return integrationsRequest<McpServer>(`/api/mcp/servers/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteMcpServer(id: number): Promise<{ deleted: boolean }> {
  return integrationsRequest<{ deleted: boolean }>(`/api/mcp/servers/${id}`, {
    method: "DELETE",
  });
}

export async function connectMcpServer(id: number): Promise<McpServer> {
  return integrationsRequest<McpServer>(`/api/mcp/servers/${id}/connect`, {
    method: "POST",
  });
}

export async function getMcpServerTools(id: number): Promise<{
  tools: McpTool[];
  status: string;
  last_error: string;
}> {
  return integrationsRequest<{
    tools: McpTool[];
    status: string;
    last_error: string;
  }>(`/api/mcp/servers/${id}/tools`);
}

export async function callMcpTool(
  id: number,
  input: McpToolCallCreate
): Promise<McpToolCall> {
  return integrationsRequest<McpToolCall>(`/api/mcp/servers/${id}/call`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/* ------------------------------------------------------------------ */
/* MCP Tool Calls                                                     */
/* ------------------------------------------------------------------ */

export async function listMcpCalls(params?: {
  server_id?: number;
  status?: string;
  limit?: number;
}): Promise<McpCallsResponse> {
  const search = new URLSearchParams();
  if (params?.server_id !== undefined) search.set("server_id", String(params.server_id));
  if (params?.status) search.set("status", params.status);
  if (params?.limit !== undefined) search.set("limit", String(params.limit));
  const query = search.toString() ? `?${search.toString()}` : "";
  return integrationsRequest<McpCallsResponse>(`/api/mcp/calls${query}`);
}

export async function getMcpCall(id: number): Promise<McpToolCall> {
  return integrationsRequest<McpToolCall>(`/api/mcp/calls/${id}`);
}

export async function approveMcpCall(id: number): Promise<McpToolCall> {
  return integrationsRequest<McpToolCall>(`/api/mcp/calls/${id}/approve`, {
    method: "POST",
  });
}

export async function denyMcpCall(id: number): Promise<McpToolCall> {
  return integrationsRequest<McpToolCall>(`/api/mcp/calls/${id}/deny`, {
    method: "POST",
  });
}

export async function cancelMcpCall(id: number): Promise<McpToolCall> {
  return integrationsRequest<McpToolCall>(`/api/mcp/calls/${id}/cancel`, {
    method: "POST",
  });
}

export function mcpStatusColor(status: string): "success" | "warning" | "destructive" | "secondary" {
  switch (status) {
    case "connected":
      return "success";
    case "error":
    case "failed":
    case "denied":
      return "destructive";
    case "pending_approval":
    case "approved":
      return "warning";
    default:
      return "secondary";
  }
}
