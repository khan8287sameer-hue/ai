"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useSidebar } from "@/hooks/use-sidebar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Terminal,
  Plus,
  Trash2,
  RefreshCw,
  AlertCircle,
  Play,
  Edit2,
  Info,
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

const TOOL_TYPES = ["file", "search", "system", "custom"];

function formatBytes(bytes: number): string {
  if (!bytes) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function statusVariant(
  status: string
): "success" | "destructive" | "secondary" | "warning" {
  if (status === "completed") return "success";
  if (status === "error" || status === "timeout") return "destructive";
  if (status === "pending") return "warning";
  return "secondary";
}

export default function ToolsPage() {
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();

  const [tools, setTools] = useState<Tool[]>([]);
  const [executions, setExecutions] = useState<ToolExecution[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create / edit dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formType, setFormType] = useState("file");
  const [formTemplate, setFormTemplate] = useState("");
  const [formRequiresApproval, setFormRequiresApproval] = useState(true);
  const [formEnabled, setFormEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  // Run (simulated execution) dialog state
  const [runningTool, setRunningTool] = useState<Tool | null>(null);
  const [runCommand, setRunCommand] = useState("");
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<ToolExecution | null>(null);
  const [busyToolId, setBusyToolId] = useState<number | null>(null);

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
      setError(
        err instanceof Error ? err.message : "Failed to load executions"
      );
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

  const toolNames = useMemo(() => {
    const map = new Map<number, string>();
    tools.forEach((t) => map.set(t.id, t.name));
    return map;
  }, [tools]);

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
    setBusyToolId(tool.id);
    setError(null);
    try {
      await updateTool(tool.id, { is_enabled: !tool.is_enabled });
      await loadTools();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update tool");
    } finally {
      setBusyToolId(null);
    }
  };

  const handleDelete = async (tool: Tool) => {
    if (
      !window.confirm(
        `Delete tool '${tool.name}'? Its execution history will also be removed.`
      )
    )
      return;
    setBusyToolId(tool.id);
    setError(null);
    try {
      await deleteTool(tool.id);
      await Promise.all([loadTools(), loadExecutions()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete tool");
    } finally {
      setBusyToolId(null);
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
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        isMobileOpen={isMobileOpen}
        onMobileClose={closeMobileSidebar}
      />
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0 relative",
          isCollapsed ? "md:ml-16" : "md:ml-64"
        )}
      >
        <Header
          sectionTitle="Tools"
          sectionSubtitle="Controlled tool definitions and simulated execution"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper>
          <ContentArea className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col">
                <h2 className="text-sm font-semibold text-text-primary">
                  Tools
                </h2>
                <p className="text-xs text-text-muted">
                  Manage tool definitions, permission boundaries, and execution
                  history.
                </p>
              </div>
              <Button variant="primary" size="sm" onClick={openCreateDialog}>
                <Plus className="w-3 h-3" />
                New Tool
              </Button>
            </div>

            {/* Honest capability note */}
            <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-3">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
              <p className="text-[11px] leading-relaxed text-text-secondary">
                Tool execution in this build is{" "}
                <span className="font-medium text-text-primary">
                  simulated
                </span>
                : commands are validated, permission-checked, and logged to the
                local database, but nothing is ever executed on your machine.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-ef4444/30 bg-ef4444/10"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-ef4444" />
                  <p className="text-xs text-ef4444">{error}</p>
                </div>
              </div>
            )}

            {loading ? (
              <div className="flex items-center justify-center py-12">
                <p className="text-text-muted">Loading tools...</p>
              </div>
            ) : tools.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <Terminal className="w-12 h-12 text-text-muted mb-4" />
                <h3 className="text-sm font-semibold text-text-primary mb-2">
                  No tools configured
                </h3>
                <p className="text-xs text-text-muted max-w-xs px-4">
                  Create your first tool definition with a command template and
                  permission settings.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {tools.map((tool) => (
                  <Card
                    key={tool.id}
                    className="p-3 hover:border-border-hover transition-colors group"
                    data-testid={`tool-card-${tool.id}`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <h4 className="text-sm font-medium text-text-primary truncate max-w-full">
                            {tool.name}
                          </h4>
                          <Badge
                            variant={tool.is_enabled ? "success" : "destructive"}
                            className="text-[10px] px-2 py-1"
                          >
                            {tool.is_enabled ? "Enabled" : "Disabled"}
                          </Badge>
                          <Badge
                            variant="secondary"
                            className="text-[10px] px-2 py-1"
                          >
                            {tool.requires_approval
                              ? "Approval Required"
                              : "Auto"}
                          </Badge>
                          <Badge
                            variant="warning"
                            className="text-[10px] px-2 py-1"
                          >
                            Simulated
                          </Badge>
                        </div>
                        <p className="text-xs text-text-muted mb-2 break-words">
                          {tool.description || "No description"}
                        </p>
                        <div className="mb-2 rounded border border-border/60 bg-black-deep px-2 py-1 font-mono text-[11px] text-text-secondary break-all">
                          {tool.command_template || "No command template"}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono text-text-muted">
                          <span>{tool.tool_type}</span>
                          <span>{tool.timeout_seconds}s timeout</span>
                          <span>
                            {formatBytes(tool.max_output_size)} max output
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1">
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
                          disabled={busyToolId === tool.id}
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
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete ${tool.name}`}
                          title="Delete tool"
                          disabled={busyToolId === tool.id}
                          onClick={() => handleDelete(tool)}
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}

            {/* Tool Executions */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">Execution History</CardTitle>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Refresh execution history"
                    onClick={() => void loadExecutions()}
                  >
                    <RefreshCw className="w-3 h-3" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {executions.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <Terminal className="w-12 h-12 text-text-muted mb-4" />
                    <h3 className="text-sm font-semibold text-text-primary mb-2">
                      No executions yet
                    </h3>
                    <p className="text-xs text-text-muted max-w-xs px-4">
                      Simulated tool runs will appear here after you run a tool.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {executions.map((exec) => (
                      <Card key={exec.id} className="p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-text-primary truncate">
                              {exec.command_executed}
                            </p>
                            <p className="text-xs text-text-muted">
                              {toolNames.get(exec.tool_id) ??
                                `Tool #${exec.tool_id}`}{" "}
                              &middot;{" "}
                              {new Date(
                                exec.started_at.endsWith("Z") ||
                                  /[+-]\d{2}:?\d{2}$/.test(exec.started_at)
                                  ? exec.started_at
                                  : `${exec.started_at}Z`
                              ).toLocaleString()}
                            </p>
                          </div>
                          <Badge
                            variant={statusVariant(exec.status)}
                            className="shrink-0 text-[10px] px-2 py-1"
                          >
                            {exec.status}
                          </Badge>
                        </div>
                        {exec.output && (
                          <div className="mt-2 pt-2 border-t border-border/50">
                            <p className="text-[11px] text-text-primary font-mono break-all whitespace-pre-wrap">
                              {exec.output}
                            </p>
                          </div>
                        )}
                      </Card>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Create / Edit Tool Dialog */}
            {dialogOpen && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
                role="dialog"
                aria-modal="true"
                aria-label={editingId === null ? "Create Tool" : "Edit Tool"}
              >
                <Card className="max-h-[90vh] w-full max-w-md overflow-y-auto p-6">
                  <CardHeader>
                    <CardTitle>
                      {editingId === null ? "Create Tool" : "Edit Tool"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div>
                        <label
                          htmlFor="tool-name"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Name
                        </label>
                        <Input
                          id="tool-name"
                          value={formName}
                          onChange={(e) => setFormName(e.target.value)}
                          placeholder="e.g., list-workspace"
                          autoFocus
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="tool-description"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Description
                        </label>
                        <Input
                          id="tool-description"
                          value={formDescription}
                          onChange={(e) => setFormDescription(e.target.value)}
                          placeholder="What this tool is for"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="tool-type"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Type
                        </label>
                        <select
                          id="tool-type"
                          value={formType}
                          onChange={(e) => setFormType(e.target.value)}
                          className="h-10 w-full rounded-md border border-border bg-black-deep px-3 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                        >
                          {TOOL_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="tool-template"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Command template
                        </label>
                        <Textarea
                          id="tool-template"
                          value={formTemplate}
                          onChange={(e) => setFormTemplate(e.target.value)}
                          placeholder="e.g., ls {args}"
                          rows={2}
                          className="text-xs"
                        />
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-text-secondary">
                        <input
                          type="checkbox"
                          checked={formRequiresApproval}
                          onChange={(e) =>
                            setFormRequiresApproval(e.target.checked)
                          }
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
                  </CardContent>
                  <CardFooter>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={saving}
                        onClick={() => setDialogOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!formName.trim() || saving}
                        onClick={handleSave}
                      >
                        {saving
                          ? "Saving..."
                          : editingId === null
                            ? "Create Tool"
                            : "Save Changes"}
                      </Button>
                    </div>
                  </CardFooter>
                </Card>
              </div>
            )}

            {/* Simulated Run Dialog */}
            {runningTool && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
                role="dialog"
                aria-modal="true"
                aria-label={`Run ${runningTool.name}`}
              >
                <Card className="max-h-[90vh] w-full max-w-md overflow-y-auto p-6">
                  <CardHeader>
                    <CardTitle>
                      Run &ldquo;{runningTool.name}&rdquo; (Simulated)
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <p className="text-[11px] leading-relaxed text-text-muted">
                        This command is logged and a simulated result is
                        returned. No process is started on this machine.
                      </p>
                      <div>
                        <label
                          htmlFor="run-command"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Command
                        </label>
                        <Input
                          id="run-command"
                          value={runCommand}
                          onChange={(e) => setRunCommand(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleExecute();
                          }}
                          placeholder="e.g., ls docs"
                          autoFocus
                          disabled={running}
                        />
                      </div>
                      {runError && (
                        <div
                          role="alert"
                          className="rounded-lg border border-ef4444/30 bg-ef4444/10 p-2.5"
                        >
                          <p className="text-xs text-ef4444">{runError}</p>
                        </div>
                      )}
                      {lastRun && (
                        <div
                          data-testid="simulated-run-result"
                          className="rounded-lg border border-neon-green/20 bg-black-deep p-3"
                        >
                          <div className="mb-1.5 flex items-center gap-2">
                            <Badge
                              variant={statusVariant(lastRun.status)}
                              className="text-[10px]"
                            >
                              {lastRun.status}
                            </Badge>
                            <Badge variant="warning" className="text-[10px]">
                              Simulated
                            </Badge>
                            <span className="font-mono text-[10px] text-text-muted">
                              exit code {lastRun.exit_code ?? "-"}
                            </span>
                          </div>
                          <p className="whitespace-pre-wrap break-all font-mono text-[11px] text-text-primary">
                            {lastRun.output ||
                              lastRun.error_output ||
                              "No output"}
                          </p>
                        </div>
                      )}
                    </div>
                  </CardContent>
                  <CardFooter>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={running}
                        onClick={() => setRunningTool(null)}
                      >
                        Close
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!runCommand.trim() || running}
                        onClick={handleExecute}
                      >
                        <Play className="w-3 h-3" />
                        {running ? "Running..." : "Run (Simulated)"}
                      </Button>
                    </div>
                  </CardFooter>
                </Card>
              </div>
            )}
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
