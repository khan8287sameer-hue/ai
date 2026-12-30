"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Activity,
  AlertCircle,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Terminal,
  Wifi,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Textarea } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import {
  CAPABILITY_HEALTH_STATUSES,
  checkCapabilityToolHealth,
  executeCapabilityTool,
  listCapabilityTools,
  refreshCapabilityTools,
  type CapabilityExecution,
  type CapabilityHealthStatus,
  type CapabilityTool,
  type CapabilityToolExecuteInputs,
} from "@/lib/capabilities";

type BadgeVariant = "default" | "secondary" | "success" | "warning" | "destructive";
type ExecuteInputKind = "args" | "host" | "url" | "domain" | "path" | "none";

const SELECT_CLASS =
  "h-10 w-full rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green sm:w-auto";

function humanize(value: string): string {
  const spaced = value.replace(/_/g, " ").trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : "—";
}

function healthVariant(status: string): BadgeVariant {
  switch (status) {
    case "operational":
      return "success";
    case "installed_misconfigured":
      return "warning";
    case "not_installed":
    case "missing_dependency":
    case "failed_health_check":
      return "destructive";
    case "disabled":
    case "unsupported":
      return "secondary";
    default:
      return "default";
  }
}

function riskVariant(risk: string): BadgeVariant {
  const value = risk.trim().toLowerCase();
  if (!value || value === "low" || value === "none") return "success";
  if (value === "medium") return "warning";
  if (value === "high" || value === "critical") return "destructive";
  return "secondary";
}

function executionVariant(status: string): BadgeVariant {
  const value = status.trim().toLowerCase();
  if (value === "completed" || value === "success" || value === "succeeded") return "success";
  if (value === "failed" || value === "error" || value === "timeout") return "destructive";
  if (value === "awaiting_approval" || value === "pending" || value === "running") return "warning";
  return "secondary";
}

