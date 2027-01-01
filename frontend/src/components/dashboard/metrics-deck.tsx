"use client";

import Link from "next/link";
import {
  BarChart3,
  BookOpen,
  CheckCircle2,
  Coins,
  FolderKanban,
  PieChart,
  ShieldAlert,
  Timer,
  Users,
} from "lucide-react";
import type { ToolExecution } from "@/lib/api";
import {
  VIZ_WINDOWS,
  type VizOverview,
  type VizWindow,
} from "@/lib/visualizations";
import { formatCompactNumber } from "@/lib/viz-theme";
import { cn } from "@/lib/utils";
import {
  DashEmpty,
  DashError,
  DashPanel,
  LoadingPulse,
  SourceChip,
  formatLatency,
  pluralize,
} from "./cmdk-ui";

const MODEL_COLORS = ["#22e4ff", "#ff4fd8", "#00ff88", "#a78bfa", "#ffb020", "#4f8cff", "#f472b6"];

const SEVERITIES: Array<{ id: string; label: string; color: string }> = [
  { id: "critical", label: "Critical", color: "#ff4f6d" },
  { id: "high", label: "High", color: "#ff7a45" },
  { id: "medium", label: "Medium", color: "#ffb020" },
  { id: "low", label: "Low", color: "#22e4ff" },
];

const DURATION_BUCKETS: Array<{ label: string; min: number; max: number }> = [
  { label: "<50ms", min: 0, max: 50 },
  { label: "50–200ms", min: 50, max: 200 },
  { label: "0.2–1s", min: 200, max: 1000 },
  { label: "1–5s", min: 1000, max: 5000 },
  { label: ">5s", min: 5000, max: Number.POSITIVE_INFINITY },
];

function EmptyNote({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <div
      data-testid={testId}
      className="mt-2 flex min-h-[92px] flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.08] bg-black/15 px-3 py-3 text-center text-[11px] leading-relaxed text-text-muted"
    >
      {children}
    </div>
  );
}

function MetricCard({
  testId,
  title,
  icon: Icon,
  tone,
  children,
  aside,
}: {
  testId: string;
  title: string;
  icon: typeof BarChart3;
  tone: string;
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <section
      data-testid={testId}
      className="flex min-w-0 flex-col rounded-xl border border-white/[0.06] bg-[linear-gradient(180deg,rgba(255,255,255,0.024),rgba(255,255,255,0.006))] p-3.5"
    >
      <header className="flex items-center justify-between gap-2">
        <h3 className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-text-secondary">
          <Icon className={cn("h-3.5 w-3.5 shrink-0", tone)} aria-hidden />
          <span className="truncate">{title}</span>
        </h3>
        {aside}
      </header>
      <div className="mt-2.5 flex flex-1 flex-col">{children}</div>
    </section>
  );
}

export interface MetricsDeckProps {
  overview: VizOverview | null;
  overviewError: string | null;
  loading: boolean;
  window: VizWindow;
  onWindowChange: (window: VizWindow) => void;
  toolExecutions: ToolExecution[];
  onRefresh: () => void;
}

