"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { Card, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/empty-state";
import {
  CheckCircle2,
  Copy,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import {
  cancelEvalRun,
  createEvalRun,
  deleteEvalRun,
  getChatModels,
  getEvalRun,
  listEvalRuns,
  type ChatModelOption,
  type EvalResult,
  type EvalRun,
  isApiError,
} from "@/lib/orchestration";

const ACTIVE_STATUSES = new Set(["pending", "running"]);
const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled"]);

function formatTimestamp(value: string | null): string {
  if (!value) return "-";
  const iso = value.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(value)
    ? value
    : `${value}Z`;
  return new Date(iso).toLocaleString();
}

type BadgePropsVariant = "default" | "secondary" | "success" | "warning" | "destructive";

function statusVariant(status: string): BadgePropsVariant {
  switch (status) {
    case "completed":
      return "success";
    case "failed":
    case "cancelled":
      return "destructive";
    case "pending":
    case "running":
      return "warning";
    default:
      return "secondary";
  }
}

function copyToClipboard(text: string): Promise<void> {
  return navigator.clipboard.writeText(text);
}

function parsePrompts(raw: string): { name: string; prompt: string }[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const first = trimmed.slice(0, 1).concat(trimmed.slice(1).replace(/^\[/, ""));
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    parsed = null;
  }
  const items: { name: string; prompt: string }[] = [];
  if (Array.isArray(parsed)) {
    parsed.forEach((item, index) => {
      if (item && typeof item === "object" && "prompt" in item) {
        const obj = item as { name?: unknown; prompt?: unknown };
        const name =
          typeof obj.name === "string" && obj.name
            ? obj.name
            : `Case ${index + 1}`;
        const prompt =
          typeof obj.prompt === "string" ? obj.prompt : String(obj.prompt ?? "");
        if (prompt) items.push({ name, prompt });
      } else if (typeof item === "string" && item.trim()) {
        items.push({ name: item.trim().slice(0, 120), prompt: item.trim() });
      }
    });
    return items;
  }
  trimmed.split("\n").forEach((line, index) => {
    const t = line.trim();
    if (t) items.push({ name: t.slice(0, 120), prompt: t });
  });
  return items;
}

function NewEvalDialog({
  open,
  onOpenChange,
  models,
  onCreate,
  creating,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  models: ChatModelOption[];
  onCreate: (payload: {
    name: string;
    description: string;
    dataset: { name: string; prompt: string }[];
    models: { provider_id: number | null; model: string }[];
    temperature: number;
  }) => void;
  creating: boolean;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [promptsRaw, setPromptsRaw] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [temperature, setTemperature] = useState(0.7);
  const [error, setError] = useState<string | null>(null);

  const modelKey = (m: ChatModelOption) =>
    `${m.provider_id ?? "null"}::${m.model}`;

  const isSelected = (m: ChatModelOption) => selected.has(modelKey(m));
  const toggleModel = (m: ChatModelOption) => {
    const key = modelKey(m);
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelected(next);
  };

  const resetForm = () => {
    setName("");
    setDescription("");
    setPromptsRaw("");
    setSelected(new Set(models.slice(0, 1).map((m) => modelKey(m))));
    setTemperature(0.7);
    setError(null);
  };

  useEffect(() => {
    const id = setTimeout(() => {
      if (open) resetForm();
    }, 0);
    return () => clearTimeout(id);
  }, [open, models]);

  const dataset = useMemo(() => parsePrompts(promptsRaw), [promptsRaw]);
  const selectedModels = useMemo(
    () => models.filter((m) => isSelected(m)),
    [models, selected]
  );
  const estimatedCalls = dataset.length * selectedModels.length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Run name is required.");
      return;
    }
    if (dataset.length === 0) {
      setError("Add at least one prompt.");
      return;
    }
    if (selectedModels.length === 0) {
      setError("Select at least one model.");
      return;
    }
    onCreate({
      name: name.trim(),
      description: description.trim(),
      dataset,
      models: selectedModels.map((m) => ({
        provider_id: m.provider_id,
        model: m.model,
      })),
      temperature,
    });
  };

  if (!open) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New Evaluation">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4 w-[460px]">
        {error && (
          <div className="text-xs text-status-disconnected">{error}</div>
        )}
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium text-text-secondary">Name *</label>
          <Input
            placeholder="e.g. qwen vs llama summarisation"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium text-text-secondary">Description</label>
          <Input
            placeholder="Optional"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium text-text-secondary">
            Prompts (one per line, or JSON array with name and prompt fields)
          </label>
          <Textarea
            rows={6}
            placeholder="What is the capital of France?\nExplain quantum computing in one sentence."
            value={promptsRaw}
            onChange={(e) => setPromptsRaw(e.target.value)}
          />
          <div className="text-[10px] text-text-muted">
            {dataset.length} case{dataset.length !== 1 ? "s" : ""} detected
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium text-text-secondary">Models</label>
          <div className="max-h-40 overflow-y-auto rounded border border-border bg-black-deep p-2 space-y-1">
            {models.length === 0 ? (
              <div className="text-[10px] text-text-muted">No models available</div>
            ) : (
              models.map((m) => (
                <label
                  key={modelKey(m)}
                  className="flex items-center gap-2 cursor-pointer select-none hover:bg-surface-hover rounded px-2 py-1"
                >
                  <input
                    type="checkbox"
                    checked={isSelected(m)}
                    onChange={() => toggleModel(m)}
                    className="rounded border-border text-neon-green focus:ring-neon-green"
                  />
                  <span className="text-xs text-text-secondary truncate">
                    {m.label}{!m.available ? " (unavailable)" : ""}
                  </span>
                </label>
              ))
            )}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium text-text-secondary">Temperature</label>
          <input
            type="number"
            min="0"
            max="2"
            step="0.1"
            value={temperature}
            onChange={(e) => setTemperature(Number(e.target.value) || 0.7)}
            className="flex h-10 w-full rounded-md border border-border bg-black-deep px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-green"
          />
        </div>
        <div className="text-xs text-text-muted">
          Estimated calls: <strong>{estimatedCalls}</strong> ({dataset.length} cases × {selectedModels.length} models)
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              onOpenChange(false);
              resetForm();
            }}
            disabled={creating}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={
              creating ||
              !name.trim() ||
              dataset.length === 0 ||
              selectedModels.length === 0
            }
          >
            {creating ? "Starting…" : "Start evaluation"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function MetricCard({ title, value, subtitle }: { title: string; value: ReactNode; subtitle?: string }) {
  return (
    <Card className="p-3" bordered>
      <div className="text-[10px] text-text-muted uppercase tracking-wider mb-1">
        {title}
      </div>
      <div className="text-sm font-semibold text-text-primary">{value}</div>
      {subtitle && (
        <div className="text-[10px] text-text-secondary">{subtitle}</div>
      )}
    </Card>
  );
}

function ResultCard({
  result,
  copyOk,
  setCopyOk,
}: {
  result: EvalResult;
  copyOk: boolean;
  setCopyOk: (v: boolean) => void;
}) {
  const handleCopy = async () => {
    await copyToClipboard(result.output || result.error || "");
    setCopyOk(true);
    setTimeout(() => setCopyOk(false), 1500);
  };

  return (
    <Card className="p-3 mb-2" bordered>
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[10px] font-mono text-text-secondary">{result.model}</span>
        {result.error ? (
          <Badge variant="destructive" className="text-[10px]">
            error
          </Badge>
        ) : (
          <Badge variant="success" className="text-[10px]">ok</Badge>
        )}
      </div>
      <div className="text-[10px] text-text-muted truncate max-w-[200px]">
        {result.prompt}
      </div>
      <pre className="text-[10px] text-text-secondary break-words max-h-32 overflow-auto">
        {result.output || result.error || "—"}
      </pre>
      <div className="flex gap-2 mt-2">
        <div className="text-[10px] text-text-muted">
          {formatDurationMs(result.latency_ms)}
        </div>
        {result.tokens_in !== null && result.tokens_out !== null && (
          <div className="text-[10px] text-text-muted">
            {result.tokens_in}/{result.tokens_out} tok
          </div>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void handleCopy()}
          className="text-[10px] px-2"
        >
          {copyOk ? <CheckCircle2 className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        </Button>
      </div>
    </Card>
  );
}

function formatDurationMs(ms: number | null): string {
  if (ms === null) return "-";
  return `${ms} ms`;
}

export default function LearningPage() {
  const [runs, setRuns] = useState<EvalRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [models, setModels] = useState<ChatModelOption[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedRun = useMemo(
    () => runs.find((r) => r.id === selectedRunId),
    [runs, selectedRunId]
  );

  const hasActive = useMemo(
    () => runs.some((r) => ACTIVE_STATUSES.has(r.status)),
    [runs]
  );

  const loadRuns = useCallback(async () => {
    setError(null);
    try {
      const res = await listEvalRuns({ limit: 50 });
      setRuns(res.runs);
    } catch (err) {
      const { message } = isApiError(err);
      setError(`Failed to load runs: ${message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadModels = useCallback(async () => {
    setModelsError(null);
    try {
      const res = await getChatModels();
      setModels(res.models);
    } catch (err) {
      const { message } = isApiError(err);
      setModelsError(message);
      setModels([]);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadRuns();
      void loadModels();
    }, 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, []);

  const schedulePoll = useCallback(() => {
    if (pollRef.current) clearTimeout(pollRef.current);
    if (hasActive) {
      pollRef.current = setTimeout(() => {
        void loadRuns();
      }, 2000);
    }
  }, [hasActive, loadRuns]);

  useEffect(() => {
    schedulePoll();
  }, [schedulePoll, hasActive, runs.length]);

  const handleCreate = async (payload: {
    name: string;
    description: string;
    dataset: { name: string; prompt: string }[];
    models: { provider_id: number | null; model: string }[];
    temperature: number;
  }) => {
    setCreating(true);
    setError(null);
    try {
      const run = await createEvalRun({
        name: payload.name,
        description: payload.description,
        dataset: payload.dataset,
        models: payload.models,
        temperature: payload.temperature,
      });
      setDialogOpen(false);
      setSelectedRunId(run.id);
      await loadRuns();
    } catch (err) {
      const { message } = isApiError(err);
      setError(`Failed to start evaluation: ${message}`);
    } finally {
      setCreating(false);
    }
  };

  const handleCancel = async (runId: number) => {
    setError(null);
    try {
      await cancelEvalRun(runId);
      setSelectedRunId(null);
      await loadRuns();
    } catch (err) {
      const { message } = isApiError(err);
      setError(`Failed to cancel run: ${message}`);
    }
  };

  const handleDelete = async (runId: number) => {
    if (!window.confirm("Delete this evaluation run and its results?")) return;
    setError(null);
    try {
      await deleteEvalRun(runId);
      if (selectedRunId === runId) setSelectedRunId(null);
      await loadRuns();
    } catch (err) {
      const { message } = isApiError(err);
      setError(`Failed to delete run: ${message}`);
    }
  };

  const handleSelect = (runId: number) => {
    setSelectedRunId(runId);
    setError(null);
  };

  if (loading) {
    return (
      <PageShell sectionTitle="Learning Lab">
        <LoadingState message="Loading evaluations…" />
      </PageShell>
    );
  }

  if (error && runs.length === 0) {
    return (
      <PageShell sectionTitle="Learning Lab">
        <ErrorState
          title="Unable to load evaluations"
          message={error}
          onRetry={loadRuns}
        />
      </PageShell>
    );
  }

  const empty = runs.length === 0;

  return (
    <PageShell sectionTitle="Learning Lab">
      {error && (
        <div className="mb-4 p-3 rounded bg-status-disconnected/10 border border-status-disconnected/20 text-[11px] text-status-disconnected">
          {error}
        </div>
      )}
      <PageHeader
        title="Learning Lab"
        subtitle={
          models.length === 0
            ? "No chat models are available. Configure an AI provider (or run Ollama) before starting an evaluation."
            : "Run honest side-by-side model evaluations on a shared dataset. Failed calls are recorded, never fabricated."
        }
        actions={
          <Button
            onClick={() => setDialogOpen(true)}
            disabled={creating || models.length === 0}
          >
            <Plus className="ml-0" />{" "}
            {models.length === 0 ? "No models available" : "New evaluation"}
          </Button>
        }
      />

      {empty && !error && (
        <EmptyState
          title="No evaluations yet"
          description="Create an evaluation to compare models across a shared set of prompts. Each call is recorded honestly, including failures."
          actionLabel="New evaluation"
          onAction={() => setDialogOpen(true)}
          accent="cyan"
        />
      )}

      {!empty && (
        <SectionCard title="Evaluation runs" description={`${runs.length} run${runs.length !== 1 ? "s" : ""}`}>
          <div className="grid gap-3">
            {runs.map((run) => {
              const metrics = run.metrics || {};
              const active = ACTIVE_STATUSES.has(run.status);
              return (
                <Card
                  key={run.id}
                  className="cursor-pointer group hover:border-border-hover transition-colors"
                  onClick={() => handleSelect(run.id)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge variant={statusVariant(run.status)}>
                          {run.status}
                        </Badge>
                        {active && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-neon-green animate-pulse">
                            <span className="h-1.5 w-1.5 rounded-full bg-neon-green" /> live
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm font-semibold text-text-primary truncate">
                        {run.name}
                      </h4>
                      <p className="text-xs text-text-secondary truncate max-w-[260px]">
                        {run.description || run.dataset.length} case{
                          run.dataset.length !== 1 ? "s" : ""
                        }
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-xs font-medium text-text-primary">
                        {Number(metrics.succeeded) ?? 0} ok /
                        {Number(metrics.failed) ?? 0} failed
                      </div>
                      <div className="text-[10px] text-text-muted">
                        {formatTimestamp(run.created_at)}
                      </div>
                      {metrics.avg_latency_ms != null && (
                        <div className="text-[10px] text-text-muted">
                          avg {Number(metrics.avg_latency_ms)} ms
                        </div>
                      )}
                    </div>
                  </div>
                  <CardFooter>
                    {run.error && (
                      <span className="text-[10px] text-status-disconnected">
                        {run.error}
                      </span>
                    )}
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCancel(run.id);
                        }}
                        disabled={!active || TERMINAL_STATUSES.has(run.status)}
                      >
                        {active ? "Cancel" : "Cancelled"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(run.id);
                        }}
                        disabled={!TERMINAL_STATUSES.has(run.status)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        </SectionCard>
      )}

      {selectedRun && (
        <RunDetailPanel
          run={selectedRun}
          onClose={() => setSelectedRunId(null)}
          onCancel={() => handleCancel(selectedRun.id)}
          onDelete={() => handleDelete(selectedRun.id)}
          onRefresh={loadRuns}
        />
      )}

      <NewEvalDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        models={models}
        onCreate={handleCreate}
        creating={creating}
      />

      {modelsError && models.length === 0 && (
        <div className="mt-4 p-3 rounded bg-status-disconnected/10 border border-status-disconnected/20 text-[11px] text-status-disconnected">
          {modelsError}
        </div>
      )}
    </PageShell>
  );
}

function RunDetailPanel({
  run,
  onClose,
  onCancel,
  onDelete,
  onRefresh,
}: {
  run: EvalRun;
  onClose: () => void;
  onCancel: () => void;
  onDelete: () => void;
  onRefresh: () => void;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [copyOk, setCopyOk] = useState(false);
  const metrics = run.metrics || {};
  const active = ACTIVE_STATUSES.has(run.status);
  const terminal = TERMINAL_STATUSES.has(run.status);

  // Group results by case index.
  const cases = useMemo(() => {
    const map = new Map<number, EvalResult[]>();
    run.results.forEach((r) => {
      const arr = map.get(r.case_index) ?? [];
      arr.push(r);
      map.set(r.case_index, arr);
    });
    return Array.from(map.entries()).sort(([a], [b]) => a - b);
  }, [run.results]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <SectionCard title="Evaluation detail" description={`#{run.id} · ${run.status}`} className="mt-6">
      <div className="grid gap-3 sm:grid-cols-6">
        <MetricCard title="Cases" value={run.dataset.length} />
        <MetricCard
          title="Models"
          value={run.models.length}
        />
        <MetricCard title="Succeeded" value={Number(metrics.succeeded) ?? 0} />
        <MetricCard title="Failed" value={Number(metrics.failed) ?? 0} />
        <MetricCard
          title="Avg latency"
          value={
            metrics.avg_latency_ms != null
              ? `${Number(metrics.avg_latency_ms)} ms`
              : "-"
          }
        />
        <MetricCard
          title="Tokens"
          value={
            metrics.total_tokens_in != null || metrics.total_tokens_out != null
              ? `${metrics.total_tokens_in ?? 0}/${metrics.total_tokens_out ?? 0}`
              : "—"
          }
        />
      </div>

      {run.error && (
        <div className="mt-3 p-3 rounded bg-status-disconnected/5 border border-status-disconnected/20 text-[10px] text-status-disconnected break-words">
          {run.error}
        </div>
      )}

      <div className="mt-4 flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
          Results comparison
        </h4>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing || !active}
            isLoading={refreshing}
          >
            {refreshing ? (
              <RefreshCw className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
          </Button>
          {active && (
            <Button variant="danger" onClick={onCancel} disabled={terminal}>
              Cancel run
            </Button>
          )}
          {terminal && (
            <Button variant="danger" onClick={onDelete}>
              Delete run
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={onClose}>
            <X className="h-3 w-3" />
          </Button>
        </div>
      </div>

      <div className="mt-3 grid gap-3">
        {cases.map(([caseIndex, results]) => {
          const caseName = results[0]?.case_name || `Case ${caseIndex + 1}`;
          return (
            <SectionCard
              key={caseIndex}
              title={caseName}
              className="flex-1"
              padded
            >
              <div className="text-[10px] text-text-muted mb-2 break-words">
                {results[0]?.prompt || ""}
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {results.map((r) => (
                  <ResultCard
                    key={r.id}
                    result={r}
                    copyOk={copyOk}
                    setCopyOk={setCopyOk}
                  />
                ))}
              </div>
            </SectionCard>
          );
        })}
        {cases.length === 0 && (
          <div className="text-[11px] text-text-muted">No results yet.</div>
        )}
      </div>

      <div className="mt-4 flex items-center gap-3 pt-4 border-t border-border">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
    </SectionCard>
  );
}
