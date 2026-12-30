"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { BackButton } from "@/components/ui/back-button";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { DataTable } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Terminal,
  Plus,
  Trash2,
  RefreshCw,
  AlertCircle,
  Play,
  Edit2,
  Info,
  ShieldAlert,
  FileText,
  Clock,
  HardDrive,
} from "lucide-react";
import {
  getTools,
  createTool,
  updateTool,
  deleteTool,
  executeTool,
  getToolExecutions,
  type Tool,
  type ToolExecution,
} from "@/lib/api";
import { CapabilityToolsPanel } from "@/components/capabilities/CapabilityToolsPanel";

const TOOL_TYPES = ["file", "search", "system", "custom"];

function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function statusVariant(status: string): "success" | "destructive" | "secondary" | "warning" {
  if (status === "completed") return "success";
  if (status === "error" || status === "timeout") return "destructive";
  if (status === "pending") return "warning";
  return "secondary";
}

export default function ToolsPage() {
  const [tools, setTools] = useState<Tool[]>([]);
  const [executions, setExecutions] = useState<ToolExecution[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formType, setFormType] = useState("file");
  const [formTemplate, setFormTemplate] = useState("");
  const [formRequiresApproval, setFormRequiresApproval] = useState(true);
  const [formEnabled, setFormEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  const [runningTool, setRunningTool] = useState<Tool | null>(null);
  const [runCommand, setRunCommand] = useState("");
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<ToolExecution | null>(null);

  const loadTools = useCallback(async () => {
    try {
      const res = await getTools();
      setTools(res.tools);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tools");
    }
  }, []);

  const loadExecutions = useCallback(async () => {
    try {
      const rows = await getToolExecutions(100);
      setExecutions(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load executions");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      await Promise.all([loadTools(), loadExecutions()]);
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [loadTools, loadExecutions]);

  const refresh = useCallback(async () => {
    await Promise.all([loadTools(), loadExecutions()]);
  }, [loadTools, loadExecutions]);

  const toolNames = useMemo(() => {
    const map = new Map<number, string>();
    tools.forEach((t) => map.set(t.id, t.name));
    return map;
  }, [tools]);

  const enabledCount = tools.filter((t) => t.is_enabled).length;

  const openCreateDialog = () => {
    setEditingId(null);
    setFormName("");
    setFormDescription("");
    setFormType("file");
    setFormTemplate("");
    setFormRequiresApproval(true);
    setFormEnabled(true);
    setError(null);
    setDialogOpen(true);
  };

  const openEditDialog = (tool: Tool) => {
    setEditingId(tool.id);
    setFormName(tool.name);
    setFormDescription(tool.description ?? "");
    setFormType(tool.tool_type || "file");
    setFormTemplate(tool.command_template ?? "");
    setFormRequiresApproval(tool.requires_approval);
    setFormEnabled(tool.is_enabled);
    setError(null);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    const name = formName.trim();
    if (!name || saving) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name,
        description: formDescription.trim(),
        tool_type: formType,
        command_template: formTemplate.trim(),
        requires_approval: formRequiresApproval,
        is_enabled: formEnabled,
      };
      if (editingId === null) {
        await createTool(payload);
      } else {
        await updateTool(editingId, payload);
      }
      setDialogOpen(false);
      setEditingId(null);
      await loadTools();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save tool");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (tool: Tool) => {
    setError(null);
    try {
      await updateTool(tool.id, { is_enabled: !tool.is_enabled });
      await loadTools();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update tool");
    }
  };

  const handleDelete = async (tool: Tool) => {
    if (
      !window.confirm(
        `Delete tool '${tool.name}'? Its execution history will also be removed.`
      )
    )
      return;
    try {
      await deleteTool(tool.id);
      await Promise.all([loadTools(), loadExecutions()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete tool");
    }
  };

  const openRunDialog = (tool: Tool) => {
    setRunningTool(tool);
    setRunCommand("");
    setRunError(null);
    setLastRun(null);
  };

  const handleExecute = async () => {
    if (!runningTool || !runCommand.trim() || running) return;
    setRunning(true);
    setRunError(null);
    try {
      const result = await executeTool(runningTool.id, {
        command: runCommand.trim(),
      });
      setLastRun(result);
      await loadExecutions();
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "Failed to execute tool");
    } finally {
      setRunning(false);
    }
  };

  return (
    <PageShell sectionTitle="Tools" sectionSubtitle="Tool Management Centre">
      <div className="p-6">
        <PageHeader
          title="Tool Management Centre"
          subtitle="Legacy tool definitions and permission boundaries. For live detection and real execution, use the capability tools panel above (approval-gated for binaries and Docker tools)."
          actions={<BackButton />}
        />

        <h2 className="mb-3 text-sm font-semibold tracking-tight text-text-primary">
          Detected capability tools
        </h2>
        <CapabilityToolsPanel />

        <div className="grid gap-4 sm:grid-cols-4 mb-6">
          <SectionCard title="Total" accent="purple" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{tools.length}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">tool definitions</p>
          </SectionCard>
          <SectionCard title="Enabled" accent="green" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{enabledCount}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">eligible to run</p>
          </SectionCard>
          <SectionCard title="Approval required" accent="orange" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{tools.filter((t) => t.requires_approval).length}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">need approval</p>
          </SectionCard>
          <SectionCard title="Executions" accent="cyan" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{executions.length}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">logged runs</p>
          </SectionCard>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{error}</p>
            </div>
          </div>
        )}

        <SectionCard title="Tool catalogue" description={`${tools.length} tool definition${tools.length !== 1 ? "s" : ""} configured.`}>
          {loading ? (
            <div className="min-h-[300px] flex items-center justify-center">
              <div className="h-8 w-8 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin mb-3" />
              <p className="text-xs text-text-muted">Loading tools…</p>
            </div>
          ) : tools.length === 0 ? (
            <EmptyState
              title="No tools configured"
              description="Create your first tool definition with a command template and permission settings."
              icon={FileText}
              accent="purple"
              actionLabel="Create tool"
              onAction={openCreateDialog}
            />
          ) : (
            <div className="space-y-3">
              {tools.map((tool) => (
                <div
                  key={tool.id}
                  className="rounded-lg border border-border bg-surface p-4 flex items-center justify-between gap-3 hover:border-border-hover transition-colors group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg border border-border flex items-center justify-center flex-shrink-0">
                      <Terminal className="w-5 h-5 text-viz-cyan" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h4 className="font-mono text-sm text-text-primary truncate">
                          {tool.name}
                        </h4>
                        <Badge
                          variant={tool.is_enabled ? "success" : "destructive"}
                          className="text-[10px] px-2 py-1"
                        >
                          {tool.is_enabled ? "Enabled" : "Disabled"}
                        </Badge>
                        <Badge
                          variant={tool.requires_approval ? "warning" : "secondary"}
                          className="text-[10px] px-2 py-1 ml-1"
                        >
                          {tool.requires_approval ? "Approval" : "Auto"}
                        </Badge>
                        <Badge variant="secondary" className="text-[10px] px-2 py-1 ml-1">
                          Simulated
                        </Badge>
                      </div>
                      <p className="text-[10px] text-text-muted mt-1 truncate">
                        {tool.description || "No description"}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-muted mt-1">
                        <span>{tool.tool_type}</span>
                        <span>·</span>
                        <span>{tool.timeout_seconds}s timeout</span>
                        <span>·</span>
                        <span>{formatBytes(tool.max_output_size)} max output</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!tool.is_enabled}
                      title={
                        tool.is_enabled
                          ? "Run (simulated)"
                          : "Enable this tool to run it"
                      }
                      onClick={() => openRunDialog(tool)}
                    >
                      <Play className="w-3 h-3" />
                      Run
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleToggleEnabled(tool)}
                    >
                      {tool.is_enabled ? "Disable" : "Enable"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Edit ${tool.name}`}
                      title="Edit tool"
                      onClick={() => openEditDialog(tool)}
                    >
                      <Edit2 className="w-3 h-3" />
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      aria-label={`Delete ${tool.name}`}
                      title="Delete tool"
                      onClick={() => handleDelete(tool)}
                    >
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Execution history" description="Simulated tool runs appear here after you run a tool." accent="cyan">
          {executions.length === 0 ? (
            <EmptyState
              title="No executions yet"
              description="Simulated tool runs will appear here after you run a tool."
              icon={Clock}
              accent="cyan"
            />
          ) : (
            <div className="space-y-2">
              {executions.slice().reverse().map((exec) => (
                <div
                  key={exec.id}
                  className="rounded-lg border border-border bg-surface p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-xs text-text-primary truncate">
                        {exec.command_executed}
                      </p>
                      <p className="text-[10px] text-text-muted">
                        {toolNames.get(exec.tool_id) ?? `Tool #${exec.tool_id}`} ·
                        {new Date(exec.started_at).toLocaleString()}
                      </p>
                    </div>
                    <Badge
                      variant={statusVariant(exec.status)}
                      className="text-[10px] px-2 py-1 shrink-0"
                    >
                      {exec.status}
                    </Badge>
                  </div>
                  {exec.output && (
                    <div className="mt-2 pt-2 border-t border-border/50">
                      <p className="text-[10px] text-text-primary font-mono break-all whitespace-pre-wrap">
                        {exec.output}
                      </p>
                    </div>
                  )}
                  {exec.error_output && (
                    <div className="mt-2 pt-2 border-t border-viz-red/30 bg-viz-red/5">
                      <p className="text-[10px] text-viz-red font-mono break-all whitespace-pre-wrap">
                        {exec.error_output}
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <Dialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          title={editingId === null ? "Create Tool" : "Edit Tool"}
          description="Define the tool's name, type, command template, and permission boundaries."
        >
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Name
              </label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g., list-workspace"
                autoFocus
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Description
              </label>
              <Input
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="What this tool is for"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                  Type
                </label>
                <select
                  value={formType}
                  onChange={(e) => setFormType(e.target.value)}
                  className="w-full rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                >
                  {TOOL_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                  Timeout (seconds)
                </label>
                <span className="text-xs text-text-muted">
                  {tools.find((t) => t.id === editingId)?.timeout_seconds ?? 30}
                </span>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Command template
              </label>
              <Textarea
                value={formTemplate}
                onChange={(e) => setFormTemplate(e.target.value)}
                placeholder="e.g., ls {args}"
                rows={2}
                className="text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-text-secondary">
                <input
                  type="checkbox"
                  checked={formRequiresApproval}
                  onChange={(e) => setFormRequiresApproval(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-neon-green"
                />
                Requires approval
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-text-secondary">
                <input
                  type="checkbox"
                  checked={formEnabled}
                  onChange={(e) => setFormEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-neon-green"
                />
                Enabled
              </label>
            </div>
          </div>
          <div className="mt-6 flex gap-2">
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" disabled={!formName.trim() || saving} onClick={handleSave} isLoading={saving}>
              {saving ? "Saving…" : editingId === null ? "Create Tool" : "Save Changes"}
            </Button>
          </div>
        </Dialog>

        <Dialog
          open={!!runningTool}
          onOpenChange={(open) => {
            if (!open) setRunningTool(null);
          }}
          title={`Run "${runningTool?.name}" (Simulated)`}
          description="This command is logged and a simulated result is returned. No process is started on this machine."
        >
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Command
              </label>
              <Input
                value={runCommand}
                onChange={(e) => setRunCommand(e.target.value)}
                placeholder="e.g., ls docs"
                autoFocus
                disabled={running}
              />
            </div>
            {runError && (
              <div role="alert" className="rounded-lg border border-viz-red/30 bg-viz-red/5 p-2.5">
                <p className="text-xs text-viz-red">{runError}</p>
              </div>
            )}
            {lastRun && (
              <div className="rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
                <div className="mb-1.5 flex items-center gap-2">
                  <Badge variant={statusVariant(lastRun.status)} className="text-[10px]">
                    {lastRun.status}
                  </Badge>
                  <Badge variant="warning" className="text-[10px]">
                    Simulated
                  </Badge>
                  <span className="font-mono text-[10px] text-text-muted">
                    exit code {lastRun.exit_code ?? "-"}
                  </span>
                </div>
                <p className="text-[10px] text-text-primary font-mono break-all whitespace-pre-wrap">
                  {lastRun.output || lastRun.error_output || "No output"}
                </p>
              </div>
            )}
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" disabled={running} onClick={() => setRunningTool(null)}>
              Close
            </Button>
            <Button variant="primary" size="sm" disabled={!runCommand.trim() || running} onClick={handleExecute} isLoading={running}>
              {running ? "Running…" : "Run (Simulated)"}
            </Button>
          </div>
        </Dialog>
      </div>
    </PageShell>
  );
}
