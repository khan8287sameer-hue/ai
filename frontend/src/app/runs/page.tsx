"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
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
  ArrowRight,
  CheckCircle2,
  Copy,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import {
  cancelJob,
  createJob,
  deleteJob,
  getChatModels,
  getJob,
  getLocalProjects,
  listJobs,
  type ChatModelOption,
  type Job,
  type JobTask,
  isApiError,
} from "@/lib/orchestration";

const ACTIVE_STATUSES = new Set(["queued", "running", "awaiting_approval"]);
const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled"]);

function formatTimestamp(value: string | null): string {
  if (!value) return "-";
  const iso = value.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(value)
    ? value
    : `${value}Z`;
  return new Date(iso).toLocaleString();
}

function statusVariant(status: string): "default" | "success" | "warning" | "destructive" | "secondary" {
  switch (status) {
    case "completed":
      return "success";
    case "failed":
    case "cancelled":
      return "destructive";
    case "running":
    case "awaiting_approval":
      return "warning";
    default:
      return "secondary";
  }
}

function taskStatusVariant(status: string): "default" | "success" | "warning" | "destructive" | "secondary" {
  return statusVariant(status);
}

function copyToClipboard(text: string): Promise<void> {
  return navigator.clipboard.writeText(text);
}

function NewJobDialog({
  open,
  onOpenChange,
  projects,
  models,
  onCreate,
  creating,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: { id: number; name: string }[];
  models: ChatModelOption[];
  onCreate: (payload: {
    title: string;
    goal: string;
    project_id: number | null;
    workflow_id: number | null;
    provider_id: number | null;
    model: string;
    max_tasks: number;
    max_runtime_seconds: number;
  }) => void;
  creating: boolean;
}) {
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [projectId, setProjectId] = useState<number | null>(null);
  const [workflowId, setWorkflowId] = useState<number | null>(null);
  const [selectedModel, setSelectedModel] = useState<ChatModelOption | null>(null);
  const [maxTasks, setMaxTasks] = useState(6);
  const [maxRuntime, setMaxRuntime] = useState(300);
  const [error, setError] = useState<string | null>(null);

  const providerId =
    selectedModel?.provider_id ?? null;
  const modelName = selectedModel?.model ?? "";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!goal.trim()) {
      setError("Goal is required.");
      return;
    }
    if (!selectedModel) {
      setError("Please select a model.");
      return;
    }
    onCreate({
      title: title.trim() || goal.trim().slice(0, 80),
      goal: goal.trim(),
      project_id: projectId,
      workflow_id: workflowId,
      provider_id: providerId,
      model: modelName,
      max_tasks: Math.max(1, Math.min(20, maxTasks)),
      max_runtime_seconds: Math.max(30, Math.min(3600, maxRuntime)),
    });
  };

  const resetForm = () => {
    setTitle("");
    setGoal("");
    setProjectId(null);
    setWorkflowId(null);
    setSelectedModel(models.length ? models[0] : null);
    setMaxTasks(6);
    setMaxRuntime(300);
    setError(null);
  };

  useEffect(() => {
    const id = setTimeout(() => resetForm(), 0);
    return () => clearTimeout(id);
  }, [open, models]);

  if (!open) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New Agent Job">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4 w-[420px]">
        {error && (
          <div className="text-xs text-status-disconnected">{error}</div>
        )}
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium text-text-secondary">Title (optional)</label>
          <Input
            placeholder="e.g. Review the auth module"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium text-text-secondary">Goal *</label>
          <Textarea
            rows={3}
            placeholder="What should the agent do?"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-text-secondary">Project</label>
            <select
              value={projectId ?? ""}
              onChange={(e) => {
                const v = e.target.value;
                setProjectId(v === "" ? null : Number(v));
              }}
              className="flex h-10 w-full rounded-md border border-border bg-black-deep px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-green"
            >
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-text-secondary">Workflow</label>
            <select
              value={workflowId ?? ""}
              onChange={(e) => {
                const v = e.target.value;
                setWorkflowId(v === "" ? null : Number(v));
              }}
              className="flex h-10 w-full rounded-md border border-border bg-black-deep px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-green"
            >
              <option value="">Default</option>
            </select>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium text-text-secondary">Model</label>
          <select
            value={selectedModel?.label ?? ""}
            onChange={(e) => {
              const label = e.target.value;
              const match = models.find((m) => m.label === label);
              setSelectedModel(match ?? null);
            }}
            className="flex h-10 w-full rounded-md border border-border bg-black-deep px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-green"
            disabled={models.length === 0}
          >
            {models.map((m) => (
              <option key={`${m.provider_id}||${m.model}`} value={m.label}>
                {m.label} {m.available ? "" : " (unavailable)"}
              </option>
            ))}
            {models.length === 0 && (
              <option disabled>No models available — configure a provider or Ollama</option>
            )}
          </select>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-text-secondary">Max tasks</label>
            <input
              type="number"
              min="1"
              max="20"
              value={maxTasks}
              onChange={(e) => setMaxTasks(Number(e.target.value) || 6)}
              className="flex h-10 w-full rounded-md border border-border bg-black-deep px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-green"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-text-secondary">Max runtime (s)</label>
            <input
              type="number"
              min="30"
              max="3600"
              value={maxRuntime}
              onChange={(e) => setMaxRuntime(Number(e.target.value) || 300)}
              className="flex h-10 w-full rounded-md border border-border bg-black-deep px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-green"
            />
          </div>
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
          <Button type="submit" disabled={creating || !goal.trim() || !selectedModel}>
            {creating ? "Starting…" : "Start job"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function TaskCard({ task }: { task: JobTask }) {
  const [expanded, setExpanded] = useState(false);
  const [copyOk, setCopyOk] = useState(false);

  const handleCopy = async () => {
    await copyToClipboard(task.output || task.error || "");
    setCopyOk(true);
    setTimeout(() => setCopyOk(false), 1500);
  };

  return (
    <Card className="p-4 mb-3 bordered" padded>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-text-muted uppercase tracking-wider">
              {task.role}
            </span>
            <Badge variant="secondary">{task.tool}</Badge>
            <Badge variant={taskStatusVariant(task.status)}>
              {task.status}
            </Badge>
          </div>
          <h4 className="text-sm font-semibold text-text-primary">{task.title}</h4>
          {task.instruction && (
            <p className="text-xs text-text-secondary truncate max-w-[300px]">
              {task.instruction}
            </p>
          )}
        </div>
        <div className="text-right hidden md:block">
          {task.approval_id && (
            <div className="text-xs text-text-muted mb-1">Approval #{task.approval_id}</div>
          )}
          {task.exit_code !== null && task.exit_code !== undefined && (
            <div className="text-xs text-text-muted">Exit {task.exit_code}</div>
          )}
        </div>
      </div>
      {task.error && (
        <div className="mt-3 p-3 rounded bg-status-disconnected/5 border border-status-disconnected/20 text-[10px] text-status-disconnected break-words">
          {task.error}
        </div>
      )}
      {(task.output || task.error) && (
        <div className="mt-3">
          <button
            onClick={() => setExpanded(!expanded)}
            className="flex items-center gap-1 text-[10px] text-text-muted hover:text-text-primary"
          >
            {expanded ? <X className="h-3 w-3" /> : <ArrowRight className="h-3 w-3" />}
            {expanded ? "Collapse output" : "Show output"}
          </button>
          {expanded && (
            <div className="mt-2 p-3 rounded bg-black-deep border border-border text-[10px] text-text-secondary break-words overflow-auto max-h-48">
              {task.output || task.error || ""}
              <div className="flex justify-end mt-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleCopy}
                  className="text-[10px] px-2"
                >
                  {copyOk ? <CheckCircle2 className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function formatDurationMs(ms: number | null): string {
  if (ms === null) return "-";
  return `${ms} ms`;
}

export default function RunsPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [projects, setProjects] = useState<{ id: number; name: string }[]>([]);
  const [models, setModels] = useState<ChatModelOption[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId),
    [jobs, selectedJobId]
  );

  const hasActive = useMemo(
    () => jobs.some((j) => ACTIVE_STATUSES.has(j.status)),
    [jobs]
  );

  const loadJobs = useCallback(async () => {
    setError(null);
    try {
      const res = await listJobs({ limit: 50 });
      setJobs(res.jobs);
    } catch (err) {
      const { message } = isApiError(err);
      setError(`Failed to load jobs: ${message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadProjects = useCallback(async () => {
    try {
      const rows = await getLocalProjects();
      setProjects(rows.map((p) => ({ id: p.id, name: p.name })));
    } catch {
      setProjects([]);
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
      void loadJobs();
      void loadProjects();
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
        void loadJobs();
      }, 2000);
    }
  }, [hasActive, loadJobs]);

  useEffect(() => {
    schedulePoll();
  }, [schedulePoll, hasActive, jobs.length]);

  const handleCreate = async (payload: {
    title: string;
    goal: string;
    project_id: number | null;
    workflow_id: number | null;
    provider_id: number | null;
    model: string;
    max_tasks: number;
    max_runtime_seconds: number;
  }) => {
    setCreating(true);
    setError(null);
    try {
      const job = await createJob({
        title: payload.title,
        goal: payload.goal,
        project_id: payload.project_id,
        workflow_id: payload.workflow_id,
        provider_id: payload.provider_id,
        model: payload.model,
        budget: {
          max_tasks: payload.max_tasks,
          max_runtime_seconds: payload.max_runtime_seconds,
        },
      });
      setDialogOpen(false);
      setSelectedJobId(job.id);
      await loadJobs();
    } catch (err) {
      const { message } = isApiError(err);
      setError(`Failed to start job: ${message}`);
    } finally {
      setCreating(false);
    }
  };

  const handleCancel = async (jobId: number) => {
    setError(null);
    try {
      await cancelJob(jobId);
      setSelectedJobId(null);
      await loadJobs();
    } catch (err) {
      const { message } = isApiError(err);
      setError(`Failed to cancel job: ${message}`);
    }
  };

  const handleDelete = async (jobId: number) => {
    if (!window.confirm("Delete this job and its tasks/events/artifacts?")) return;
    setError(null);
    try {
      await deleteJob(jobId);
      if (selectedJobId === jobId) setSelectedJobId(null);
      await loadJobs();
    } catch (err) {
      const { message } = isApiError(err);
      setError(`Failed to delete job: ${message}`);
    }
  };

  const handleSelect = (jobId: number) => {
    setSelectedJobId(jobId);
    setError(null);
  };

  if (loading) {
    return (
      <PageShell sectionTitle="Agent Runs">
        <LoadingState message="Loading agent runs…" />
      </PageShell>
    );
  }

  if (error && jobs.length === 0) {
    return (
      <PageShell sectionTitle="Agent Runs">
        <ErrorState title="Unable to load agent runs" message={error} onRetry={loadJobs} />
      </PageShell>
    );
  }

  const empty = jobs.length === 0;

  return (
    <PageShell sectionTitle="Agent Runs">
      {error && (
        <div className="mb-4 p-3 rounded bg-status-disconnected/10 border border-status-disconnected/20 text-[11px] text-status-disconnected">
          {error}
        </div>
      )}
      <PageHeader
        title="Agent Runs"
        subtitle={
          models.length === 0
            ? "No chat models are available. Configure an AI provider (or run Ollama) before starting a job."
            : "Jobs run on your configured model provider. Terminal steps require explicit approval; proposed file edits are stored as artifacts and never written automatically."
        }
        actions={
          <Button onClick={() => setDialogOpen(true)} disabled={creating || models.length === 0}>
            <Plus className="ml-0" />{" "}
            {models.length === 0 ? "No models available" : "New job"}
          </Button>
        }
      />

      {empty && !error && (
        <EmptyState
          title="No agent runs yet"
          description="Create a job to run a bounded multi-agent plan. Pick a goal, a model, and optional project/workflow."
          actionLabel="New job"
          onAction={() => setDialogOpen(true)}
          accent="cyan"
        />
      )}

      {!empty && (
        <SectionCard title="Jobs" description={`${jobs.length} job${jobs.length !== 1 ? "s" : ""}`}>
          <div className="grid gap-3">
            {jobs.map((job) => {
              const counts = job.task_counts || {};
              const total =
                Object.values(counts).reduce((a: number, b: number) => a + b, 0) || 0;
              const completed = counts.completed || 0;
              const failed = counts.failed || 0;
              const isActive = ACTIVE_STATUSES.has(job.status);
              return (
                <Card
                  key={job.id}
                  className="cursor-pointer group hover:border-border-hover transition-colors"
                  onClick={() => handleSelect(job.id)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge variant={statusVariant(job.status)}>
                          {job.status}
                        </Badge>
                        {isActive && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-neon-green animate-pulse">
                            <span className="h-1.5 w-1.5 rounded-full bg-neon-green" /> live
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm font-semibold text-text-primary truncate">
                        {job.title}
                      </h4>
                      <p className="text-xs text-text-secondary truncate max-w-[260px]">
                        {job.goal}
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-xs font-medium text-text-primary">
                        {completed}/{total} tasks
                      </div>
                      <div className="text-[10px] text-text-muted">
                        {formatTimestamp(job.created_at)}
                      </div>
                      {(job.tokens_in || job.tokens_out) && (
                        <div className="text-[10px] text-text-muted">
                          {job.tokens_in} in / {job.tokens_out} out
                        </div>
                      )}
                    </div>
                  </div>
                  {total > 0 && (
                    <div className="mt-2 h-1.5 w-full rounded-full bg-surface-hover overflow-hidden">
                      <div
                        className="h-full bg-neon-green"
                        style={{ width: `${Math.round((completed / total) * 100)}%` }}
                      />
                    </div>
                  )}
                  <CardFooter>
                    {job.error && (
                      <span className="text-[10px] text-status-disconnected">{job.error}</span>
                    )}
                    <div className="flex items-center gap-2">
                      {failed > 0 && (
                        <Badge variant="destructive" className="text-[10px]">
                          {failed} failed
                        </Badge>
                      )}
                      {job.status === "awaiting_approval" && (
                        <Badge variant="warning" className="text-[10px]">
                          Awaiting approval
                        </Badge>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCancel(job.id);
                        }}
                        disabled={!isActive || TERMINAL_STATUSES.has(job.status)}
                      >
                        {isActive ? "Cancel" : "Cancelled"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(job.id);
                        }}
                        disabled={!TERMINAL_STATUSES.has(job.status)}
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

      {selectedJob && (
        <JobDetailPanel
          job={selectedJob}
          onClose={() => setSelectedJobId(null)}
          onCancel={() => handleCancel(selectedJob.id)}
          onDelete={() => handleDelete(selectedJob.id)}
          onRefresh={loadJobs}
        />
      )}

      <NewJobDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projects={projects}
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

function JobDetailPanel({
  job,
  onClose,
  onCancel,
  onDelete,
  onRefresh,
}: {
  job: Job;
  onClose: () => void;
  onCancel: () => void;
  onDelete: () => void;
  onRefresh: () => void;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const counts = job.task_counts || {};
  const total =
    Object.values(counts).reduce((a: number, b: number) => a + b, 0) || 0;
  const completed = counts.completed || 0;
  const failed = counts.failed || 0;
  const active = ACTIVE_STATUSES.has(job.status);
  const terminal = TERMINAL_STATUSES.has(job.status);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <SectionCard
      title="Job detail"
      description={`#{job.id} · ${job.status}`}
      className="mt-6"
    >
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="p-3 rounded bg-surface border border-border">
          <div className="text-[10px] text-text-muted uppercase tracking-wider mb-1">Status</div>
          <Badge variant={statusVariant(job.status)} className="mb-2">
            {job.status}
          </Badge>
          {job.error && (
            <div className="text-[10px] text-status-disconnected break-words">{job.error}</div>
          )}
        </div>
        <div className="p-3 rounded bg-surface border border-border">
          <div className="text-[10px] text-text-muted uppercase tracking-wider mb-1">Result</div>
          <pre className="text-[10px] text-text-secondary break-words">
            {job.result || "—"}
          </pre>
        </div>
        <div className="p-3 rounded bg-surface border border-border">
          <div className="text-[10px] text-text-muted uppercase tracking-wider mb-1">Tokens</div>
          <div className="text-sm font-mono text-text-primary">
            {job.tokens_in} in / {job.tokens_out} out
          </div>
        </div>
        <div className="p-3 rounded bg-surface border border-border">
          <div className="text-[10px] text-text-muted uppercase tracking-wider mb-1">Progress</div>
          <div className="text-sm font-semibold text-text-primary">
            {completed}/{total} tasks
          </div>
          <div className="h-1.5 mt-1 rounded-full bg-surface-hover overflow-hidden">
            <div
              className="h-full bg-neon-green"
              style={{ width: `${total ? Math.round((completed / total) * 100) : 0}%` }}
            />
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-4">
        <SectionCard title="Goal" className="flex-1">
          <p className="text-sm text-text-secondary break-words">{job.goal}</p>
        </SectionCard>

        <SectionCard title="Tasks" className="flex-1">
          <div className="grid gap-3">
            {job.tasks.map((t) => (
              <TaskCard key={t.id} task={t} />
            ))}
            {job.tasks.length === 0 && (
              <div className="text-[11px] text-text-muted">No tasks yet.</div>
            )}
          </div>
        </SectionCard>

        <SectionCard title="Events" className="flex-1">
          <div className="flex items-center gap-2 mb-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRefresh}
              disabled={refreshing || !active}
              isLoading={refreshing}
            >
              {refreshing ? <RefreshCw className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
            </Button>
            <span className="text-[10px] text-text-muted">
              Latest first · {job.events.length} event{job.events.length !== 1 ? "s" : ""}
            </span>
          </div>
          <div className="space-y-2 max-h-[300px] overflow-y-auto">
            {job.events.slice().reverse().map((e) => (
              <div key={e.id} className="flex gap-3 text-[10px]">
                <div className="flex-shrink-0 text-text-muted">
                  {formatTimestamp(e.created_at)}
                </div>
                <div className="flex-1 min-w-0 break-words">
                  <span className="text-text-muted mr-1">{e.event_type}</span>
                  <span className="text-text-secondary">{e.summary}</span>
                </div>
              </div>
            ))}
            {job.events.length === 0 && (
              <div className="text-[11px] text-text-muted">No events yet.</div>
            )}
          </div>
        </SectionCard>

        <SectionCard title="Artifacts" className="flex-1">
          <p className="text-[10px] text-text-muted mb-3">
            Proposed content is stored for review and is never written to disk automatically.
          </p>
          <div className="space-y-2 max-h-[300px] overflow-y-auto">
            {job.artifacts.map((a) => (
              <Card key={a.id} className="p-3" padded>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 mb-1">
                      <Badge variant="secondary" className="text-[10px]">{a.kind}</Badge>
                      <span className="text-[10px] font-mono text-text-secondary truncate max-w-[200px]">
                        {a.path}
                      </span>
                    </div>
                    <p className="text-[10px] text-text-secondary line-clamp-2">
                      {a.metadata?.applied === false ? "(proposed, not applied)" : ""}
                      {a.content.slice(0, 200)}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void copyToClipboard(a.content)}
                    className="text-[10px] px-2"
                  >
                    <Copy className="h-3 w-3" />
                  </Button>
                </div>
              </Card>
            ))}
            {job.artifacts.length === 0 && (
              <div className="text-[11px] text-text-muted">No artifacts yet.</div>
            )}
          </div>
        </SectionCard>
      </div>

      <div className="mt-4 flex items-center gap-3 pt-4 border-t border-border">
        <Button variant="ghost" onClick={onClose}>Close</Button>
        {active && (
          <Button variant="danger" onClick={onCancel} disabled={terminal}>
            Cancel job
          </Button>
        )}
        {terminal && (
          <Button variant="danger" onClick={onDelete}>
            Delete job
          </Button>
        )}
      </div>
    </SectionCard>
  );
}
