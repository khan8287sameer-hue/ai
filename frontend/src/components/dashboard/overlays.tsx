"use client";

import { useEffect, useState } from "react";
import {
  Bell,
  Check,
  CheckCircle2,
  Info,
  RefreshCw,
  ShieldAlert,
  TriangleAlert,
  X,
  XCircle,
} from "lucide-react";
import type { TerminalApproval } from "@/lib/terminal";
import { formatDateTime, relativeTimeFromNow } from "@/lib/viz-theme";
import { cn } from "@/lib/utils";
import { DashEmpty, toErrorMessage } from "./cmdk-ui";

export interface DashboardNotification {
  id: string;
  severity: "critical" | "warning" | "info";
  title: string;
  detail: string;
  timestamp: string | null;
  source: string;
}

function useEscapeClose(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
}

const NOTIF_STYLES: Record<DashboardNotification["severity"], { icon: typeof Info; box: string; label: string }> = {
  critical: {
    icon: ShieldAlert,
    box: "border-viz-red/30 bg-viz-red/[0.06] text-viz-red",
    label: "Critical",
  },
  warning: {
    icon: TriangleAlert,
    box: "border-viz-orange/30 bg-viz-orange/[0.06] text-viz-orange",
    label: "Warning",
  },
  info: {
    icon: Info,
    box: "border-viz-cyan/25 bg-viz-cyan/[0.05] text-viz-cyan",
    label: "Info",
  },
};