function adapterInputKind(
  tool: Pick<CapabilityTool, "adapter_kind" | "id" | "name" | "binary_name">
): ExecuteInputKind {
  const adapter = tool.adapter_kind.trim().toLowerCase();
  if (adapter === "binary" || adapter === "docker_artex") return "args";
  const key = `${tool.id} ${tool.name} ${tool.binary_name}`.toLowerCase();
  if (key.includes("dns")) return "host";
  if (key.includes("http")) return "url";
  if (
    key.includes("rdap") ||
    key.includes("whois") ||
    key.includes("ct-lookup") ||
    key.includes("crtsh") ||
    key.includes("certificate")
  ) {
    return "domain";
  }
  if (key.includes("file")) return "path";
  if (key.includes("vpn")) return "none";
  if (adapter === "api" || adapter === "internal") return "none";
  return "args";
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n… [truncated ${text.length - maxChars} chars]`;
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function DetailField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-text-muted">
        {label}
      </p>
      <div className="text-xs text-text-primary">{children}</div>
    </div>
  );
}

export function CapabilityToolsPanel() {
  const [tools, setTools] = useState<CapabilityTool[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [health, setHealth] = useState("");
  const [categories, setCategories] = useState<string[]>([]);

  const [refreshing, setRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState<string | null>(null);

  const [selectedTool, setSelectedTool] = useState<CapabilityTool | null>(null);
  const [healthCheckingId, setHealthCheckingId] = useState<string | null>(null);
  const [healthMessage, setHealthMessage] = useState<string | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [executeTool, setExecuteTool] = useState<CapabilityTool | null>(null);
  const [argsText, setArgsText] = useState("");
  const [hostInput, setHostInput] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [domainInput, setDomainInput] = useState("");
  const [pathInput, setPathInput] = useState("");
  const [executing, setExecuting] = useState(false);
  const [execError, setExecError] = useState<string | null>(null);
  const [execResult, setExecResult] = useState<CapabilityExecution | null>(null);

  const loadSeq = useRef(0);

  const loadTools = useCallback(async (): Promise<{ tools: CapabilityTool[]; total: number } | null> => {
    const seq = ++loadSeq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await listCapabilityTools({
        category: category || undefined,
        health: health || undefined,
        q: search.trim() || undefined,
      });
      if (seq !== loadSeq.current) return null;
      setTools(res.tools);
      setTotal(res.total);
      setCategories((prev) => {
        const next = new Set(prev);
        res.tools.forEach((tool) => {
          if (tool.category) next.add(tool.category);
        });
        return [...next].sort();
      });
      return res;
    } catch (err) {
      if (seq !== loadSeq.current) return null;
      setError(err instanceof Error ? err.message : "Failed to load capability tools");
      return null;
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [category, health, search]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadTools();
    }, search ? 300 : 0);
    return () => clearTimeout(id);
  }, [loadTools, search]);

  const operationalCount = tools.filter((tool) => tool.health_status === "operational").length;
  const notInstalledCount = tools.filter((tool) => tool.health_status === "not_installed").length;

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshMessage(null);
    setError(null);
    try {
      await refreshCapabilityTools();
      const res = await loadTools();
      if (res) {
        const operational = res.tools.filter((tool) => tool.health_status === "operational").length;
        const missing = res.tools.filter((tool) => tool.health_status === "not_installed").length;
        setRefreshMessage(
          `Detection refreshed: ${operational} operational · ${missing} not installed · ${res.total} total.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Detection refresh failed");
    } finally {
      setRefreshing(false);
    }
  };

  const handleHealthCheck = async (tool: CapabilityTool) => {
    if (healthCheckingId !== null) return;
    setHealthCheckingId(tool.id);
    setHealthMessage(null);
    setHealthError(null);
    try {
      const updated = await checkCapabilityToolHealth(tool.id);
      setTools((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setSelectedTool((prev) => (prev && prev.id === updated.id ? updated : prev));
      setHealthMessage(
        `${updated.name}: ${humanize(updated.health_status)}` +
          (updated.detected_version ? ` (version ${updated.detected_version})` : "")
      );
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : "Health check failed");
    } finally {
      setHealthCheckingId(null);
    }
  };

  const openDetail = (tool: CapabilityTool) => {
    setSelectedTool(tool);
    setHealthMessage(null);
    setHealthError(null);
  };

  const openExecute = (tool: CapabilityTool) => {
    setExecuteTool(tool);
    setArgsText("");
    setHostInput("");
    setUrlInput("");
    setDomainInput("");
    setPathInput("");
    setExecError(null);
    setExecResult(null);
  };

  const closeExecute = () => {
    setExecuteTool(null);
    setExecError(null);
    setExecResult(null);
  };

  const inputKind: ExecuteInputKind = executeTool
    ? adapterInputKind(executeTool)
    : "args";

  const buildInputs = (): CapabilityToolExecuteInputs => {
    switch (inputKind) {
      case "host": {
        const host = hostInput.trim();
        return host ? { host } : {};
      }
      case "url": {
        const url = urlInput.trim();
        return url ? { url } : {};
      }
      case "domain": {
        const domain = domainInput.trim();
        return domain ? { domain } : {};
      }
      case "path": {
        const path = pathInput.trim();
        return path ? { path } : {};
      }
      case "args": {
        const args = argsText
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean);
        return args.length > 0 ? { args } : {};
      }
      case "none":
      default:
        return {};
    }
  };

  const runExecute = async (approvalId?: number | null) => {
    if (!executeTool || executing) return;
    setExecuting(true);
    setExecError(null);
    try {
      const result = await executeCapabilityTool(executeTool.id, {
        inputs: buildInputs(),
        approval_id: approvalId ?? null,
      });
      setExecResult(result);
    } catch (err) {
      setExecError(err instanceof Error ? err.message : "Execution failed");
    } finally {
      setExecuting(false);
    }
  };

  const awaitingApprovalId =
    execResult && execResult.status === "awaiting_approval" ? execResult.approval_id : null;
  const isAwaitingApproval = execResult?.status === "awaiting_approval";

  return (
    <SectionCard
      title="Capability tools"
      description="Detected tools on this machine, their health status, and on-demand execution where operational."
      className="mb-6"
    >
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tools…"
            aria-label="Search capability tools"
            className="h-10 pl-9"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Filter by category"
          className={SELECT_CLASS}
        >
          <option value="">All categories</option>
          {categories.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <select
          value={health}
          onChange={(e) => setHealth(e.target.value)}
          aria-label="Filter by health status"
          className={SELECT_CLASS}
        >
          <option value="">All health statuses</option>
          {CAPABILITY_HEALTH_STATUSES.map((status) => (
            <option key={status} value={status}>
              {humanize(status)}
            </option>
          ))}
        </select>
        <Button
          variant="secondary"
          size="sm"
          className="h-10 shrink-0"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          isLoading={refreshing}
        >
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          {refreshing ? "Refreshing…" : "Refresh detection"}
        </Button>
      </div>

      <p className="mb-4 text-xs text-text-muted">
        operational <span className="font-mono text-text-primary">{operationalCount}</span> · not
        installed <span className="font-mono text-text-primary">{notInstalledCount}</span> · total{" "}
        <span className="font-mono text-text-primary">{total}</span>
        {refreshMessage ? <span className="ml-2 text-neon-green">{refreshMessage}</span> : null}
      </p>

      {error && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-viz-red" />
          <p className="min-w-0 flex-1 text-xs text-viz-red">{error}</p>
          <Button variant="secondary" size="sm" onClick={() => void loadTools()}>
            Retry
          </Button>
        </div>
      )}

      {loading && tools.length === 0 ? (
        <div className="flex min-h-[240px] flex-col items-center justify-center">
          <div className="mb-3 h-8 w-8 animate-spin rounded-full border-2 border-border/50 border-t-viz-cyan" />
          <p className="text-xs text-text-muted">Loading capability tools…</p>
        </div>
      ) : tools.length === 0 ? (
        <EmptyState
          title="No capability tools found"
          description="No tools match the current filters. Try clearing the search or press Refresh detection."
          icon={Terminal}
          accent="cyan"
        />
      ) : (
        <div className="space-y-2">
          {tools.map((tool) => {
            const binaryDisplay = tool.binary_path || tool.binary_name || "—";
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => openDetail(tool)}
                className="block w-full rounded-lg border border-border bg-surface p-4 text-left transition-colors hover:border-border-hover"
              >
                <span className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border">
                    <Terminal className="h-5 w-5 text-viz-cyan" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-mono text-sm text-text-primary">
                        {tool.name}
                      </span>
                      {tool.category ? (
                        <Badge variant="secondary" className="px-2 py-1 text-[10px]">
                          {tool.category}
                        </Badge>
                      ) : null}
                      {tool.adapter_kind ? (
                        <Badge variant="default" className="px-2 py-1 text-[10px]">
                          {tool.adapter_kind}
                        </Badge>
                      ) : null}
                      <Badge
                        variant={healthVariant(tool.health_status)}
                        className="px-2 py-1 text-[10px]"
                      >
                        {humanize(tool.health_status)}
                      </Badge>
                    </span>
                    <span className="mt-1 block truncate text-[11px] text-text-muted">
                      {tool.description || "No description"}
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-text-muted">
                      <span>Version {tool.detected_version || "—"}</span>
                      <span className="min-w-0 truncate" title={binaryDisplay}>
                        {binaryDisplay}
                      </span>
                      {tool.requires_network ? (
                        <span className="inline-flex items-center gap-1 text-viz-cyan">
                          <Wifi className="h-3 w-3" /> Network
                        </span>
                      ) : null}
                      {tool.requires_approval ? (
                        <span className="inline-flex items-center gap-1 text-status-warning">
                          <ShieldAlert className="h-3 w-3" /> Approval required
                        </span>
                      ) : null}
                    </span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      <Dialog
        open={selectedTool !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedTool(null);
            setHealthMessage(null);
            setHealthError(null);
          }
        }}
        title={selectedTool ? selectedTool.name : "Tool details"}
        description={selectedTool?.category || "Capability tool"}
      >
        {selectedTool && (
          <div className="max-h-[70vh] overflow-y-auto pr-1">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant={healthVariant(selectedTool.health_status)} className="text-[10px]">
                  {humanize(selectedTool.health_status)}
                </Badge>
                {selectedTool.adapter_kind ? (
                  <Badge variant="default" className="text-[10px]">
                    {selectedTool.adapter_kind}
                  </Badge>
                ) : null}
                <Badge variant={riskVariant(selectedTool.risk)} className="text-[10px]">
                  Risk: {selectedTool.risk || "—"}
                </Badge>
                <Badge
                  variant={selectedTool.enabled ? "success" : "secondary"}
                  className="text-[10px]"
                >
                  {selectedTool.enabled ? "Enabled" : "Disabled"}
                </Badge>
                <Badge
                  variant={
                    selectedTool.test_status === "passed"
                      ? "success"
                      : selectedTool.test_status === "partial"
                        ? "warning"
                        : "secondary"
                  }
                  className="text-[10px]"
                >
                  Tests: {humanize(selectedTool.test_status)}
                </Badge>
              </div>

              <p className="text-xs leading-relaxed text-text-secondary">
                {selectedTool.description || "No description provided."}
              </p>

              <div className="grid gap-3 sm:grid-cols-2">
                <DetailField label="Vendor">{selectedTool.vendor || "—"}</DetailField>
                <DetailField label="License">{selectedTool.license || "—"}</DetailField>
                <DetailField label="Binary">
                  <span className="break-all font-mono">
                    {selectedTool.binary_name || "—"}
                    {selectedTool.binary_path ? ` (${selectedTool.binary_path})` : ""}
                  </span>
                </DetailField>
                <DetailField label="Detected version">
                  {selectedTool.detected_version || "—"}
                </DetailField>
                <DetailField label="Version arguments">
                  <span className="font-mono">
                    {selectedTool.version_args.length > 0
                      ? selectedTool.version_args.join(" ")
                      : "—"}
                  </span>
                </DetailField>
                <DetailField label="Timeout">{selectedTool.timeout_seconds}s</DetailField>
                <DetailField label="Test status">{humanize(selectedTool.test_status)}</DetailField>
                <DetailField label="Last checked">{formatDate(selectedTool.last_checked_at)}</DetailField>
                <DetailField label="Requirements">
                  <span className="flex flex-wrap gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1">
                      <Wifi className="h-3 w-3" />
                      {selectedTool.requires_network ? "Network required" : "No network"}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <ShieldAlert className="h-3 w-3" />
                      {selectedTool.requires_approval ? "Approval required" : "No approval"}
                    </span>
                  </span>
                </DetailField>
              </div>

              <DetailField label="Permissions">
                {selectedTool.permissions.length > 0 ? (
                  <span className="flex flex-wrap gap-1.5">
                    {selectedTool.permissions.map((permission) => (
                      <Badge
                        key={permission}
                        variant="default"
                        className="normal-case tracking-normal"
                      >
                        {permission}
                      </Badge>
                    ))}
                  </span>
                ) : (
                  "None (no executable adapter)"
                )}
              </DetailField>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-text-muted">
                    Input schema
                  </p>
                  <pre className="max-h-32 overflow-auto rounded-lg border border-border bg-black-deep p-2 font-mono text-[10px] text-text-secondary">
                    {JSON.stringify(selectedTool.input_schema, null, 2)}
                  </pre>
                </div>
                <div>
                  <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-text-muted">
                    Output schema
                  </p>
                  <pre className="max-h-32 overflow-auto rounded-lg border border-border bg-black-deep p-2 font-mono text-[10px] text-text-secondary">
                    {JSON.stringify(selectedTool.output_schema, null, 2)}
                  </pre>
                </div>
              </div>

              {selectedTool.docs ? (
                <div>
                  <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-text-muted">
                    Documentation
                  </p>
                  <p className="whitespace-pre-wrap break-words rounded-lg border border-border bg-surface p-3 font-mono text-[11px] leading-relaxed text-text-secondary">
                    {selectedTool.docs}
                  </p>
                </div>
              ) : null}

              {selectedTool.install_hint ? (
                <div className="rounded-lg border border-viz-orange/30 bg-viz-orange/5 p-3">
                  <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-viz-orange">
                    Install hint
                  </p>
                  <p className="whitespace-pre-wrap break-all font-mono text-[11px] text-text-secondary">
                    {selectedTool.install_hint}
                  </p>
                </div>
              ) : null}

              {healthMessage && (
                <div className="rounded-lg border border-neon-green/30 bg-neon-green/5 p-2.5">
                  <p className="text-xs text-neon-green">{healthMessage}</p>
                </div>
              )}
              {healthError && (
                <div
                  role="alert"
                  className="rounded-lg border border-viz-red/30 bg-viz-red/5 p-2.5"
                >
                  <p className="text-xs text-viz-red">{healthError}</p>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={healthCheckingId !== null}
                isLoading={healthCheckingId === selectedTool.id}
                onClick={() => void handleHealthCheck(selectedTool)}
              >
                <Activity className="mr-1.5 h-3.5 w-3.5" />
                Health check
              </Button>
              {selectedTool.health_status === "operational" ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => openExecute(selectedTool)}
                >
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                  Execute
                </Button>
              ) : (
                <span className="text-[11px] text-text-muted">
                  Execute is available once this tool is operational (run a health check after
                  installing it).
                </span>
              )}
            </div>
          </div>
        )}
      </Dialog>

      <Dialog
        open={executeTool !== null}
        onOpenChange={(open) => {
          if (!open) closeExecute();
        }}
        title={executeTool ? `Execute "${executeTool.name}"` : "Execute tool"}
        description={
          executeTool
            ? `Adapter: ${executeTool.adapter_kind || "—"} · risk ${executeTool.risk || "—"}`
            : undefined
        }
      >
        {executeTool && (
          <div className="max-h-[70vh] overflow-y-auto pr-1">
            <div className="space-y-3">
              {inputKind === "args" && (
                <div>
                  <label
                    htmlFor="cap-tool-args"
                    className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                  >
                    Arguments (one per line)
                  </label>
                  <Textarea
                    id="cap-tool-args"
                    value={argsText}
                    onChange={(e) => setArgsText(e.target.value)}
                    placeholder={"e.g.\n--help"}
                    rows={3}
                    className="font-mono text-xs"
                    disabled={executing}
                  />
                </div>
              )}
              {inputKind === "host" && (
                <div>
                  <label
                    htmlFor="cap-tool-host"
                    className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                  >
                    Host
                  </label>
                  <Input
                    id="cap-tool-host"
                    value={hostInput}
                    onChange={(e) => setHostInput(e.target.value)}
                    placeholder="e.g., example.com"
                    disabled={executing}
                    autoFocus
                  />
                </div>
              )}
              {inputKind === "url" && (
                <div>
                  <label
                    htmlFor="cap-tool-url"
                    className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                  >
                    URL
                  </label>
                  <Input
                    id="cap-tool-url"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://example.com"
                    disabled={executing}
                    autoFocus
                  />
                </div>
              )}
              {inputKind === "domain" && (
                <div>
                  <label
                    htmlFor="cap-tool-domain"
                    className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                  >
                    Domain
                  </label>
                  <Input
                    id="cap-tool-domain"
                    value={domainInput}
                    onChange={(e) => setDomainInput(e.target.value)}
                    placeholder="e.g., example.com"
                    disabled={executing}
                    autoFocus
                  />
                </div>
              )}
              {inputKind === "path" && (
                <div>
                  <label
                    htmlFor="cap-tool-path"
                    className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                  >
                    Path
                  </label>
                  <Input
                    id="cap-tool-path"
                    value={pathInput}
                    onChange={(e) => setPathInput(e.target.value)}
                    placeholder="e.g., C:\path\to\file"
                    className="font-mono"
                    disabled={executing}
                    autoFocus
                  />
                </div>
              )}
              {inputKind === "none" && (
                <p className="text-xs text-text-muted">No inputs required for this tool.</p>
              )}

              {execError && (
                <div
                  role="alert"
                  className="rounded-lg border border-viz-red/30 bg-viz-red/5 p-2.5"
                >
                  <p className="text-xs text-viz-red">{execError}</p>
                </div>
              )}

              {isAwaitingApproval && (
                <div className="rounded-lg border border-status-warning/30 bg-status-warning/5 p-3">
                  <p className="text-xs leading-relaxed text-status-warning">
                    Awaiting approval
                    {awaitingApprovalId !== null ? ` (#${awaitingApprovalId})` : ""}. Approve it
                    in the Terminal approvals queue, then press “Execute with approval”.
                  </p>
                </div>
              )}

              {execResult && (
                <div className="rounded-lg border border-border bg-surface p-3">
                  <div className="mb-1.5 flex flex-wrap items-center gap-2">
                    <Badge variant={executionVariant(execResult.status)} className="text-[10px]">
                      {humanize(execResult.status)}
                    </Badge>
                    {execResult.duration_ms !== null ? (
                      <span className="font-mono text-[10px] text-text-muted">
                        {execResult.duration_ms} ms
                      </span>
                    ) : null}
                    {execResult.approval_id !== null ? (
                      <span className="font-mono text-[10px] text-text-muted">
                        approval #{execResult.approval_id}
                      </span>
                    ) : null}
                  </div>
                  {execResult.output ? (
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-text-primary">
                      {truncateText(execResult.output, 8000)}
                    </pre>
                  ) : (
                    <p className="text-[11px] text-text-muted">No output.</p>
                  )}
                  {execResult.error ? (
                    <p className="mt-2 whitespace-pre-wrap break-all font-mono text-[11px] text-viz-red">
                      {execResult.error}
                    </p>
                  ) : null}
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="ghost" size="sm" disabled={executing} onClick={closeExecute}>
                Close
              </Button>
              {isAwaitingApproval && awaitingApprovalId !== null ? (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={executing}
                  isLoading={executing}
                  onClick={() => void runExecute(awaitingApprovalId)}
                >
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                  {executing ? "Executing…" : "Execute with approval"}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={executing}
                  isLoading={executing}
                  onClick={() => void runExecute()}
                >
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                  {executing ? "Executing…" : "Execute"}
                </Button>
              )}
            </div>
          </div>
        )}
      </Dialog>
    </SectionCard>
  );
}
