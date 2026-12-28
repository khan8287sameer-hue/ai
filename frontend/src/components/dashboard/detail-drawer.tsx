"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Activity,
  Bot,
  ExternalLink,
  History,
  ShieldAlert,
  X,
} from "lucide-react";
import type { Agent, Conversation, ToolExecution } from "@/lib/api";
import type { VizActivityEvent } from "@/lib/visualizations";
import { getAgentActivity, type AgentActivityItem } from "@/lib/dashboard";
import { formatClock, formatDateTime, relativeTimeFromNow } from "@/lib/viz-theme";
import { cn } from "@/lib/utils";
import { EVENT_COLORS, entityHref } from "./activity-panel";
import { SourceChip, toErrorMessage } from "./cmdk-ui";

export type DrawerTarget =
  | { kind: "event"; event: VizActivityEvent }
  | { kind: "agent"; agent: Agent }
  | null;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-white/[0.05] py-2 text-[11.5px] last:border-b-0">
      <dt className="shrink-0 pt-px text-text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-right font-mono text-[11px] text-text-primary">{children}</dd>
    </div>
  );
}

function statusClass(status: string): string {
  const s = status.toLowerCase();
  if (["error", "failed", "timeout"].includes(s)) return "border-viz-red/35 bg-viz-red/10 text-viz-red";
  if (["pending", "running", "streaming"].includes(s)) return "border-viz-orange/35 bg-viz-orange/10 text-viz-orange";
  if (["completed", "success", "ok"].includes(s)) return "border-viz-green/30 bg-viz-green/10 text-viz-green";
  return "border-white/[0.1] bg-white/[0.04] text-text-secondary";
}

function EventDrawerBody({
  event,
  conversations,
  toolExecutions,
}: {
  event: VizActivityEvent;
  conversations: Conversation[];
  toolExecutions: ToolExecution[];
}) {
  const color = EVENT_COLORS[event.type] ?? "#94a3b8";
  const conv = event.type === "conversation" && event.entity_id !== null
    ? conversations.find((c) => c.id === event.entity_id)
    : undefined;
  const tool = event.type === "tool" && event.entity_id !== null
    ? toolExecutions.find((t) => t.id === event.entity_id)
    : undefined;
  const href = entityHref(event.type, event.entity_id);

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="rounded border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.1em]"
            style={{ borderColor: `${color}55`, backgroundColor: `${color}18`, color }}
          >
            {event.type}
          </span>
          <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]", statusClass(event.status))}>
            {event.status}
          </span>
          <span className="font-mono text-[10px] text-text-muted">#{event.id}</span>
        </div>
        <h3 className="mt-2.5 text-base font-semibold leading-snug tracking-tight text-text-primary">
          {event.title}
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-text-secondary">
          {event.description || "No description recorded for this event."}
        </p>
      </div>

      <div>
        <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
          Recorded fields
        </p>
        <dl className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-1">
          <Row label="Timestamp">{formatDateTime(event.timestamp)}</Row>
          <Row label="Relative">{relativeTimeFromNow(event.timestamp)}</Row>
          <Row label="Entity ID">{event.entity_id ?? "not linked"}</Row>
          <Row label="Execution duration">
            {tool ? (tool.execution_time_ms !== null ? `${tool.execution_time_ms} ms` : "not recorded") : "not linked to a task row"}
          </Row>
          <Row label="Model">
            {conv ? (conv.model || "not recorded") : "not recorded for this event type"}
          </Row>
          <Row label="Agent">
            {tool ? (tool.agent_id !== null ? `#${tool.agent_id}` : "not assigned") : "not recorded for this event type"}
          </Row>
        </dl>
      </div>

      {conv && (
        <div className="rounded-xl border border-viz-cyan/20 bg-viz-cyan/[0.04] p-3.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-viz-cyan">
            Linked conversation record
          </p>
          <dl className="mt-1.5">
            <Row label="Conversation">#{conv.id} · {conv.title}</Row>
            <Row label="Messages">{conv.message_count}</Row>
            <Row label="Model">{conv.model || "not recorded"}</Row>
            <Row label="Project">{conv.project_id !== null ? `#${conv.project_id}` : "none"}</Row>
            <Row label="Updated">{formatDateTime(conv.updated_at)}</Row>
          </dl>
        </div>
      )}

      {tool && (
        <div className="rounded-xl border border-viz-orange/20 bg-viz-orange/[0.04] p-3.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-viz-orange">
            Linked simulated tool execution
          </p>
          <dl className="mt-1.5">
            <Row label="Execution">#{tool.id} · tool #{tool.tool_id}</Row>
            <Row label="Status">{tool.status}</Row>
            <Row label="Exit code">{tool.exit_code !== null ? tool.exit_code : "none"}</Row>
            <Row label="Duration">{tool.execution_time_ms !== null ? `${tool.execution_time_ms} ms` : "not recorded"}</Row>
            <Row label="Agent">{tool.agent_id !== null ? `#${tool.agent_id}` : "not assigned"}</Row>
            <Row label="Started">{formatDateTime(tool.started_at)}</Row>
            <Row label="Completed">{tool.completed_at ? formatDateTime(tool.completed_at) : "not completed"}</Row>
          </dl>
          {tool.command_executed && (
            <div className="mt-2.5">
              <p className="text-[10px] uppercase tracking-[0.14em] text-text-muted">Command</p>
              <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/[0.06] bg-black/35 p-2 font-mono text-[10.5px] text-text-secondary">{tool.command_executed}</pre>
            </div>
          )}
          {tool.output && (
            <div className="mt-2">
              <p className="text-[10px] uppercase tracking-[0.14em] text-text-muted">Recorded output (truncated)</p>
              <pre className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/[0.06] bg-black/35 p-2 font-mono text-[10.5px] text-text-secondary">{tool.output.slice(0, 500)}</pre>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {href && (
          <Link
            href={href}
            className="inline-flex items-center gap-1.5 rounded-lg border border-viz-cyan/35 bg-viz-cyan/10 px-3 py-1.5 text-xs font-medium text-viz-cyan hover:bg-viz-cyan/20"
          >
            Open linked record <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </Link>
        )}
        <SourceChip source="api/visualizations/overview.activity" />
      </div>
      <p className="text-[10.5px] leading-relaxed text-text-muted">
        Fields not returned by these local endpoints are reported as not recorded; the dashboard
        never estimates missing durations, models or token counts.
      </p>
    </div>
  );
}

