/**
 * API client for communicating with the elevyn.log backend.
 *
 * All requests go to http://127.0.0.1:8000/api (loopback only).
 * No external network calls are made.
 */

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

// Local type definitions matching the API response shapes
export interface ChatStreamEvent {
  content?: string;
  done?: boolean;
  stopped?: boolean;
  error?: string;
  model?: string;
  message_id?: number;
}

export interface ModelInfo {
  name: string;
  size?: number;
  family?: string;
  parameter_size?: string;
  quantization?: string;
  context_length?: number;
  installed: boolean;
  running: boolean;
}

export interface ModelsResponse {
  models: ModelInfo[];
  default_model?: string;
}

export interface RuntimeStatus {
  ollama_connected: boolean;
  ollama_url: string;
  current_model: string | null;
  active_models: string[];
}

// Conversation types matching API response
export interface Conversation {
  id: number;
  title: string;
  snippet: string;
  updated_at: string;
  message_count: number;
  project_id: number | null;
  model: string;
  archived_at: string | null;
}

export interface ConversationCreate {
  title: string;
  model?: string;
  project_id?: number;
}

export interface ConversationUpdate {
  title?: string;
  model?: string;
  archived?: boolean;
}

// Message types matching API response
export interface Message {
  id: number;
  conversation_id: number;
  role: string;
  content: string;
  created_at: string;
  updated_at: string;
  status: string;
  model: string | null;
  request_id: string | null;
  generation_metadata: Record<string, unknown>;
}

// Project types
export interface Project {
  id: number;
  name: string;
  description: string;
  instructions: string;
  default_model: string;
  generation_settings: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  conversation_count?: number;
}

export interface Agent {
  id: number;
  name: string;
  description: string;
  instructions: string;
  model: string;
  system_prompt: string;
  allowed_tools: string[];
  is_enabled: boolean;
  is_active: boolean;
  permission_profile: string;
  created_at: string;
  updated_at: string;
}

export interface ProjectCreate {
  name: string;
  description?: string;
  instructions?: string;
  default_model?: string;
  generation_settings?: Record<string, unknown>;
}

export interface ProjectUpdate {
  name?: string;
  description?: string;
  instructions?: string;
  default_model?: string;
  generation_settings?: Record<string, unknown>;
}

// Project file types
export interface ProjectFile {
  id: number;
  project_id: number;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  file_size: number;
  checksum: string;
  created_at: string;
}

// Memory types
export interface MemoryEntry {
  id: number;
  project_id: number | null;
  category: string;
  content: string;
  source: string;
  importance: number;
  created_at: string;
  updated_at: string;
}

export interface MemoryEntryCreate {
  content: string;
  category?: string;
  source?: string;
  importance?: number;
  project_id?: number;
}

export interface MemoryEntryUpdate {
  content?: string;
  category?: string;
  source?: string;
  importance?: number;
}

// Settings types
export interface SettingsResponse {
  settings: Record<string, string>;
}

export interface SettingsUpdate {
  settings: Record<string, string>;
}

// Backup types
export interface BackupInfo {
  filename: string;
  path: string;
  size_bytes: number;
  checksum: string;
  created_at: string;
}

export interface BackupListResponse {
  backups: BackupInfo[];
}

// Search types
export interface SearchResult {
  type: string;
  id: number;
  title?: string;
  content?: string;
  created_at?: string;
}

export interface SearchResponse {
  results: SearchResult[];
  total: number;
}

/**
 * Extract a human-readable message from FastAPI error bodies.
 * FastAPI may return `{detail: "..."}`, `{detail: {detail, type}}` (for
 * HTTPException with a dict detail) or `{detail: [{msg, ...}]}` (422).
 */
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

export async function fetchJson<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${BACKEND_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...options.headers,
    },
    ...options,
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

  // 204 No Content and empty bodies are valid for DELETE endpoints.
  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

// ---------------------------------------------------------------------------
// Runtime & Models
// ---------------------------------------------------------------------------

export async function getRuntimeStatus(): Promise<RuntimeStatus> {
  return fetchJson<RuntimeStatus>("/api/runtime/status");
}

export async function getModels(): Promise<ModelsResponse> {
  return fetchJson<ModelsResponse>("/api/models");
}

export async function pullModel(model: string): Promise<{ status: string; model: string; message: string }> {
  return fetchJson("/api/models/pull", {
    method: "POST",
    body: JSON.stringify({ model }),
  });
}