export function NotificationsDrawer({
  open,
  onClose,
  notifications,
  onOpenApprovals,
  onRefresh,
}: {
  open: boolean;
  onClose: () => void;
  notifications: DashboardNotification[];
  onOpenApprovals: () => void;
  onRefresh: () => void;
}) {
  useEscapeClose(open, onClose);
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[65] flex justify-end" data-testid="notifications-drawer">
      <button type="button" aria-label="Close notifications" onClick={onClose} className="absolute inset-0 bg-black/65 backdrop-blur-[2px]" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Notification centre"
        className="dash-drawer-in relative flex h-full w-full max-w-[420px] flex-col border-l border-white/[0.09] bg-[#05090f] shadow-[-30px_0_80px_-30px_rgba(0,0,0,0.9)]"
      >
        <header className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3.5">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-viz-orange" aria-hidden />
            <h2 className="text-sm font-semibold tracking-tight text-text-primary">Notification Centre</h2>
            <span className="rounded-full border border-white/[0.09] bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-text-secondary">
              {notifications.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh conditions"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.09] bg-white/[0.03] text-text-secondary hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notification centre"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.09] bg-white/[0.03] text-text-secondary hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </header>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
          <p className="text-[10.5px] leading-relaxed text-text-muted">
            Notifications are derived live from polled backend responses — there are no stored or
            fake alerts. Counts and states reset automatically when a condition clears.
          </p>
          {notifications.length === 0 ? (
            <DashEmpty
              testId="notifications-empty"
              icon={CheckCircle2}
              title="Nothing needs attention"
              description="All polled local sources are healthy: backend telemetry, workspace overview, agent registry and Ollama connectivity report no exceptions."
              compact
            />
          ) : (
            <ul className="space-y-2" data-testid="notifications-list">
              {notifications.map((n) => {
                const style = NOTIF_STYLES[n.severity];
                const Icon = style.icon;
                return (
                  <li key={n.id} data-testid={`notification-${n.id}`} className={cn("rounded-xl border p-3", style.box)}>
                    <div className="flex items-start gap-2.5">
                      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-xs font-semibold text-text-primary">{n.title}</p>
                          <span className="rounded-full border border-current/30 px-1.5 py-px text-[9px] font-semibold uppercase tracking-[0.08em]">
                            {style.label}
                          </span>
                        </div>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-text-secondary">{n.detail}</p>
                        <p className="mt-1.5 font-mono text-[10px] text-text-muted">
                          src {n.source}
                          {n.timestamp ? ` · ${formatDateTime(n.timestamp)}` : ""}
                        </p>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <footer className="border-t border-white/[0.07] bg-black/20 px-4 py-3">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenApprovals();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-viz-magenta/35 bg-viz-magenta/10 px-3 py-1.5 text-xs font-medium text-viz-magenta hover:bg-viz-magenta/20"
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
            Open approval centre
          </button>
        </footer>
      </aside>
    </div>
  );
}

const RISK_STYLES: Record<string, string> = {
  low: "border-viz-cyan/35 bg-viz-cyan/10 text-viz-cyan",
  medium: "border-viz-orange/35 bg-viz-orange/10 text-viz-orange",
  high: "border-orange-400/40 bg-orange-400/10 text-orange-300",
  critical: "border-viz-red/40 bg-viz-red/10 text-viz-red",
};

export function ApprovalsDrawer({
  open,
  onClose,
  approvals,
  error,
  loading,
  onDecision,
  onRefresh,
}: {
  open: boolean;
  onClose: () => void;
  approvals: TerminalApproval[];
  error: string | null;
  loading: boolean;
  onDecision: (id: number, action: "approve" | "reject") => Promise<void>;
  onRefresh: () => void;
}) {
  useEscapeClose(open, onClose);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  if (!open) return null;

  const decide = async (id: number, action: "approve" | "reject") => {
    setBusyId(id);
    setDecisionError(null);
    try {
      await onDecision(id, action);
    } catch (err) {
      setDecisionError(toErrorMessage(err, "Approval decision failed."));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[65] flex justify-end" data-testid="approvals-drawer">
      <button type="button" aria-label="Close approval centre" onClick={onClose} className="absolute inset-0 bg-black/65 backdrop-blur-[2px]" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Approval centre"
        className="dash-drawer-in relative flex h-full w-full max-w-[460px] flex-col border-l border-white/[0.09] bg-[#05090f] shadow-[-30px_0_80px_-30px_rgba(0,0,0,0.9)]"
      >
        <header className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3.5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-viz-magenta" aria-hidden />
            <h2 className="text-sm font-semibold tracking-tight text-text-primary">Approval Centre</h2>
            <span
              data-testid="approvals-pending-count"
              className={cn(
                "rounded-full border px-2 py-0.5 font-mono text-[10px]",
                approvals.length > 0
                  ? "border-viz-magenta/40 bg-viz-magenta/10 text-viz-magenta"
                  : "border-white/[0.09] bg-white/[0.04] text-text-secondary"
              )}
            >
              {approvals.length} pending
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh pending approvals"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.09] bg-white/[0.03] text-text-secondary hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} aria-hidden />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close approval centre"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.09] bg-white/[0.03] text-text-secondary hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          <p className="text-[10.5px] leading-relaxed text-text-muted">
            Pending AI-proposed terminal commands waiting for explicit human approval
            (<code className="font-mono">/api/terminal/approvals?status=pending</code>). Manual
            terminal commands are not approval requests. Approving runs the command once through
            the backend execution gateway; rejecting discards it.
          </p>

          {decisionError && (
            <p role="alert" className="rounded-md border border-viz-red/30 bg-viz-red/[0.07] px-2.5 py-2 text-[11px] text-viz-red">
              {decisionError}
            </p>
          )}

          {error && (
            <div role="alert" className="flex items-start justify-between gap-2 rounded-md border border-viz-red/30 bg-viz-red/[0.07] px-2.5 py-2 text-[11px] text-viz-red">
              <span>Approval queue unavailable: {error}</span>
              <button type="button" onClick={onRefresh} className="shrink-0 font-medium underline">
                Retry
              </button>
            </div>
          )}

          {loading && approvals.length === 0 ? (
            <p className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-6 text-center text-[11px] text-text-muted">
              Checking pending approvals…
            </p>
          ) : approvals.length === 0 ? (
            <DashEmpty
              testId="approvals-empty"
              icon={CheckCircle2}
              title="No pending approval requests"
              description="Nothing is awaiting your decision. When the AI terminal proposes a command, it appears here before anything executes."
            />
          ) : (
            <ul className="space-y-2.5" data-testid="approvals-list">
              {approvals.map((a) => (
                <li key={a.id} data-testid={`approval-card-${a.id}`} className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn("rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em]", RISK_STYLES[a.risk_level] ?? RISK_STYLES.medium)}>
                      {a.risk_level} risk
                    </span>
                    <span className="font-mono text-[10px] text-text-muted">#{a.id} · {a.shell} · {a.source}</span>
                    <span className="ml-auto font-mono text-[10px] text-text-muted" title={formatDateTime(a.created_at)}>
                      {relativeTimeFromNow(a.created_at)}
                    </span>
                  </div>
                  <pre className="mt-2.5 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/[0.07] bg-black/45 p-2.5 font-mono text-[11px] text-viz-green">
                    {a.command}
                  </pre>
                  {a.rationale && (
                    <p className="mt-2 text-[11.5px] leading-relaxed text-text-secondary">{a.rationale}</p>
                  )}
                  {a.explanation && (
                    <p className="mt-1 text-[11px] leading-relaxed text-text-muted">{a.explanation}</p>
                  )}
                  {a.risk_reasons.length > 0 && (
                    <ul className="mt-2 space-y-0.5">
                      {a.risk_reasons.map((r) => (
                        <li key={r} className="flex items-start gap-1.5 text-[10.5px] text-viz-orange">
                          <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                          {r}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-2 truncate font-mono text-[10px] text-text-muted" title={a.workspace_root ?? ""}>
                    cwd: {a.workspace_root || "workspace root not set"} {a.session_id ? `· session ${a.session_id.slice(0, 12)}…` : ""}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      data-testid={`approval-approve-${a.id}`}
                      disabled={busyId !== null}
                      onClick={() => void decide(a.id, "approve")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-viz-green/40 bg-viz-green/10 px-3 py-1.5 text-xs font-medium text-viz-green hover:bg-viz-green/20 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden />
                      {busyId === a.id ? "Working…" : "Approve & run"}
                    </button>
                    <button
                      type="button"
                      data-testid={`approval-reject-${a.id}`}
                      disabled={busyId !== null}
                      onClick={() => void decide(a.id, "reject")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-text-primary hover:border-viz-red/40 hover:text-viz-red disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden />
                      Reject
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
