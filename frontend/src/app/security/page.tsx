"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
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
import { EmptyState, LoadingState, ErrorState } from "@/components/ui/empty-state";

import {
  listPolicies,
  createPolicy,
  updatePolicy,
  deletePolicy,
  getPolicy,
  type Policy,
  type PolicyCreateInput,
  type PolicyUpdateInput,
  listTasks,
  createTask,
  updateTask,
  recordTaskUsage,
  getTaskBudget,
  getTask,
  type Task,
  type TaskCreateInput,
  type TaskUpdateInput,
  type BudgetResult,
  listDecisions,
  evaluateAction,
  type Decision,
  type EvaluateInput,
  type EvaluateResult,
  listAssets,
  createAsset,
  updateAsset,
  deleteAsset,
  getAsset,
  type Asset,
  type AssetInput,
  type AssetUpdateInput,
  listFindings,
  createFinding,
  getFinding,
  updateFinding,
  deleteFinding,
  addFindingEvidence,
  verifyFinding,
  setFindingStatus,
  type Finding,
  type FindingListItem,
  type FindingCreateInput,
  type FindingUpdateInput,
  type EvidenceInput,
  type StatusInput,
  downloadFindingReport,
  downloadFullReport,
} from "@/lib/security";

import {
  AlertCircle,
  CheckCircle,
  ChevronRight,
  Database,
  Download,
  Edit2,
  List,
  Plus,
  PlusCircle,
  RefreshCw,
  Shield,
  Terminal,
  Trash2,
} from "lucide-react";

// ---------------------------------------------------------------------------
// Constants & small helpers
// ---------------------------------------------------------------------------