export function MetricsDeck({
  overview,
  overviewError,
  loading,
  window,
  onWindowChange,
  toolExecutions,
  onRefresh,
}: MetricsDeckProps) {
  const status = overviewError
    ? "error"
    : loading && !overview
      ? "loading"
      : "live";

  const usage = overview?.model_usage.models ?? [];
  const totalMessages = usage.reduce((sum, u) => sum + u.messages, 0);
  const totalAssistant = usage.reduce((sum, u) => sum + u.assistant_messages, 0);
  const totalErrors = usage.reduce((sum, u) => sum + u.errors, 0);

  const donutCirc = 2 * Math.PI * 42;
  const segments = usage.map((u, i) => {
    const frac = totalMessages > 0 ? u.messages / totalMessages : 0;
    const prior = usage.slice(0, i).reduce((sum, prev) => sum + prev.messages, 0);
    const offset = totalMessages > 0 ? prior / totalMessages : 0;
    return {
      model: u.model,
      color: MODEL_COLORS[i % MODEL_COLORS.length],
      frac,
      offset,
      messages: u.messages,
      assistant: u.assistant_messages,
      errors: u.errors,
    };
  });

  const tools = overview?.tools;
  const agents = overview?.agents;
  const knowledge = overview?.knowledge;
  const git = overview?.git;
  const counts = overview?.counts;

  const durations = toolExecutions
    .map((t) => t.execution_time_ms)
    .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v) && v >= 0);
  const durationCounts = DURATION_BUCKETS.map(
    (b) => durations.filter((v) => v >= b.min && v < b.max).length
  );
  const maxDurationCount = Math.max(1, ...durationCounts);

  const securitySources = (overview?.not_available ?? []).filter((n) =>
    ["security_events", "vulnerability_scan", "network_traffic", "network_inventory"].includes(n.id)
  );

  return (
    <DashPanel
      testId="metrics-deck"
      eyebrow="Intelligence metrics"
      title="Intelligence Metrics"
      subtitle="Every chart is computed from records stored in the local SQLite database. Empty or unsupported metrics explain exactly why they have nothing to show."
      icon={BarChart3}
      accent="magenta"
      source="api/visualizations/overview + api/tools/executions"
      updatedAt={overview?.generated_at}
      status={status}
      statusLabel={
        overviewError
          ? "Source error"
          : status === "loading"
            ? "Loading"
            : `window ${window}`
      }
      onRetry={onRefresh}
      actions={
        <div className="inline-flex overflow-hidden rounded-md border border-white/[0.1]" role="group" aria-label="Metrics time window">
          {VIZ_WINDOWS.map((w) => (
            <button
              key={w.id}
              type="button"
              data-testid={`metrics-window-${w.id}`}
              onClick={() => onWindowChange(w.id)}
              aria-pressed={window === w.id}
              title={`Metrics for ${w.long}`}
              className={cn(
                "border-r border-white/[0.08] px-2 py-1 font-mono text-[10px] font-semibold tracking-[0.06em] transition-colors last:border-r-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-magenta/60",
                window === w.id
                  ? "bg-viz-magenta/15 text-viz-magenta"
                  : "text-text-muted hover:text-text-primary"
              )}
            >
              {w.label}
            </button>
          ))}
        </div>
      }
      footer={
        <span>
          Window <code className="font-mono text-text-secondary">{window}</code> applies to activity
          and time-bounded aggregates where the backend supports it; table-wide totals reflect all
          stored records.{" "}
          {overview ? (
            <span data-testid="metrics-window-cutoff">
              {overview.window_cutoff ? `Events since ${new Date(overview.window_cutoff).toLocaleString()}.` : "No time cutoff applied."}
            </span>
          ) : null}
        </span>
      }
    >
      {overviewError && !overview ? (
        <DashError testId="metrics-error" message={overviewError} onRetry={onRefresh} />
      ) : loading && !overview ? (
        <LoadingPulse label="Computing metrics from local records…" />
      ) : overview ? (
        <div className="space-y-3.5">
          {overviewError && (
            <div className="rounded-lg border border-viz-orange/30 bg-viz-orange/[0.07] px-3 py-2 text-[11px] text-viz-orange">
              Metrics refresh failed: {overviewError}. Showing the last loaded snapshot.
            </div>
          )}
          {loading && (
            <p className="font-mono text-[10px] text-viz-cyan">Recomputing for window {window}…</p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {/* Model usage radial */}
            <MetricCard
              testId="metric-model-usage"
              title="Model usage"
              icon={PieChart}
              tone="text-viz-cyan"
              aside={<span className="font-mono text-[10px] text-text-muted">{pluralize(totalMessages, "msg")}</span>}
            >
              {usage.length === 0 ? (
                <EmptyNote testId="metric-model-usage-empty">
                  No messages recorded yet — model usage appears after the first conversation.
                </EmptyNote>
              ) : (
                <div className="flex items-center gap-3">
                  <div className="relative h-[108px] w-[108px] shrink-0">
                    <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" role="img" aria-label={`Model usage: ${usage.map((u) => `${u.model} ${u.messages} messages`).join(", ")}`}>
                      <circle cx="60" cy="60" r="42" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="12" />
                      {segments.map((seg) => (
                        <circle
                          key={seg.model}
                          cx="60"
                          cy="60"
                          r="42"
                          fill="none"
                          stroke={seg.color}
                          strokeWidth="12"
                          strokeDasharray={`${Math.max(0.001, seg.frac * donutCirc - 1.5)} ${donutCirc}`}
                          strokeDashoffset={-seg.offset * donutCirc}
                          strokeLinecap="butt"
                          opacity="0.92"
                        />
                      ))}
                    </svg>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="font-mono text-lg font-semibold leading-none text-text-primary">
                        {formatCompactNumber(totalMessages)}
                      </span>
                      <span className="mt-0.5 text-[9px] uppercase tracking-[0.14em] text-text-muted">messages</span>
                    </div>
                  </div>
                  <ul className="min-w-0 flex-1 space-y-1.5">
                    {segments.map((seg) => (
                      <li key={seg.model} className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: seg.color }} aria-hidden />
                          <span className="truncate font-mono text-[10px] text-text-primary" title={seg.model}>{seg.model}</span>
                        </div>
                        <p className="pl-3.5 font-mono text-[10px] text-text-muted">
                          {seg.messages} msg · {seg.assistant} assistant{seg.errors > 0 ? ` · ${seg.errors} err` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {usage.length > 0 && (
                <p className="mt-2 font-mono text-[10px] text-text-muted">
                  {totalAssistant} assistant replies · {totalErrors} error message{totalErrors === 1 ? "" : "s"}
                </p>
              )}
            </MetricCard>

            {/* Token usage history */}
            <MetricCard
              testId="metric-token-usage"
              title="Token usage history"
              icon={Coins}
              tone="text-viz-orange"
              aside={
                <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-text-muted">
                  {overview.model_usage.tokens_recorded ? "recorded" : "not recorded"}
                </span>
              }
            >
              {!overview.model_usage.tokens_recorded ? (
                <EmptyNote testId="metric-token-empty">
                  <span className="font-medium text-text-secondary">Token counts are not stored by the backend.</span>
                  <span className="mt-1 block">{overview.model_usage.token_note}</span>
                  <span className="mt-1 block">No estimate is fabricated in its place.</span>
                </EmptyNote>
              ) : (
                <p className="text-[11px] text-text-secondary">Token history is recorded. Open Intelligence for the time-series view.</p>
              )}
            </MetricCard>

            {/* Task completion analytics */}
            <MetricCard
              testId="metric-task-completion"
              title="Task completion"
              icon={CheckCircle2}
              tone="text-viz-green"
              aside={<span className="font-mono text-[10px] text-text-muted">simulated tools</span>}
            >
              {!tools || tools.executions === 0 ? (
                <EmptyNote testId="metric-task-empty">
                  No tool executions recorded. Tool runs are simulated in this backend; real runs
                  will appear here once executed.
                </EmptyNote>
              ) : (
                <>
                  <div className="flex h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
                    <div className="bg-viz-green" style={{ width: `${(tools.completed / tools.executions) * 100}%` }} />
                    <div className="bg-viz-red" style={{ width: `${(tools.failed / tools.executions) * 100}%` }} />
                    <div className="bg-viz-orange" style={{ width: `${(tools.pending / tools.executions) * 100}%` }} />
                  </div>
                  <dl className="mt-2.5 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-md border border-viz-green/20 bg-viz-green/[0.05] py-1.5">
                      <dt className="text-[9px] uppercase tracking-[0.1em] text-text-muted">Completed</dt>
                      <dd className="font-mono text-base font-semibold text-viz-green">{tools.completed}</dd>
                    </div>
                    <div className="rounded-md border border-viz-red/20 bg-viz-red/[0.05] py-1.5">
                      <dt className="text-[9px] uppercase tracking-[0.1em] text-text-muted">Failed</dt>
                      <dd className="font-mono text-base font-semibold text-viz-red">{tools.failed}</dd>
                    </div>
                    <div className="rounded-md border border-viz-orange/20 bg-viz-orange/[0.05] py-1.5">
                      <dt className="text-[9px] uppercase tracking-[0.1em] text-text-muted">Pending</dt>
                      <dd className="font-mono text-base font-semibold text-viz-orange">{tools.pending}</dd>
                    </div>
                  </dl>
                  <p className="mt-2 font-mono text-[10px] text-text-muted">
                    {tools.executions} run{tools.executions === 1 ? "" : "s"} · avg {formatLatency(tools.avg_execution_ms)}
                  </p>
                </>
              )}
            </MetricCard>

            {/* Execution time distribution */}
            <MetricCard
              testId="metric-exec-duration"
              title="Execution time"
              icon={Timer}
              tone="text-viz-purple"
              aside={<span className="font-mono text-[10px] text-text-muted">{durations.length} timed</span>}
            >
              {durations.length === 0 ? (
                <EmptyNote testId="metric-duration-empty">
                  No timed tool executions. The distribution fills from real{" "}
                  <code className="font-mono">execution_time_ms</code> values.
                </EmptyNote>
              ) : (
                <div className="flex h-[104px] items-end gap-2" data-testid="metric-duration-histogram">
                  {DURATION_BUCKETS.map((b, i) => {
                    const count = durationCounts[i];
                    const h = count === 0 ? 2 : Math.max(8, (count / maxDurationCount) * 72);
                    return (
                      <div key={b.label} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                        <span className="font-mono text-[10px] text-text-secondary">{count}</span>
                        <div
                          className="w-full rounded-t-sm bg-gradient-to-t from-viz-purple/45 to-viz-purple"
                          style={{ height: `${h}px` }}
                        />
                        <span className="truncate font-mono text-[8.5px] text-text-muted" title={b.label}>{b.label}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </MetricCard>

            {/* Agent workload */}
            <MetricCard
              testId="metric-agent-workload"
              title="Agent workload"
              icon={Users}
              tone="text-viz-purple"
              aside={<span className="font-mono text-[10px] text-text-muted">configured</span>}
            >
              {!agents || agents.total === 0 ? (
                <EmptyNote testId="metric-agent-empty">
                  No agents configured. Create an agent in the Agents workspace to use it in
                  orchestrated jobs and view workload here.
                </EmptyNote>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-md border border-white/[0.06] bg-black/20 py-1.5">
                      <p className="font-mono text-base font-semibold text-text-primary">{agents.total}</p>
                      <p className="text-[9px] uppercase tracking-[0.1em] text-text-muted">total</p>
                    </div>
                    <div className="rounded-md border border-white/[0.06] bg-black/20 py-1.5">
                      <p className="font-mono text-base font-semibold text-viz-green">{agents.enabled}</p>
                      <p className="text-[9px] uppercase tracking-[0.1em] text-text-muted">enabled</p>
                    </div>
                    <div className="rounded-md border border-white/[0.06] bg-black/20 py-1.5">
                      <p className="font-mono text-base font-semibold text-viz-cyan">{agents.activity_logs}</p>
                      <p className="text-[9px] uppercase tracking-[0.1em] text-text-muted">logs</p>
                    </div>
                  </div>
                  <p className="mt-2 text-[10px] leading-relaxed text-text-muted">
                    {agents.orchestration_engine
                      ? "Orchestration engine available — launch and monitor jobs in Runs."
                      : "Orchestration engine not reported by the backend."}
                  </p>
                </>
              )}
            </MetricCard>

            {/* Knowledge growth */}
            <MetricCard
              testId="metric-knowledge-growth"
              title="Knowledge growth"
              icon={BookOpen}
              tone="text-viz-green"
              aside={
                <span className="font-mono text-[10px] text-text-muted">
                  {knowledge ? `${formatCompactNumber(knowledge.total_characters)} chars` : "—"}
                </span>
              }
            >
              {!knowledge || knowledge.by_category.length === 0 ? (
                <EmptyNote testId="metric-knowledge-empty">
                  No knowledge documents stored yet.{" "}
                  <Link href="/knowledge" className="text-viz-cyan hover:underline">
                    Add documents in Knowledge Base
                  </Link>{" "}
                  to grow this chart.
                </EmptyNote>
              ) : (
                <ul className="space-y-2">
                  {knowledge.by_category.slice(0, 6).map((group) => {
                    const maxDocs = Math.max(1, ...knowledge.by_category.map((g) => g.documents));
                    return (
                      <li key={group.name}>
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate text-text-secondary">{group.name}</span>
                          <span className="shrink-0 font-mono text-[10px] text-text-muted">
                            {group.documents} doc{group.documents === 1 ? "" : "s"} · {formatCompactNumber(group.characters)} ch
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-viz-green/80 to-viz-cyan/80"
                            style={{ width: `${Math.max(5, (group.documents / maxDocs) * 100)}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </MetricCard>

            {/* Security findings by severity */}
            <MetricCard
              testId="metric-security-findings"
              title="Security findings"
              icon={ShieldAlert}
              tone="text-viz-red"
              aside={
                <span className="rounded-full border border-viz-orange/30 bg-viz-orange/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-viz-orange">
                  no source
                </span>
              }
            >
              <ul className="space-y-1.5">
                {SEVERITIES.map((sev) => (
                  <li key={sev.id} className="flex items-center gap-2 text-[11px]">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: sev.color }} aria-hidden />
                    <span className="w-14 shrink-0 text-text-secondary">{sev.label}</span>
                    <span className="h-1.5 flex-1 rounded-full bg-white/[0.05]" />
                    <span className="w-8 shrink-0 text-right font-mono text-[10px] text-text-muted">—</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[10px] leading-relaxed text-text-muted">
                {securitySources.length > 0
                  ? "No security scanner or event feed is connected, so no severity counts exist. Counts are not fabricated."
                  : "No security findings source reported. Values are unavailable."}
              </p>
            </MetricCard>

            {/* Project activity */}
            <MetricCard
              testId="metric-project-activity"
              title="Project activity"
              icon={FolderKanban}
              tone="text-viz-blue"
              aside={<span className="font-mono text-[10px] text-text-muted">{counts ? `${counts.projects} projects · ${counts.git_repositories} repos` : "—"}</span>}
            >
              {!counts || counts.projects === 0 ? (
                <EmptyNote testId="metric-project-empty">
                  No projects or repositories registered.{" "}
                  <Link href="/projects" className="text-viz-cyan hover:underline">
                    Create a project
                  </Link>{" "}
                  to see activity here.
                </EmptyNote>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-md border border-white/[0.06] bg-black/20 py-1.5">
                      <p className="font-mono text-base font-semibold text-viz-blue">{counts.projects}</p>
                      <p className="text-[9px] uppercase tracking-[0.1em] text-text-muted">projects</p>
                    </div>
                    <div className="rounded-md border border-white/[0.06] bg-black/20 py-1.5">
                      <p className="font-mono text-base font-semibold text-viz-green">{git?.clean ?? 0}</p>
                      <p className="text-[9px] uppercase tracking-[0.1em] text-text-muted">clean repos</p>
                    </div>
                    <div className="rounded-md border border-white/[0.06] bg-black/20 py-1.5">
                      <p className="font-mono text-base font-semibold text-viz-orange">{git?.dirty ?? 0}</p>
                      <p className="text-[9px] uppercase tracking-[0.1em] text-text-muted">dirty repos</p>
                    </div>
                  </div>
                  {git && git.repositories.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {git.repositories.slice(0, 4).map((repo) => (
                        <li key={repo.id} className="flex items-center justify-between gap-2 text-[10.5px]">
                          <span className="truncate text-text-secondary">{repo.name}</span>
                          <span className="shrink-0 font-mono text-[10px] text-text-muted">
                            {repo.branch} · {repo.clean === null ? "unavailable" : repo.clean ? "clean" : `±${repo.changed}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </MetricCard>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[10px] text-text-muted">
            <SourceChip source="api/visualizations/overview" updatedAt={overview.generated_at} />
            <span>{overview.data_source}</span>
          </div>
        </div>
      ) : (
        <DashEmpty icon={BarChart3} title="No metrics available" description="The overview endpoint returned no data." />
      )}
    </DashPanel>
  );
}
