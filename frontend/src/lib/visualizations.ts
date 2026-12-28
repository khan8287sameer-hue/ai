/**
 * API client and types for the Intelligence Center visualization endpoints.
 * All data is real local state returned by /api/visualizations/*.
 */

import { fetchJson } from "./api";

export type VizWindow = "24h" | "7d" | "30d" | "all";

export const VIZ_WINDOWS: Array<{ id: VizWindow; label: string; long: string }> = [
  { id: "24h", label: "24H", long: "last 24 hours" },
  { id: "7d", label: "7D", long: "last 7 days" },
  { id: "30d", label: "30D", long: "last 30 days" },
  { id: "all", label: "ALL", long: "all recorded time" },
];

export interface VizRuntimeModel {
  name: string;
  size?: number | null;
  family?: string | null;
  parameter_size?: string | null;
  quantization?: string | null;
  context_length?: number | null;
  capabilities: string[];
  installed: boolean;
  running: boolean;
}

export interface VizRuntime {
  ollama_connected: boolean;
  ollama_url: string;
  current_model: string;
  active_models: string[];
  models: VizRuntimeModel[];
}

export interface VizGitRepository {
  id: number;
  name: string;
  provider: string;
  managed: boolean;
  remote_url: string;
  available: boolean;
  branch: string;
  clean: boolean | null;
  changed: number;
  staged: number;
  unstaged: number;
  untracked: number;
  conflicted: number;
  ahead: number;
  behind: number;
  operation_state: Record<string, boolean>;
  last_synced_at: string | null;
  error: string | null;
}

export interface VizGitSummary {
  repositories: VizGitRepository[];
  total: number;
  clean: number;
  dirty: number;
  unavailable: number;
}

export interface VizKnowledgeGroup {
  name: string;
  documents: number;
  characters: number;
}

export interface VizKnowledgeDoc {
  id: number;
  title: string;
  category: string;
  characters: number;
  updated_at: string;
}

export interface VizMemoryGroup {
  name: string;
  count: number;
  avg_importance: number | null;
}

export interface VizActivityEvent {
  id: string;
  type: string;
  title: string;
  description: string;
  status: string;
  timestamp: string;
  entity_id: number;
}

export interface VizGraphEvent extends VizActivityEvent {
  node_id: string | null;
  route?: string[];
}

export interface VizTimelineBucket {
  key: string;
  label: string;
  start: string;
  counts: Record<string, number>;
  total: number;
}

export interface VizTimeline {
  bucket: "hour" | "day" | "month";
  buckets: VizTimelineBucket[];
}

export interface VizHeatCell {
  day: number;
  hour: number;
  count: number;
}

export interface VizActivitySummary {
  total: number;
  by_type: Record<string, number>;
  by_status: Record<string, number>;
  timeline: VizTimeline;
  heatmap: VizHeatCell[];
  meta: {
    feed_total: number;
    fetched: number;
    window_total: number;
    truncated: boolean;
  };
  events: VizActivityEvent[];
}

export interface VizSurfaceArea {
  area: string;
  routes: number;
  mutating: number;
  read_only: number;
}

export interface VizSurface {
  total_routes: number;
  mutating_routes: number;
  read_only_routes: number;
  areas: VizSurfaceArea[];
}

export interface VizSecurity {
  backend_bind: string;
  loopback_only: boolean;
  cors_origins: string[];
  tools_simulated: boolean;
  agent_orchestration: boolean;
  knowledge_rag: boolean;
  memory_retrieval_enabled: boolean;
  memory_retrieval_mode: string;
  git_remote_policy: string;
  git_hooks_disabled: boolean;
  git_token_configured: boolean;
  uploaded_files_executed: boolean;
  surface: VizSurface;
}

export interface VizNotAvailable {
  id: string;
  label: string;
  reason: string;
}

export interface VizOverview {
  generated_at: string;
  window: VizWindow;
  window_cutoff: string | null;
  data_source: string;
  db_path: string;
  counts: {
    projects: number;
    conversations: number;
    messages: number;
    memory_entries: number;
    knowledge_documents: number;
    skills: number;
    agents: number;
    agent_activity: number;
    tools: number;
    tool_executions: number;
    git_repositories: number;
  };
  activity: VizActivitySummary;
  knowledge: {
    total_documents: number;
    total_characters: number;
    by_category: VizKnowledgeGroup[];
    documents: VizKnowledgeDoc[];
  };
  memory: {
    total: number;
    project_scoped: number;
    global: number;
    avg_importance: number | null;
    by_category: VizMemoryGroup[];
    retrieval_enabled: boolean;
    retrieval_mode: string;
  };
  agents: {
    total: number;
    enabled: number;
    active_flag: number;
    activity_logs: number;
    orchestration_engine: boolean;
  };
  tools: {
    total: number;
    enabled: number;
    executions: number;
    completed: number;
    failed: number;
    pending: number;
    avg_execution_ms: number | null;
    simulated: boolean;
  };
  skills: {
    total: number;
    enabled: number;
    execution_engine: boolean;
  };
  streaming_messages: number;
  model_usage: {
    models: Array<{
      model: string;
      messages: number;
      assistant_messages: number;
      errors: number;
    }>;
    tokens_recorded: boolean;
    token_note: string;
  };
  runtime: VizRuntime;
  git: VizGitSummary;
  settings: {
    thinking_enabled: boolean;
    streaming_enabled: boolean;
    memory_retrieval_enabled: boolean;
    default_model: string;
  };
  security: VizSecurity;
  not_available: VizNotAvailable[];
}

