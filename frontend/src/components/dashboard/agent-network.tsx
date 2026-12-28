"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Bot,
  Crown,
  Filter,
  Minus,
  Network,
  Plus,
  RotateCcw,
  Wrench,
} from "lucide-react";
import type { Agent, Tool, ToolExecution } from "@/lib/api";
import type { VizOverview } from "@/lib/visualizations";
import { cn } from "@/lib/utils";
import { useElementSize } from "@/components/visualizations/hooks";
import {
  DashEmpty,
  DashError,
  DashPanel,
  LoadingPulse,
  SourceChip,
  pluralize,
} from "./cmdk-ui";

interface NetNode {
  id: string;
  kind: "core" | "agent" | "tool";
  label: string;
  sublabel: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  agent?: Agent;
  enabled?: boolean;
  running?: boolean;
}

interface NetEdge {
  id: string;
  from: string;
  to: string;
  dashed: boolean;
  active: boolean;
  label: string;
}

const NODE_COLORS = {
  core: "#22e4ff",
  agentOn: "#a78bfa",
  agentOff: "#64748b",
  agentRunning: "#00ff88",
  tool: "#ffb020",
};

function truncateLabel(text: string, max = 17): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export interface AgentNetworkProps {
  agents: Agent[];
  agentsError: string | null;
  agentsLoading: boolean;
  tools: Tool[];
  toolExecutions: ToolExecution[];
  overview: VizOverview | null;
  onSelectAgent: (agent: Agent) => void;
  onRefresh: () => void;
}

