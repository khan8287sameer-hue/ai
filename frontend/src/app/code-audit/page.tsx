"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import {
  AlertCircle,
  CheckCircle,
  ChevronRight,
  Download,
  Play,
  RefreshCw,
  Shield,
  StopCircle,
  Terminal,
  Trash2,
  Zap,
} from "lucide-react";

import {
  cancelAuditScan,
  createAuditScan,
  deleteAuditScan,
  downloadAuditReport,
  getAuditFindings,
  getAuditReport,
  getAuditScan,
  getAuditTools,
  getLocalProjectsForAudit,
  listAuditScans,
  updateAuditFinding,
  type AuditFinding,
  type AuditScan,
  type AuditScanCreateInput,
  type AuditTool,
  type FindingStatusInput,
  type LocalProject,
  type ReportFormat,
} from "@/lib/code-audit";

// ---------------------------------------------------------------------------
// Constants & small helpers
// ---------------------------------------------------------------------------

const OFFLINE_TOOLS = new Set(["bandit", "semgrep", "gitleaks"]);
const NETWORK_TOOLS = new Set(["pip-audit", "npm", "trivy"]);

const SEVERITIES: string[] = ["critical", "high", "medium", "low", "info"];

const TOOL_LABELS: Record<string, string> = {
  bandit: "Bandit",
  semgrep: "Semgrep",
  gitleaks: "Gitleaks",
  "pip-audit": "pip-audit",
  npm: "npm audit",
  trivy: "Trivy",
};

function severityBadge(severity: string) {
  const base =
    "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider";
  const variants: Record<string, string> = {
    critical: "border-viz-red/30 bg-viz-red/10 text-viz-red",
    high: "border-viz-orange/30 bg-viz-orange/10 text-viz-orange",
    medium: "border-viz-amber/30 bg-viz-amber/10 text-viz-amber",
    low: "border-viz-cyan/30 bg-viz-cyan/10 text-viz-cyan",
    info: "border-border bg-surface text-text-secondary",
  };
  return (
    <Badge className={variants[severity] || variants.info}>
      {severity.charAt(0).toUpperCase() + severity.slice(1)}
    </Badge>
  );
}

function statusBadge(status: string) {
  const base =
    "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider";
  const variants: Record<string, string> = {
    completed: "border-neon-green/30 bg-neon-green/10 text-neon-green",
    running: "border-viz-cyan/30 bg-viz-cyan/10 text-viz-cyan",
    awaiting_approval: "border-viz-amber/30 bg-viz-amber/10 text-viz-amber",
    failed: "border-viz-red/30 bg-viz-red/10 text-viz-red",
    cancelled: "border-border bg-surface text-text-secondary",
  };
  return <Badge className={variants[status] || variants.cancelled}>{status}</Badge>;
}

function findingStatusBadge(status: string) {
  const base =
    "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider";
  const variants: Record<string, string> = {
    open: "border-border bg-surface text-text-secondary",
    false_positive: "border-viz-red/30 bg-viz-red/10 text-viz-red",
    resolved: "border-neon-green/30 bg-neon-green/10 text-neon-green",
    accepted: "border-viz-amber/30 bg-viz-amber/10 text-viz-amber",
  };
  return <Badge className={variants[status] || variants.open}>{status}</Badge>;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(value);
  }
}

function s(count: number): string {
  return count === 1 ? "" : "s";
}

function locationLabel(finding: AuditFinding): string {
  if (finding.file_path) {
    let loc = finding.file_path;
    if (finding.line_start) {
      loc += `:${finding.line_start}`;
      if (finding.line_end && finding.line_end !== finding.line_start) {
        loc += `-${finding.line_end}`;
      }
    }
    return loc;
  }
  if (finding.package_name) {
    return `${finding.package_name}${finding.package_version ? ` ${finding.package_version}` : ""}`;
  }
  return "—";
}

function isActiveStatus(status: string): boolean {
  return status === "pending" || status === "awaiting_approval" || status === "running";
}

