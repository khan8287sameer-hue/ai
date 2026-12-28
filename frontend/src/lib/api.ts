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

async function fetchJson<T>(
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
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(
      errorBody.detail || `Request failed with status ${response.status}`
    );
  }

  return response.json();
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
  if (include_archived !== undefined) params.set("include_archived", "true");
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
  const response = await fetch(`${BACKEND_URL}/api/conversations/${conversationId}/messages/stream`, {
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
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(
      errorBody.detail || `Request failed with status ${response.status}`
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

export async function createMessage(
  conversation_id: number,
  role: string,
  content: string,
  model?: string | null,
  request_id?: string | null,
  status?: string,
  generation_metadata?: Record<string, unknown>
): Promise<Message> {
  return fetchJson<Message>("/api/conversations", {
    method: "POST",
    body: JSON.stringify({
      conversation_id,
      role,
      content,
      model,
      request_id,
      status,
      generation_metadata,
    }),
  });
}

// ---------------------------------------------------------------------------
// Chat (streaming)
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
): Promise<ProjectFile> {
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(`${BACKEND_URL}/api/projects/${project_id}/files`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(
      errorBody.detail || `Upload failed with status ${response.status}`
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
  return fetchJson<{ memories: MemoryEntry[]; total: number }>(
    `/api/memory/search?${params.toString()}`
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