export interface VizNode {
  id: string;
  label: string;
  category: string;
  sublabel: string;
  description: string;
  weight: number;
  recent_events: number;
  degree?: number;
  present?: boolean;
  metadata: Record<string, unknown>;
}

export interface VizEdge {
  id: string;
  source: string;
  target: string;
  kind: string;
  label: string;
  weight: number;
  recent_events: number;
  active: boolean;
  metadata?: Record<string, unknown>;
}

export interface VizTopology {
  generated_at: string;
  window: VizWindow;
  data_source: string;
  title: string;
  description: string;
  nodes: VizNode[];
  edges: VizEdge[];
  categories: Array<{ id: string; label: string; count: number }>;
  events: VizGraphEvent[];
  event_total: number;
  truncated: boolean;
  truncated_categories: string[];
  not_available: VizNotAvailable[];
  /** Present only on illustrative preview datasets. */
  is_demo?: boolean;
  demo_note?: string;
}

export interface VizOrchestration {
  engine_implemented: boolean;
  task_delegation: string;
  agent_to_agent_messages: number;
  recorded_events_in_window: number;
  recent_tool_executions: number;
  note: string;
}

export interface VizAiGraph {
  generated_at: string;
  window: VizWindow;
  data_source: string;
  title: string;
  description: string;
  nodes: VizNode[];
  edges: VizEdge[];
  events: VizGraphEvent[];
  event_total: number;
  orchestration: VizOrchestration;
  truncated_agents: boolean;
  truncated_tools: boolean;
  truncated_conversations: boolean;
}

export interface VizThreats {
  generated_at: string;
  window: VizWindow;
  data_source: string;
  available: boolean;
  verified_events: ThreatEvent[];
  sources: string[];
  event_total: number;
  message: string;
  demo_available: boolean;
  demo_note: string;
}

// ---------------------------------------------------------------------------
// Threat-map event types (shared by live endpoint and illustrative preview)
// ---------------------------------------------------------------------------

export type ThreatSeverity = "low" | "medium" | "high" | "critical";

export type ThreatCategory =
  | "malware"
  | "phishing"
  | "botnet"
  | "intrusion"
  | "ddos"
  | "scanning"
  | "ransomware";

export interface ThreatGeoPoint {
  label: string;
  country: string;
  region: string;
  lat: number;
  lon: number;
}

export interface ThreatEvent {
  id: string;
  title: string;
  category: ThreatCategory;
  severity: ThreatSeverity;
  timestamp: string;
  hoursAgo: number;
  source: ThreatGeoPoint;
  target?: ThreatGeoPoint;
  count: number;
  description: string;
  demo: boolean;
}

// ---------------------------------------------------------------------------
// Fetch helpers
// ---------------------------------------------------------------------------

function windowQuery(window: VizWindow): string {
  return `?window=${encodeURIComponent(window)}`;
}

export async function getVizOverview(
  window: VizWindow,
  signal?: AbortSignal
): Promise<VizOverview> {
  return fetchJson<VizOverview>(
    `/api/visualizations/overview${windowQuery(window)}`,
    { signal }
  );
}

export async function getVizTopology(
  window: VizWindow,
  signal?: AbortSignal
): Promise<VizTopology> {
  return fetchJson<VizTopology>(
    `/api/visualizations/topology${windowQuery(window)}`,
    { signal }
  );
}

export async function getVizAiGraph(
  window: VizWindow,
  signal?: AbortSignal
): Promise<VizAiGraph> {
  return fetchJson<VizAiGraph>(
    `/api/visualizations/ai-graph${windowQuery(window)}`,
    { signal }
  );
}

export async function getVizThreats(
  window: VizWindow,
  signal?: AbortSignal
): Promise<VizThreats> {
  return fetchJson<VizThreats>(
    `/api/visualizations/threats${windowQuery(window)}`,
    { signal }
  );
}
