export type Theme = "dark" | "light";

export interface NavigationItem {
  id: string;
  label: string;
  icon: string;
  href: string;
  disabled?: boolean;
  comingSoon?: boolean;
  phase?: number;
}

export interface Conversation {
  id: number;
  title: string;
  snippet: string;
  updated_at: string;
  message_count: number;
  project_id?: number | null;
  model?: string;
  archived_at?: string | null;
}

export interface Message {
  id: number;
  conversation_id: number;
  role: "user" | "assistant" | "system";
  content: string;
  created_at: string;
  updated_at?: string;
  status?: "completed" | "streaming" | "stopped" | "error";
  model?: string;
  request_id?: string;
  generation_metadata?: Record<string, unknown>;
  streaming?: boolean;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  status: "installed" | "connected" | "disconnected" | "unavailable";
  contextWindow?: number;
  size?: number;
  family?: string;
  parameterSize?: string;
  quantization?: string;
  running?: boolean;
}

export interface SystemStatus {
  ollamaConnected: boolean;
  currentModel: string | null;
  cpuUsage: string | null;
  ramUsage: string | null;
  activeAgents: number;
}

export interface QuickAction {
  id: string;
  label: string;
  icon: string;
  href: string;
  disabled?: boolean;
  description: string;
}

export interface ActivityItem {
  id: string;
  action: string;
  target: string;
  timestamp: Date;
  status: "success" | "warning" | "error" | "info";
}

export interface ChatRequest {
  request_id: string;
  model: string;
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  context_length?: number;
  max_tokens?: number;
  stream?: boolean;
}

export interface RuntimeStatus {
  ollama_connected: boolean;
  ollama_url: string;
  current_model: string | null;
  active_models: string[];
}

export interface GenerationSettings {
  temperature: number;
  context_length: number;
  max_tokens: number;
  top_p: number;
  top_k: number;
  repeat_penalty: number;
  streaming_enabled: boolean;
}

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

export interface SettingItem {
  key: string;
  value: string;
}

export interface BackupInfo {
  filename: string;
  path: string;
  size_bytes: number;
  checksum: string;
  created_at: string;
}

export interface SearchResult {
  type: string;
  id: number;
  title?: string;
  content?: string;
  created_at?: string;
}