export async function deleteModel(model: string): Promise<{ status: string; model: string; message: string }> {
  return fetchJson(`/api/models/${encodeURIComponent(model)}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Conversations
// ---------------------------------------------------------------------------

export async function getConversations(
  project_id?: number,
  include_archived?: boolean,
  limit?: number,
  offset?: number
): Promise<{ conversations: Conversation[]; total: number }> {
  const params = new URLSearchParams();
  if (project_id !== undefined) params.set("project_id", String(project_id));
  if (include_archived) params.set("include_archived", "true");
  if (limit !== undefined) params.set("limit", String(limit));
  if (offset !== undefined) params.set("offset", String(offset));
  const query = params.toString() ? `?${params.toString()}` : "";
  return fetchJson<{ conversations: Conversation[]; total: number }>(
    `/api/conversations${query}`
  );
}

export async function createConversation(
  data: ConversationCreate
): Promise<Conversation> {
  return fetchJson<Conversation>("/api/conversations", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function getConversation(id: number): Promise<Conversation> {
  return fetchJson<Conversation>(`/api/conversations/${id}`);
}

export async function updateConversation(
  id: number,
  data: ConversationUpdate
): Promise<Conversation> {
  return fetchJson<Conversation>(`/api/conversations/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deleteConversation(id: number): Promise<void> {
  return fetchJson<void>(`/api/conversations/${id}`, {
    method: "DELETE",
  });
}

export async function sendConversationMessage(
  conversationId: number,
  body: {
    request_id: string;
    model: string;
    messages: Array<{ role: string; content: string }>;
    temperature?: number;
    context_length?: number;
    max_tokens?: number;
    stream?: boolean;
  },
  onEvent: (event: ChatStreamEvent) => void,
  onComplete: () => void,
  onError: (error: string) => void
): Promise<string> {
  const requestId = body.request_id;
  const response = await fetch(
    `${BACKEND_URL}/api/conversations/${conversationId}/messages/stream`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({
        ...body,
        stream: true,
      }),
    }
  );

  if (!response.ok) {
    const errorBody = await readErrorBody(response);
    onError(
      extractErrorMessage(
        errorBody,
        `Request failed with status ${response.status}`
      )
    );
    return requestId;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    onError("No response body available");
    return requestId;
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;

  const handleLine = (line: string): boolean => {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.startsWith("data:")) return false;
    const dataStr = trimmed.slice(5).trim();
    if (!dataStr) return false;

    let event: ChatStreamEvent;
    try {
      event = JSON.parse(dataStr) as ChatStreamEvent;
    } catch {
      return false; // Ignore malformed SSE lines
    }

    if (event.error) {
      onError(event.error);
      finished = true;
      return true;
    }

    if (event.stopped) {
      onEvent({ stopped: true, done: true, message_id: event.message_id });
      onComplete();
      finished = true;
      return true;
    }

    if (event.content) {
      onEvent({ content: event.content, done: false });
    }

    if (event.done) {
      onComplete();
      finished = true;
      return true;
    }
    return false;
  };

  try {
    while (!finished) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (handleLine(line)) break;
      }
    }

    if (!finished && buffer.trim()) {
      handleLine(buffer);
    }

    if (!finished) {
      onError("Connection closed before the response finished");
    }
  } catch (err) {
    if (!finished) {
      onError(err instanceof Error ? err.message : "Stream error");
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Stream may already be closed.
    }
    reader.releaseLock();
  }

  return requestId;
}

export async function stopConversationMessage(
  conversationId: number,
  requestId: string
): Promise<{ stopped: boolean }> {
  const response = await fetch(`${BACKEND_URL}/api/conversations/${conversationId}/messages/stop`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ request_id: requestId }),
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

  return response.json();
}

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

export async function getAgents(): Promise<{ agents: Agent[]; total: number }> {
  return fetchJson<{ agents: Agent[]; total: number }>("/api/agents");
}

