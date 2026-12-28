"use client";

/**
 * Security posture, provenance and data-integrity summary.
 *
 * Everything here is reported live from /api/visualizations/overview. The
 * panel deliberately highlights what elevyn.log does NOT collect so the
 * command center never implies telemetry that does not exist.
 */

import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Cpu,
  Database,
  EyeOff,
  FileWarning,
  GitBranch,
  HardDrive,
  Lock,
  Server,
  ShieldCheck,
} from "lucide-react";
import type { VizOverview, VizWindow } from "@/lib/visualizations";
import {
  formatCompactNumber,
  formatDateTime,
  titleCase,
  truncate,
} from "@/lib/viz-theme";
import { cn } from "@/lib/utils";
import {
  DetailRow,
  EmptyState,
  ErrorState,
  IntegrityNote,
  LiveDot,
  LoadingState,
  VizPanel,
  VizPill,
} from "./viz-ui";

interface SecurityTelemetryProps {
  overview: VizOverview | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  window: VizWindow;
  previewMode: boolean;
}

interface PostureItem {
  id: string;
  label: string;
  value: string;
  detail: string;
  ok: boolean;
  icon: React.ReactNode;
}

export function SecurityTelemetry({
  overview,
  loading,
  error,
  onRetry,
  window: vizWindow,
  previewMode,
}: SecurityTelemetryProps) {
  const posture: PostureItem[] = overview
    ? [
        {
          id: "loopback",
          label: "Backend bind",
          value: overview.security.backend_bind,
          detail: overview.security.loopback_only
            ? "Loopback-only listener · not reachable from LAN"
            : "Listener is not on loopback — review configuration",
          ok: overview.security.loopback_only,
          icon: <Lock className="h-4 w-4" aria-hidden="true" />,
        },
        {
          id: "cors",
          label: "CORS allow-list",
          value: `${overview.security.cors_origins.length} origin${
            overview.security.cors_origins.length === 1 ? "" : "s"
          }`,
          detail: overview.security.cors_origins.join(" · ") || "No origins configured",
          ok: overview.security.cors_origins.every((o) =>
            /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)
          ),
          icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
        },
        {
          id: "tools",
          label: "Tool execution",
          value: overview.security.tools_simulated ? "Simulated only" : "Live execution",
          detail: `${overview.tools.executions} recorded simulated run${
            overview.tools.executions === 1 ? "" : "s"
          } · ${overview.tools.enabled}/${overview.tools.total} tools enabled`,
          ok: overview.security.tools_simulated,
          icon: <Cpu className="h-4 w-4" aria-hidden="true" />,
        },
        {
          id: "orchestration",
          label: "Agent orchestration",
          value: overview.security.agent_orchestration ? "Enabled" : "Not implemented",
          detail: `${overview.agents.total} agent configuration${
            overview.agents.total === 1 ? "" : "s"
          } · ${overview.agents.activity_logs} activity log${
            overview.agents.activity_logs === 1 ? "" : "s"
          }`,
          ok: !overview.security.agent_orchestration,
          icon: <Activity className="h-4 w-4" aria-hidden="true" />,
        },
        {
          id: "rag",
          label: "Knowledge retrieval",
          value: overview.security.knowledge_rag ? "RAG enabled" : "SQLite FTS5 only",
          detail: `${overview.knowledge.total_documents} indexed document${
            overview.knowledge.total_documents === 1 ? "" : "s"
          } · no embedding pipeline`,
          ok: !overview.security.knowledge_rag,
          icon: <Database className="h-4 w-4" aria-hidden="true" />,
        },
        {
          id: "memory",
          label: "Memory injection",
          value: overview.security.memory_retrieval_enabled
            ? "Static top-5"
            : "Disabled",
          detail: `${titleCase(overview.security.memory_retrieval_mode)} · ${overview.memory.total} entr${
            overview.memory.total === 1 ? "y" : "ies"
          } (${overview.memory.project_scoped} project / ${overview.memory.global} global)`,
          ok: true,
          icon: <HardDrive className="h-4 w-4" aria-hidden="true" />,
        },
        {
          id: "uploads",
          label: "Uploaded files",
          value: overview.security.uploaded_files_executed ? "Executed" : "Never executed",
          detail: "Uploads are parsed as untrusted data and never run",
          ok: !overview.security.uploaded_files_executed,
          icon: <FileWarning className="h-4 w-4" aria-hidden="true" />,
        },
        {
          id: "git",
          label: "Git remote policy",
          value: overview.security.git_hooks_disabled ? "Hooks disabled" : "Hooks enabled",
          detail: `${overview.security.git_remote_policy} · GitHub token ${
            overview.security.git_token_configured ? "configured" : "not configured"
          }`,
          ok: overview.security.git_hooks_disabled,
          icon: <GitBranch className="h-4 w-4" aria-hidden="true" />,
        },
      ]
    : [];

  const activityMeta = overview?.activity.meta;
  const notAvailable = overview?.not_available ?? [];

  return (
    <VizPanel
      id="security-telemetry"
      eyebrow="05 · Security & Integrity"
      title="Security Posture & Telemetry Integrity"
      subtitle="Live self-reported posture of the local-first backend, data provenance for this snapshot, and an explicit inventory of telemetry elevyn.log does not collect."
      icon={<ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />}
      accent="#00ff88"
      badges={
        <>
          <VizPill tone="live" icon={<LiveDot />}>
            Live configuration
          </VizPill>
          <VizPill tone="neutral">{vizWindow} window</VizPill>
          <VizPill tone="green">No fabricated telemetry</VizPill>
        </>
      }
    >
      {loading && !overview ? (
        <LoadingState label="Reading security posture…" />
      ) : error && !overview ? (
        <ErrorState
          title="Security posture unavailable"
          message={error}
          onRetry={onRetry}
          testId="security-error"
        />
      ) : !overview ? (
        <EmptyState title="No posture data" />
      ) : (
        <div className="space-y-4">
          {previewMode && (
            <IntegrityNote tone="warn" testId="security-preview-note">
              <strong className="font-semibold">Preview mode is active:</strong>{" "}
              the topology and threat globe above are showing clearly-labelled
              synthetic datasets. This security panel, the neural matrix and the
              analytics suite remain live and unaffected.
            </IntegrityNote>
          )}

          {/* Posture cards */}
          <div
            className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4"
            data-testid="security-posture-grid"
          >
            {posture.map((item) => (
              <div
                key={item.id}
                data-testid={`security-posture-${item.id}`}
                className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.02] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-muted">
                    <span
                      className={cn(
                        "flex h-6 w-6 items-center justify-center rounded-md border",
                        item.ok
                          ? "border-neon-green/25 bg-neon-green/[0.07] text-neon-green"
                          : "border-viz-orange/30 bg-viz-orange/[0.08] text-viz-orange"
                      )}
                    >
                      {item.icon}
                    </span>
                    {item.label}
                  </span>
                  {item.ok ? (
                    <CheckCircle2
                      className="h-3.5 w-3.5 shrink-0 text-neon-green"
                      aria-label="Within expected local-first posture"
                    />
                  ) : (
                    <AlertTriangle
                      className="h-3.5 w-3.5 shrink-0 text-viz-orange"
                      aria-label="Review configuration"
                    />
                  )}
                </div>
                <p className="truncate text-sm font-semibold text-text-primary">
                  {item.value}
                </p>
                <p
                  className="line-clamp-2 text-[11px] leading-relaxed text-text-secondary"
                  title={item.detail}
                >
                  {item.detail}
                </p>
              </div>
            ))}
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            {/* Provenance */}
            <div
              className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3.5"
              data-testid="data-provenance"
            >
              <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                <Server className="h-4 w-4 text-viz-cyan" aria-hidden="true" />
                Snapshot provenance
              </h3>
              <p className="mt-1 text-[11px] leading-relaxed text-text-secondary">
                Every figure in this Command Center snapshot points back to the
                local sources below.
              </p>
              <dl className="mt-2">
                <DetailRow label="Data source" mono>
                  {overview.data_source}
                </DetailRow>
                <DetailRow label="Window">
                  {titleCase(overview.window)} · cutoff{" "}
                  {overview.window_cutoff
                    ? formatDateTime(overview.window_cutoff)
                    : "none (all recorded time)"}
                </DetailRow>
                <DetailRow label="Generated">
                  {formatDateTime(overview.generated_at)}
                </DetailRow>
                <DetailRow label="Snapshot DB" mono>
                  <span title={overview.db_path}>
                    {truncate(overview.db_path, 52)}
                  </span>
                </DetailRow>
                <DetailRow label="Activity feed">
                  {activityMeta
                    ? `${formatCompactNumber(activityMeta.window_total)} in window · ${activityMeta.fetched} of ${activityMeta.feed_total} feed records loaded`
                    : "—"}
                </DetailRow>
                <DetailRow label="Ollama runtime">
                  <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-[10px] font-semibold",
                        overview.runtime.ollama_connected
                          ? "border-neon-green/30 bg-neon-green/10 text-neon-green"
                          : "border-viz-red/30 bg-viz-red/10 text-viz-red"
                      )}
                    >
                      {overview.runtime.ollama_connected
                        ? "Connected"
                        : "Disconnected"}
                    </span>
                    <span className="font-mono text-[10px] text-text-secondary">
                      {overview.runtime.ollama_url}
                    </span>
                  </span>
                </DetailRow>
                <DetailRow label="Active model">
                  {overview.runtime.current_model || "not configured"}
                </DetailRow>
                <DetailRow label="Models discovered">
                  {overview.runtime.models.length} installed ·{" "}
                  {overview.runtime.active_models.length} running
                </DetailRow>
                <DetailRow label="Record truncation">
                  {activityMeta?.truncated
                    ? "Activity feed was capped for responsiveness — totals reflect window queries"
                    : "None — all activity records in window are represented"}
                </DetailRow>
              </dl>
            </div>

            {/* Not collected / not available */}
            <div
              className="flex flex-col rounded-lg border border-white/[0.07] bg-white/[0.02] p-3.5"
              data-testid="telemetry-not-available"
            >
              <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                <EyeOff className="h-4 w-4 text-viz-orange" aria-hidden="true" />
                Telemetry not collected
              </h3>
              <p className="mt-1 text-[11px] leading-relaxed text-text-secondary">
                elevyn.log is a local AI workspace, not a SIEM or network
                sensor. These domains are intentionally absent from live mode;
                the Command Center never fabricates them.
              </p>
              {notAvailable.length === 0 ? (
                <div className="mt-3 flex-1">
                  <IntegrityNote tone="info">
                    The backend reported no missing telemetry domains for this
                    snapshot.
                  </IntegrityNote>
                </div>
              ) : (
                <ul className="viz-scroll mt-2.5 max-h-[360px] space-y-1.5 overflow-y-auto pr-1">
                  {notAvailable.map((item) => (
                    <li
                      key={item.id}
                      data-testid={`not-available-${item.id}`}
                      className="rounded-md border border-white/[0.05] bg-black/20 px-3 py-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-text-primary">
                          <Ban
                            className="h-3 w-3 shrink-0 text-viz-orange"
                            aria-hidden="true"
                          />
                          {item.label}
                        </p>
                        <span className="shrink-0 rounded-sm border border-white/10 bg-white/[0.03] px-1.5 py-px font-mono text-[9px] uppercase tracking-wider text-text-muted">
                          not available
                        </span>
                      </div>
                      <p className="mt-1 pl-[18px] text-[11px] leading-relaxed text-text-secondary">
                        {item.reason}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3">
                <IntegrityNote tone="warn" testId="security-integrity-note">
                  Threat Globe live mode stays empty until a verified geo feed is
                  connected. Preview mode uses labelled synthetic events only.
                  Flow particles, attack paths and agent messages never run
                  without real recorded events behind them.
                </IntegrityNote>
              </div>
            </div>
          </div>
        </div>
      )}
    </VizPanel>
  );
}

export default SecurityTelemetry;