export function AgentNetworkPanel({
  agents,
  agentsError,
  agentsLoading,
  tools,
  toolExecutions,
  overview,
  onSelectAgent,
  onRefresh,
}: AgentNetworkProps) {
  const [filter, setFilter] = useState<"all" | "enabled" | "disabled">("all");
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hovered, setHovered] = useState<NetNode | null>(null);

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { width, height } = useElementSize(wrapRef);
  const hitsRef = useRef<NetNode[]>([]);
  const dragRef = useRef<{ active: boolean; moved: number; x: number; y: number }>({
    active: false,
    moved: 0,
    x: 0,
    y: 0,
  });

  const visibleAgents = useMemo(
    () =>
      agents.filter((a) => {
        if (filter === "enabled") return a.is_enabled;
        if (filter === "disabled") return !a.is_enabled;
        return true;
      }),
    [agents, filter]
  );

  const toolNames = useMemo(() => new Set(tools.map((t) => t.name)), [tools]);

  const { nodes, edges } = useMemo(() => {
    const nodeList: NetNode[] = [];
    const edgeList: NetEdge[] = [];

    nodeList.push({
      id: "core",
      kind: "core",
      label: "elevyn.log",
      sublabel: "Workspace core",
      x: 0,
      y: 0,
      radius: 24,
      color: NODE_COLORS.core,
    });

    const runningAgentIds = new Set<number>(
      toolExecutions
        .filter((e) => e.agent_id !== null && ["pending", "running"].includes(e.status))
        .map((e) => e.agent_id as number)
    );

    const n = Math.max(1, visibleAgents.length);
    const agentRadius = n <= 5 ? 124 : n <= 10 ? 152 : 172;
    visibleAgents.forEach((agent, i) => {
      const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
      const running = runningAgentIds.has(agent.id);
      nodeList.push({
        id: `agent:${agent.id}`,
        kind: "agent",
        label: agent.name,
        sublabel: running ? "executing (real run pending)" : agent.is_enabled ? "configured · enabled" : "configured · disabled",
        x: Math.cos(angle) * agentRadius,
        y: Math.sin(angle) * agentRadius,
        radius: running ? 20 : 18,
        color: running
          ? NODE_COLORS.agentRunning
          : agent.is_enabled
            ? NODE_COLORS.agentOn
            : NODE_COLORS.agentOff,
        agent,
        enabled: agent.is_enabled,
        running,
      });
      edgeList.push({
        id: `core->agent:${agent.id}`,
        from: "core",
        to: `agent:${agent.id}`,
        dashed: true,
        active: running,
        label: "registered in workspace",
      });
    });

    // Real configured relationships: agent.allowed_tools contains a registered tool name.
    const linkedTools = new Map<string, { tool: Tool; agents: Agent[] }>();
    for (const agent of visibleAgents) {
      for (const name of agent.allowed_tools ?? []) {
        if (!toolNames.has(name)) continue;
        const tool = tools.find((t) => t.name === name);
        if (!tool) continue;
        const key = tool.name;
        const existing = linkedTools.get(key);
        if (existing) existing.agents.push(agent);
        else linkedTools.set(key, { tool, agents: [agent] });
      }
    }
    const linked = [...linkedTools.values()];
    const toolRadius = agentRadius + 98;
    linked.forEach(({ tool, agents: allowedAgents }, i) => {
      const angle = (i / Math.max(1, linked.length)) * Math.PI * 2 - Math.PI / 2 + 0.35;
      const hasRun = toolExecutions.some((e) => e.tool_id === tool.id);
      nodeList.push({
        id: `tool:${tool.id}`,
        kind: "tool",
        label: tool.name,
        sublabel: hasRun ? "registered tool · runs simulated" : "registered tool · allowed, unused",
        x: Math.cos(angle) * toolRadius,
        y: Math.sin(angle) * toolRadius,
        radius: 13,
        color: NODE_COLORS.tool,
      });
      for (const agent of allowedAgents) {
        const runs = toolExecutions.filter((e) => e.agent_id === agent.id && e.tool_id === tool.id);
        edgeList.push({
          id: `agent:${agent.id}->tool:${tool.id}`,
          from: `agent:${agent.id}`,
          to: `tool:${tool.id}`,
          dashed: runs.length === 0,
          active: runs.length > 0,
          label: runs.length > 0 ? `allowed tool · ${runs.length} recorded run${runs.length === 1 ? "" : "s"}` : "allowed tool (configured, not run)",
        });
      }
    });

    return { nodes: nodeList, edges: edgeList };
  }, [visibleAgents, tools, toolNames, toolExecutions]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // dotted backdrop
    ctx.fillStyle = "rgba(148,163,184,0.12)";
    for (let x = 18; x < width; x += 28) {
      for (let y = 18; y < height; y += 28) {
        ctx.fillRect(x, y, 1, 1);
      }
    }

    const cx = width / 2 + pan.x;
    const cy = height / 2 + pan.y;
    const pos = new Map<string, { x: number; y: number; node: NetNode }>();
    for (const node of nodes) {
      pos.set(node.id, { x: cx + node.x * scale, y: cy + node.y * scale, node });
    }

    // edges
    for (const edge of edges) {
      const a = pos.get(edge.from);
      const b = pos.get(edge.to);
      if (!a || !b) continue;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = edge.active
        ? "rgba(0,255,136,0.55)"
        : edge.dashed
          ? "rgba(148,163,184,0.28)"
          : "rgba(167,139,250,0.38)";
      ctx.lineWidth = edge.active ? 1.6 : 1.1;
      ctx.setLineDash(edge.dashed ? [3, 4] : []);
      ctx.stroke();
      ctx.restore();
    }

    // nodes
    const hits: NetNode[] = [];
    for (const node of nodes) {
      const p = pos.get(node.id);
      if (!p) continue;
      const r = node.radius * scale;
      hits.push({ ...node, x: p.x, y: p.y, radius: r });

      // outer halo
      const glow = ctx.createRadialGradient(p.x, p.y, r * 0.4, p.x, p.y, r * 2.1);
      glow.addColorStop(0, `${node.color}44`);
      glow.addColorStop(1, `${node.color}00`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 2.1, 0, Math.PI * 2);
      ctx.fill();

      // body
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = "#0a1019";
      ctx.fill();
      ctx.lineWidth = node.kind === "core" ? 1.8 : 1.5;
      ctx.strokeStyle = node.color;
      ctx.stroke();

      if (node.running) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 4, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(0,255,136,0.45)";
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // center glyph (simple)
      ctx.fillStyle = node.color;
      if (node.kind === "core") {
        ctx.fillRect(p.x - r * 0.32, p.y - 1.5, r * 0.64, 3);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(2, r * 0.24), 0, Math.PI * 2);
        ctx.fill();
      }

      // label
      ctx.font = "600 10.5px ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "rgba(229,231,235,0.92)";
      const label = truncateLabel(node.label, 18);
      const labelY = p.y + r + 6;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = "rgba(4,7,12,0.72)";
      ctx.fillRect(p.x - tw / 2 - 4, labelY - 1, tw + 8, 14);
      ctx.fillStyle = "rgba(229,231,235,0.92)";
      ctx.fillText(label, p.x, labelY);
    }
    hitsRef.current = hits;
  }, [nodes, edges, width, height, pan.x, pan.y, scale]);

  useEffect(() => {
    draw();
  }, [draw]);

  const hitTest = (clientX: number, clientY: number): NetNode | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    for (let i = hitsRef.current.length - 1; i >= 0; i--) {
      const n = hitsRef.current[i];
      if (Math.hypot(n.x - x, n.y - y) <= n.radius + 8) return n;
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = { active: true, moved: 0, x: e.clientX, y: e.clientY };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (drag.active) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
      setHovered(null);
      return;
    }
    const node = hitTest(e.clientX, e.clientY);
    setHovered((prev) => {
      if (prev?.id === node?.id) return prev;
      return node;
    });
    e.currentTarget.style.cursor = node ? "pointer" : "grab";
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    drag.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (drag.moved < 5) {
      const node = hitTest(e.clientX, e.clientY);
      if (node?.agent) onSelectAgent(node.agent);
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setScale((s) => Math.max(0.55, Math.min(2.4, Math.round((s - e.deltaY * 0.001) * 100) / 100)));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  const resetView = () => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  };

  const enabledCount = agents.filter((a) => a.is_enabled).length;
  const status = agentsError
    ? "error"
    : agentsLoading && agents.length === 0
      ? "loading"
      : agents.length === 0
        ? "empty"
        : "live";

  return (
    <DashPanel
      testId="agent-network-panel"
      eyebrow="Agent control"
      title="Agent Control Network"
      subtitle="Registered agent configuration and its real recorded relationships. Nodes show configured agents and allowed tools; no task orchestration runtime exists in this backend."
      icon={Network}
      accent="purple"
      source="api/agents + api/tools + api/tools/executions"
      updatedAt={overview?.generated_at}
      status={status}
      statusLabel={
        agentsError
          ? "Source error"
          : status === "loading"
            ? "Loading"
            : `${pluralize(agents.length, "agent")} · ${enabledCount} enabled · orchestration off`
      }
      onRetry={onRefresh}
      actions={
        agents.length > 0 ? (
          <div className="inline-flex overflow-hidden rounded-md border border-white/[0.1]" role="group" aria-label="Filter agents">
            {(["all", "enabled", "disabled"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                aria-pressed={filter === f}
                className={cn(
                  "px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-purple/60",
                  filter === f ? "bg-viz-purple/15 text-viz-purple" : "text-text-muted hover:text-text-primary"
                )}
              >
                {f}
              </button>
            ))}
          </div>
        ) : undefined
      }
      footer={
        <span>
          Graph edges are real configuration records: workspace → registered agent and agent →
          tool listed in <code className="font-mono text-text-secondary">allowed_tools</code>.
          Execution rows (simulated tool runs) can activate an edge. Pause/resume is not offered
          because no backend runtime orchestration or agent pause API exists.
        </span>
      }
    >
      {agentsError && agents.length === 0 ? (
        <DashError testId="agent-network-error" message={agentsError} onRetry={onRefresh} />
      ) : agentsLoading && agents.length === 0 ? (
        <LoadingPulse label="Loading registered agents…" />
      ) : agents.length === 0 ? (
        <DashEmpty
          testId="agent-network-empty"
          icon={Bot}
          title="No agents configured"
          description="The control network plots real registered agents only. Create an agent configuration in the Agents workspace; orchestration, task assignment and pause/resume are not implemented yet, so agents are configuration records until a runtime exists."
          action={
            <Link
              href="/agents"
              className="inline-flex items-center gap-1.5 rounded-md border border-viz-purple/40 bg-viz-purple/10 px-3 py-1.5 text-xs font-medium text-viz-purple transition-colors hover:bg-viz-purple/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-purple/60"
            >
              Open Agents workspace
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {agentsError && (
            <div className="rounded-lg border border-viz-orange/30 bg-viz-orange/[0.07] px-3 py-2 text-[11px] text-viz-orange">
              Refresh failed: {agentsError}. Showing the last loaded agent registry.
            </div>
          )}

          <div
            ref={wrapRef}
            className="relative h-[340px] overflow-hidden rounded-xl border border-white/[0.07] bg-[radial-gradient(70%_80%_at_50%_50%,rgba(50,32,92,0.22),rgba(4,7,12,0.7)_76%)]"
          >
            <canvas
              ref={canvasRef}
              data-testid="agent-network-canvas"
              className="h-full w-full touch-none"
              style={{ width: "100%", height: "100%", cursor: "grab" }}
              role="img"
              aria-label={`Agent control network with ${visibleAgents.length} visible configured agents and ${tools.length} registered tools`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onPointerLeave={() => setHovered(null)}
            />

            {/* Zoom controls */}
            <div className="absolute right-3 top-3 flex flex-col gap-1">
              <button
                type="button"
                onClick={() => setScale((s) => Math.min(2.4, Math.round((s + 0.2) * 10) / 10))}
                aria-label="Zoom agent network in"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.1] bg-[#04070c]/80 text-text-primary backdrop-blur hover:border-viz-purple/50 hover:text-viz-purple focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-purple/60"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => setScale((s) => Math.max(0.55, Math.round((s - 0.2) * 10) / 10))}
                aria-label="Zoom agent network out"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.1] bg-[#04070c]/80 text-text-primary backdrop-blur hover:border-viz-purple/50 hover:text-viz-purple focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-purple/60"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden />
              </button>
              <button
                type="button"
                onClick={resetView}
                aria-label="Reset agent network view"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.1] bg-[#04070c]/80 text-text-secondary backdrop-blur hover:border-viz-purple/50 hover:text-viz-purple focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-purple/60"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>

            {/* Legend */}
            <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-white/[0.07] bg-[#04070c]/75 px-2.5 py-1.5 font-mono text-[9.5px] text-text-muted backdrop-blur">
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-viz-cyan" /> core</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-viz-purple" /> agent enabled</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-slate-500" /> agent disabled</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-viz-orange" /> tool</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-viz-green" /> active run</span>
            </div>

            {/* Hover tooltip */}
            {hovered && (
              <div
                className="pointer-events-none absolute z-10 max-w-[220px] -translate-x-1/2 -translate-y-full rounded-lg border border-white/[0.12] bg-[#04070c]/95 px-2.5 py-2 text-left shadow-xl backdrop-blur"
                style={{ left: `${hovered.x}px`, top: `${Math.max(12, hovered.y - hovered.radius - 8)}px` }}
              >
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-text-primary">
                  {hovered.kind === "core" ? (
                    <Crown className="h-3 w-3 text-viz-cyan" aria-hidden />
                  ) : hovered.kind === "tool" ? (
                    <Wrench className="h-3 w-3 text-viz-orange" aria-hidden />
                  ) : (
                    <Bot className="h-3 w-3 text-viz-purple" aria-hidden />
                  )}
                  {hovered.label}
                </p>
                <p className="mt-0.5 text-[10px] text-text-secondary">{hovered.sublabel}</p>
                {hovered.agent && (
                  <p className="mt-1 font-mono text-[9.5px] text-text-muted">
                    click to open agent drawer
                  </p>
                )}
              </div>
            )}

            {visibleAgents.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#04070c]/70 p-4 text-center text-xs text-text-secondary backdrop-blur-[2px]">
                <div>
                  <Filter className="mx-auto mb-2 h-4 w-4 text-text-muted" aria-hidden />
                  No {filter} agents in the registry.
                  <button
                    type="button"
                    onClick={() => setFilter("all")}
                    className="ml-2 text-viz-purple underline"
                  >
                    Show all
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Accessible agent list + recorded executions summary */}
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
                Registered agents (open drawer)
              </p>
              <ul className="mt-2 space-y-1.5" data-testid="agent-list">
                {agents.map((agent) => (
                  <li key={agent.id}>
                    <button
                      type="button"
                      data-testid={`agent-row-${agent.id}`}
                      onClick={() => onSelectAgent(agent)}
                      className="flex w-full items-center justify-between gap-2 rounded-md border border-white/[0.05] bg-black/20 px-2.5 py-1.5 text-left text-[11px] transition-colors hover:border-viz-purple/35 hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-purple/55"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-text-primary">{agent.name}</span>
                        <span className="block truncate font-mono text-[10px] text-text-muted">
                          {agent.permission_profile} · model {agent.model || "not set"} · {agent.allowed_tools.length} allowed tool{agent.allowed_tools.length === 1 ? "" : "s"}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em]",
                          agent.is_enabled
                            ? "border-viz-green/30 bg-viz-green/10 text-viz-green"
                            : "border-slate-500/30 bg-slate-500/10 text-slate-400"
                        )}
                      >
                        {agent.is_enabled ? "enabled" : "disabled"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
                Recorded execution state
              </p>
              <dl className="mt-2 space-y-1.5 text-[11px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-text-secondary">Orchestration engine</dt>
                  <dd className="font-mono text-viz-orange">{overview?.agents.orchestration_engine ? "available" : "not implemented"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-text-secondary">Agent activity logs</dt>
                  <dd className="font-mono text-text-primary">{overview?.agents.activity_logs ?? "—"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-text-secondary">Tool runs (simulated)</dt>
                  <dd className="font-mono text-text-primary">{toolExecutions.length}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-text-secondary">Tool execution safety</dt>
                  <dd className="font-mono text-viz-orange">simulated only</dd>
                </div>
              </dl>
              <div className="mt-2.5 border-t border-white/[0.06] pt-2.5">
                <SourceChip source="api/agents" updatedAt={overview?.generated_at} />
              </div>
            </div>
          </div>
        </div>
      )}
    </DashPanel>
  );
}