export async function createAgent(data: {
  name: string;
  description?: string;
  instructions?: string;
  model?: string;
  permission_profile?: string;
}): Promise<Agent> {
  return fetchJson<Agent>("/api/agents", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateAgent(
  id: number,
  data: {
    name?: string;
    description?: string;
    instructions?: string;
    model?: string;
    system_prompt?: string;
    allowed_tools?: string[];
    is_enabled?: boolean;
    is_active?: boolean;
    permission_profile?: string;
  }
): Promise<Agent> {
  return fetchJson<Agent>(`/api/agents/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deleteAgent(id: number): Promise<void> {
  return fetchJson<void>(`/api/agents/${id}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Tools (controlled definitions; execution is simulated server-side)
// ---------------------------------------------------------------------------

export interface Tool {
  id: number;
  name: string;
  description: string;
  tool_type: string;
  command_template: string;
  allowed_paths: string[];
  allowed_args: string[];
  is_enabled: boolean;
  requires_approval: boolean;
  timeout_seconds: number;
  max_output_size: number;
  created_at: string;
  updated_at: string;
}

export interface ToolCreate {
  name: string;
  description?: string;
  tool_type?: string;
  command_template?: string;
  allowed_paths?: string[];
  allowed_args?: string[];
  is_enabled?: boolean;
  requires_approval?: boolean;
  timeout_seconds?: number;
  max_output_size?: number;
}

export type ToolUpdate = Partial<ToolCreate>;

export interface ToolExecution {
  id: number;
  tool_id: number;
  agent_id: number | null;
  command_executed: string;
  status: string;
  exit_code: number | null;
  output: string | null;
  error_output: string | null;
  execution_time_ms: number | null;
  started_at: string;
  completed_at: string | null;
}

export async function getTools(): Promise<{ tools: Tool[]; total: number }> {
  return fetchJson<{ tools: Tool[]; total: number }>("/api/tools");
}

export async function createTool(data: ToolCreate): Promise<Tool> {
  return fetchJson<Tool>("/api/tools", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateTool(id: number, data: ToolUpdate): Promise<Tool> {
  return fetchJson<Tool>(`/api/tools/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deleteTool(id: number): Promise<void> {
  return fetchJson<void>(`/api/tools/${id}`, { method: "DELETE" });
}

export async function executeTool(
  toolId: number,
  data: { command: string; agent_id?: number }
): Promise<ToolExecution> {
  return fetchJson<ToolExecution>(`/api/tools/${toolId}/execute`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function getToolExecutions(
  limit?: number
): Promise<ToolExecution[]> {
  const params = new URLSearchParams();
  if (limit !== undefined) params.set("limit", String(limit));
  const query = params.toString() ? `?${params.toString()}` : "";
  return fetchJson<ToolExecution[]>(`/api/tools/executions${query}`);
}

// ---------------------------------------------------------------------------
// AI task orchestration (planner: NL request -> ordered, approvable subtasks)
// ---------------------------------------------------------------------------

export interface TaskSubtask {
  id?: number;
  title: string;
  description: string;
  command: string | null;
  shell: string;
  rationale: string;
  status: "pending" | "approved" | "rejected" | "executed" | "failed" | "cancelled";
  risk_level: string;
  risk_reasons: string[];
  forbidden: boolean;
  requires_approval: boolean;
  approval_id: number | null;
  exit_code: number | null;
  output: string | null;
  error: string | null;
}

export interface TaskPlan {
  id: number;
  title: string;
  description: string;
  request: string;
  status: string;
  source: string;
  subtasks: TaskSubtask[];
  summary: string;
  created_at: string;
  updated_at: string;
  model?: string;
  shell?: string;
  cwd?: string;
  note?: string;
}

export interface TaskPlansResponse {
  plans: TaskPlan[];
  total: number;
}

export interface TaskStatusResponse {
  plan_id: number;
  status: string;
  subtask_count: number;
  subtask_statuses: Record<string, number>;
  pending_approvals: number;
  executable: boolean;
  title: string;
  request: string;
  created_at: string;
  updated_at: string;
}

export async function createTask(
  data: {
    request: string;
    shell?: string;
    cwd?: string;
    source?: string;
  }
): Promise<TaskPlan> {
  return fetchJson<TaskPlan>("/api/tasks", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function listTasks(
  status?: string,
  limit?: number
): Promise<TaskPlansResponse> {
  const params = new URLSearchParams();
  if (status && status !== "all") params.set("status", status);
  if (limit !== undefined) params.set("limit", String(limit));
  const query = params.toString() ? `?${params.toString()}` : "";
  return fetchJson<TaskPlansResponse>(`/api/tasks${query}`);
}

export async function getTask(id: number): Promise<TaskPlan> {
  return fetchJson<TaskPlan>(`/api/tasks/${id}`);
}

export async function approveTask(
  id: number,
  data: { note?: string }
): Promise<TaskPlan> {
  return fetchJson<TaskPlan>(`/api/tasks/${id}/approve`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function cancelTask(
  id: number,
  data: { reason?: string }
): Promise<TaskPlan> {
  return fetchJson<TaskPlan>(`/api/tasks/${id}/cancel`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function taskStatus(id: number): Promise<TaskStatusResponse> {
  return fetchJson<TaskStatusResponse>(`/api/tasks/${id}/status`);
}

// Terminal approval decisions for individual subtask approvals (per-subtask
// approve/reject/cancel), used alongside the plan-level task API.
export async function approveTerminalApproval(
  id: number,
  data: { note?: string; execute?: boolean }
): Promise<{ id: number; status: string; output: string | null; error: string | null; exit_code: number | null; executed_at: string | null }> {
  return fetchJson(`/terminal/approvals/${id}/approve`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function rejectTerminalApproval(
  id: number,
  data: { reason?: string }
): Promise<{ id: number; status: string }> {
  return fetchJson(`/terminal/approvals/${id}/reject`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function cancelTerminalApproval(
  id: number,
  data: { reason?: string }
): Promise<{ id: number; status: string }> {
  return fetchJson(`/terminal/approvals/${id}/cancel`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

// ---------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------

export interface Skill {
  id: number;
  name: string;
  description: string;
  instructions: string;
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface SkillCreate {
  name: string;
  description?: string;
  instructions?: string;
  is_enabled?: boolean;
}

export type SkillUpdate = Partial<SkillCreate>;

export async function getSkills(): Promise<{ skills: Skill[]; total: number }> {
  return fetchJson<{ skills: Skill[]; total: number }>("/api/skills");
}

export async function createSkill(data: SkillCreate): Promise<Skill> {
  return fetchJson<Skill>("/api/skills", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateSkill(
  id: number,
  data: SkillUpdate
): Promise<Skill> {
  return fetchJson<Skill>(`/api/skills/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deleteSkill(id: number): Promise<void> {
  return fetchJson<void>(`/api/skills/${id}`, { method: "DELETE" });
}

// ---------------------------------------------------------------------------
// Knowledge Base
// ---------------------------------------------------------------------------

export interface KnowledgeDocument {
  id: number;
  title: string;
  content: string;
  category: string;
  tags: string[];
  source: string;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeCreate {
  title: string;
  content: string;
  category?: string;
  tags?: string[];
  source?: string;
}

export type KnowledgeUpdate = Partial<KnowledgeCreate>;

export async function getKnowledgeDocuments(params?: {
  query?: string;
  category?: string;
  limit?: number;
  offset?: number;
}): Promise<{ documents: KnowledgeDocument[]; total: number }> {
  const search = new URLSearchParams();
  if (params?.query) search.set("query", params.query);
  if (params?.category) search.set("category", params.category);
  if (params?.limit !== undefined) search.set("limit", String(params.limit));
  if (params?.offset !== undefined) search.set("offset", String(params.offset));
  const query = search.toString() ? `?${search.toString()}` : "";
  return fetchJson<{ documents: KnowledgeDocument[]; total: number }>(
    `/api/knowledge${query}`
  );
}

export async function createKnowledgeDocument(
  data: KnowledgeCreate
): Promise<KnowledgeDocument> {
  return fetchJson<KnowledgeDocument>("/api/knowledge", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateKnowledgeDocument(
  id: number,
  data: KnowledgeUpdate
): Promise<KnowledgeDocument> {
  return fetchJson<KnowledgeDocument>(`/api/knowledge/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deleteKnowledgeDocument(id: number): Promise<void> {
  return fetchJson<void>(`/api/knowledge/${id}`, { method: "DELETE" });
}

// ---------------------------------------------------------------------------
// Activity feed (aggregated from persisted local records)
// ---------------------------------------------------------------------------

export interface ActivityEvent {
  id: string;
  type: string;
  title: string;
  description: string;
  status: string;
  timestamp: string;
  entity_id: number | null;
}

export interface ActivityResponse {
  events: ActivityEvent[];
  total: number;
  counts: Record<string, number>;
}

export async function getActivity(
  type?: string,
  limit?: number
): Promise<ActivityResponse> {
  const params = new URLSearchParams();
  if (type && type !== "all") params.set("type", type);
  if (limit !== undefined) params.set("limit", String(limit));
  const query = params.toString() ? `?${params.toString()}` : "";
  return fetchJson<ActivityResponse>(`/api/activity${query}`);
}

export async function getMessages(
  conversation_id: number,
  limit?: number,
  offset?: number
): Promise<{ messages: Message[]; total: number }> {
  const params = new URLSearchParams();
  if (limit !== undefined) params.set("limit", String(limit));
  if (offset !== undefined) params.set("offset", String(offset));
  const query = params.toString() ? `?${params.toString()}` : "";
  return fetchJson<{ messages: Message[]; total: number }>(
    `/api/conversations/${conversation_id}/messages${query}`
  );
}

// ---------------------------------------------------------------------------
// Chat (streaming, non-persistent /api/chat)
// ---------------------------------------------------------------------------

export async function sendChatMessage(
  body: {
    request_id: string;
    model: string;
    messages: Array<{ role: string; content: string }>;
    temperature?: number;
    context_length?: number;
    max_tokens?: number;
    stream?: boolean;
  },
  onEvent: (event: ChatStreamEvent) => void,
  onComplete: () => void,
  onError: (error: string) => void
): Promise<string> {
  const requestId = body.request_id;
  const response = await fetch(`${BACKEND_URL}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify({
      ...body,
      stream: true,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    onError(errorBody.detail || `Request failed with status ${response.status}`);
    onComplete();
    return requestId;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    onError("No response body available");
    onComplete();
    return requestId;
  }

  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith("data: ")) continue;

        const dataStr = trimmed.slice(6);
        try {
          const event: ChatStreamEvent = JSON.parse(dataStr);

          if (event.error) {
            onError(event.error);
            onComplete();
            return requestId;
          }

          if (event.done) {
            onComplete();
            return requestId;
          }

          if (event.content) {
            onEvent({ content: event.content, done: false });
          }
        } catch {
          // Ignore malformed SSE lines
        }
      }
    }
  } catch (err) {
    onError(err instanceof Error ? err.message : "Stream error");
  } finally {
    reader.releaseLock();
  }

  return requestId;
}

export async function stopGeneration(requestId: string): Promise<{ stopped: boolean }> {
  const response = await fetch(`${BACKEND_URL}/api/chat/stop`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ request_id: requestId }),
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(
      errorBody.detail || `Request failed with status ${response.status}`
    );
  }

  return response.json();
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export async function getProjects(): Promise<{ projects: Project[]; total: number }> {
  return fetchJson<{ projects: Project[]; total: number }>("/api/projects");
}

export async function createProject(data: ProjectCreate): Promise<Project> {
  return fetchJson<Project>("/api/projects", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function getProject(id: number): Promise<Project> {
  return fetchJson<Project>(`/api/projects/${id}`);
}

export async function updateProject(
  id: number,
  data: ProjectUpdate
): Promise<Project> {
  return fetchJson<Project>(`/api/projects/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deleteProject(id: number): Promise<void> {
  return fetchJson<void>(`/api/projects/${id}`, {
    method: "DELETE",
  });
}

export async function getProjectConversations(
  project_id: number,
  limit?: number,
  offset?: number
): Promise<Conversation[]> {
  const params = new URLSearchParams();
  if (limit !== undefined) params.set("limit", String(limit));
  if (offset !== undefined) params.set("offset", String(offset));
  const query = params.toString() ? `?${params.toString()}` : "";
  return fetchJson<Conversation[]>(
    `/api/projects/${project_id}/conversations${query}`
  );
}

export async function createProjectConversation(
  project_id: number,
  data: { title?: string; model?: string }
): Promise<Conversation> {
  return fetchJson<Conversation>(
    `/api/projects/${project_id}/conversations`,
    {
      method: "POST",
      body: JSON.stringify(data),
    }
  );
}

// ---------------------------------------------------------------------------
// Project Files
// ---------------------------------------------------------------------------

export async function getProjectFiles(
  project_id: number
): Promise<ProjectFile[]> {
  return fetchJson<ProjectFile[]>(`/api/projects/${project_id}/files`);
}

export async function uploadProjectFile(
  project_id: number,
  file: File
): Promise<Omit<ProjectFile, "project_id" | "created_at">> {
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(`${BACKEND_URL}/api/projects/${project_id}/files`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const errorBody = await readErrorBody(response);
    throw new Error(
      extractErrorMessage(
        errorBody,
        `Upload failed with status ${response.status}`
      )
    );
  }

  return response.json();
}

export async function readProjectFile(
  project_id: number,
  file_id: number
): Promise<{ content: string | null; mime_type: string; original_filename: string; message?: string }> {
  return fetchJson(
    `/api/projects/${project_id}/files/${file_id}/content`
  );
}

export async function deleteProjectFile(
  project_id: number,
  file_id: number
): Promise<void> {
  return fetchJson<void>(
    `/api/projects/${project_id}/files/${file_id}`,
    { method: "DELETE" }
  );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function getSettings(): Promise<SettingsResponse> {
  return fetchJson<SettingsResponse>("/api/settings");
}

export async function updateSettings(
  data: SettingsUpdate
): Promise<SettingsResponse> {
  return fetchJson<SettingsResponse>("/api/settings", {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function resetSettings(): Promise<SettingsResponse> {
  return fetchJson<SettingsResponse>("/api/settings/reset", {
    method: "POST",
  });
}

// ---------------------------------------------------------------------------
// Memory
// ---------------------------------------------------------------------------

export async function getMemories(
  project_id?: number,
  category?: string,
  limit?: number,
  offset?: number
): Promise<{ memories: MemoryEntry[]; total: number }> {
  const params = new URLSearchParams();
  if (project_id !== undefined) params.set("project_id", String(project_id));
  if (category !== undefined) params.set("category", category);
  if (limit !== undefined) params.set("limit", String(limit));
  if (offset !== undefined) params.set("offset", String(offset));
  const query = params.toString() ? `?${params.toString()}` : "";
  return fetchJson<{ memories: MemoryEntry[]; total: number }>(
    `/api/memory${query}`
  );
}

export async function createMemory(
  data: MemoryEntryCreate
): Promise<MemoryEntry> {
  return fetchJson<MemoryEntry>("/api/memory", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function getMemory(id: number): Promise<MemoryEntry> {
  return fetchJson<MemoryEntry>(`/api/memory/${id}`);
}

export async function updateMemory(
  id: number,
  data: MemoryEntryUpdate
): Promise<MemoryEntry> {
  return fetchJson<MemoryEntry>(`/api/memory/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deleteMemory(id: number): Promise<void> {
  return fetchJson<void>(`/api/memory/${id}`, {
    method: "DELETE",
  });
}

export async function clearMemories(
  project_id?: number
): Promise<void> {
  const params = new URLSearchParams();
  if (project_id !== undefined) params.set("project_id", String(project_id));
  const query = params.toString() ? `?${params.toString()}` : "";
  return fetchJson<void>(`/api/memory${query}`, {
    method: "DELETE",
  });
}

export async function retrieveMemories(
  project_id?: number,
  limit?: number
): Promise<MemoryEntry[]> {
  const params = new URLSearchParams();
  if (project_id !== undefined) params.set("project_id", String(project_id));
  if (limit !== undefined) params.set("limit", String(limit));
  const query = params.toString() ? `?${params.toString()}` : "";
  return fetchJson<MemoryEntry[]>(`/api/memory/retrieve${query}`);
}

export async function searchMemories(
  query: string,
  project_id?: number,
  limit?: number
): Promise<{ memories: MemoryEntry[]; total: number }> {
  const params = new URLSearchParams();
  params.set("query", query);
  if (project_id !== undefined) params.set("project_id", String(project_id));
  if (limit !== undefined) params.set("limit", String(limit));
  // The backend exposes POST /api/memory/search (GET is shadowed / unsupported).
  return fetchJson<{ memories: MemoryEntry[]; total: number }>(
    `/api/memory/search?${params.toString()}`,
    { method: "POST" }
  );
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export async function searchAll(
  query: string,
  limit?: number
): Promise<SearchResponse> {
  const params = new URLSearchParams();
  params.set("q", query);
  if (limit !== undefined) params.set("limit", String(limit));
  return fetchJson<SearchResponse>(`/api/search?${params.toString()}`);
}

// ---------------------------------------------------------------------------
// Backup
// ---------------------------------------------------------------------------

export async function getBackups(): Promise<BackupListResponse> {
  return fetchJson<BackupListResponse>("/api/backup");
}

export async function createBackup(): Promise<BackupInfo> {
  return fetchJson<BackupInfo>("/api/backup", {
    method: "POST",
  });
}

export async function restoreBackup(
  filename: string
): Promise<{ restored_from: string; restored_at: string }> {
  const params = new URLSearchParams();
  params.set("filename", filename);
  return fetchJson(
    `/api/backup/restore?${params.toString()}`,
    { method: "POST" }
  );
}

// ---------------------------------------------------------------------------
// Git workspace
// ---------------------------------------------------------------------------

export interface GitAuthStatus {
  configured: boolean;
  host: string;
  username: string;
  updated_at: string | null;
}

export interface GitWorkspaceStatus {
  git_available: boolean;
  git_version: string | null;
  auth: GitAuthStatus;
  repos_root: string;
  repository_count: number;
}

export interface GitRepository {
  id: number;
  name: string;
  slug: string;
  path: string;
  remote_url: string;
  provider: string;
  default_branch: string;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
  managed: boolean;
}

export interface GitFileChange {
  path: string;
  original_path: string | null;
  index_status: string;
  worktree_status: string;
  kind: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  conflicted: boolean;
}

export interface GitOperationState {
  merging: boolean;
  rebasing: boolean;
  cherry_picking: boolean;
}

export interface GitStatusCounts {
  staged: number;
  unstaged: number;
  untracked: number;
  conflicted: number;
  changed: number;
}

export interface GitStatus {
  available: boolean;
  branch: string;
  detached: boolean;
  head_sha?: string;
  upstream?: string;
  ahead: number;
  behind: number;
  clean: boolean;
  state: GitOperationState;
  staged: GitFileChange[];
  unstaged: GitFileChange[];
  untracked: GitFileChange[];
  conflicted: GitFileChange[];
  counts: GitStatusCounts;
}

export interface GitStatusSummary {
  available: boolean;
  branch: string;
  detached?: boolean;
  ahead: number;
  behind: number;
  clean: boolean;
  counts: GitStatusCounts;
  state?: GitOperationState;
}

export interface GitRepositoryEntry {
  repository: GitRepository;
  status: GitStatusSummary;
}

export interface GitRepositoryListResponse {
  repositories: GitRepositoryEntry[];
  total: number;
}

export interface GitRepositoryDetail {
  repository: GitRepository;
  available: boolean;
  status: GitStatus;
}

export type GitDiffScope = "unstaged" | "staged" | "untracked";

export interface GitDiff {
  path: string;
  scope: GitDiffScope;
  diff: string;
  binary: boolean;
  truncated: boolean;
  message: string;
}

export interface GitOperationResult {
  repository: GitRepository;
  status: GitStatus;
  message: string;
  output: string;
}

export interface GitCommitResult {
  sha: string;
  short_sha: string;
  summary: string;
  output: string;
  message: string;
  status: GitStatus;
  repository: GitRepository;
}

export interface GitCommitSummary {
  sha: string;
  short_sha: string;
  author: string;
  email: string;
  date: string;
  subject: string;
  refs: string[];
}

export interface GitCommitList {
  commits: GitCommitSummary[];
  total: number;
  skip: number;
  limit: number;
  has_more: boolean;
}

export interface GitCommitFile {
  path: string;
  additions: number | null;
  deletions: number | null;
  binary: boolean;
}

export interface GitCommitDetail {
  sha: string;
  short_sha: string;
  author: string;
  email: string;
  date: string;
  committer: string;
  committer_email: string;
  committed_date: string;
  subject: string;
  body: string;
  files: GitCommitFile[];
  diff: string;
  truncated: boolean;
}

export interface GitBranch {
  name: string;
  sha: string;
  short_sha: string;
  upstream: string;
  current: boolean;
  date: string;
  subject: string;
}

export interface GitBranchList {
  current: string;
  detached: boolean;
  branches: GitBranch[];
  message?: string;
}

function repoPath(repoId: number, suffix = ""): string {
  return `/api/git/repositories/${repoId}${suffix}`;
}

export async function getGitWorkspaceStatus(): Promise<GitWorkspaceStatus> {
  return fetchJson("/api/git/status");
}

export async function getGitAuth(): Promise<GitAuthStatus> {
  return fetchJson("/api/git/auth");
}

export async function saveGitToken(
  token: string,
  username?: string
): Promise<GitAuthStatus> {
  return fetchJson("/api/git/auth", {
    method: "POST",
    body: JSON.stringify(
      username ? { token, username } : { token }
    ),
  });
}

export async function removeGitToken(): Promise<GitAuthStatus> {
  return fetchJson("/api/git/auth", { method: "DELETE" });
}

export async function testGitConnection(): Promise<{
  ok: boolean;
  message: string;
}> {
  return fetchJson("/api/git/auth/test", { method: "POST" });
}

export async function getGitRepositories(): Promise<GitRepositoryListResponse> {
  return fetchJson("/api/git/repositories");
}

export async function cloneGitRepository(data: {
  url: string;
  name?: string;
  token?: string;
}): Promise<GitRepositoryDetail> {
  return fetchJson("/api/git/repositories/clone", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function importGitRepository(data: {
  path: string;
  name?: string;
}): Promise<GitRepositoryDetail> {
  return fetchJson("/api/git/repositories/import", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function getGitRepository(
  id: number
): Promise<GitRepositoryDetail> {
  return fetchJson(repoPath(id));
}

export async function renameGitRepository(
  id: number,
  name: string
): Promise<GitRepositoryDetail> {
  return fetchJson(repoPath(id), {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
}

export async function deleteGitRepository(
  id: number,
  deleteFiles = false
): Promise<void> {
  const query = deleteFiles ? "?delete_files=true" : "";
  return fetchJson<void>(`${repoPath(id)}${query}`, { method: "DELETE" });
}

export async function getGitRepositoryStatus(id: number): Promise<GitStatus> {
  return fetchJson(repoPath(id, "/status"));
}

export async function getGitDiff(
  id: number,
  path: string,
  scope: GitDiffScope
): Promise<GitDiff> {
  const params = new URLSearchParams();
  params.set("path", path);
  params.set("scope", scope);
  return fetchJson(repoPath(id, `/diff?${params.toString()}`));
}

export async function stageGitFiles(
  id: number,
  payload: { paths?: string[]; all?: boolean }
): Promise<{ status: GitStatus; message: string }> {
  return fetchJson(repoPath(id, "/stage"), {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function unstageGitFiles(
  id: number,
  payload: { paths?: string[]; all?: boolean }
): Promise<{ status: GitStatus; message: string }> {
  return fetchJson(repoPath(id, "/unstage"), {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function discardGitFiles(
  id: number,
  paths: string[]
): Promise<{ status: GitStatus; message: string }> {
  return fetchJson(repoPath(id, "/discard"), {
    method: "POST",
    body: JSON.stringify({ paths }),
  });
}

export async function commitGitChanges(
  id: number,
  data: { message: string; stage_all?: boolean }
): Promise<GitCommitResult> {
  return fetchJson(repoPath(id, "/commit"), {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function getGitCommits(
  id: number,
  limit = 30,
  skip = 0
): Promise<GitCommitList> {
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  params.set("skip", String(skip));
  return fetchJson(repoPath(id, `/commits?${params.toString()}`));
}

export async function getGitCommitDetail(
  id: number,
  sha: string
): Promise<GitCommitDetail> {
  return fetchJson(repoPath(id, `/commits/${encodeURIComponent(sha)}`));
}

export async function getGitBranches(id: number): Promise<GitBranchList> {
  return fetchJson(repoPath(id, "/branches"));
}

export async function createGitBranch(
  id: number,
  name: string,
  checkout = true
): Promise<GitBranchList> {
  return fetchJson(repoPath(id, "/branches"), {
    method: "POST",
    body: JSON.stringify({ name, checkout }),
  });
}

export async function checkoutGitBranch(
  id: number,
  name: string
): Promise<GitBranchList> {
  return fetchJson(repoPath(id, "/branches/checkout"), {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export async function deleteGitBranch(
  id: number,
  name: string,
  force = false
): Promise<GitBranchList> {
  const params = new URLSearchParams();
  params.set("name", name);
  if (force) params.set("force", "true");
  return fetchJson(repoPath(id, `/branches?${params.toString()}`), {
    method: "DELETE",
  });
}

export async function fetchGitRepository(
  id: number
): Promise<GitOperationResult> {
  return fetchJson(repoPath(id, "/fetch"), { method: "POST" });
}

export async function pullGitRepository(
  id: number,
  strategy: "ff-only" | "merge"
): Promise<GitOperationResult> {
  return fetchJson(repoPath(id, "/pull"), {
    method: "POST",
    body: JSON.stringify({ strategy }),
  });
}

export async function pushGitRepository(
  id: number,
  data: { set_upstream?: boolean; force?: boolean } = {}
): Promise<GitOperationResult> {
  return fetchJson(repoPath(id, "/push"), {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function setGitRemote(
  id: number,
  url: string
): Promise<GitRepositoryDetail & { message: string }> {
  return fetchJson(repoPath(id, "/remote"), {
    method: "PATCH",
    body: JSON.stringify({ url }),
  });
}

export async function abortGitMerge(
  id: number
): Promise<{
  repository: GitRepository;
  status: GitStatus;
  message: string;
}> {
  return fetchJson(repoPath(id, "/merge/abort"), { method: "POST" });
}

// ---------------------------------------------------------------------------
// Local Projects (local folder picker)
// ---------------------------------------------------------------------------

export interface LocalProject {
  id: number;
  name: string;
  absolute_path: string;
  detected_tech: string[];
  package_manager: string;
  git_repository: boolean;
  git_branch: string;
  git_status: string;
  source_directories: string[];
  build_commands: string[];
  test_commands: string[];
  registration_timestamp: string;
  last_opened_timestamp: string | null;
  indexing_status: string;
  project_health: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface LocalProjectListResponse {
  projects: LocalProject[];
  total: number;
}

export interface LocalProjectCreate {
  name: string;
  absolute_path: string;
  detected_tech?: string[];
  package_manager?: string;
  git_repository?: boolean;
  git_branch?: string;
  git_status?: string;
  source_directories?: string[];
  build_commands?: string[];
  test_commands?: string[];
}

export interface LocalProjectUpdate {
  name?: string;
  detected_tech?: string[];
  package_manager?: string;
  git_repository?: boolean;
  git_branch?: string;
  git_status?: string;
  source_directories?: string[];
  build_commands?: string[];
  test_commands?: string[];
  last_opened_timestamp?: string;
  indexing_status?: string;
  project_health?: string;
  status?: string;
}

export interface GitInfo {
  is_repo?: boolean;
  branch?: string;
  status?: string;
  changed_files?: number;
}

export interface PathValidationResponse {
  valid: boolean;
  canonical_path: string;
  exists: boolean;
  is_directory: boolean;
  is_readable: boolean;
  warnings: string[];
  errors: string[];
  detected_tech: string[];
  git_info: GitInfo;
  package_manager: string;
  source_dirs: string[];
  build_commands: string[];
  test_commands: string[];
}

export interface PathValidationRequest {
  path: string;
}

export async function validateLocalPath(
  path: string
): Promise<PathValidationResponse> {
  return fetchJson<PathValidationResponse>("/api/local-projects/validate-path", {
    method: "POST",
    body: JSON.stringify({ path }),
  });
}

export async function getLocalProjects(): Promise<LocalProject[]> {
  const res = await fetchJson<LocalProjectListResponse>("/api/local-projects");
  return res.projects;
}

export async function getLocalProject(id: number): Promise<LocalProject> {
  return fetchJson<LocalProject>(`/api/local-projects/${id}`);
}

export async function createLocalProject(
  data: LocalProjectCreate
): Promise<LocalProject> {
  return fetchJson<LocalProject>("/api/local-projects", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateLocalProject(
  id: number,
  data: LocalProjectUpdate
): Promise<LocalProject> {
  return fetchJson<LocalProject>(`/api/local-projects/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deleteLocalProject(id: number): Promise<void> {
  return fetchJson<void>(`/api/local-projects/${id}`, {
    method: "DELETE",
  });
}

export async function verifyLocalProject(id: number): Promise<{
  exists: boolean;
  is_directory: boolean;
  path: string;
  status: string;
}> {
  return fetchJson<{
    exists: boolean;
    is_directory: boolean;
    path: string;
    status: string;
  }>(`/api/local-projects/${id}/verify`, {
    method: "POST",
  });
}

