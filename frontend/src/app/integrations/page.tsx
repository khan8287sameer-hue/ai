"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Plus,
  Trash2,
  RefreshCw,
  AlertTriangle,
  Shield,
  Database,
  Copy,
  Monitor as MonitorIcon,
  FileText,
} from "lucide-react";
import {
  listMcpServers,
  createMcpServer,
  updateMcpServer,
  deleteMcpServer,
  connectMcpServer,
  getMcpServerTools,
  callMcpTool,
  listMcpCalls,
  approveMcpCall,
  denyMcpCall,
  cancelMcpCall,
  McpServer,
  McpTool,
  McpToolCall,
  McpServerCreate,
  mcpStatusColor,
} from "@/lib/integrations";
import {
  listPlaybooks,
  createPlaybook,
  updatePlaybook,
  deletePlaybook,
  renderPlaybook,
  Playbook,
  PlaybookStep,
  PlaybookInput,
  categoryColor,
} from "@/lib/playbooks";

type Tab = "mcp" | "playbooks" | "artex";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

interface ArtexStatus {
  enabled: boolean;
  base_url: string;
  service: {
    reachable: boolean;
    status_code: number | null;
    health: unknown;
    ready: unknown;
    error: string;
  };
  vendored: { present: boolean; path: string; license: string };
  source_commit: string;
}

type LineListValue = string[];

function parseKeyValueLines(lines: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const sep = line.indexOf("=");
    if (sep === -1) continue;
    const key = line.slice(0, sep).trim();
    const value = line.slice(sep + 1).trim();
    if (key) out[key] = value;
  }
  return out;
}

function formatRelativeTime(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  return `${diffDays}d ago`;
}

function truncate(str: string, len: number): string {
  if (str.length <= len) return str;
  return str.slice(0, len) + "…";
}