function isTerminalStatus(status: string): boolean {
  return status === "completed" || status === "failed" || status === "cancelled";
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function CodeAuditPage() {
  const [tools, setTools] = useState<AuditTool[]>([]);
  const [toolsLoading, setToolsLoading] = useState(true);
  const [toolsError, setToolsError] = useState<string | null>(null);

  const [localProjects, setLocalProjects] = useState<LocalProject[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState<string | null>(null);

  const [scans, setScans] = useState<AuditScan[]>([]);
  const [scansTotal, setScansTotal] = useState(0);
  const [scansLoading, setScansLoading] = useState(false);
  const [scansError, setScansError] = useState<string | null>(null);

  const [selectedScanId, setSelectedScanId] = useState<string | null>(null);
  const [scanDetail, setScanDetail] = useState<AuditScan | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [findings, setFindings] = useState<AuditFinding[]>([]);
  const [findingsTotal, setFindingsTotal] = useState(0);
  const [findingsLoading, setFindingsLoading] = useState(false);
  const [findingFilters, setFindingFilters] = useState({
    severity: "",
    tool: "",
    status: "",
  });

  const [openFindingId, setOpenFindingId] = useState<number | null>(null);

  // New scan form
  const [newScanOpen, setNewScanOpen] = useState(false);
  const [newScanLoading, setNewScanLoading] = useState(false);
  const [newScanError, setNewScanError] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [selectedTools, setSelectedTools] = useState<string[]>([]);
  const [allowNetwork, setAllowNetwork] = useState(false);

  // Delete confirmation
  const [deleteScanId, setDeleteScanId] = useState<string | null>(null);
  const [deleteScanLoading, setDeleteScanLoading] = useState(false);

  // Report download
  const [downloadingScanId, setDownloadingScanId] = useState<string | null>(null);

  const refreshRef = useRef<number>(0);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearError = useCallback(() => setToolsError(null), []);

  const setErrorSafe = useCallback((message: unknown) => {
    setToolsError(message instanceof Error ? message.message : String(message));
  }, []);

  // ------------------------------------------------------------------
  // Tools
  // ------------------------------------------------------------------
  const loadTools = useCallback(async () => {
    setToolsLoading(true);
    clearError();
    try {
      const data = await getAuditTools();
      setTimeout(() => {
        setTools(data.tools);
        setToolsLoading(false);
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setToolsLoading(false), 0);
    }
  }, [clearError, setErrorSafe]);

  useEffect(() => {
    const id = setTimeout(() => loadTools(), 0);
    return () => clearTimeout(id);
  }, [loadTools]);

  const installedTools = useMemo(() => tools.filter((t) => t.installed), [tools]);

  // ------------------------------------------------------------------
  // Local projects
  // ------------------------------------------------------------------
  const loadLocalProjects = useCallback(async () => {
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      const projects = await getLocalProjectsForAudit();
      setTimeout(() => {
        setLocalProjects(projects);
        setProjectsLoading(false);
      }, 0);
    } catch (err) {
      setTimeout(() => {
        setProjectsError(
          err instanceof Error
            ? err.message
            : "Failed to load registered local projects."
        );
        setProjectsLoading(false);
      }, 0);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => loadLocalProjects(), 0);
    return () => clearTimeout(id);
  }, [loadLocalProjects]);

  // ------------------------------------------------------------------
  // Scan detail (declared before the polling effect)
  // ------------------------------------------------------------------
  const loadScanDetail = useCallback(async (scanId: string) => {
    setDetailLoading(true);
    clearError();
    try {
      const data = await getAuditScan(scanId);
      setTimeout(() => {
        setScanDetail(data.scan);
        setDetailLoading(false);
        setScans((prev) =>
          prev.map((s) => (s.id === scanId ? data.scan : s))
        );
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setDetailLoading(false), 0);
    }
  }, [clearError, setErrorSafe, setScans]);

  // ------------------------------------------------------------------
  // Scans list
  // ------------------------------------------------------------------
  const loadScans = useCallback(async () => {
    setScansLoading(true);
    clearError();
    try {
      const data = await listAuditScans({ limit: 50, offset: 0 });
      setTimeout(() => {
        setScans(data.scans);
        setScansTotal(data.total);
        setScansLoading(false);
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setScansLoading(false), 0);
    }
  }, [clearError, setErrorSafe]);

  useEffect(() => {
    const id = setTimeout(() => loadScans(), 0);
    return () => clearTimeout(id);
  }, [loadScans]);

  const activeScanIds = useMemo(
    () => new Set(scans.filter((s) => isActiveStatus(s.status)).map((s) => s.id)),
    [scans]
  );

  // Poll every 2 seconds while any scan is active.
  useEffect(() => {
    if (activeScanIds.size > 0) {
      if (pollIntervalRef.current === null) {
        pollIntervalRef.current = setInterval(() => {
          loadScans();
          if (selectedScanId) {
            loadScanDetail(selectedScanId);
          }
        }, 2000);
      }
    } else {
      if (pollIntervalRef.current !== null) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    }
    return () => {
      if (pollIntervalRef.current !== null) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    };
  }, [activeScanIds.size, loadScans, selectedScanId, loadScanDetail]);

  const handleRefresh = useCallback(() => {
    refreshRef.current = (refreshRef.current ?? 0) + 1;
    loadScans();
  }, [loadScans]);

  // Initial detail load when a scan is selected.
  useEffect(() => {
    if (selectedScanId) {
      const id = setTimeout(() => {
        loadScanDetail(selectedScanId);
      }, 0);
      return () => clearTimeout(id);
    } else {
      const id = setTimeout(() => {
        setScanDetail(null);
        setDetailError(null);
      }, 0);
      return () => clearTimeout(id);
    }
  }, [selectedScanId, loadScanDetail]);

  const loadFindings = useCallback(async () => {
    if (!selectedScanId) return;
    setFindingsLoading(true);
    clearError();
    try {
      const data = await getAuditFindings(selectedScanId, {
        severity: findingFilters.severity || undefined,
        tool: findingFilters.tool || undefined,
        status: findingFilters.status || undefined,
      });
      setTimeout(() => {
        setFindings(data.findings);
        setFindingsTotal(data.total);
        setFindingsLoading(false);
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setFindingsLoading(false), 0);
    }
  }, [selectedScanId, findingFilters, clearError, setErrorSafe]);

  useEffect(() => {
    const id = setTimeout(() => loadFindings(), 0);
    return () => clearTimeout(id);
  }, [loadFindings]);

  const countsBySeverity = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const sev of SEVERITIES) counts[sev] = 0;
    for (const f of findings) {
      counts[f.severity] = (counts[f.severity] ?? 0) + 1;
    }
    return counts;
  }, [findings]);

  const filteredFindings = useMemo(() => {
    return findings.filter((f) => {
      if (findingFilters.severity && f.severity !== findingFilters.severity)
        return false;
      if (findingFilters.tool && f.tool !== findingFilters.tool) return false;
      if (findingFilters.status && f.status !== findingFilters.status)
        return false;
      return true;
    });
  }, [findings, findingFilters]);

  const availableFindingTools = useMemo(
    () => [...new Set(findings.map((f) => f.tool))].sort(),
    [findings]
  );

  // ------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------
  const handleStartScan = async (e: FormEvent) => {
    e.preventDefault();
    setNewScanError(null);
    if (!selectedProjectId || selectedTools.length === 0) {
      setNewScanError("Select a project and at least one installed tool.");
      return;
    }
    setNewScanLoading(true);
    try {
      const input: AuditScanCreateInput = {
        project_id: selectedProjectId,
        tools: selectedTools,
        allow_network: allowNetwork,
      };
      const data = await createAuditScan(input);
      setTimeout(() => {
        setNewScanLoading(false);
        setNewScanOpen(false);
        setSelectedProjectId(null);
        setSelectedTools([]);
        setAllowNetwork(false);
        loadScans();
        setSelectedScanId(data.scan.id);
      }, 0);
    } catch (err) {
      setNewScanError(
        err instanceof Error ? err.message : "Failed to start scan."
      );
      setTimeout(() => setNewScanLoading(false), 0);
    }
  };

  const handleToggleTool = (toolId: string) => {
    setSelectedTools((prev) =>
      prev.includes(toolId) ? prev.filter((t) => t !== toolId) : [...prev, toolId]
    );
  };

  const handleUpdateFinding = async (id: number, status: string) => {
    clearError();
    try {
      await updateAuditFinding(id, { status } as FindingStatusInput);
      setTimeout(() => {
        loadFindings();
        loadScanDetail(selectedScanId ?? "");
      }, 0);
    } catch (err) {
      setErrorSafe(err);
    }
  };

  const handleCancelScan = async (scanId: string) => {
    clearError();
    try {
      const data = await cancelAuditScan(scanId);
      setTimeout(() => {
        setScanDetail(data.scan);
        setScans((prev) => prev.map((s) => (s.id === scanId ? data.scan : s)));
        loadScans();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
    }
  };

  const handleDeleteScan = async () => {
    if (!deleteScanId) return;
    setDeleteScanLoading(true);
    clearError();
    try {
      await deleteAuditScan(deleteScanId);
      setTimeout(() => {
        setDeleteScanId(null);
        setDeleteScanLoading(false);
        setSelectedScanId(null);
        setScanDetail(null);
        setFindings([]);
        loadScans();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setDeleteScanLoading(false), 0);
    }
  };

  const handleDownload = async (format: ReportFormat) => {
    if (!selectedScanId) return;
    setDownloadingScanId(selectedScanId);
    try {
      await downloadAuditReport(selectedScanId, format);
    } catch (err) {
      setErrorSafe(err);
    } finally {
      setTimeout(() => setDownloadingScanId(null), 0);
    }
  };

  // ------------------------------------------------------------------
  // Render: tools status
  // ------------------------------------------------------------------
  const renderToolCard = (tool: AuditTool) => {
    const installed = tool.installed;
    const network = NETWORK_TOOLS.has(tool.id);
    const selected = selectedTools.includes(tool.id);
    return (
      <Card
        key={tool.id}
        className="border border-border hover:border-border-hover transition-colors"
      >
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
          <CardTitle className="text-sm font-semibold text-text-primary flex items-center gap-2">
            {TOOL_LABELS[tool.id] || tool.id}
          </CardTitle>
          <Badge
            className={installed ? "bg-neon-green/10 text-neon-green border-neon-green/30" : "bg-surface text-text-secondary border-border"}
          >
            {installed ? "Installed" : "Not detected"}
          </Badge>
        </CardHeader>
        <CardContent className="py-2">
          <div className="flex flex-col gap-1 text-xs text-text-muted">
            <div className="flex items-center gap-2">
              {installed ? (
                <span>{tool.version}</span>
              ) : (
                <span>—</span>
              )}
              <span className="ml-auto">
                {network
                  ? allowNetwork
                    ? "network allowed"
                    : "needs network"
                  : "offline"}
              </span>
            </div>
            {!installed && tool.install_hint && (
              <p className="text-[10px] text-text-muted mt-1">
                Not auto-installed: {tool.install_hint}
              </p>
            )}
          </div>
        </CardContent>
        <CardFooter className="pt-2">
          <Button
            variant={selected ? "primary" : "secondary"}
            size="sm"
            aria-pressed={selected}
            disabled={network && !allowNetwork}
            onClick={() => {
              if (network && !allowNetwork) return;
              handleToggleTool(tool.id);
            }}
          >
            {selected ? "Selected" : !installed ? "Not detected" : "Add"}
          </Button>
        </CardFooter>
      </Card>
    );
  };

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------
  return (
    <PageShell sectionTitle="Code Audit">
      <div className="flex flex-col h-full w-full overflow-y-auto p-4 lg:p-6 gap-4">
        {toolsError && (
          <div className="rounded-lg bg-viz-red/5 border border-viz-red/30 p-3">
            <p className="text-xs text-viz-red">{toolsError}</p>
          </div>
        )}

        <PageHeader
          title="Code Audit"
          subtitle="Run SAST, secrets, dependency and IaC scans against registered local projects. Every tool command requires a human approval decision in the Terminal approval queue."
          actions={
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRefresh}
              disabled={scansLoading}
              isLoading={scansLoading}
            >
              <RefreshCw className="w-4 h-4 mr-2" /> Refresh
            </Button>
          }
        />

        {/* Tools status */}
        <SectionCard title="Detected security tools" description="Real tools detected on this machine via shutil.which. Missing tools are never auto-installed; install them yourself and refresh.">
          {toolsLoading ? (
            <LoadingState message="Detecting tools…" />
          ) : tools.length === 0 ? (
            <EmptyState title="No audit tools detected" description="Install bandit, semgrep or gitleaks (offline) or pip-audit / npm / trivy (network) and click Refresh." icon={AlertCircle} accent="orange" />
          ) : (
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4 overflow-x-auto">
              {tools.map(renderToolCard)}
            </div>
          )}
        </SectionCard>

        {/* New scan */}
        <SectionCard title="New scan">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            <div className="flex flex-col gap-2">
              <label className="text-xs font-medium text-text-primary">Local project *</label>
              {projectsLoading ? (
                <LoadingState message="Loading projects…" />
              ) : projectsError ? (
                <div role="alert" className="rounded-lg bg-viz-red/5 border border-viz-red/30 p-3">
                  <p className="text-xs text-viz-red">{projectsError}</p>
                  <button
                    type="button"
                    onClick={() => void loadLocalProjects()}
                    className="mt-1 text-[10px] text-viz-cyan underline underline-offset-2"
                  >
                    Retry loading projects
                  </button>
                </div>
              ) : localProjects.length === 0 ? (
                <div className="rounded-lg bg-surface border border-border p-3">
                  <p className="text-xs text-text-muted">
                    No registered local projects. <a href="/projects" className="text-viz-cyan hover:underline">Register a project first</a>.
                  </p>
                </div>
              ) : (
                <select
                  value={selectedProjectId ?? ""}
                  onChange={(e) =>
                    setSelectedProjectId(e.target.value ? Number(e.target.value) : null)
                  }
                  className="w-full h-10 rounded border border-border bg-black-deep px-3 py-2 text-xs text-text-primary"
                >
                  <option value="">Select a project</option>
                  {localProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.absolute_path})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <label className="text-xs font-medium text-text-primary">Tools</label>
              <div className="flex flex-wrap gap-2">
                {installedTools.length === 0 ? (
                  <p className="text-xs text-text-muted">No tools installed.</p>
                ) : (
                  installedTools.map((tool) => {
                    const network = NETWORK_TOOLS.has(tool.id);
                    const selected = selectedTools.includes(tool.id);
                    return (
                      <Button
                        key={tool.id}
                        variant={selected ? "secondary" : "ghost"}
                        size="sm"
                        onClick={() => {
                          if (network && !allowNetwork) return;
                          handleToggleTool(tool.id);
                        }}
                        disabled={network && !allowNetwork}
                        className="text-[11px] px-3 py-2 whitespace-nowrap"
                        title={
                          network && !allowNetwork
                            ? "Enable 'Allow network vulnerability lookup' to select"
                            : undefined
                        }
                      >
                        {TOOL_LABELS[tool.id]}
                        {network && !allowNetwork ? (
                          <Badge variant="secondary" className="ml-1 text-[10px]">
                            needs network
                          </Badge>
                        ) : null}
                        {selected ? (
                          <CheckCircle className="w-3 h-3 ml-1" />
                        ) : null}
                      </Button>
                    );
                  })
                )}
              </div>
              {[...NETWORK_TOOLS].some((t) => installedTools.some((x) => x.id === t)) && (
                <div className="flex items-center gap-2 mt-2">
                  <input
                    id="allow-network"
                    type="checkbox"
                    checked={allowNetwork}
                    onChange={(e) => setAllowNetwork(e.target.checked)}
                    className="w-4 h-4 rounded border-border bg-black-deep text-neon-green"
                  />
                  <label
                    htmlFor="allow-network"
                    className="text-xs text-text-muted cursor-pointer"
                  >
                    Allow network vulnerability lookup
                    <span className="text-viz-red"> (contacts external services)</span>
                  </label>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2 sm:col-span-2 xl:col-span-4">
              <Button
                variant="primary"
                onClick={handleStartScan}
                disabled={
                  newScanLoading ||
                  !selectedProjectId ||
                  selectedTools.length === 0
                }
                isLoading={newScanLoading}
              >
                <Play className="w-4 h-4 mr-2" /> Start scan
              </Button>
              {newScanError && (
                <p className="text-xs text-viz-red">{newScanError}</p>
              )}
              <p className="text-[10px] text-text-muted">
                Scans are created awaiting approval. Each tool command runs only
                after you approve it in the Terminal approval queue.
              </p>
            </div>
          </div>
        </SectionCard>

        {/* Scans list */}
        <SectionCard title="Scans">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="text-lg font-semibold text-text-primary">Scans</h2>
              <p className="text-xs text-text-muted">
                {scansTotal} scan{s(scansTotal)}
              </p>
            </div>
            <div className="flex items-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleRefresh}
                disabled={scansLoading}
                isLoading={scansLoading}
              >
                <RefreshCw className="w-4 h-4 mr-2" /> Refresh
              </Button>
            </div>
          </div>

          {scansLoading ? (
            <LoadingState message="Loading scans…" />
          ) : scans.length === 0 ? (
            <EmptyState title="No scans yet" description="Start your first code audit scan above." icon={AlertCircle} />
          ) : (
            <div className="overflow-x-auto border border-border rounded-lg">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border">
                    <th className="pb-2 text-text-muted">Project</th>
                    <th className="pb-2 text-text-muted">Status</th>
                    <th className="pb-2 text-text-muted">Created</th>
                    <th className="pb-2 text-text-muted">Findings</th>
                    <th className="pb-2 text-text-muted">Tools</th>
                    <th className="pb-2 text-text-muted" />
                  </tr>
                </thead>
                <tbody>
                  {scans.map((scan) => {
                    const summary = scan.summary;
                    const active = isActiveStatus(scan.status);
                    return (
                      <tr
                        key={scan.id}
                        tabIndex={0}
                        aria-label={`View scan details for ${summary.project_name || "project"}`}
                        className="border-b border-border/50 hover:bg-surface-hover/30 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-green/50"
                        onClick={() => setSelectedScanId(scan.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedScanId(scan.id);
                          }
                        }}
                      >
                        <td className="py-3 text-text-primary truncate max-w-xs">
                          {summary.project_name || "Project"}
                        </td>
                        <td className="py-3">{statusBadge(scan.status)}</td>
                        <td className="py-3 text-text-muted">{formatDate(scan.created_at)}</td>
                        <td className="py-3 text-text-primary">
                          {summary.total_findings ?? 0}
                        </td>
                        <td className="py-3 text-text-muted truncate max-w-sm">
                          {scan.tools}
                        </td>
                        <td className="py-3">
                          {active && (
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCancelScan(scan.id);
                              }}
                              className="text-[10px] px-2 py-1"
                            >
                              <StopCircle className="w-3 h-3 mr-1" /> Cancel
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        {/* Scan detail */}
        {selectedScanId && scanDetail && (
          <section className="space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="flex flex-col gap-1">
                <h2 className="text-lg font-semibold text-text-primary">
                  {scanDetail.name}
                </h2>
                <p className="text-xs text-text-muted">
                  {scanDetail.summary.project_name} •
                  {scanDetail.summary.target_path}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => loadScanDetail(selectedScanId ?? "")}
                  disabled={detailLoading}
                  isLoading={detailLoading}
                >
                  <RefreshCw className="w-4 h-4 mr-2" /> Refresh
                </Button>
                {isActiveStatus(scanDetail.status) && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => handleCancelScan(scanDetail.id)}
                    disabled={detailLoading}
                  >
                    <StopCircle className="w-4 h-4 mr-2" /> Cancel scan
                  </Button>
                )}
                {isTerminalStatus(scanDetail.status) && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleDownload("markdown")}
                      disabled={downloadingScanId === selectedScanId}
                    >
                      <Download className="w-4 h-4 mr-2" /> Report (.md)
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleDownload("json")}
                      disabled={downloadingScanId === selectedScanId}
                    >
                      <Download className="w-4 h-4 mr-2" /> Report (.json)
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => setDeleteScanId(scanDetail.id)}
                      disabled={deleteScanLoading}
                    >
                      <Trash2 className="w-4 h-4 mr-2" /> Delete
                    </Button>
                  </>
                )}
              </div>
            </div>

            {detailError && (
              <div className="rounded-lg bg-viz-red/5 border border-viz-red/30 p-3">
                <p className="text-xs text-viz-red">{detailError}</p>
              </div>
            )}

            {/* Summary cards */}
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
              <Card className="border border-border">
                <CardHeader>
                  <CardTitle className="text-xs flex items-center gap-2">
                    <Terminal className="w-4 h-4" /> Status
                  </CardTitle>
                  <CardDescription>{scanDetail.status}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="mb-1">{statusBadge(scanDetail.status)}</div>
                  {scanDetail.summary.started_at && (
                    <p className="text-xs text-text-muted">
                      Started {formatDate(scanDetail.summary.started_at)}
                    </p>
                  )}
                  {scanDetail.summary.completed_at && (
                    <p className="text-xs text-text-muted">
                      Completed {formatDate(scanDetail.summary.completed_at)}
                    </p>
                  )}
                </CardContent>
              </Card>
              <Card className="border border-border">
                <CardHeader>
                  <CardTitle className="text-xs flex items-center gap-2">
                    <Zap className="w-4 h-4" /> Findings
                  </CardTitle>
                  <CardDescription>{scanDetail.summary.total_findings ?? 0}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-1">
                  {SEVERITIES.map((sev) => (
                    <div key={sev} className="flex justify-between text-xs text-text-muted">
                      <span>{sev}</span>
                      <span>
                        {scanDetail.summary.severity_counts?.[sev] ?? 0}
                      </span>
                    </div>
                  ))}
                </CardContent>
              </Card>
              <Card className="border border-border">
                <CardHeader>
                  <CardTitle className="text-xs flex items-center gap-2">
                    <Shield className="w-4 h-4" /> Tools
                  </CardTitle>
                  <CardDescription>
                    {scanDetail.summary.tools_used.length} used
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-1">
                  {scanDetail.summary.tools_used.map((t) => (
                    <div key={t} className="flex justify-between text-xs text-text-muted">
                      <span>{t}</span>
                      <span className="text-neon-green">used</span>
                    </div>
                  ))}
                  {scanDetail.summary.tools_skipped.map((t) => (
                    <div key={t} className="flex justify-between text-xs text-text-muted">
                      <span>{t}</span>
                      <span className="text-text-secondary">skipped</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
              {scanDetail.error && (
                <Card className="border border-viz-red/50 bg-viz-red/5">
                  <CardHeader>
                    <CardTitle className="text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4" /> Error
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-xs text-viz-red">{scanDetail.error}</p>
                  </CardContent>
                </Card>
              )}
            </div>

            {/* Tool steps */}
            <SectionCard title="Tool steps" description="Each step is gated by a terminal approval. Approve/reject in the Terminal approval queue.">
              <div className="space-y-2">
                {scanDetail.summary.steps.length === 0 ? (
                  <p className="text-xs text-text-muted">No tool steps.</p>
                ) : (
                  scanDetail.summary.steps.map((step) => (
                    <Card
                      key={step.tool}
                      className="border border-border p-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-text-primary">
                              {TOOL_LABELS[step.tool] || step.tool}
                            </span>
                            <Badge className="text-[10px]">
                              {step.requires_network ? "network" : "offline"}
                            </Badge>
                          </div>
                          <p className="text-xs text-text-muted">{step.status}</p>
                        </div>
                        <div className="flex flex-col gap-1 sm:flex-row sm:items-end gap-2 w-full sm:w-auto">
                          <span className="text-xs text-text-secondary">
                            Exit {step.exit_code ?? "—"}
                          </span>
                          {step.duration_ms != null && (
                            <span className="text-xs text-text-secondary">
                              {step.duration_ms}ms
                            </span>
                          )}
                          {step.approval_id != null && (
                            <span className="text-xs text-text-secondary">
                              Approval #{step.approval_id}
                            </span>
                          )}
                          {step.error && (
                            <span className="text-xs text-viz-red">{step.error}</span>
                          )}
                        </div>
                      </div>
                      {step.command && (
                        <div className="mt-2">
                          <p className="text-[10px] text-text-muted">Command</p>
                          <pre className="text-[10px] text-text-primary break-all bg-black-deep p-1.5 rounded border border-border/50 max-w-full overflow-x-auto">
                            {step.command}
                          </pre>
                        </div>
                      )}
                      {step.counts && Object.keys(step.counts).length > 0 && (
                        <div className="mt-2 flex gap-2">
                          {SEVERITIES.map((sev) => {
                            const c = step.counts[sev];
                            if (!c) return null;
                            return (
                              <span key={sev} className="text-xs text-text-muted">
                                {sev}: {c}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </Card>
                  ))
                )}
              </div>
            </SectionCard>

            {/* Findings */}
            <SectionCard title="Findings">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-3">
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-semibold text-text-primary">
                    {findingsTotal} finding{s(findingsTotal)}
                  </h3>
                  <p className="text-xs text-text-muted">
                    Sorted by severity. Click a row to view full details.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={findingFilters.severity}
                    onChange={(e) =>
                      setFindingFilters({ ...findingFilters, severity: e.target.value })
                    }
                    className="w-full h-9 rounded border border-border bg-black-deep px-2 py-1 text-xs text-text-primary"
                  >
                    <option value="">All severity</option>
                    {SEVERITIES.map((sev) => (
                      <option key={sev} value={sev}>
                        {sev}
                      </option>
                    ))}
                  </select>
                  <select
                    value={findingFilters.tool}
                    onChange={(e) =>
                      setFindingFilters({ ...findingFilters, tool: e.target.value })
                    }
                    className="w-full h-9 rounded border border-border bg-black-deep px-2 py-1 text-xs text-text-primary"
                  >
                    <option value="">All tools</option>
                    {availableFindingTools.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                  <select
                    value={findingFilters.status}
                    onChange={(e) =>
                      setFindingFilters({ ...findingFilters, status: e.target.value })
                    }
                    className="w-full h-9 rounded border border-border bg-black-deep px-2 py-1 text-xs text-text-primary"
                  >
                    <option value="">All status</option>
                    <option value="open">Open</option>
                    <option value="false_positive">False positive</option>
                    <option value="resolved">Resolved</option>
                    <option value="accepted">Accepted</option>
                  </select>
                </div>
              </div>

              {findingsLoading ? (
                <LoadingState message="Loading findings…" />
              ) : filteredFindings.length === 0 ? (
                <EmptyState title="No findings" description="No findings match the current filters." icon={AlertCircle} />
              ) : (
                <div className="divide-y divide-border/50">
                  {filteredFindings.map((finding) => (
                    <div
                      key={finding.id}
                      className="p-3 hover:bg-surface-hover/30 border-b border-border/50 last:border-0"
                    >
                      <button
                        type="button"
                        aria-expanded={openFindingId === finding.id}
                        className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-green/50 rounded-sm"
                        onClick={() => setOpenFindingId(openFindingId === finding.id ? null : finding.id)}
                      >
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-text-primary line-clamp-1">
                              {finding.title}
                            </span>
                            {severityBadge(finding.severity)}
                          </div>
                          <p className="text-[10px] text-text-muted truncate max-w-md">
                            {locationLabel(finding)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {findingStatusBadge(finding.status)}
                          <ChevronRight className="w-3 h-3 text-text-muted" />
                        </div>
                      </div>
                      </button>
                      {openFindingId === finding.id && (
                        <div className="mt-3 pt-3 border-t border-border/50 space-y-3">
                          <div className="grid gap-2 sm:grid-cols-2 text-xs">
                            <div>
                              <p className="text-text-muted">Tool</p>
                              <p className="text-text-primary">{finding.tool}</p>
                            </div>
                            <div>
                              <p className="text-text-muted">Category</p>
                              <p className="text-text-primary">{finding.category}</p>
                            </div>
                            {finding.package_name && (
                              <div>
                                <p className="text-text-muted">Package</p>
                                <p className="text-text-primary">
                                  {finding.package_name} {finding.package_version}
                                </p>
                              </div>
                            )}
                            {finding.fixed_version && (
                              <div>
                                <p className="text-text-muted">Fixed version</p>
                                <p className="text-text-primary">{finding.fixed_version}</p>
                              </div>
                            )}
                            {finding.cve && (
                              <div>
                                <p className="text-text-muted">CVE</p>
                                <p className="text-text-primary">{finding.cve}</p>
                              </div>
                            )}
                            {finding.cwe && (
                              <div>
                                <p className="text-text-muted">CWE</p>
                                <p className="text-text-primary">{finding.cwe}</p>
                              </div>
                            )}
                          </div>
                          <div className="space-y-2">
                            <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                              Description
                            </p>
                            <p className="text-sm text-text-primary whitespace-pre-wrap break-words">
                              {finding.description || "No description."}
                            </p>
                          </div>
                          <div className="space-y-2">
                            <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                              Remediation
                            </p>
                            <p className="text-sm text-text-primary whitespace-pre-wrap break-words">
                              {finding.remediation || "No remediation."}
                            </p>
                          </div>
                          {!!finding.raw && (
                            <div className="space-y-2">
                              <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                                Raw output excerpt (secret-redacted)
                              </p>
                              <pre className="text-[10px] text-text-primary break-all bg-black-deep p-1.5 rounded border border-border/50 max-h-32 overflow-y-auto">
                                {JSON.stringify(finding.raw, null, 2).slice(0, 1500)}
                              </pre>
                            </div>
                          )}
                          <div className="flex flex-wrap gap-2">
                            {["open", "false_positive", "resolved", "accepted"].map((st) => (
                              <Button
                                key={st}
                                variant="secondary"
                                size="sm"
                                onClick={() => handleUpdateFinding(finding.id, st)}
                                disabled={finding.status === st}
                                className="text-[10px] px-2 py-1"
                              >
                                {st}
                              </Button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </section>
        )}

        {/* Delete confirmation */}
        <Dialog
          open={!!deleteScanId}
          onOpenChange={(open) => {
            if (!open) setDeleteScanId(null);
          }}
          title="Delete scan"
        >
          {deleteScanId ? (
            <div className="space-y-4">
              <p>Delete this scan and its findings? This cannot be undone.</p>
              <CardFooter className="mt-0">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setDeleteScanId(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  onClick={handleDeleteScan}
                  disabled={deleteScanLoading}
                  isLoading={deleteScanLoading}
                >
                  Delete
                </Button>
              </CardFooter>
            </div>
          ) : null}
        </Dialog>
      </div>
    </PageShell>
  );
}

// ---------------------------------------------------------------------------
// Small shared UI primitives used inline above
// ---------------------------------------------------------------------------

function LoadingState({ message = "Loading…" }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16">
      <div className="h-8 w-8 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin mb-3" />
      <p className="text-xs text-text-muted">{message}</p>
    </div>
  );
}

function EmptyState({
  title,
  description,
  icon: Icon,
  accent = "green",
}: {
  title: string;
  description?: string;
  icon?: typeof AlertCircle;
  accent?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-16">
      {Icon && (
        <div className="w-16 h-16 rounded-xl flex items-center justify-center mb-5 border border-border/30 bg-surface">
          <Icon className="w-8 h-8 text-text-muted" />
        </div>
      )}
      <h2 className="text-sm font-semibold text-text-primary mb-2">{title}</h2>
      {description && (
        <p className="text-xs text-text-muted mb-6 max-w-md px-4 leading-relaxed">
          {description}
        </p>
      )}
    </div>
  );
}
