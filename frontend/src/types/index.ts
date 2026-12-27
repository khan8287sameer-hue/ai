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
  id: string;
  title: string;
  snippet: string;
  updatedAt: Date;
  messageCount: number;
}

export interface Message {
  id: string;
  conversationId: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: Date;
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
}