function AgentDrawerBody({ agent }: { agent: Agent }) {
  const [items, setItems] = useState<AgentActivityItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    getAgentActivity(agent.id, 25, controller.signal)
      .then((data) => {
        if (!cancelled) {
          setItems(Array.isArray(data) ? data : []);
        }
      })
      .catch((err) => {
        if (cancelled || controller.signal.aborted) return;
        setError(toErrorMessage(err, "Could not load task history."));
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [agent.id]);

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded border border-viz-purple/40 bg-viz-purple/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.1em] text-viz-purple">
            agent #{agent.id}
          </span>
          <span
            className={cn(
              "rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]",
              agent.is_enabled
                ? "border-viz-green/30 bg-viz-green/10 text-viz-green"
                : "border-slate-500/30 bg-slate-500/10 text-slate-400"
            )}
          >
            {agent.is_enabled ? "enabled" : "disabled"}
          </span>
          {agent.is_active && (
            <span className="rounded-full border border-viz-orange/30 bg-viz-orange/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-viz-orange">
              active flag set
            </span>
          )}
        </div>
        <h3 className="mt-2.5 text-base font-semibold leading-snug tracking-tight text-text-primary">
          {agent.name}
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-text-secondary">
          {agent.description || "No description recorded."}
        </p>
      </div>

      <div>
        <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
          Agent configuration
        </p>
        <dl className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-1">
          <Row label="Role / permission profile">{agent.permission_profile || "not set"}</Row>
          <Row label="Model">{agent.model || "not set"}</Row>
          <Row label="Allowed tools">{agent.allowed_tools.length > 0 ? agent.allowed_tools.join(", ") : "none"}</Row>
          <Row label="Execution state">configured only — no orchestration engine</Row>
          <Row label="Created">{formatDateTime(agent.created_at)}</Row>
          <Row label="Updated">{formatDateTime(agent.updated_at)}</Row>
        </dl>
      </div>

      {agent.instructions && (
        <div>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
            Instructions
          </p>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-white/[0.06] bg-black/30 p-3 font-mono text-[10.5px] leading-relaxed text-text-secondary">
            {agent.instructions}
          </pre>
        </div>
      )}

      <div>
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
            <History className="h-3 w-3 text-viz-cyan" aria-hidden />
            Task history
          </p>
          <span className="font-mono text-[10px] text-text-muted">api/agents/{agent.id}/activity</span>
        </div>
        {error ? (
          <p role="alert" className="mt-2 rounded-lg border border-viz-red/30 bg-viz-red/[0.07] px-3 py-2 text-[11px] text-viz-red">
            {error}
          </p>
        ) : items === null ? (
          <p className="mt-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-4 text-center text-[11px] text-text-muted">
            Loading recorded agent activity…
          </p>
        ) : items.length === 0 ? (
          <div className="mt-2 rounded-lg border border-dashed border-white/[0.09] bg-white/[0.015] px-3 py-5 text-center" data-testid="agent-history-empty">
            <p className="text-xs font-medium text-text-primary">No recorded activity</p>
            <p className="mt-1 text-[11px] leading-relaxed text-text-muted">
              No execution or task logs have been recorded for this agent. This backend has no
              orchestration runtime, so agents do not execute tasks.
            </p>
          </div>
        ) : (
          <ul className="mt-2 space-y-1.5" data-testid="agent-history-list">
            {items.map((item) => (
              <li key={item.id} className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-text-primary">{item.action}</span>
                  <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em]", statusClass(item.status))}>
                    {item.status}
                  </span>
                </div>
                <p className="mt-1 font-mono text-[10px] text-text-muted">
                  {formatClock(item.created_at)} · {relativeTimeFromNow(item.created_at)}
                  {item.completed_at ? ` → ${formatClock(item.completed_at)}` : " · not completed"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-[11px] leading-relaxed text-text-muted">
        <p className="flex items-center gap-1.5 font-medium text-text-secondary">
          <ShieldAlert className="h-3.5 w-3.5 text-viz-orange" aria-hidden />
          Pause / resume unavailable
        </p>
        <p className="mt-1">
          There is no backend pause/resume or task-execution API for agents, so these controls are
          intentionally not shown. Configuration changes (enable/disable) are available in the
          Agents workspace.
        </p>
      </div>

      <Link
        href="/agents"
        className="inline-flex items-center gap-1.5 rounded-lg border border-viz-purple/40 bg-viz-purple/10 px-3 py-1.5 text-xs font-medium text-viz-purple hover:bg-viz-purple/20"
      >
        Open agent in Agents workspace <ExternalLink className="h-3.5 w-3.5" aria-hidden />
      </Link>
    </div>
  );
}

export interface DetailDrawerProps {
  target: DrawerTarget;
  onClose: () => void;
  conversations: Conversation[];
  toolExecutions: ToolExecution[];
}

export function DetailDrawer({ target, onClose, conversations, toolExecutions }: DetailDrawerProps) {
  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target, onClose]);

  if (!target) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" data-testid="detail-drawer">
      <button
        type="button"
        aria-label="Close detail drawer"
        onClick={onClose}
        className="absolute inset-0 bg-black/65 backdrop-blur-[2px]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={target.kind === "event" ? "Event details" : `Agent details for ${target.agent.name}`}
        className="dash-drawer-in relative flex h-full w-full max-w-[440px] flex-col border-l border-white/[0.09] bg-[#05090f] shadow-[-30px_0_80px_-30px_rgba(0,0,0,0.9)]"
      >
        <header className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            {target.kind === "event" ? (
              <Activity className="h-4 w-4 shrink-0 text-viz-cyan" aria-hidden />
            ) : (
              <Bot className="h-4 w-4 shrink-0 text-viz-purple" aria-hidden />
            )}
            <h2 className="truncate text-sm font-semibold tracking-tight text-text-primary">
              {target.kind === "event" ? "Activity detail" : "Agent detail"}
            </h2>
          </div>
          <button
            type="button"
            data-testid="detail-drawer-close"
            onClick={onClose}
            aria-label="Close detail drawer"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/[0.09] bg-white/[0.03] text-text-secondary transition-colors hover:border-viz-cyan/40 hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/60"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {target.kind === "event" ? (
            <EventDrawerBody
              event={target.event}
              conversations={conversations}
              toolExecutions={toolExecutions}
            />
          ) : (
            <AgentDrawerBody key={target.agent.id} agent={target.agent} />
          )}
        </div>
      </aside>
    </div>
  );
}