const TABS = [
  { key: "findings", label: "Findings" },
  { key: "assets", label: "Assets" },
  { key: "guard", label: "Guard & Budgets" },
  { key: "decisions", label: "Decisions" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

function severityBadge(severity: string): ReactNode {
  const base =
    "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider";
  const variants: Record<string, string> = {
    critical: "border-status-disconnected/30 bg-status-disconnected/10 text-status-disconnected",
    high: "border-status-warning/30 bg-status-warning/10 text-status-warning",
    medium: "border-viz-orange/30 bg-viz-orange/10 text-viz-orange",
    low: "border-viz-cyan/30 bg-viz-cyan/10 text-viz-cyan",
    info: "border-border bg-surface text-text-secondary",
  };
  return (
    <Badge className={variants[severity] || variants.info}>{severity}</Badge>
  );
}

function statusBadge(status: string): ReactNode {
  const base =
    "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider";
  const variants: Record<string, string> = {
    verified: "border-neon-green/30 bg-neon-green/10 text-neon-green",
    resolved: "border-border bg-surface text-text-secondary",
    retest: "border-viz-orange/30 bg-viz-orange/10 text-viz-orange",
    "false_positive": "border-status-disconnected/30 bg-status-disconnected/10 text-status-disconnected",
    hypothesis: "border-border bg-surface text-text-secondary",
    default: "border-border bg-surface text-text-secondary",
  };
  return (
    <Badge className={variants[status] || variants.default}>{status}</Badge>
  );
}

function decisionBadge(decision: string): ReactNode {
  const base =
    "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider";
  const variants: Record<string, string> = {
    allow: "border-neon-green/30 bg-neon-green/10 text-neon-green",
    require_approval: "border-viz-orange/30 bg-viz-orange/10 text-viz-orange",
    deny: "border-status-disconnected/30 bg-status-disconnected/10 text-status-disconnected",
    default: "border-border bg-surface text-text-secondary",
  };
  return (
    <Badge className={variants[decision] || variants.default}>{decision}</Badge>
  );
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

function readableBytes(value: number | null | undefined): string {
  const bytes = value ?? 0;
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function SecurityPage() {
  const [activeTab, setActiveTab] = useState<TabKey>("findings");
  const [error, setError] = useState<string | null>(null);
  const refreshRef = useRef<number>(0);

  const setErrorSafe = useCallback((message: unknown) => {
    setError(
      message instanceof Error ? message.message : String(message)
    );
  }, []);

  const clearError = useCallback(() => setError(null), []);

  const tabRef = useRef<HTMLDivElement>(null);
  const scrollTab = useCallback((key: TabKey) => {
    setActiveTab(key);
    if (tabRef.current) {
      tabRef.current.scrollLeft = 0;
    }
  }, []);

  // ------------------------------------------------------------------
  // Findings tab
  // ------------------------------------------------------------------
  const [findings, setFindings] = useState<FindingListItem[]>([]);
  const [findingsTotal, setFindingsTotal] = useState(0);
  const [findingsLoading, setFindingsLoading] = useState(false);
  const [findingFilters, setFindingFilters] = useState({
    severity: "",
    status: "",
    query: "",
  });
  const [openFindingDetail, setOpenFindingDetail] = useState<string | null>(null);
  const [detailFinding, setDetailFinding] = useState<Finding | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [newFindingOpen, setNewFindingOpen] = useState(false);
  const [newFindingLoading, setNewFindingLoading] = useState(false);
  const [addEvidenceFindingId, setAddEvidenceFindingId] = useState<string | null>(
    null
  );
  const [addEvidenceLoading, setAddEvidenceLoading] = useState(false);
  const [deleteFindingId, setDeleteFindingId] = useState<string | null>(null);
  const [deleteFindingLoading, setDeleteFindingLoading] = useState(false);

  const loadFindings = useCallback(async () => {
    setFindingsLoading(true);
    clearError();
    try {
      const params: Record<string, string | number | boolean | undefined> = {
        limit: 100,
        offset: 0,
      };
      if (findingFilters.severity) params.severity = findingFilters.severity;
      if (findingFilters.status) params.status = findingFilters.status;
      if (findingFilters.query) params.query = findingFilters.query;
      const data = await listFindings(params);
      setTimeout(() => {
        setFindings(data.items);
        setFindingsTotal(data.total);
        setFindingsLoading(false);
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setFindingsLoading(false), 0);
    }
  }, [findingFilters, clearError, setErrorSafe]);

  useEffect(() => {
    const id = setTimeout(() => loadFindings(), 0);
    return () => clearTimeout(id);
  }, [loadFindings]);

  const countsBySeverity = (() => {
    try {
      return (findings ?? []).reduce(
        (acc: Record<string, number>, item) => {
          acc[item.severity] = (acc[item.severity] ?? 0) + 1;
          return acc;
        },
        {} as Record<string, number>
      );
    } catch {
      return {} as Record<string, number>;
    }
  })();

  const handleCreateFinding = async (input: FindingCreateInput) => {
    setNewFindingLoading(true);
    clearError();
    try {
      const created = await createFinding(input);
      setTimeout(() => {
        setNewFindingOpen(false);
        setNewFindingLoading(false);
        loadFindings();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setNewFindingLoading(false), 0);
    }
  };

  const handleAddEvidence = async (
    findingId: string,
    input: EvidenceInput
  ) => {
    setAddEvidenceLoading(true);
    clearError();
    try {
      await addFindingEvidence(findingId, input);
      setTimeout(() => {
        setAddEvidenceFindingId(null);
        setAddEvidenceLoading(false);
        if (openFindingDetail === findingId) {
          loadFindingDetail(findingId);
        }
        loadFindings();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setAddEvidenceLoading(false), 0);
    }
  };

  const loadFindingDetail = async (id: string) => {
    setDetailLoading(true);
    clearError();
    try {
      const finding = await getFinding(id);
      setTimeout(() => {
        setDetailFinding(finding);
        setDetailLoading(false);
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setDetailLoading(false), 0);
    }
  };

  const handleUpdateFinding = async (
    id: string,
    input: FindingUpdateInput
  ) => {
    clearError();
    try {
      const updated = await updateFinding(id, input);
      setTimeout(() => {
        setDetailFinding(updated);
        loadFindings();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
    }
  };

  const handleVerifyFinding = async (id: string) => {
    clearError();
    try {
      const updated = await verifyFinding(id);
      setTimeout(() => {
        setDetailFinding(updated);
        loadFindings();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
    }
  };

  const handleSetStatus = async (id: string, status: string) => {
    clearError();
    try {
      const updated = await setFindingStatus(id, { status });
      setTimeout(() => {
        setDetailFinding(updated);
        loadFindings();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
    }
  };

  const handleDeleteFinding = async () => {
    if (!deleteFindingId) return;
    setDeleteFindingLoading(true);
    clearError();
    try {
      await deleteFinding(deleteFindingId);
      setTimeout(() => {
        setDeleteFindingId(null);
        setDeleteFindingLoading(false);
        setOpenFindingDetail(null);
        loadFindings();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setDeleteFindingLoading(false), 0);
    }
  };

  const handleDownloadFindingReport = async (id: string) => {
    clearError();
    try {
      await downloadFindingReport(id, "markdown");
    } catch (err) {
      setErrorSafe(err);
    }
  };

  // ------------------------------------------------------------------
  // Assets tab
  // ------------------------------------------------------------------
  const [assets, setAssets] = useState<Asset[]>([]);
  const [assetsTotal, setAssetsTotal] = useState(0);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [assetFilters, setAssetFilters] = useState({ asset_type: "", query: "" });
  const [newAssetOpen, setNewAssetOpen] = useState(false);
  const [newAssetLoading, setNewAssetLoading] = useState(false);
  const [deleteAssetId, setDeleteAssetId] = useState<number | null>(null);
  const [deleteAssetLoading, setDeleteAssetLoading] = useState(false);

  const loadAssets = useCallback(async () => {
    setAssetsLoading(true);
    clearError();
    try {
      const params: Record<string, string | number | boolean | undefined> = {
        limit: 100,
        offset: 0,
      };
      if (assetFilters.asset_type) params.asset_type = assetFilters.asset_type;
      if (assetFilters.query) params.query = assetFilters.query;
      const data = await listAssets(params);
      setTimeout(() => {
        setAssets(data.items);
        setAssetsTotal(data.total);
        setAssetsLoading(false);
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setAssetsLoading(false), 0);
    }
  }, [assetFilters, clearError, setErrorSafe]);

  useEffect(() => {
    const id = setTimeout(() => loadAssets(), 0);
    return () => clearTimeout(id);
  }, [loadAssets]);

  const handleCreateAsset = async (input: AssetInput) => {
    setNewAssetLoading(true);
    clearError();
    try {
      await createAsset(input);
      setTimeout(() => {
        setNewAssetOpen(false);
        setNewAssetLoading(false);
        loadAssets();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setNewAssetLoading(false), 0);
    }
  };

  const handleDeleteAsset = async () => {
    if (!deleteAssetId) return;
    setDeleteAssetLoading(true);
    clearError();
    try {
      await deleteAsset(deleteAssetId);
      setTimeout(() => {
        setDeleteAssetId(null);
        setDeleteAssetLoading(false);
        loadAssets();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setDeleteAssetLoading(false), 0);
    }
  };

  // ------------------------------------------------------------------
  // Guard & Budgets tab
  // ------------------------------------------------------------------
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [policiesLoading, setPoliciesLoading] = useState(false);
  const [newPolicyOpen, setNewPolicyOpen] = useState(false);
  const [newPolicyLoading, setNewPolicyLoading] = useState(false);
  const [editPolicyId, setEditPolicyId] = useState<number | null>(null);
  const [editPolicyLoading, setEditPolicyLoading] = useState(false);
  const [deletePolicyId, setDeletePolicyId] = useState<number | null>(null);
  const [deletePolicyLoading, setDeletePolicyLoading] = useState(false);

  const [tasks, setTasks] = useState<Task[]>([]);
  const [tasksTotal, setTasksTotal] = useState(0);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [newTaskLoading, setNewTaskLoading] = useState(false);
  const [taskBudget, setTaskBudget] = useState<Record<number, BudgetResult>>({});
  const [runtimePcts, setRuntimePcts] = useState<Record<number, number>>({});

  // Recompute runtime progress periodically without touching Date.now during render.
  useEffect(() => {
    const tick = () => {
      try {
        const next: Record<number, number> = {};
        for (const task of (tasks ?? [])) {
          const started = task.started_at ? new Date(task.started_at).getTime() : 0;
          const elapsed = started ? Date.now() - started : 0;
          next[task.id] = Math.min(
            100,
            (elapsed / 1000 / Math.max(1, task.max_runtime_seconds)) * 100
          );
        }
        setRuntimePcts(next);
      } catch {
        // Ignore errors in the progress tick; non-fatal
      }
    };
    const timeoutId = setTimeout(tick, 0);
    const intervalId = setInterval(tick, 1000);
    return () => {
      clearTimeout(timeoutId);
      clearInterval(intervalId);
    };
  }, [tasks]);

  const [testDecisionOpen, setTestDecisionOpen] = useState(false);
  const [testDecisionLoading, setTestDecisionLoading] = useState(false);
  const [testDecisionResult, setTestDecisionResult] = useState<
    EvaluateResult | null
  >(null);

  const loadPolicies = useCallback(async () => {
    setPoliciesLoading(true);
    clearError();
    try {
      const data = await listPolicies();
      setTimeout(() => {
        setPolicies(data.items);
        setPoliciesLoading(false);
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setPoliciesLoading(false), 0);
    }
  }, [clearError, setErrorSafe]);

  useEffect(() => {
    const id = setTimeout(() => loadPolicies(), 0);
    return () => clearTimeout(id);
  }, [loadPolicies]);

  const loadTasks = useCallback(async () => {
    setTasksLoading(true);
    clearError();
    try {
      const data = await listTasks({ limit: 50 });
      setTimeout(() => {
        setTasks(data.items);
        setTasksTotal(data.total);
        setTasksLoading(false);
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setTasksLoading(false), 0);
    }
  }, [clearError, setErrorSafe]);

  useEffect(() => {
    const id = setTimeout(() => loadTasks(), 0);
    return () => clearTimeout(id);
  }, [loadTasks]);

  const loadTaskBudget = useCallback(async (id: number) => {
    try {
      const budget = await getTaskBudget(id);
      setTimeout(() => {
        setTaskBudget((prev) => ({ ...prev, [id]: budget }));
      }, 0);
    } catch {
      // Budget failures are non-fatal for the listing.
    }
  }, []);

  useEffect(() => {
    const pending: Promise<void>[] = [];
    for (const task of (tasks ?? [])) {
      pending.push(loadTaskBudget(task.id));
    }
    void Promise.all(pending);
  }, [tasks, loadTaskBudget]);

  const handleCreatePolicy = async (input: PolicyCreateInput) => {
    setNewPolicyLoading(true);
    clearError();
    try {
      await createPolicy(input);
      setTimeout(() => {
        setNewPolicyOpen(false);
        setNewPolicyLoading(false);
        loadPolicies();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setNewPolicyLoading(false), 0);
    }
  };

  const handleUpdatePolicy = async (id: number, input: PolicyUpdateInput) => {
    setEditPolicyLoading(true);
    clearError();
    try {
      await updatePolicy(id, input);
      setTimeout(() => {
        setEditPolicyId(null);
        setEditPolicyLoading(false);
        loadPolicies();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setEditPolicyLoading(false), 0);
    }
  };

  const handleDeletePolicy = async () => {
    if (!deletePolicyId) return;
    setDeletePolicyLoading(true);
    clearError();
    try {
      await deletePolicy(deletePolicyId);
      setTimeout(() => {
        setDeletePolicyId(null);
        setDeletePolicyLoading(false);
        loadPolicies();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setDeletePolicyLoading(false), 0);
    }
  };

  const handleCreateTask = async (input: TaskCreateInput) => {
    setNewTaskLoading(true);
    clearError();
    try {
      await createTask(input);
      setTimeout(() => {
        setNewTaskOpen(false);
        setNewTaskLoading(false);
        loadTasks();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setNewTaskLoading(false), 0);
    }
  };

  const handleUpdateTask = async (id: number, input: TaskUpdateInput) => {
    clearError();
    try {
      await updateTask(id, input);
      setTimeout(() => {
        loadTasks();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
    }
  };

  const handleRecordUsage = async (id: number, turns: number, tokens: number) => {
    clearError();
    try {
      await recordTaskUsage(id, { turns, tokens });
      setTimeout(() => {
        loadTasks();
      }, 0);
    } catch (err) {
      setErrorSafe(err);
    }
  };

  const handleTestDecision = async (input: EvaluateInput) => {
    setTestDecisionLoading(true);
    setTestDecisionResult(null);
    clearError();
    try {
      const result = await evaluateAction(input);
      setTimeout(() => {
        setTestDecisionResult(result);
        setTestDecisionLoading(false);
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setTestDecisionLoading(false), 0);
    }
  };

  // ------------------------------------------------------------------
  // Decisions tab
  // ------------------------------------------------------------------
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [decisionsTotal, setDecisionsTotal] = useState(0);
  const [decisionsLoading, setDecisionsLoading] = useState(false);
  const [decisionFilters, setDecisionFilters] = useState({
    decision: "",
    action_type: "",
  });

  const loadDecisions = useCallback(async () => {
    setDecisionsLoading(true);
    clearError();
    try {
      const params: Record<string, string | number | boolean | undefined> = {
        limit: 100,
      };
      if (decisionFilters.decision) params.decision = decisionFilters.decision;
      if (decisionFilters.action_type)
        params.action_type = decisionFilters.action_type;
      const data = await listDecisions(params);
      setTimeout(() => {
        setDecisions(data.items);
        setDecisionsTotal(data.total);
        setDecisionsLoading(false);
      }, 0);
    } catch (err) {
      setErrorSafe(err);
      setTimeout(() => setDecisionsLoading(false), 0);
    }
  }, [decisionFilters, clearError, setErrorSafe]);

  useEffect(() => {
    const id = setTimeout(() => loadDecisions(), 0);
    return () => clearTimeout(id);
  }, [loadDecisions]);

  const handleRefresh = useCallback(() => {
    refreshRef.current = (refreshRef.current ?? 0) + 1;
    loadFindings();
    loadAssets();
    loadPolicies();
    loadTasks();
    loadDecisions();
  }, [
    loadFindings,
    loadAssets,
    loadPolicies,
    loadTasks,
    loadDecisions,
  ]);

  const canRefresh = !(findingsLoading || assetsLoading || policiesLoading || tasksLoading || decisionsLoading);

  const handleDownloadFullReport = useCallback(async () => {
    clearError();
    try {
      await downloadFullReport({
        format: "markdown",
        severity: findingFilters.severity || undefined,
        status: findingFilters.status || undefined,
      });
    } catch (err) {
      setErrorSafe(err);
    }
  }, [findingFilters, clearError, setErrorSafe]);

  // ------------------------------------------------------------------
// Render
// ------------------------------------------------------------------
  return (
    <PageShell sectionTitle="Security Center">
      <div className="flex flex-col h-full w-full overflow-y-auto p-4 lg:p-6 gap-4">
        {error && (
          <ErrorState title="Error" message={error} onRetry={clearError} />
        )}
        <PageHeader
          title="Security Center"
          subtitle="Guard policies, budgeted tasks, evidence-backed findings, assets and exploration graph."
          actions={
            <Button variant="ghost" size="sm" onClick={handleRefresh} disabled={!canRefresh} isLoading={!canRefresh}>
              <RefreshCw className="w-4 h-4" /> Refresh
            </Button>
          }
        />

        {/* Tabs */}
        <div className="border-b border-border mb-4">
          <div
            ref={tabRef}
            className="flex overflow-x-auto pb-1 mb-1 gap-1 scrollbar-hide"
            style={{ scrollbarWidth: "none" }}
          >
            {TABS.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  onClick={() => scrollTab(tab.key)}
                  className={`flex-shrink-0 whitespace-nowrap px-3 py-2 text-sm rounded-md border transition-colors ${
                    active
                      ? "bg-neon-green text-black-deep border-neon-green"
                      : "bg-surface text-text-secondary border-transparent hover:bg-surface-hover hover:text-text-primary"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Findings */}
        {activeTab === "findings" && (
          <section className="space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="flex flex-col gap-1">
                <h2 className="text-lg font-semibold text-text-primary">Findings</h2>
                <p className="text-xs text-text-muted">
                  {findingsTotal} evidence-backed finding{s(findingsTotal)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setNewFindingOpen(true)}
                  disabled={newFindingLoading}
                  isLoading={newFindingLoading}
                >
                  <Plus className="w-4 h-4 mr-2" /> New Finding
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleDownloadFullReport()}
                  disabled={findingsLoading}
                  isLoading={findingsLoading}
                >
                  <Download className="w-4 h-4 mr-2" /> Export Report (.md)
                </Button>
              </div>
            </div>

            <SectionCard title="Filters" padded={false} bordered>
              <div className="grid gap-2 sm:grid-cols-4 items-end">
                <div>
                  <label className="block text-xs text-text-muted mb-1">Severity</label>
                  <select
                    value={findingFilters.severity}
                    onChange={(e) =>
                      setFindingFilters({ ...findingFilters, severity: e.target.value })
                    }
                    className="w-full h-10 rounded border border-border bg-black-deep px-3 py-2 text-xs text-text-primary"
                  >
                    <option value="">All</option>
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                    <option value="info">Info</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-text-muted mb-1">Status</label>
                  <select
                    value={findingFilters.status}
                    onChange={(e) =>
                      setFindingFilters({ ...findingFilters, status: e.target.value })
                    }
                    className="w-full h-10 rounded border border-border bg-black-deep px-3 py-2 text-xs text-text-primary"
                  >
                    <option value="">All</option>
                    <option value="hypothesis">Hypothesis</option>
                    <option value="verified">Verified</option>
                    <option value="retest">Retest</option>
                    <option value="resolved">Resolved</option>
                    <option value="false_positive">False Positive</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-text-muted mb-1">Search</label>
                  <Input
                    value={findingFilters.query}
                    onChange={(e) =>
                      setFindingFilters({ ...findingFilters, query: e.target.value })
                    }
                    placeholder="Title, description, source tool…"
                  />
                </div>
                <div className="flex items-end">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setFindingFilters({ severity: "", status: "", query: "" });
                      loadFindings();
                    }}
                  >
                    Clear
                  </Button>
                </div>
              </div>
            </SectionCard>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {["critical", "high", "medium", "low", "info"].map((sev) => (
                <Card
                  key={sev}
                  className="border border-border/50 hover:border-border-hover transition-colors"
                >
                  <CardHeader>
                    <CardTitle className="text-base flex items-center gap-2">
                      {severityBadge(sev)}
                      <span className="ml-2">{sev.toUpperCase()}</span>
                    </CardTitle>
                    <CardDescription>
                      {countsBySeverity[sev] ?? 0} finding{s(countsBySeverity[sev] ?? 0)}
                    </CardDescription>
                  </CardHeader>
                </Card>
              ))}
            </div>

            {findingsLoading ? (
              <LoadingState message="Loading findings…" />
            ) : (findings ?? []).length === 0 ? (
              <EmptyState
                title="No findings yet"
                description="Create your first evidence-backed finding or run a scan."
                icon={AlertCircle}
                actionLabel="New Finding"
                onAction={() => setNewFindingOpen(true)}
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {(findings ?? []).map((item) => (
                  <Card
                    key={item.id}
                    className="cursor-pointer hover:border-border-hover transition-colors border border-border/50"
                    onClick={() => {
                      setOpenFindingDetail(item.id);
                      loadFindingDetail(item.id);
                    }}
                  >
                    <CardHeader>
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                        <CardTitle className="text-base line-clamp-1">{item.title}</CardTitle>
                        <div className="flex gap-1">
                          {severityBadge(item.severity)}
                          {statusBadge(item.status)}
                        </div>
                      </div>
                      <CardDescription className="text-xs">
                        {item.source_tool || "manual"} •
                        {item.asset_value ? `${item.asset_type}: ${item.asset_value}` : "no asset"} •
                        {item.evidence_count} evidence
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <p className="text-xs text-text-muted line-clamp-2">
                        {item.description || "No description."}
                      </p>
                    </CardContent>
                    <CardFooter>
                      <Button variant="ghost" size="sm" className="w-full text-left">
                        <ChevronRight className="w-3 h-3 mr-2" /> View details
                      </Button>
                    </CardFooter>
                  </Card>
                ))}
              </div>
            )}

            {/* Finding detail dialog */}
            <Dialog open={!!openFindingDetail} onOpenChange={(open) => {
              if (!open) {
                setOpenFindingDetail(null);
                setDetailFinding(null);
              }
            }} title="Finding detail">
              {detailLoading ? (
                <LoadingState message="Loading finding…" />
              ) : detailFinding ? (
                <div className="space-y-4 max-h-[70vh] overflow-y-auto">
                  <div className="grid gap-2 sm:grid-cols-2 text-xs">
                    <div>
                      <p className="text-text-muted">ID</p>
                      <p className="text-text-primary">{detailFinding.id}</p>
                    </div>
                    <div>
                      <p className="text-text-muted">Status</p>
                      {statusBadge(detailFinding.status)}
                    </div>
                    <div>
                      <p className="text-text-muted">Severity</p>
                      {severityBadge(detailFinding.severity)}
                    </div>
                    <div>
                      <p className="text-text-muted">Confidence</p>
                      <span className="text-text-secondary">{detailFinding.confidence}</span>
                    </div>
                    <div>
                      <p className="text-text-muted">Domain</p>
                      <span className="text-text-secondary">{detailFinding.domain}</span>
                    </div>
                    <div>
                      <p className="text-text-muted">Source tool</p>
                      <span className="text-text-secondary">{detailFinding.source_tool || "—"}</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Description</h3>
                    <p className="text-sm text-text-primary whitespace-pre-wrap break-words">
                      {detailFinding.description || "Not provided."}
                    </p>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Remediation</h3>
                    <p className="text-sm text-text-primary whitespace-pre-wrap break-words">
                      {detailFinding.remediation || "Not provided."}
                    </p>
                  </div>

                  {detailFinding.asset && (
                    <div className="border border-border/50 rounded-lg p-3 bg-surface-hover/30">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Asset</h3>
                      <p className="text-sm text-text-primary">
                        {detailFinding.asset.asset_type}: {detailFinding.asset.value}
                      </p>
                      <p className="text-xs text-text-muted">
                        Source: {detailFinding.asset.source} • Last seen: {formatDate(detailFinding.asset.last_seen)}
                      </p>
                    </div>
                  )}

                  <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                    Evidence ({detailFinding?.evidence?.length ?? 0})
                  </h3>
                  {detailFinding?.evidence?.length === 0 ? (
                    <p className="text-xs text-text-muted">No evidence attached.</p>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {(detailFinding?.evidence ?? []).map((ev) => (
                        <Card key={ev.id} padded className="p-3 border border-border/50">
                          <div className="flex gap-2 text-xs mb-1">
                            <span className="font-semibold text-text-primary">{ev.tool_name || "tool"}</span>{ev.tool_version && <span className="text-text-muted"> {ev.tool_version}</span>}
                            <span className="text-text-muted">exit {ev.exit_code ?? "—"}</span>
                          </div>
                          {ev.command && (
                            <div className="mb-1">
                              <p className="text-[10px] text-text-muted">Command</p>
                              <pre className="text-xs text-text-primary break-all bg-black-deep p-1 rounded border border-border/50">{ev.command}</pre>
                            </div>
                          )}
                          {ev.reproducible_command && (
                            <div className="mb-1">
                              <p className="text-[10px] text-text-muted">Reproducible command</p>
                              <pre className="text-xs text-text-primary break-all bg-black-deep p-1 rounded border border-border/50">{ev.reproducible_command}</pre>
                            </div>
                          )}
                          <div className="flex gap-2">
                            <p className="text-[10px] text-text-muted">Observed</p>
                            <span className="text-xs text-text-muted">{formatDate(ev.observed_at)}</span>
                            <p className="text-[10px] text-text-muted ml-auto">SHA-256</p>
                            <span className="text-xs text-text-primary font-mono break-all">{ev.output_sha256}</span>
                          </div>
                          {ev.output_excerpt && (
                            <div className="mt-2">
                              <p className="text-[10px] text-text-muted">Output excerpt</p>
                              <pre className="text-xs text-text-primary break-all bg-black-deep p-1.5 rounded border border-border/50 max-h-24 overflow-y-auto">
                                {ev.output_excerpt}
                              </pre>
                            </div>
                          )}
                        </Card>
                      ))}
                    </div>
                  )}

                  <div className="pt-4 border-t border-border/50">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted mb-3">Actions</h3>
                    <div className="flex flex-wrap gap-2">
                      {detailFinding.status === "hypothesis" && (
                        <>
                          <Button variant="secondary" size="sm" onClick={() => handleVerifyFinding(detailFinding.id)}>
                            <CheckCircle className="w-4 h-4 mr-2" /> Verify
                          </Button>
                          <Button variant="secondary" size="sm" onClick={() => handleSetStatus(detailFinding.id, "resolved")}>
                            Resolve
                          </Button>
                          <Button variant="secondary" size="sm" onClick={() => handleSetStatus(detailFinding.id, "false_positive")}>
                            False positive
                          </Button>
                        </>
                      )}
                      {detailFinding.status === "verified" && (
                        <Button variant="secondary" size="sm" onClick={() => handleSetStatus(detailFinding.id, "retest")}>
                          <RotateIcon className="w-4 h-4 mr-2" /> Retest
                        </Button>
                      )}
                      {(detailFinding.status === "resolved" || detailFinding.status === "false_positive") && (
                        <Button variant="secondary" size="sm" onClick={() => handleSetStatus(detailFinding.id, "hypothesis")}>
                          Reopen hypothesis
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => setAddEvidenceFindingId(detailFinding.id)}>
                        <Plus className="w-4 h-4 mr-2" /> Add evidence
                      </Button>
                      <Button variant="danger" size="sm" onClick={() => setDeleteFindingId(detailFinding.id)}>
                        <Trash2 className="w-4 h-4 mr-2" /> Delete
                      </Button>
                    </div>
                  </div>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDownloadFindingReport(detailFinding.id)}
                    className="mt-3"
                  >
                    <Download className="w-4 h-4 mr-2" /> Download finding report (.md)
                  </Button>
                </div>
              ) : null}
            </Dialog>

            {/* New finding dialog */}
            <Dialog open={newFindingOpen} onOpenChange={setNewFindingOpen} title="New finding">
              <form onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const data = new FormData(form);
                const evidence: EvidenceInput[] = [];
                const evCommand = data.get("ev_command") as string;
                const evOutput = data.get("ev_output") as string;
                if (evCommand || evOutput) {
                  evidence.push({ command: evCommand, output: evOutput });
                }
                handleCreateFinding({
                  title: data.get("title") as string,
                  description: data.get("description") as string,
                  severity: (data.get("severity") as string) || "medium",
                  domain: (data.get("domain") as string) || "other",
                  source_tool: data.get("source_tool") as string,
                  confidence: (data.get("confidence") as string) || "medium",
                  remediation: data.get("remediation") as string,
                  evidence: evidence.length ? evidence : undefined,
                });
              }} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Title *</label>
                    <Input name="title" required />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Severity</label>
                    <select name="severity" className="h-10 rounded border border-border bg-black-deep px-3 py-2 text-sm text-text-primary">
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                      <option value="high">High</option>
                      <option value="critical">Critical</option>
                      <option value="info">Info</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Domain</label>
                    <Input name="domain" defaultValue="other" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Confidence</label>
                    <select name="confidence" className="h-10 rounded border border-border bg-black-deep px-3 py-2 text-sm text-text-primary">
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <label className="text-xs font-medium text-text-primary">Source tool</label>
                    <Input name="source_tool" placeholder="e.g. nuclei" />
                  </div>
                </div>
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <label className="text-xs font-medium text-text-primary">Description</label>
                  <Textarea name="description" rows={2} placeholder="What was observed…" />
                </div>
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <label className="text-xs font-medium text-text-primary">Remediation</label>
                  <Textarea name="remediation" rows={2} placeholder="How to fix…" />
                </div>
                <div className="border border-border/50 rounded-lg p-3 bg-surface-hover/30">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted mb-2">Initial evidence (optional)</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-medium text-text-primary">Command</label>
                      <Input name="ev_command" placeholder="e.g. nmap -sV target" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-medium text-text-primary">Output text</label>
                      <Input name="ev_output" placeholder="Raw command output" />
                    </div>
                  </div>
                  <p className="text-[10px] text-text-muted mt-1">
                    Output is hashed with SHA-256 for evidence integrity.
                  </p>
                </div>
                <CardFooter className="mt-4">
                  <Button type="button" variant="ghost" onClick={() => setNewFindingOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={newFindingLoading} isLoading={newFindingLoading}>Create finding</Button>
                </CardFooter>
              </form>
            </Dialog>

            {/* Add evidence dialog */}
            <Dialog
              open={!!addEvidenceFindingId}
              onOpenChange={(open) => {
                if (!open) setAddEvidenceFindingId(null);
              }}
              title="Add evidence"
            >
              {addEvidenceFindingId ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const data = new FormData(form);
                    handleAddEvidence(addEvidenceFindingId, {
                      command: data.get("command") as string,
                      reproducible_command: data.get("reproducible_command") as string,
                      tool_name: data.get("tool_name") as string,
                      tool_version: data.get("tool_version") as string,
                      target: data.get("target") as string,
                      output: data.get("output") as string,
                      exit_code: data.get("exit_code")
                        ? Number(data.get("exit_code"))
                        : null,
                    });
                  }}
                  className="space-y-3"
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-medium text-text-primary">Command *</label>
                      <Input name="command" required />
                    </div>
                    <div className="flex flex-col gap-1 sm:col-span-2">
                      <label className="text-xs font-medium text-text-primary">Reproducible command</label>
                      <Input name="reproducible_command" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-medium text-text-primary">Tool name</label>
                      <Input name="tool_name" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-medium text-text-primary">Tool version</label>
                      <Input name="tool_version" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-medium text-text-primary">Target</label>
                      <Input name="target" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-medium text-text-primary">Exit code</label>
                      <Input name="exit_code" type="number" />
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Output text</label>
                    <Textarea name="output" rows={3} placeholder="Raw command output…" />
                  </div>
                  <CardFooter className="mt-4">
                    <Button type="button" variant="ghost" onClick={() => setAddEvidenceFindingId(null)}>Cancel</Button>
                    <Button type="submit" disabled={addEvidenceLoading} isLoading={addEvidenceLoading}>Attach evidence</Button>
                  </CardFooter>
                </form>
              ) : null}
            </Dialog>

            {/* Delete confirmation */}
            <Dialog open={!!deleteFindingId} onOpenChange={(open) => {
              if (!open) setDeleteFindingId(null);
            }} title="Delete finding">
              {deleteFindingId ? (
                <div className="space-y-4">
                  <p>Delete this finding? This cannot be undone. Attached evidence will be removed as well.</p>
                  <CardFooter className="mt-0">
                    <Button type="button" variant="ghost" onClick={() => setDeleteFindingId(null)}>Cancel</Button>
                    <Button type="button" variant="danger" onClick={handleDeleteFinding} disabled={deleteFindingLoading} isLoading={deleteFindingLoading}>Delete</Button>
                  </CardFooter>
                </div>
              ) : null}
            </Dialog>
          </section>
        )}

        {/* Assets */}
        {activeTab === "assets" && (
          <section className="space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-text-primary">Assets</h2>
                <p className="text-xs text-text-muted">{assetsTotal} inventoried asset{s(assetsTotal)}</p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setNewAssetOpen(true)}
                disabled={newAssetLoading}
                isLoading={newAssetLoading}
              >
                <Plus className="w-4 h-4 mr-2" /> Add asset
              </Button>
            </div>

            <SectionCard title="Filters" padded={false} bordered>
              <div className="grid gap-2 sm:grid-cols-3 items-end">
                <div>
                  <label className="block text-xs text-text-muted mb-1">Type</label>
                  <select
                    value={assetFilters.asset_type}
                    onChange={(e) =>
                      setAssetFilters({ ...assetFilters, asset_type: e.target.value })
                    }
                    className="w-full h-10 rounded border border-border bg-black-deep px-3 py-2 text-xs text-text-primary"
                  >
                    <option value="">All</option>
                    <option value="host">Host</option>
                    <option value="service">Service</option>
                    <option value="repo">Repo</option>
                    <option value="file">File</option>
                    <option value="dependency">Dependency</option>
                    <option value="domain">Domain</option>
                    <option value="package">Package</option>
                    <option value="endpoint">Endpoint</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-text-muted mb-1">Search</label>
                  <Input
                    value={assetFilters.query}
                    onChange={(e) =>
                      setAssetFilters({ ...assetFilters, query: e.target.value })
                    }
                    placeholder="Value or source…"
                  />
                </div>
              </div>
            </SectionCard>

            {assetsLoading ? (
              <LoadingState message="Loading assets…" />
            ) : assets.length === 0 ? (
              <EmptyState
                title="No assets yet"
                description="Inventory hosts, services, repos, files and other assets discovered during exploration."
                icon={Database}
                actionLabel="Add asset"
                onAction={() => setNewAssetOpen(true)}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="text-left text-xs text-text-muted border-b border-border">
                      <th className="pb-3">Type</th>
                      <th className="pb-3">Value</th>
                      <th className="pb-3">Source</th>
                      <th className="pb-3">Last seen</th>
                      <th className="pb-3">Findings</th>
                      <th className="pb-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(assets ?? []).map((asset) => (
                      <tr key={asset.id} className="border-b border-border/50 hover:bg-surface-hover/30 transition-colors">
                        <td className="py-3">{asset.asset_type}</td>
                        <td className="py-3 font-mono text-text-primary">{asset.value}</td>
                        <td className="py-3 text-text-secondary">{asset.source}</td>
                        <td className="py-3 text-text-secondary">{formatDate(asset.last_seen)}</td>
                        <td className="py-3">{asset.finding_count}</td>
                        <td className="py-3">
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => setDeleteAssetId(asset.id)}
                            disabled={deleteAssetLoading}
                            isLoading={deleteAssetLoading}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <Dialog open={newAssetOpen} onOpenChange={setNewAssetOpen} title="Add asset">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const data = new FormData(form);
                  handleCreateAsset({
                    asset_type: data.get("asset_type") as string,
                    value: data.get("value") as string,
                    source: (data.get("source") as string) || "manual",
                    metadata: {},
                  });
                }}
                className="space-y-3"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Type *</label>
                    <select name="asset_type" className="h-10 rounded border border-border bg-black-deep px-3 py-2 text-sm text-text-primary">
                      <option value="host">Host</option>
                      <option value="service">Service</option>
                      <option value="repo">Repo</option>
                      <option value="file">File</option>
                      <option value="domain">Domain</option>
                      <option value="package">Package</option>
                      <option value="endpoint">Endpoint</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <label className="text-xs font-medium text-text-primary">Value *</label>
                    <Input name="value" required placeholder="e.g. 10.0.0.5" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Source</label>
                    <Input name="source" defaultValue="manual" />
                  </div>
                </div>
                <CardFooter className="mt-4">
                  <Button type="button" variant="ghost" onClick={() => setNewAssetOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={newAssetLoading} isLoading={newAssetLoading}>Create asset</Button>
                </CardFooter>
              </form>
            </Dialog>

            <Dialog open={!!deleteAssetId} onOpenChange={(open) => {
              if (!open) setDeleteAssetId(null);
            }} title="Delete asset">
              {deleteAssetId !== null ? (
                <div className="space-y-4">
                  <p>Delete this asset? Findings linked to it will be detached.</p>
                  <CardFooter className="mt-0">
                    <Button type="button" variant="ghost" onClick={() => setDeleteAssetId(null)}>Cancel</Button>
                    <Button type="button" variant="danger" onClick={handleDeleteAsset} disabled={deleteAssetLoading} isLoading={deleteAssetLoading}>Delete</Button>
                  </CardFooter>
                </div>
              ) : null}
            </Dialog>
          </section>
        )}

        {/* Guard & Budgets */}
        {activeTab === "guard" && (
          <section className="space-y-4">
            <h2 className="text-lg font-semibold text-text-primary">Guard policies</h2>
            <div className="flex flex-wrap gap-2 mb-3">
              <Button
                variant="primary"
                size="sm"
                onClick={() => setNewPolicyOpen(true)}
                disabled={newPolicyLoading}
                isLoading={newPolicyLoading}
              >
                <Plus className="w-4 h-4 mr-2" /> Create policy
              </Button>
              <Button variant="ghost" size="sm" onClick={loadPolicies} disabled={policiesLoading} isLoading={policiesLoading}>
                <RefreshCw className="w-4 h-4" />
              </Button>
            </div>

            {policiesLoading ? (
              <LoadingState message="Loading policies…" />
            ) : (policies ?? []).length === 0 ? (
              <EmptyState title="No guard policies" icon={Shield} actionLabel="Create policy" onAction={() => setNewPolicyOpen(true)} />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(policies ?? []).map((policy) => (
                  <Card key={policy.id} className="border border-border/50 hover:border-border-hover transition-colors">
                    <CardHeader>
                      <CardTitle className="text-base">{policy.name}</CardTitle>
                      <CardDescription className="text-xs">
                        {policy.scope} • {policy.enabled ? "enabled" : "disabled"} • approval: {policy.require_approval ? "yes" : "no"}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-1 text-xs">
                      <div className="flex justify-between text-text-secondary">
                        <span>Network</span>
                        <span>{policy.allow_network ? "allowed" : "denied"}</span>
                      </div>
                      <div className="flex justify-between text-text-secondary">
                        <span>Allowed tools</span>
                        <span className="font-mono truncate">{(policy.allowed_tools ?? []).join(", ") || "-"}</span>
                      </div>
                      <div className="flex justify-between text-text-secondary">
                        <span>Blocked tools</span>
                        <span className="font-mono truncate">{(policy.blocked_tools ?? []).join(", ") || "-"}</span>
                      </div>
                      <div className="flex justify-between text-text-secondary">
                        <span>Max turns</span>
                        <span>{policy.max_turns}</span>
                      </div>
                    </CardContent>
                    <CardFooter className="mt-3 flex gap-2">
                      <Button variant="ghost" size="sm" onClick={() => { setEditPolicyId(policy.id); loadPolicies(); }}>
                        <Edit2 className="w-3 h-3" /> Edit
                      </Button>
                      <Button variant="danger" size="sm" onClick={() => setDeletePolicyId(policy.id)}>
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    </CardFooter>
                  </Card>
                ))}
              </div>
            )}

            <Dialog open={newPolicyOpen} onOpenChange={setNewPolicyOpen} title="Create guard policy">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const data = new FormData(form);
                  const parseList = (value: string): string[] =>
                    value.split(",").map((s) => s.trim()).filter(Boolean);
                  handleCreatePolicy({
                    name: data.get("name") as string,
                    description: data.get("description") as string,
                    scope: (data.get("scope") as string) || "global",
                    enabled: data.get("enabled") === "on",
                    allow_network: data.get("allow_network") === "on",
                    require_approval: data.get("require_approval") === "on",
                    allowed_tools: parseList(data.get("allowed_tools") as string),
                    blocked_tools: parseList(data.get("blocked_tools") as string),
                    allowed_paths: parseList(data.get("allowed_paths") as string),
                    max_runtime_seconds: data.get("max_runtime_seconds") ? Number(data.get("max_runtime_seconds")) : undefined,
                    max_turns: data.get("max_turns") ? Number(data.get("max_turns")) : undefined,
                    max_tokens: data.get("max_tokens") ? Number(data.get("max_tokens")) : undefined,
                    max_requests_per_minute: data.get("max_requests_per_minute") ? Number(data.get("max_requests_per_minute")) : undefined,
                  } as PolicyCreateInput);
                }}
                className="space-y-3 max-h-[70vh] overflow-y-auto"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Name *</label>
                    <Input name="name" required />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Scope</label>
                    <select name="scope" className="h-10 rounded border border-border bg-black-deep px-3 py-2 text-sm text-text-primary">
                      <option value="global">Global</option>
                      <option value="task">Task</option>
                      <option value="scan">Scan</option>
                      <option value="agent">Agent</option>
                      <option value="mcp">MCP</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <label className="text-xs font-medium text-text-primary">Description</label>
                    <Input name="description" />
                  </div>
                  <div className="flex items-center gap-2">
                    <input type="checkbox" name="enabled" defaultChecked className="rounded border-border" />
                    <label className="text-xs text-text-secondary">Enabled</label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input type="checkbox" name="allow_network" className="rounded border-border" />
                    <label className="text-xs text-text-secondary">Allow network</label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input type="checkbox" name="require_approval" defaultChecked className="rounded border-border" />
                    <label className="text-xs text-text-secondary">Require approval</label>
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <label className="text-xs font-medium text-text-primary">Allowed tools (comma-separated)</label>
                    <Input name="allowed_tools" placeholder="read_file, write_file" />
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <label className="text-xs font-medium text-text-primary">Blocked tools (comma-separated)</label>
                    <Input name="blocked_tools" placeholder="nmap, rm -rf" />
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <label className="text-xs font-medium text-text-primary">Allowed paths (comma-separated)</label>
                    <Input name="allowed_paths" placeholder="/app/data" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Max runtime (seconds)</label>
                    <Input name="max_runtime_seconds" type="number" defaultValue="300" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Max turns</label>
                    <Input name="max_turns" type="number" defaultValue="20" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Max tokens</label>
                    <Input name="max_tokens" type="number" defaultValue="100000" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Max requests/minute</label>
                    <Input name="max_requests_per_minute" type="number" defaultValue="30" />
                  </div>
                </div>
                <CardFooter className="mt-4">
                  <Button type="button" variant="ghost" onClick={() => setNewPolicyOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={newPolicyLoading} isLoading={newPolicyLoading}>Create policy</Button>
                </CardFooter>
              </form>
            </Dialog>

            <Dialog open={!!editPolicyId} onOpenChange={(open) => {
              if (!open) setEditPolicyId(null);
            }} title="Edit policy">
              {editPolicyId !== null ? (
                <PolicyFormDialog policyId={editPolicyId} onSave={handleUpdatePolicy} loading={editPolicyLoading} onClose={() => setEditPolicyId(null)} />
              ) : null}
            </Dialog>

            <Dialog open={!!deletePolicyId} onOpenChange={(open) => {
              if (!open) setDeletePolicyId(null);
            }} title="Delete policy">
              {deletePolicyId !== null ? (
                <div className="space-y-4">
                  <p>Delete this guard policy? Tasks referencing it will be unaffected but lose their policy link.</p>
                  <CardFooter className="mt-0">
                    <Button type="button" variant="ghost" onClick={() => setDeletePolicyId(null)}>Cancel</Button>
                    <Button type="button" variant="danger" onClick={handleDeletePolicy} disabled={deletePolicyLoading} isLoading={deletePolicyLoading}>Delete</Button>
                  </CardFooter>
                </div>
              ) : null}
            </Dialog>

            {/* Budget tasks */}
            <h2 className="text-lg font-semibold text-text-primary mt-8 mb-2">Budgeted tasks</h2>
            <div className="flex flex-wrap gap-2 mb-3">
              <Button variant="primary" size="sm" onClick={() => setNewTaskOpen(true)} disabled={newTaskLoading} isLoading={newTaskLoading}>
                <Plus className="w-4 h-4 mr-2" /> Create task
              </Button>
              <Button variant="ghost" size="sm" onClick={loadTasks} disabled={tasksLoading} isLoading={tasksLoading}>
                <RefreshCw className="w-4 h-4" />
              </Button>
            </div>

            {tasksLoading ? (
              <LoadingState message="Loading tasks…" />
            ) : tasks.length === 0 ? (
              <EmptyState title="No budgeted tasks" icon={Terminal} actionLabel="Create task" onAction={() => setNewTaskOpen(true)} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="text-left text-xs text-text-muted border-b border-border">
                      <th className="pb-3">Task</th>
                      <th className="pb-3">Status</th>
                      <th className="pb-3">Turns</th>
                      <th className="pb-3">Tokens</th>
                      <th className="pb-3">Runtime</th>
                      <th className="pb-3">Budget</th>
                      <th className="pb-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.map((task) => {
                      const budget = taskBudget[task.id];
                      const turnsPct = Math.min(100, (task.used_turns / Math.max(1, task.max_turns)) * 100);
                      const tokensPct = Math.min(100, (task.used_tokens / Math.max(1, task.max_tokens)) * 100);
                      const runtimePct = runtimePcts[task.id] ?? 0;
                      return (
                        <tr key={task.id} className="border-b border-border/50 hover:bg-surface-hover/30 transition-colors">
                          <td className="py-3">
                            <div className="font-mono text-text-primary">{task.name}</div>
                            <div className="text-[10px] text-text-muted">{task.kind}</div>
                          </td>
                          <td className="py-3">{statusBadge(task.status)}</td>
                          <td className="py-3">
                            <div className="text-text-secondary text-xs">{task.used_turns} / {task.max_turns}</div>
                            <div className="h-1 w-full bg-surface rounded overflow-hidden">
                              <div className="h-full bg-neon-green" style={{ width: `${turnsPct}%` }} />
                            </div>
                          </td>
                          <td className="py-3">
                            <div className="text-text-secondary text-xs">{readableBytes(task.used_tokens)} / {readableBytes(task.max_tokens)}</div>
                            <div className="h-1 w-full bg-surface rounded overflow-hidden">
                              <div className="h-full bg-neon-green" style={{ width: `${tokensPct}%` }} />
                            </div>
                          </td>
                          <td className="py-3">
                            <div className="text-text-secondary text-xs">{formatDate(task.started_at)}</div>
                            <div className="h-1 w-full bg-surface rounded overflow-hidden">
                              <div className="h-full bg-neon-green" style={{ width: `${runtimePct}%` }} />
                            </div>
                          </td>
                          <td className="py-3">
                            {budget ? (
                              <span className={`text-xs font-medium ${budget.allowed ? "text-neon-green" : "text-status-disconnected"}`}>
                                {budget.allowed ? "OK" : "BLOCKED"}
                              </span>
                            ) : (
                              <span className="text-xs text-text-muted">—</span>
                            )}
                          </td>
                          <td className="py-3">
                            <div className="flex gap-1">
                              {task.status === "active" ? (
                                <>
                                  <Button variant="ghost" size="sm" onClick={() => handleUpdateTask(task.id, { status: "paused" })}>
                                    <PauseIcon className="w-3 h-3" /> Pause
                                  </Button>
                                  <Button variant="ghost" size="sm" onClick={() => handleUpdateTask(task.id, { status: "cancelled" })}>
                                    <Trash2 className="w-3 h-3" />
                                  </Button>
                                  <Button variant="ghost" size="sm" onClick={() => {
                                    const t = window.prompt("Turns to add", "1");
                                    const tk = window.prompt("Tokens to add", "0");
                                    if (t !== null && tk !== null) handleRecordUsage(task.id, Number(t) || 0, Number(tk) || 0);
                                  }}>
                                    <PlusCircle className="w-3 h-3" /> Usage
                                  </Button>
                                </>
                              ) : (
                                <Button variant="ghost" size="sm" onClick={() => handleUpdateTask(task.id, { status: "active" })}>
                                  <PlayIcon className="w-3 h-3" /> Resume
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <Dialog open={newTaskOpen} onOpenChange={setNewTaskOpen} title="Create budgeted task">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const data = new FormData(form);
                  const policyIdRaw = data.get("policy_id") as string;
                  handleCreateTask({
                    name: data.get("name") as string,
                    kind: (data.get("kind") as string) || "general",
                    policy_id: policyIdRaw ? Number(policyIdRaw) : null,
                    max_turns: data.get("max_turns") ? Number(data.get("max_turns")) : undefined,
                    max_tokens: data.get("max_tokens") ? Number(data.get("max_tokens")) : undefined,
                    max_runtime_seconds: data.get("max_runtime_seconds") ? Number(data.get("max_runtime_seconds")) : undefined,
                    max_requests_per_minute: data.get("max_requests_per_minute") ? Number(data.get("max_requests_per_minute")) : undefined,
                  } as TaskCreateInput);
                }}
                className="space-y-3"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Name *</label>
                    <Input name="name" required />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Kind</label>
                    <Input name="kind" defaultValue="general" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Policy (optional)</label>
                    <select name="policy_id" className="h-10 rounded border border-border bg-black-deep px-3 py-2 text-sm text-text-primary">
                      <option value="">None</option>
                      {policies.map((p) => (
                        <option key={p.id} value={String(p.id)}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Max turns</label>
                    <Input name="max_turns" type="number" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Max tokens</label>
                    <Input name="max_tokens" type="number" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Max runtime (seconds)</label>
                    <Input name="max_runtime_seconds" type="number" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Max requests/minute</label>
                    <Input name="max_requests_per_minute" type="number" />
                  </div>
                </div>
                <CardFooter className="mt-4">
                  <Button type="button" variant="ghost" onClick={() => setNewTaskOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={newTaskLoading} isLoading={newTaskLoading}>Create task</Button>
                </CardFooter>
              </form>
            </Dialog>

            {/* Test decision */}
            <h2 className="text-lg font-semibold text-text-primary mt-8 mb-2">Test decision</h2>
            <p className="text-xs text-text-muted mb-3">Evaluate an action against the guard engine without executing it.</p>
            <div className="flex flex-wrap gap-2 mb-3">
              <Button variant="primary" size="sm" onClick={() => setTestDecisionOpen(true)} disabled={testDecisionLoading} isLoading={testDecisionLoading}>
                <Plus className="w-4 h-4 mr-2" /> Test decision
              </Button>
            </div>

            <Dialog open={testDecisionOpen} onOpenChange={setTestDecisionOpen} title="Test decision">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const data = new FormData(form);
                  const taskIdRaw = data.get("task_id") as string;
                  const policyIdRaw = data.get("policy_id") as string;
                  const payloadRaw = data.get("payload") as string;
                  let payload: unknown = "";
                  if (payloadRaw) {
                    try { payload = JSON.parse(payloadRaw); } catch { payload = payloadRaw; }
                  }
                  handleTestDecision({
                    actor: data.get("actor") as string,
                    action_type: data.get("action_type") as string,
                    tool_name: data.get("tool_name") as string,
                    payload,
                    task_id: taskIdRaw ? Number(taskIdRaw) : undefined,
                    policy_id: policyIdRaw ? Number(policyIdRaw) : undefined,
                  } as EvaluateInput);
                }}
                className="space-y-3 max-h-[70vh] overflow-y-auto"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Actor</label>
                    <Input name="actor" defaultValue="operator" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Action type *</label>
                    <select name="action_type" required className="h-10 rounded border border-border bg-black-deep px-3 py-2 text-sm text-text-primary">
                      <option value="file_read">file_read</option>
                      <option value="file_write">file_write</option>
                      <option value="file_delete">file_delete</option>
                      <option value="shell">shell</option>
                      <option value="terminal">terminal</option>
                      <option value="network">network</option>
                      <option value="mcp_call">mcp_call</option>
                      <option value="knowledge_search">knowledge_search</option>
                      <option value="tool_call">tool_call</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Tool name</label>
                    <Input name="tool_name" placeholder="e.g. nmap" />
                  </div>
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <label className="text-xs font-medium text-text-primary">Payload (JSON or text)</label>
                    <Textarea name="payload" rows={3} placeholder='{ "path": "/app/data/out.txt" }' />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Task ID (optional)</label>
                    <Input name="task_id" type="number" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-text-primary">Policy ID (optional)</label>
                    <Input name="policy_id" type="number" />
                  </div>
                </div>
                {testDecisionResult && (
                  <SectionCard title="Decision result" padded={false} bordered className="mt-2">
                    <div className="p-4 space-y-2">
                      <div className="flex items-center gap-3">
                        {decisionBadge(testDecisionResult.decision)}
                        <span className="text-xs text-text-muted">Decision ID #{testDecisionResult.decision_id}</span>
                        <span className="ml-auto text-xs text-text-muted">{testDecisionResult.latency_ms} ms</span>
                      </div>
                      <div className="text-xs text-text-secondary">
                        <strong>Reasons:</strong>
                        <ul className="list-disc list-inside mt-1 text-xs text-text-primary">
                          {(testDecisionResult.reasons ?? []).map((r, i) => (
                            <li key={i}>{r}</li>
                          ))}
                        </ul>
                      </div>
                      {testDecisionResult.budget && (
                        <div className="border-t border-border/50 pt-2">
                          <p className="text-[10px] text-text-muted">Budget: {testDecisionResult.budget.allowed ? "allowed" : "blocked"}</p>
                          {(testDecisionResult.budget?.reasons ?? []).length > 0 && (
                            <ul className="list-disc list-inside mt-1 text-xs text-status-disconnected">
                              {(testDecisionResult.budget?.reasons ?? []).map((r, i) => (
                                <li key={i}>{r}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  </SectionCard>
                )}
                <CardFooter className="mt-4">
                  <Button type="button" variant="ghost" onClick={() => setTestDecisionOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={testDecisionLoading} isLoading={testDecisionLoading}>Evaluate</Button>
                </CardFooter>
              </form>
            </Dialog>
          </section>
        )}

        {/* Decisions */}
        {activeTab === "decisions" && (
          <section className="space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-text-primary">Guard decisions</h2>
                <p className="text-xs text-text-muted">{decisionsTotal} logged decision{s(decisionsTotal)}</p>
              </div>
              <Button variant="ghost" size="sm" onClick={loadDecisions} disabled={decisionsLoading} isLoading={decisionsLoading}>
                <RefreshCw className="w-4 h-4" />
              </Button>
            </div>

            <SectionCard title="Filters" padded={false} bordered>
              <div className="grid gap-2 sm:grid-cols-3 items-end">
                <div>
                  <label className="block text-xs text-text-muted mb-1">Decision</label>
                  <select
                    value={decisionFilters.decision}
                    onChange={(e) => setDecisionFilters({ ...decisionFilters, decision: e.target.value })}
                    className="w-full h-10 rounded border border-border bg-black-deep px-3 py-2 text-xs text-text-primary"
                  >
                    <option value="">All</option>
                    <option value="allow">Allow</option>
                    <option value="deny">Deny</option>
                    <option value="require_approval">Require approval</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-text-muted mb-1">Action type</label>
                  <Input
                    value={decisionFilters.action_type}
                    onChange={(e) => setDecisionFilters({ ...decisionFilters, action_type: e.target.value })}
                    placeholder="e.g. network"
                  />
                </div>
              </div>
            </SectionCard>

            {decisionsLoading ? (
              <LoadingState message="Loading decisions…" />
            ) : decisions.length === 0 ? (
              <EmptyState title="No decisions yet" icon={List} actionLabel="Test a decision" onAction={() => { setActiveTab("guard"); setTestDecisionOpen(true); }} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="text-left text-xs text-text-muted border-b border-border">
                      <th className="pb-3">Decision</th>
                      <th className="pb-3">Actor</th>
                      <th className="pb-3">Action</th>
                      <th className="pb-3">Tool</th>
                      <th className="pb-3">Reasons</th>
                      <th className="pb-3">Time</th>
                      <th className="pb-3">Task</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(decisions ?? []).map((d) => (
                      <tr key={d.id} className="border-b border-border/50 hover:bg-surface-hover/30 transition-colors">
                        <td className="py-3">{decisionBadge(d.decision)}</td>
                        <td className="py-3 text-text-secondary">{d.actor}</td>
                        <td className="py-3 font-mono">{d.action_type}</td>
                        <td className="py-3 font-mono text-text-secondary">{d.tool_name || "—"}</td>
                        <td className="py-3">
                          <ul className="list-disc list-inside text-xs text-text-primary space-y-0.5">
                            {d.reasons.slice(0, 3).map((r, i) => (
                              <li key={i}>{r}</li>
                            ))}
                            {d.reasons.length > 3 && <li className="text-text-muted">…and {d.reasons.length - 3} more</li>}
                          </ul>
                        </td>
                        <td className="py-3 text-text-secondary">{formatDate(d.created_at)}</td>
                        <td className="py-3">
                          {d.task_id !== null ? (
                            <span className="font-mono text-text-primary">#{d.task_id}</span>
                          ) : (
                            <span className="text-text-muted">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </PageShell>
  );
}

function s(count: number): string {
  return count === 1 ? "" : "s";
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function PauseIcon(props: { className?: string }): ReactNode {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      className={props.className}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M10 9v6m4-6v6m7-3a9 9 0 11-18 0 9 9 0 0118 0z"
      />
    </svg>
  );
}

function PlayIcon(props: { className?: string }): ReactNode {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      className={props.className}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"
      />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
      />
    </svg>
  );
}

function RotateIcon(props: { className?: string }): ReactNode {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      className={props.className}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
      />
    </svg>
  );
}

interface PolicyFormDialogProps {
  policyId: number;
  onSave: (id: number, input: PolicyUpdateInput) => void;
  loading: boolean;
  onClose: () => void;
}

interface PolicyFormValues {
  name: string;
  description: string;
  scope: string;
  enabled: boolean;
  allow_network: boolean;
  require_approval: boolean;
  allowed_tools: string;
  blocked_tools: string;
  allowed_paths: string;
  max_runtime_seconds: number | undefined;
  max_turns: number | undefined;
  max_tokens: number | undefined;
  max_requests_per_minute: number | undefined;
}

function PolicyFormDialog({
  policyId,
  onSave,
  loading,
  onClose,
}: PolicyFormDialogProps): ReactNode {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [form, setForm] = useState<PolicyFormValues>({
    name: "",
    description: "",
    scope: "global",
    enabled: true,
    allow_network: false,
    require_approval: true,
    allowed_tools: "",
    blocked_tools: "",
    allowed_paths: "",
    max_runtime_seconds: undefined,
    max_turns: undefined,
    max_tokens: undefined,
    max_requests_per_minute: undefined,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const p = await getPolicy(policyId);
        if (!cancelled) {
          setPolicy(p);
          setForm({
            name: p.name,
            description: p.description,
            scope: p.scope,
            enabled: p.enabled,
            allow_network: p.allow_network,
            require_approval: p.require_approval,
            allowed_tools: (p.allowed_tools ?? []).join(", "),
            blocked_tools: (p.blocked_tools ?? []).join(", "),
            allowed_paths: (p.allowed_paths ?? []).join(", "),
            max_runtime_seconds: p.max_runtime_seconds,
            max_turns: p.max_turns,
            max_tokens: p.max_tokens,
            max_requests_per_minute: p.max_requests_per_minute,
          });
        }
      } catch {
        // Swallow; form stays empty.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [policyId]);

  const parseList = (value: string | undefined): string[] =>
    (value || "").split(",").map((s) => s.trim()).filter(Boolean);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const input: PolicyUpdateInput = {};
    if (form.name !== undefined) input.name = form.name;
    if (form.description !== undefined) input.description = form.description;
    if (form.scope !== undefined) input.scope = form.scope;
    if (form.enabled !== undefined) input.enabled = form.enabled;
    if (form.allow_network !== undefined) input.allow_network = form.allow_network;
    if (form.require_approval !== undefined) input.require_approval = form.require_approval;
    input.allowed_tools = parseList(form.allowed_tools);
    input.blocked_tools = parseList(form.blocked_tools);
    input.allowed_paths = parseList(form.allowed_paths);
    if (form.max_runtime_seconds !== undefined) input.max_runtime_seconds = form.max_runtime_seconds;
    if (form.max_turns !== undefined) input.max_turns = form.max_turns;
    if (form.max_tokens !== undefined) input.max_tokens = form.max_tokens;
    if (form.max_requests_per_minute !== undefined) input.max_requests_per_minute = form.max_requests_per_minute;
    onSave(policyId, input);
    onClose();
  };

  const p = policy;
  return (
    <Dialog open={true} onOpenChange={onClose} title="Edit policy">
      <form onSubmit={handleSubmit} className="space-y-3 max-h-[70vh] overflow-y-auto">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-text-primary">Name *</label>
            <Input name="name" defaultValue={p?.name ?? ""} required onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-text-primary">Scope</label>
            <select name="scope" defaultValue={p?.scope ?? "global"} onChange={(e) => setForm({ ...form, scope: e.target.value })} className="h-10 rounded border border-border bg-black-deep px-3 py-2 text-sm text-text-primary">
              <option value="global">Global</option>
              <option value="task">Task</option>
              <option value="scan">Scan</option>
              <option value="agent">Agent</option>
              <option value="mcp">MCP</option>
            </select>
          </div>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <label className="text-xs font-medium text-text-primary">Description</label>
            <Input name="description" defaultValue={p?.description ?? ""} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              name="enabled"
              defaultChecked={p?.enabled ?? true}
              className="rounded border-border"
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            />
            <label className="text-xs text-text-secondary">Enabled</label>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              name="allow_network"
              defaultChecked={p?.allow_network ?? false}
              className="rounded border-border"
              onChange={(e) => setForm({ ...form, allow_network: e.target.checked })}
            />
            <label className="text-xs text-text-secondary">Allow network</label>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              name="require_approval"
              defaultChecked={p?.require_approval ?? true}
              className="rounded border-border"
              onChange={(e) => setForm({ ...form, require_approval: e.target.checked })}
            />
            <label className="text-xs text-text-secondary">Require approval</label>
          </div>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <label className="text-xs font-medium text-text-primary">Allowed tools (comma-separated)</label>
            <Input name="allowed_tools" defaultValue={form.allowed_tools ?? p?.allowed_tools?.join(", ") ?? ""} onChange={(e) => setForm({ ...form, allowed_tools: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <label className="text-xs font-medium text-text-primary">Blocked tools (comma-separated)</label>
            <Input name="blocked_tools" defaultValue={form.blocked_tools ?? p?.blocked_tools?.join(", ") ?? ""} onChange={(e) => setForm({ ...form, blocked_tools: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <label className="text-xs font-medium text-text-primary">Allowed paths (comma-separated)</label>
            <Input name="allowed_paths" defaultValue={form.allowed_paths ?? p?.allowed_paths?.join(", ") ?? ""} onChange={(e) => setForm({ ...form, allowed_paths: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-text-primary">Max runtime (seconds)</label>
            <Input name="max_runtime_seconds" type="number" defaultValue={p?.max_runtime_seconds ?? ""} onChange={(e) => setForm({ ...form, max_runtime_seconds: e.target.value ? Number(e.target.value) : undefined })} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-text-primary">Max turns</label>
            <Input name="max_turns" type="number" defaultValue={p?.max_turns ?? ""} onChange={(e) => setForm({ ...form, max_turns: e.target.value ? Number(e.target.value) : undefined })} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-text-primary">Max tokens</label>
            <Input name="max_tokens" type="number" defaultValue={p?.max_tokens ?? ""} onChange={(e) => setForm({ ...form, max_tokens: e.target.value ? Number(e.target.value) : undefined })} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-text-primary">Max requests/minute</label>
            <Input name="max_requests_per_minute" type="number" defaultValue={p?.max_requests_per_minute ?? ""} onChange={(e) => setForm({ ...form, max_requests_per_minute: e.target.value ? Number(e.target.value) : undefined })} />
          </div>
        </div>
        <CardFooter className="mt-4">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading} isLoading={loading}>Update policy</Button>
        </CardFooter>
      </form>
    </Dialog>
  );
}