export default function IntegrationsPage() {
  const [tab, setTab] = useState<Tab>("mcp");
  const [artexStatus, setArtexStatus] = useState<ArtexStatus | null>(null);
  const [artexLoading, setArtexLoading] = useState(false);
  const [artexError, setArtexError] = useState<string | null>(null);

  const loadArtexStatus = useCallback(async () => {
    setArtexLoading(true);
    setArtexError(null);
    try {
      const res = await fetch(`${BACKEND_URL}/api/artex/status`);
      if (!res.ok) throw new Error(`ARTEX status request failed (${res.status})`);
      setArtexStatus((await res.json()) as ArtexStatus);
    } catch (err) {
      setArtexError(err instanceof Error ? err.message : "Failed to load ARTEX status");
    } finally {
      setArtexLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadArtexStatus();
    }, 0);
    return () => clearTimeout(id);
  }, [loadArtexStatus]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /* ---------------------------- MCP state ---------------------------- */
  const [servers, setServers] = useState<McpServer[]>([]);
  const [selectedServer, setSelectedServer] = useState<McpServer | null>(null);
  const [openAddServer, setOpenAddServer] = useState(false);
  const [serverForm, setServerForm] = useState<McpServerCreate>({
    name: "",
    description: "",
    command: "",
    args: [],
    env: {},
    secret_refs: {},
    enabled: true,
    requires_approval: true,
  });
  const [savingServer, setSavingServer] = useState(false);
  const [deleteServerId, setDeleteServerId] = useState<number | null>(null);
  const [connectingId, setConnectingId] = useState<number | null>(null);

  const [toolCallForm, setToolCallForm] = useState<{
    tool_name: string;
    arguments: string;
  }>({ tool_name: "", arguments: "{}" });
  const [callResult, setCallResult] = useState<McpToolCall | null>(null);
  const [calls, setCalls] = useState<McpToolCall[]>([]);
  const [callsLoading, setCallsLoading] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* ---------------------------- Playbooks state ---------------------- */
  const [playbooks, setPlaybooks] = useState<Playbook[]>([]);
  const [playbooksLoading, setPlaybooksLoading] = useState(true);
  const [playbooksError, setPlaybooksError] = useState<string | null>(null);
  const [openAddPlaybook, setOpenAddPlaybook] = useState(false);
  const [playbookForm, setPlaybookForm] = useState<{
    name: string;
    description: string;
    category: string;
    steps: string;
    inputsJson: string;
  }>({ name: "", description: "", category: "general", steps: "", inputsJson: "[]" });
  const [savingPlaybook, setSavingPlaybook] = useState(false);
  const [deletePlaybookId, setDeletePlaybookId] = useState<number | null>(null);

  const [openRender, setOpenRender] = useState<Playbook | null>(null);
  const [renderForm, setRenderForm] = useState<Record<string, string>>({});
  const [rendering, setRendering] = useState(false);
  const [renderResult, setRenderResult] = useState<{
    markdown: string;
    compiled_steps: Array<{ number: number; title: string; description: string; optional: boolean }>;
  } | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  /* ---------------------------- Loaders ------------------------------ */

  const loadServers = useCallback(async () => {
    try {
      const res = await listMcpServers();
      setServers(res.servers);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load MCP servers"
      );
    }
  }, []);

  const loadCalls = useCallback(async (serverId?: number) => {
    setCallsLoading(true);
    try {
      const res = await listMcpCalls(serverId !== undefined ? { server_id: serverId } : undefined);
      setCalls(res.calls);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tool calls");
    } finally {
      setCallsLoading(false);
    }
  }, []);

  const loadPlaybooks = useCallback(async () => {
    setPlaybooksLoading(true);
    try {
      const res = await listPlaybooks();
      setPlaybooks(res.playbooks);
      setPlaybooksError(null);
    } catch (err) {
      setPlaybooksError(err instanceof Error ? err.message : "Failed to load playbooks");
    } finally {
      setPlaybooksLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(async () => {
      await loadServers();
      await loadCalls();
      await loadPlaybooks();
      setLoading(false);
    }, 0);
    return () => clearTimeout(id);
  }, [loadServers, loadCalls, loadPlaybooks]);

  /* Poll tool calls every 2s while any are pending. */
  useEffect(() => {
    const hasPending = calls.some((c) => c.status === "pending_approval" || c.status === "approved");
    if (hasPending && selectedServer) {
      pollRef.current = setTimeout(async () => {
        await loadCalls(selectedServer.id);
      }, 2000);
    }
    return () => {
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, [calls, selectedServer, loadCalls]);

  /* ---------------------------- MCP handlers ------------------------- */

  const handleAddServer = () => {
    setServerForm({
      name: "",
      description: "",
      command: "",
      args: [],
      env: {},
      secret_refs: {},
      enabled: true,
      requires_approval: true,
    });
    setOpenAddServer(true);
  };

  const handleSaveServer = async () => {
    const values = { ...serverForm };
    if (!values.name.trim()) {
      setError("Server name is required");
      return;
    }
    if (!values.command.trim()) {
      setError("Command is required");
      return;
    }
    const args = (values.args ?? []).filter(Boolean);
    const payload: McpServerCreate = {
      name: values.name.trim(),
      description: (values.description ?? "").trim(),
      command: values.command.trim(),
      args,
      env: values.env,
      secret_refs: values.secret_refs,
      enabled: values.enabled,
      requires_approval: values.requires_approval,
    };
    setSavingServer(true);
    setError(null);
    try {
      await createMcpServer(payload);
      setOpenAddServer(false);
      await loadServers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create server");
    } finally {
      setSavingServer(false);
    }
  };

  const handleToggleEnabled = async (server: McpServer) => {
    setError(null);
    try {
      await updateMcpServer(server.id, { enabled: !server.enabled });
      await loadServers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update server");
    }
  };

  const handleConnect = async (server: McpServer) => {
    setConnectingId(server.id);
    setError(null);
    try {
      const updated = await connectMcpServer(server.id);
      setServers((prev) =>
        prev.map((s) => (s.id === server.id ? updated : s))
      );
      if (selectedServer?.id === server.id) setSelectedServer(updated);
      await loadCalls(server.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connect failed");
    } finally {
      setConnectingId(null);
    }
  };

  const handleDeleteServer = (server: McpServer) => {
    if (!window.confirm(`Delete MCP server '${server.name}'? This also removes its tool call history.`)) return;
    setDeleteServerId(server.id);
    (async () => {
      try {
        await deleteMcpServer(server.id);
        setDeleteServerId(null);
        setServers((prev) => prev.filter((s) => s.id !== server.id));
        if (selectedServer?.id === server.id) setSelectedServer(null);
        await loadServers();
        await loadCalls();
      } catch (err) {
        setDeleteServerId(null);
        setError(err instanceof Error ? err.message : "Failed to delete server");
      }
    })();
  };

  const handleSelectServer = (server: McpServer) => {
    setSelectedServer(server);
    setCallResult(null);
    void loadCalls(server.id);
  };

  const handleToolSelect = (tool: McpTool) => {
    setToolCallForm((prev) => ({
      ...prev,
      tool_name: tool.name,
      arguments: JSON.stringify(tool.inputSchema, null, 2),
    }));
  };

  const handleRunTool = async () => {
    if (!selectedServer) return;
    setError(null);
    let argumentsObj: Record<string, unknown> = {};
    try {
      argumentsObj = toolCallForm.arguments.trim()
        ? (JSON.parse(toolCallForm.arguments) as Record<string, unknown>)
        : {};
    } catch {
      setError("Arguments must be valid JSON");
      return;
    }
    try {
      const result = await callMcpTool(selectedServer.id, {
        tool_name: toolCallForm.tool_name,
        arguments: argumentsObj,
      });
      setCallResult(result);
      await loadCalls(selectedServer.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tool call failed");
    }
  };

  const handleApproveCall = async (call: McpToolCall) => {
    setError(null);
    try {
      const updated = await approveMcpCall(call.id);
      setCallResult(updated);
      await loadCalls(selectedServer?.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approve failed");
    }
  };

  const handleDenyCall = async (call: McpToolCall) => {
    setError(null);
    try {
      await denyMcpCall(call.id);
      await loadCalls(selectedServer?.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Deny failed");
    }
  };

  const handleCancelCall = async (call: McpToolCall) => {
    setError(null);
    try {
      await cancelMcpCall(call.id);
      await loadCalls(selectedServer?.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cancel failed");
    }
  };

  /* ------------------------- Playbook handlers ----------------------- */

  const handleAddPlaybook = () => {
    setPlaybookForm({
      name: "",
      description: "",
      category: "general",
      steps: "",
      inputsJson: "[]",
    });
    setOpenAddPlaybook(true);
  };

  const handleSavePlaybook = async () => {
    const values = { ...playbookForm };
    if (!values.name.trim()) {
      setPlaybooksError("Playbook name is required");
      return;
    }
    let steps: PlaybookStep[] = [];
    try {
      steps = values.steps
        .split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((title) => ({ title, description: "" }));
    } catch {
      setPlaybooksError("Invalid steps");
      return;
    }
    let inputs: PlaybookInput[] = [];
    try {
      inputs = values.inputsJson.trim() ? (JSON.parse(values.inputsJson) as PlaybookInput[]) : [];
    } catch {
      setPlaybooksError("Inputs must be valid JSON");
      return;
    }
    if (steps.length === 0) {
      setPlaybooksError("At least one step is required");
      return;
    }
    setSavingPlaybook(true);
    setPlaybooksError(null);
    try {
      await createPlaybook({
        name: values.name.trim(),
        description: values.description.trim(),
        category: values.category.trim() || "general",
        inputs,
        steps,
      });
      setOpenAddPlaybook(false);
      await loadPlaybooks();
    } catch (err) {
      setPlaybooksError(err instanceof Error ? err.message : "Failed to create playbook");
    } finally {
      setSavingPlaybook(false);
    }
  };

  const handleDeletePlaybook = (playbook: Playbook) => {
    if (!window.confirm(`Delete playbook '${playbook.name}'?`)) return;
    setDeletePlaybookId(playbook.id);
    (async () => {
      try {
        await deletePlaybook(playbook.id);
        setDeletePlaybookId(null);
        setPlaybooks((prev) => prev.filter((p) => p.id !== playbook.id));
        await loadPlaybooks();
      } catch (err) {
        setDeletePlaybookId(null);
        setPlaybooksError(err instanceof Error ? err.message : "Failed to delete playbook");
      }
    })();
  };

  const handleRender = (playbook: Playbook) => {
    const initial: Record<string, string> = {};
    (playbook.inputs || []).forEach((inp) => {
      initial[inp.key] = inp.default ?? "";
    });
    setRenderForm(initial);
    setRenderResult(null);
    setRenderError(null);
    setOpenRender(playbook);
  };

  const handleRenderSubmit = async () => {
    setRendering(true);
    setPlaybooksError(null);
    setRenderError(null);
    try {
      const result = await renderPlaybook(openRender!.id, { inputs: renderForm });
      setRenderResult(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Render failed";
      setPlaybooksError(message);
      setRenderError(message);
    } finally {
      setRendering(false);
    }
  };

  /* ----------------------------- Render ------------------------------ */

  const mcpServers = useMemo(() => servers, [servers]);
  const builtinPlaybooks = useMemo(
    () => playbooks.filter((p) => p.is_builtin),
    [playbooks]
  );
  const customPlaybooks = useMemo(
    () => playbooks.filter((p) => !p.is_builtin),
    [playbooks]
  );

  return (
    <PageShell sectionTitle="Integrations">
      <div className="p-6">
        <PageHeader
          title="Integrations"
          subtitle="Local MCP servers and playbooks. MCP servers run as local stdio processes you connect to; tool calls are approval-gated and audited. Playbooks are safe runbooks rendered to markdown."
        />

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-status-disconnected/30 bg-status-disconnected/5 p-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-status-disconnected" />
              <p className="text-xs text-status-disconnected">{error}</p>
            </div>
          </div>
        )}
        {playbooksError && (
          <div role="alert" className="mb-4 rounded-lg border border-status-disconnected/30 bg-status-disconnected/5 p-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-status-disconnected" />
              <p className="text-xs text-status-disconnected">{playbooksError}</p>
            </div>
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-1 mb-6 border-b border-border/50 pb-2">
          <button
            type="button"
            onClick={() => setTab("mcp")}
            className={cn(
              "px-3 py-2 text-xs font-medium border-b-2 transition-colors",
              tab === "mcp"
                ? "border-neon-green text-neon-green bg-neon-green/5"
                : "border-transparent text-text-muted hover:text-text-primary"
            )}
          >
            MCP Servers
          </button>
          <button
            type="button"
            onClick={() => setTab("playbooks")}
            className={cn(
              "px-3 py-2 text-xs font-medium border-b-2 transition-colors",
              tab === "playbooks"
                ? "border-neon-green text-neon-green bg-neon-green/5"
                : "border-transparent text-text-muted hover:text-text-primary"
            )}
          >
            Playbooks
          </button>
          <button
            type="button"
            onClick={() => setTab("artex")}
            className={cn(
              "px-3 py-2 text-xs font-medium border-b-2 transition-colors",
              tab === "artex"
                ? "border-neon-green text-neon-green bg-neon-green/5"
                : "border-transparent text-text-muted hover:text-text-primary"
            )}
          >
            ARTEX Engine
          </button>
        </div>

        {tab === "mcp" ? (
          <McpsSection
            servers={mcpServers}
            loading={loading}
            selectedServer={selectedServer}
            onSelect={handleSelectServer}
            onAdd={handleAddServer}
            onSave={handleSaveServer}
            onToggleEnabled={handleToggleEnabled}
            onConnect={handleConnect}
            onDelete={handleDeleteServer}
            savingServer={savingServer}
            connectingId={connectingId}
            deleteServerId={deleteServerId}
            serverForm={serverForm}
            setServerForm={setServerForm}
            openAddServer={openAddServer}
            setOpenAddServer={setOpenAddServer}
            toolCallForm={toolCallForm}
            setToolCallForm={setToolCallForm}
            callResult={callResult}
            setCallResult={setCallResult}
            calls={calls}
            callsLoading={callsLoading}
            onToolSelect={handleToolSelect}
            onRunTool={handleRunTool}
            onApproveCall={handleApproveCall}
            onDenyCall={handleDenyCall}
            onCancelCall={handleCancelCall}
            onRefreshCalls={() => void loadCalls(selectedServer?.id)}
          />
        ) : tab === "playbooks" ? (
          <PlaybooksSection
            playbooks={playbooks}
            loading={playbooksLoading}
            error={playbooksError}
            builtinPlaybooks={builtinPlaybooks}
            customPlaybooks={customPlaybooks}
            openAddPlaybook={openAddPlaybook}
            setOpenAddPlaybook={setOpenAddPlaybook}
            playbookForm={playbookForm}
            setPlaybookForm={setPlaybookForm}
            savingPlaybook={savingPlaybook}
            onAdd={handleAddPlaybook}
            onSave={handleSavePlaybook}
            onDelete={handleDeletePlaybook}
            deletePlaybookId={deletePlaybookId}
            onRender={handleRender}
            openRender={openRender}
            setOpenRender={setOpenRender}
            renderForm={renderForm}
            setRenderForm={setRenderForm}
            renderResult={renderResult}
            setRenderResult={setRenderResult}
            renderError={renderError}
            setRenderError={setRenderError}
            rendering={rendering}
            onRenderSubmit={handleRenderSubmit}
          />
        ) : (
          <ArtexSection
            status={artexStatus}
            loading={artexLoading}
            error={artexError}
            onRefresh={() => void loadArtexStatus()}
          />
        )}
      </div>
    </PageShell>
  );
}

/* ============================ ARTEX Section ============================ */

function ArtexSection({
  status,
  loading,
  error,
  onRefresh,
}: {
  status: ArtexStatus | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}) {
  const reachable = status ? status.service.reachable : false;
  return (
    <div className="flex flex-col gap-4">
      <SectionCard
        title="ARTEX Engine (vendored local service)"
        description="Complete ARTEX source is vendored at third_party/artex (AGPL-3.0) and runs as a separate local service. elevyn.log never contacts upstream ARTEX infrastructure."
      >
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <Badge variant={reachable ? "success" : "secondary"} className="text-[10px] px-2 py-1">
            {loading ? "Checking…" : reachable ? "Reachable" : "Unavailable"}
          </Badge>
          {status && (
            <span className="text-[10px] font-mono text-text-muted">
              {status.base_url} · commit {status.source_commit.slice(0, 12)}
            </span>
          )}
          <Button variant="ghost" size="sm" onClick={onRefresh} disabled={loading}>
            <RefreshCw className="h-3 w-3 mr-1" /> Refresh
          </Button>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-status-disconnected/30 bg-status-disconnected/5 p-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-status-disconnected" />
              <p className="text-xs text-status-disconnected">{error}</p>
            </div>
          </div>
        )}

        {status && !reachable && (
          <p className="text-xs text-text-secondary mb-4">
            The ARTEX service is not responding at its local address. Start it from the vendored
            source (see <span className="font-mono">docs/ARTEX_DEPLOYMENT_GUIDE.md</span>):
            <span className="block font-mono text-[11px] mt-2 text-text-muted">
              cd third_party/artex; docker compose up -d --build postgres artex artex-runner
            </span>
            elevyn.log keeps working fully without it — this status is informational only.
          </p>
        )}

        {status && (
          <div className="grid gap-3 sm:grid-cols-3 text-xs">
            <div className="p-3 rounded border border-border/50">
              <p className="text-text-muted text-[10px] uppercase tracking-wider">Vendored source</p>
              <p className="font-mono text-text-primary mt-1">{status.vendored.present ? "present" : "missing"}</p>
              <p className="text-text-secondary mt-1">{status.vendored.path}</p>
            </div>
            <div className="p-3 rounded border border-border/50">
              <p className="text-text-muted text-[10px] uppercase tracking-wider">License</p>
              <p className="text-text-primary mt-1">{status.vendored.license}</p>
            </div>
            <div className="p-3 rounded border border-border/50">
              <p className="text-text-muted text-[10px] uppercase tracking-wider">Service detail</p>
              <p className="text-text-secondary mt-1 break-all">
                {status.service.error || `HTTP ${status.service.status_code ?? "—"}`}
              </p>
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  );
}

/* ============================ MCP Section ============================ */

interface McpsSectionProps {
  servers: McpServer[];
  loading: boolean;
  selectedServer: McpServer | null;
  onSelect: (server: McpServer) => void;
  onAdd: () => void;
  onSave: () => void;
  onToggleEnabled: (server: McpServer) => void;
  onConnect: (server: McpServer) => void;
  onDelete: (server: McpServer) => void;
  savingServer: boolean;
  connectingId: number | null;
  deleteServerId: number | null;
  serverForm: McpServerCreate;
  setServerForm: React.Dispatch<React.SetStateAction<McpServerCreate>>;
  openAddServer: boolean;
  setOpenAddServer: (open: boolean) => void;
  toolCallForm: { tool_name: string; arguments: string };
  setToolCallForm: React.Dispatch<React.SetStateAction<{ tool_name: string; arguments: string }>>;
  callResult: McpToolCall | null;
  setCallResult: React.Dispatch<React.SetStateAction<McpToolCall | null>>;
  calls: McpToolCall[];
  callsLoading: boolean;
  onToolSelect: (tool: McpTool) => void;
  onRunTool: () => void;
  onApproveCall: (call: McpToolCall) => void;
  onDenyCall: (call: McpToolCall) => void;
  onCancelCall: (call: McpToolCall) => void;
  onRefreshCalls: () => void;
}

function McpsSection({
  servers,
  loading,
  selectedServer,
  onSelect,
  onAdd,
  onSave,
  onToggleEnabled,
  onConnect,
  onDelete,
  savingServer,
  connectingId,
  deleteServerId,
  serverForm,
  setServerForm,
  openAddServer,
  setOpenAddServer,
  toolCallForm,
  setToolCallForm,
  callResult,
  setCallResult,
  calls,
  callsLoading,
  onToolSelect,
  onRunTool,
  onApproveCall,
  onDenyCall,
  onCancelCall,
  onRefreshCalls,
}: McpsSectionProps) {
  const handleArgLineChange = (
    e: React.ChangeEvent<HTMLTextAreaElement>,
    field: "args" | "env" | "secret_refs"
  ) => {
    const lines = e.target.value.split(/\n+/);
    if (field === "args") {
      setServerForm((prev) => ({ ...prev, args: lines.filter(Boolean) }));
    } else if (field === "env") {
      setServerForm((prev) => ({ ...prev, env: parseKeyValueLines(lines) }));
    } else {
      setServerForm((prev) => ({ ...prev, secret_refs: parseKeyValueLines(lines) }));
    }
  };

  return (
    <div className="space-y-6">
      {/* Info banner */}
      <SectionCard accent="cyan" title="About MCP servers" description="Local stdio processes you connect to on demand.">
        <div className="flex items-start gap-2 rounded-lg border border-border bg-black-deep p-3">
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-viz-cyan" />
          <p className="text-[11px] leading-relaxed text-text-secondary">
            Servers are launched only when you connect or call a tool. All tool
            calls on servers that require approval are gated behind an explicit
            approve/deny step and recorded in the audit trail. Secrets are
            referenced from the Vault by name — values are never exposed.
          </p>
        </div>
      </SectionCard>

      {/* Servers list */}
      <SectionCard title="MCP Servers" description="Configure and connect to local MCP stdio servers.">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <Button variant="primary" size="sm" onClick={onAdd} disabled={savingServer}>
              <Plus className="h-4 w-4 mr-2" /> Add Server
            </Button>
          </div>
          {loading && <span className="text-xs text-text-muted">Loading…</span>}
        </div>

        {loading ? (
          <div className="min-h-[200px] flex items-center justify-center">
            <p className="text-xs text-text-muted">Loading servers…</p>
          </div>
        ) : servers.length === 0 ? (
          <EmptyState
            title="No MCP servers configured"
            description="Add your first local MCP server to discover and call its tools."
            icon={MonitorIcon}
            actionLabel="Add Server"
            onAction={onAdd}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-surface-hover border-b border-border/50">
                  <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">Name</th>
                  <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">Status</th>
                  <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">Command</th>
                  <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">Tools</th>
                  <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">Approval</th>
                  <th className="px-4 py-3 text-right text-[10px] font-semibold text-text-muted uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {servers.map((server) => (
                  <tr key={server.id} className="hover:bg-surface-hover transition-colors">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onSelect(server)}
                        className="flex items-center gap-2 w-full text-text-primary hover:text-text-primary"
                      >
                        <Database className="h-4 w-4 shrink-0" />
                        <span className="font-medium truncate">{server.name}</span>
                      </button>
                      {server.description && (
                        <p className="text-[10px] text-text-muted truncate" title={server.description}>
                          {server.description}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={mcpStatusColor(server.status)} className="text-[10px]">
                        {server.status}
                      </Badge>
                      {server.last_error && (
                        <span className="ml-2 text-[10px] text-status-disconnected" title={server.last_error}>
                          {truncate(server.last_error, 40)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-text-secondary font-mono text-xs truncate" title={server.command}>
                      {server.command} {server.args.length > 0 ? ` ${server.args.join(" ")}` : ""}
                    </td>
                    <td className="px-4 py-3 text-text-secondary text-xs">{server.tools.length}</td>
                    <td className="px-4 py-3 text-text-secondary text-xs">
                      {server.requires_approval ? <Badge variant="secondary" className="text-[9px] px-1.5 py-0.5">approval</Badge> : <span className="text-[10px] text-text-muted">open</span>}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {!server.enabled || server.status === "disconnected" ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={connectingId === server.id || savingServer}
                          onClick={() => onConnect(server)}
                          isLoading={connectingId === server.id}
                        >
                          {connectingId === server.id ? "Connecting…" : "Connect"}
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={savingServer}
                          onClick={() => onConnect(server)}
                        >
                          <RefreshCw className="h-3 w-3 mr-1" /> Reconnect
                        </Button>
                      )}
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={deleteServerId === server.id || savingServer}
                        onClick={() => onDelete(server)}
                      >
                        <Trash2 className="h-3 w-3 mr-1" /> Delete
                      </Button>
                      <button
                        type="button"
                        onClick={() => onToggleEnabled(server)}
                        disabled={savingServer}
                        aria-label={`${server.enabled ? "Disable" : "Enable"} ${server.name}`}
                        data-testid={`toggle-mcp-${server.id}`}
                        className="text-[10px] underline underline-offset-4 hover:text-text-primary ml-2 disabled:opacity-50"
                      >
                        {server.enabled ? "Disable" : "Enable"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Server detail + tool calls */}
      {selectedServer && (
        <div className="grid gap-6 sm:grid-cols-1 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-6">
            <SectionCard
              title={`Tools — ${selectedServer.name}`}
              description={selectedServer.status === "connected" ? `${selectedServer.tools.length} tool(s) discovered` : "Connect the server to discover tools."}
            >
              {selectedServer.status !== "connected" ? (
                <div className="text-center py-6">
                  <p className="text-xs text-text-muted">
                    Server is {selectedServer.status}. Connect to discover tools.
                  </p>
                </div>
              ) : selectedServer.tools.length === 0 ? (
                <div className="text-center py-6">
                  <p className="text-xs text-text-muted">No tools discovered.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {selectedServer.tools.map((tool) => (
                    <div
                      key={tool.name}
                      className="p-3 rounded border border-border/60 bg-black-deep hover:border-border hover:bg-surface-hover transition-colors"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-medium text-text-primary">{tool.name}</span>
                        <button
                          type="button"
                          onClick={() => onToolSelect(tool)}
                          className="text-[10px] underline underline-offset-4 hover:text-viz-cyan"
                        >
                          Use tool
                        </button>
                      </div>
                      {tool.description && (
                        <p className="text-[10px] text-text-secondary truncate">{tool.description}</p>
                      )}
                      <details className="mt-2 text-[10px] text-text-muted">
                        <summary className="cursor-pointer underline">inputSchema</summary>
                        <pre className="mt-1 text-[10px] text-text-secondary overflow-x-auto">
                          {JSON.stringify(tool.inputSchema, null, 2)}
                        </pre>
                      </details>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>

            <SectionCard title="Tool Calls" description="Approval-gated tool call history and audit trail.">
              <div className="flex items-center justify-between mb-3">
                <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                  {calls.length} call(s)
                </span>
                {!callsLoading && (
                  <button
                    type="button"
                    onClick={onRefreshCalls}
                    className="text-[10px] underline underline-offset-4 hover:text-text-primary"
                  >
                    Refresh
                  </button>
                )}
              </div>
              {callsLoading ? (
                <div className="min-h-[150px] flex items-center justify-center">
                  <p className="text-xs text-text-muted">Loading calls…</p>
                </div>
              ) : calls.length === 0 ? (
                <div className="text-center py-6">
                  <p className="text-xs text-text-muted">No tool calls yet.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="bg-surface-hover border-b border-border/50">
                        <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">Tool</th>
                        <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">Status</th>
                        <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">Arguments</th>
                        <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">Result / Error</th>
                        <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">Time</th>
                        <th className="px-4 py-3 text-right text-[10px] font-semibold text-text-muted uppercase tracking-wider">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {calls.map((call) => (
                        <tr key={call.id} className="hover:bg-surface-hover transition-colors">
                          <td className="px-4 py-3 font-mono text-xs text-text-secondary">{call.tool_name}</td>
                          <td className="px-4 py-3">
                            <Badge variant={mcpStatusColor(call.status)} className="text-[10px]">
                              {call.status}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-text-secondary text-xs truncate" title={JSON.stringify(call.arguments)}>
                            {truncate(JSON.stringify(call.arguments), 40)}
                          </td>
                          <td className="px-4 py-3 text-text-secondary text-xs">
                            {call.status === "completed" ? truncate(call.result, 60) : call.status === "failed" || call.status === "denied" ? truncate(call.error, 60) : "—"}
                          </td>
                          <td className="px-4 py-3 text-text-secondary text-xs">
                            {formatRelativeTime(call.created_at)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {call.status === "pending_approval" ? (
                              <div className="flex gap-1">
                                <Button variant="ghost" size="sm" onClick={() => onApproveCall(call)} disabled={callsLoading}>
                                  Approve
                                </Button>
                                <Button variant="ghost" size="sm" onClick={() => onDenyCall(call)} disabled={callsLoading}>
                                  Deny
                                </Button>
                              </div>
                            ) : call.status === "approved" ? (
                              <Button variant="ghost" size="sm" onClick={() => onCancelCall(call)} disabled={callsLoading}>
                                Cancel
                              </Button>
                            ) : (
                              <span className="text-[10px] text-text-muted">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          </div>

          <div className="space-y-6">
            <SectionCard title="Call Tool" description="Send a tool call to the selected server.">
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                    Tool
                  </label>
                  <Input
                    value={toolCallForm.tool_name}
                    onChange={(e) => setToolCallForm((prev) => ({ ...prev, tool_name: e.target.value }))}
                    placeholder="e.g. echo"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                    Arguments (JSON)
                  </label>
                  <Textarea
                    value={toolCallForm.arguments}
                    onChange={(e) => setToolCallForm((prev) => ({ ...prev, arguments: e.target.value }))}
                    placeholder='{ "text": "hello" }'
                    rows={4}
                    className="font-mono text-xs"
                  />
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={onRunTool}
                  disabled={!selectedServer || toolCallForm.tool_name.trim() === ""}
                >
                  {selectedServer && selectedServer.requires_approval ? "Request Approval" : "Run Tool"}
                </Button>
                {selectedServer && selectedServer.requires_approval && (
                  <p className="text-[10px] text-text-muted">
                    This server requires explicit approval. The call will be created as
                    pending and appear below for approval.
                  </p>
                )}
              </div>
            </SectionCard>

            {callResult && (
              <SectionCard title="Last Call Result" bordered>
                <div className="space-y-3">
                  <div className="flex items-center gap-2 mb-1">
                    <Badge variant={callResult.status === "completed" ? "success" : "destructive"} className="text-[10px]">
                      {callResult.status}
                    </Badge>
                    <span className="text-[10px] text-text-muted">{formatRelativeTime(callResult.created_at)}</span>
                  </div>
                  <pre className="text-[10px] overflow-x-auto bg-black-deep rounded p-3 border border-border/60 text-text-secondary">
                    {callResult.status === "completed" ? callResult.result : callResult.error || "No result"}
                  </pre>
                </div>
              </SectionCard>
            )}
          </div>
        </div>
      )}

      {/* Add Server dialog */}
      <Dialog
        open={openAddServer}
        onOpenChange={setOpenAddServer}
        title="Add MCP Server"
        description="Local command launched over stdio when you connect. Secrets come from the Vault."
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">Server name</label>
            <Input
              value={serverForm.name}
              onChange={(e) => setServerForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="e.g. my-local-mcp"
              autoFocus
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">Description</label>
            <Input
              value={serverForm.description}
              onChange={(e) => setServerForm((prev) => ({ ...prev, description: e.target.value }))}
              placeholder="Optional description"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">Command</label>
            <Input
              value={serverForm.command}
              onChange={(e) => setServerForm((prev) => ({ ...prev, command: e.target.value }))}
              placeholder="e.g. python /path/to/mcp_server.py"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">Args (one per line)</label>
            <Textarea
              value={(serverForm.args ?? []).join("\n")}
              onChange={(e) => handleArgLineChange(e, "args")}
              rows={2}
              placeholder="arg1\narg2"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">Env (KEY=VALUE, one per line)</label>
            <Textarea
              value={Object.entries(serverForm.env ?? {}).map(([k, v]) => `${k}=${v}`).join("\n")}
              onChange={(e) => handleArgLineChange(e, "env")}
              rows={2}
              placeholder="API_ENDPOINT=http://localhost\nLOG_LEVEL=info"
            />
            <p className="text-[10px] text-text-muted">Plaintext env values are sensitive — consider secret refs instead.</p>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">Secret refs (ENV_VAR=secret_name, one per line)</label>
            <Textarea
              value={Object.entries(serverForm.secret_refs ?? {}).map(([k, v]) => `${k}=${v}`).join("\n")}
              onChange={(e) => handleArgLineChange(e, "secret_refs")}
              rows={2}
              placeholder="API_KEY=my-vault-secret"
            />
            <p className="text-[10px] text-text-muted">Values are resolved from the Vault at connect time; never stored here.</p>
          </div>
          <div className="flex items-center gap-2">
            <input
              id="mcp-requires-approval"
              type="checkbox"
              checked={serverForm.requires_approval}
              onChange={(e) => setServerForm((prev) => ({ ...prev, requires_approval: e.target.checked }))}
              className="rounded border-border bg-black-deep text-neon-green focus:ring-neon-green"
            />
            <label htmlFor="mcp-requires-approval" className="text-[10px] text-text-muted cursor-pointer">
              Require approval for tool calls
            </label>
          </div>
          <div className="flex items-center gap-2">
            <input
              id="mcp-enabled"
              type="checkbox"
              checked={serverForm.enabled}
              onChange={(e) => setServerForm((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="rounded border-border bg-black-deep text-neon-green focus:ring-neon-green"
            />
            <label htmlFor="mcp-enabled" className="text-[10px] text-text-muted cursor-pointer">Enabled</label>
          </div>
          <div className="mt-6 flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setOpenAddServer(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={onSave} disabled={savingServer || !serverForm.name.trim() || !serverForm.command.trim()} isLoading={savingServer}>
              Add Server
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

/* Small helper to refresh calls for the selected server from within section. */


/* ============================ Playbooks Section ============================ */

interface PlaybooksSectionProps {
  playbooks: Playbook[];
  loading: boolean;
  error: string | null;
  builtinPlaybooks: Playbook[];
  customPlaybooks: Playbook[];
  openAddPlaybook: boolean;
  setOpenAddPlaybook: (open: boolean) => void;
  playbookForm: {
    name: string;
    description: string;
    category: string;
    steps: string;
    inputsJson: string;
  };
  setPlaybookForm: React.Dispatch<React.SetStateAction<{
    name: string;
    description: string;
    category: string;
    steps: string;
    inputsJson: string;
  }>>;
  savingPlaybook: boolean;
  onAdd: () => void;
  onSave: () => void;
  onDelete: (playbook: Playbook) => void;
  deletePlaybookId: number | null;
  onRender: (playbook: Playbook) => void;
  openRender: Playbook | null;
  setOpenRender: (playbook: Playbook | null) => void;
  renderForm: Record<string, string>;
  setRenderForm: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  renderResult: {
    markdown: string;
    compiled_steps: Array<{ number: number; title: string; description: string; optional: boolean }>;
  } | null;
  setRenderResult: React.Dispatch<React.SetStateAction<{
    markdown: string;
    compiled_steps: Array<{ number: number; title: string; description: string; optional: boolean }>;
  } | null>>;
  renderError: string | null;
  setRenderError: React.Dispatch<React.SetStateAction<string | null>>;
  rendering: boolean;
  onRenderSubmit: () => void;
}

function PlaybooksSection({
  playbooks,
  loading,
  error,
  builtinPlaybooks,
  customPlaybooks,
  openAddPlaybook,
  setOpenAddPlaybook,
  playbookForm,
  setPlaybookForm,
  savingPlaybook,
  onAdd,
  onSave,
  onDelete,
  deletePlaybookId,
  onRender,
  openRender,
  setOpenRender,
  renderForm,
  setRenderForm,
  renderResult,
  setRenderResult,
  renderError,
  setRenderError,
  rendering,
  onRenderSubmit,
}: PlaybooksSectionProps) {
  return (
    <div className="space-y-6">
      <SectionCard title="Playbooks" description="Reusable runbooks rendered to markdown. Built-in playbooks are read-only.">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <Button variant="primary" size="sm" onClick={onAdd} disabled={savingPlaybook}>
              <Plus className="h-4 w-4 mr-2" /> Create Playbook
            </Button>
          </div>
          {loading && <span className="text-xs text-text-muted">Loading…</span>}
        </div>

        {loading ? (
          <div className="min-h-[200px] flex items-center justify-center">
            <p className="text-xs text-text-muted">Loading playbooks…</p>
          </div>
        ) : playbooks.length === 0 ? (
          <EmptyState
            title="No playbooks"
            description="Create your first runbook or seed the built-in playbooks."
            icon={FileText}
            actionLabel="Create Playbook"
            onAction={onAdd}
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[...builtinPlaybooks, ...customPlaybooks].map((pb) => (
              <SectionCard key={pb.id} bordered padded={false} className="p-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary" className="text-[10px]">
                      {pb.category}
                    </Badge>
                    {pb.is_builtin && (
                      <Badge variant="secondary" className="text-[9px] px-1.5 py-0.5">Built-in</Badge>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onRender(pb)}
                    className="text-[10px] underline underline-offset-4 hover:text-text-primary"
                  >
                    Render
                  </button>
                </div>
                <p className="text-xs text-text-secondary truncate mb-3" title={pb.description}>
                  {pb.description || "No description"}
                </p>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[10px] text-text-muted">{pb.steps.length} step(s)</span>
                  <span className="text-[10px] text-text-muted">{pb.inputs.length} input(s)</span>
                </div>
                {pb.is_builtin ? (
                  <p className="text-[10px] text-text-muted">Read-only built-in runbook.</p>
                ) : (
                  <div className="flex gap-2">
                    <Button variant="ghost" size="sm" onClick={() => onDelete(pb)} disabled={deletePlaybookId === pb.id || savingPlaybook}>
                      <Trash2 className="h-3 w-3 mr-1" /> Delete
                    </Button>
                  </div>
                )}
              </SectionCard>
            ))}
          </div>
        )}
      </SectionCard>

      {/* Create Playbook dialog */}
      <Dialog
        open={openAddPlaybook}
        onOpenChange={setOpenAddPlaybook}
        title="Create Playbook"
        description="Steps are a checklist template rendered to markdown — nothing executes automatically."
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">Name</label>
            <Input
              value={playbookForm.name}
              onChange={(e) => setPlaybookForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="e.g. Local Repository Security Review"
              autoFocus
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">Description</label>
            <Input
              value={playbookForm.description}
              onChange={(e) => setPlaybookForm((prev) => ({ ...prev, description: e.target.value }))}
              placeholder="Optional description"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">Category</label>
            <select
              value={playbookForm.category}
              onChange={(e) => setPlaybookForm((prev) => ({ ...prev, category: e.target.value }))}
              className="w-full rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
            >
              <option value="security">Security</option>
              <option value="research">Research</option>
              <option value="general">General</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">Steps (one per line)</label>
            <Textarea
              value={playbookForm.steps}
              onChange={(e) => setPlaybookForm((prev) => ({ ...prev, steps: e.target.value }))}
              rows={4}
              placeholder="Register the project\nDetect tools\nRun offline scanners\nExport report"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">Inputs (JSON, optional)</label>
            <Textarea
              value={playbookForm.inputsJson}
              onChange={(e) => setPlaybookForm((prev) => ({ ...prev, inputsJson: e.target.value }))}
              rows={3}
              className="font-mono text-xs"
              placeholder='[{"key": "topic", "label": "Topic", "type": "text", "required": true}]'
            />
            <p className="text-[10px] text-text-muted">{'{'}{'key'}{'}'} placeholders in step titles/descriptions.</p>
          </div>
          <div className="mt-6 flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setOpenAddPlaybook(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={onSave} disabled={savingPlaybook || !playbookForm.name.trim()} isLoading={savingPlaybook}>
              Create Playbook
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Render dialog */}
      <Dialog
        open={openRender !== null}
        onOpenChange={(open) => {
          if (!open) setOpenRender(null);
        }}
        title={openRender ? `Render — ${openRender.name}` : "Render Playbook"}
        description="Review the generated runbook. Steps are not executed automatically."
      >
        <div className="space-y-4">
          {openRender && (
            <>
              <div>
                <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">Inputs</label>
                <div className="space-y-2">
                  {(openRender.inputs || []).map((inp) => (
                    <div key={inp.key} className="flex items-center gap-2">
                      <label htmlFor={`playbook-input-${inp.key}`} className="text-[10px] font-medium text-text-secondary w-24">
                        {inp.label} {inp.required ? <span className="text-status-disconnected">*</span> : null}
                      </label>
                      <Input
                        id={`playbook-input-${inp.key}`}
                        value={renderForm[inp.key] ?? inp.default ?? ""}
                        onChange={(e) => setRenderForm((prev) => ({ ...prev, [inp.key]: e.target.value }))}
                        placeholder={inp.default ?? ""}
                      />
                      {inp.options && inp.options.length > 0 && (
                        <span className="text-[10px] text-text-muted ml-auto">({inp.options.join(", ")})</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              {renderError && (
                <p role="alert" className="rounded-md border border-status-disconnected/30 bg-status-disconnected/5 p-2 text-xs text-status-disconnected">
                  {renderError}
                </p>
              )}
              <Button variant="primary" size="sm" onClick={onRenderSubmit} disabled={rendering || openRender === null} isLoading={rendering}>
                Render Runbook
              </Button>
              {renderResult && (
                <SectionCard title="Rendered Runbook" bordered>
                  <p className="text-[10px] text-text-muted mb-3">
                    Copy the markdown below and follow each step manually. Nothing is executed automatically.
                  </p>
                  <div className="relative">
                    <pre className="text-[10px] overflow-auto bg-black-deep rounded p-3 border border-border/60 text-text-secondary max-h-[400px]">
                      {renderResult.markdown}
                    </pre>
                    <button
                      type="button"
                      onClick={() => {
                        setRenderError(null);
                        navigator.clipboard.writeText(renderResult.markdown).catch(() => {
                          setRenderError("Copy failed — select the markdown text and copy it manually.");
                        });
                      }}
                      aria-label="Copy rendered runbook markdown"
                      className="absolute top-2 right-2 text-[10px] hover:text-text-primary"
                      title="Copy to clipboard"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  </div>
                  <details className="mt-3 text-[10px] text-text-muted">
                    <summary className="cursor-pointer underline">Compiled steps ({renderResult.compiled_steps.length})</summary>
                    <ul className="mt-1 space-y-1 list-disc list-inside text-text-secondary">
                      {renderResult.compiled_steps.map((step) => (
                        <li key={step.number}>
                          {step.number}. {step.title}{step.optional ? " (optional)" : ""}
                        </li>
                      ))}
                    </ul>
                  </details>
                </SectionCard>
              )}
            </>
          )}
        </div>
      </Dialog>
    </div>
  );
}
