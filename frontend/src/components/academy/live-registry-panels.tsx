"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Search,
  ShieldAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  listCapabilityAgents,
  listCapabilitySkills,
  listCapabilityTools,
  type CapabilityAgentMapping,
  type CapabilityHealthStatus,
  type CapabilitySkill,
  type CapabilityTool,
} from "@/lib/capabilities";
import { fetchJson } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { LiveWidgetKind } from "@/lib/academy/types";

function healthBadgeVariant(
  status: string
): "success" | "warning" | "destructive" | "secondary" {
  if (status === "operational") return "success";
  if (status === "missing_dependency") return "warning";
  if (status === "not_installed" || status === "unsupported") return "secondary";
  if (status === "failed_health_check" || status === "disabled") return "destructive";
  return "secondary";
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "Request failed.";
}

function PanelStatus({
  loading,
  error,
  onRetry,
}: {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-graphite/60 px-4 py-6 text-xs text-text-muted">
        <RefreshCw className="h-4 w-4 animate-spin" aria-hidden />
        Loading live registry data from the local backend...
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-disconnected/30 bg-status-disconnected/5 px-4 py-4 text-xs text-status-disconnected">
        <span className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4" aria-hidden />
          Could not load live registry data: {error}
        </span>
        <Button size="sm" variant="secondary" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  }
  return null;
}

const ROLE_DESCRIPTIONS: Record<string, string> = {
  "osint-analyst":
    "Passive OSINT collection and enrichment from public sources; cites sources and timestamps.",
  "network-investigator":
    "Network inventory, DNS and traffic investigation within authorised scope.",
  "web-security-analyst":
    "Web configuration, header and TLS security review; active testing needs authorisation and approval.",
  "code-security-auditor":
    "Static analysis, secrets and dependency auditing with file/line evidence.",
  "threat-intelligence-analyst":
    "IOC enrichment and threat-intelligence correlation with provider, verdict and confidence.",
  "forensics-analyst":
    "File, log and timeline forensic triage on copies; never execute unknown samples on the host.",
  developer:
    "Day-to-day coding, debugging and testing inside the workspace.",
  "devops-engineer":
    "Cloud, container and infrastructure configuration work with approval for changes.",
  "qa-engineer":
    "Test execution, regression checks and verbatim defect reporting.",
  "ai-engineer":
    "Model/provider configuration and RAG/embedding operations.",
  "general-assistant":
    "Foundation tasks: files, git, logs, documents, and lightweight API lookups.",
  "security-orchestrator":
    "Cross-domain security investigation planning and independent result verification.",
};

export function LiveToolsPanel() {
  const [tools, setTools] = useState<CapabilityTool[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [healthFilter, setHealthFilter] = useState<string>("all");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await listCapabilityTools();
      setTools(result.tools);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const tool of tools) {
      map[tool.health_status] = (map[tool.health_status] ?? 0) + 1;
    }
    return map;
  }, [tools]);

  const statuses = useMemo(
    () => Array.from(new Set(tools.map((tool) => tool.health_status))).sort(),
    [tools]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tools.filter((tool) => {
      if (healthFilter !== "all" && tool.health_status !== healthFilter) {
        return false;
      }
      if (!q) return true;
      return (
        tool.id.toLowerCase().includes(q) ||
        tool.name.toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q)
      );
    });
  }, [tools, query, healthFilter]);

  return (
    <section
      className="my-6 overflow-hidden rounded-xl border border-border bg-graphite/80"
      data-testid="academy-live-tools"
      aria-label="Live tools registry"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-viz-orange">
            Live capability registry
          </p>
          <h3 className="mt-1 text-base font-semibold text-text-primary">
            All tools and their real health status
          </h3>
          <p className="mt-1 text-xs text-text-muted">
            {tools.length} tools returned by GET /api/capabilities/tools. Nothing
            here is auto-installed or simulated.
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void load()}
          disabled={loading}
          data-testid="academy-tools-refresh"
        >
          <RefreshCw
            className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")}
            aria-hidden
          />
          Refresh
        </Button>
      </div>

      {!loading && !error && tools.length > 0 && (
        <div className="flex flex-wrap gap-2 border-b border-border/70 px-5 py-3">
          {statuses.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() =>
                setHealthFilter((prev) => (prev === status ? "all" : status))
              }
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                healthFilter === status
                  ? "border-neon-green/50 bg-neon-green/10 text-neon-green"
                  : "border-border bg-surface text-text-secondary hover:border-border-hover"
              )}
            >
              {status.replaceAll("_", " ")}: {counts[status] ?? 0}
            </button>
          ))}
          {healthFilter !== "all" && (
            <button
              type="button"
              onClick={() => setHealthFilter("all")}
              className="rounded-full border border-border px-2.5 py-1 text-[11px] text-text-muted hover:text-text-primary"
            >
              Clear status filter
            </button>
          )}
        </div>
      )}

      <div className="px-5 py-4">
        <PanelStatus loading={loading} error={error} onRetry={() => void load()} />
        {!loading && !error && (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
                  aria-hidden
                />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Filter tools by id, name, category, description..."
                  className="h-9 pl-9 text-xs"
                  aria-label="Filter tools"
                  data-testid="academy-tools-filter"
                />
              </div>
              <span className="text-[11px] text-text-muted">
                Showing {filtered.length} of {tools.length}
              </span>
            </div>

            <div className="max-h-[460px] overflow-auto rounded-lg border border-border">
              <table className="w-full min-w-[860px] border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 bg-surface text-[10px] uppercase tracking-wider text-text-muted">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Tool</th>
                    <th className="px-3 py-2 font-semibold">Category</th>
                    <th className="px-3 py-2 font-semibold">Adapter</th>
                    <th className="px-3 py-2 font-semibold">Health status</th>
                    <th className="px-3 py-2 font-semibold">Approval</th>
                    <th className="px-3 py-2 font-semibold">Risk</th>
                    <th className="px-3 py-2 font-semibold">Description</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((tool) => (
                    <tr
                      key={tool.id}
                      data-testid={`academy-tool-row-${tool.id}`}
                      data-health={tool.health_status}
                      className="border-t border-border/60 align-top hover:bg-surface/60"
                    >
                      <td className="px-3 py-2">
                        <p className="font-medium text-text-primary">{tool.name}</p>
                        <code className="text-[10px] text-text-muted">
                          {tool.id}
                        </code>
                      </td>
                      <td className="px-3 py-2 text-text-secondary">
                        {tool.category}
                      </td>
                      <td className="px-3 py-2 text-text-secondary">
                        {tool.adapter_kind}
                      </td>
                      <td className="px-3 py-2">
                        <Badge
                          variant={healthBadgeVariant(tool.health_status)}
                          className="whitespace-nowrap text-[9px]"
                        >
                          {tool.health_status.replaceAll("_", " ")}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-text-secondary">
                        {tool.requires_approval ? "Required" : "Not required"}
                      </td>
                      <td className="px-3 py-2 text-text-secondary">
                        {tool.risk}
                      </td>
                      <td className="max-w-[340px] px-3 py-2 text-text-secondary">
                        {tool.description}
                      </td>
                    </tr>
                  ))}
                  {filtered.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-3 py-6 text-center text-text-muted"
                      >
                        No tools match this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] text-text-muted">
              Verified snapshot summary: 27 operational, 46 not_installed, 16
              unsupported, 1 missing_dependency (dnsx). The counts above are
              computed from the live response, which may change after a health
              refresh.
            </p>
          </>
        )}
      </div>
    </section>
  );
}

function skillState(skill: CapabilitySkill): "operational" | "blocked" | "pending" {
  if (skill.operational) return "operational";
  const workflow = skill.workflow;
  const hasWorkflow =
    Array.isArray(workflow)
      ? workflow.length > 0
      : Boolean(workflow && typeof workflow === "object");
  return hasWorkflow ? "blocked" : "pending";
}

export function LiveSkillsPanel() {
  const [skills, setSkills] = useState<CapabilitySkill[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<
    "all" | "operational" | "blocked" | "pending"
  >("all");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await listCapabilitySkills();
      setSkills(result.skills);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const counts = useMemo(() => {
    const base = { operational: 0, blocked: 0, pending: 0 };
    for (const skill of skills) {
      base[skillState(skill)] += 1;
    }
    return base;
  }, [skills]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return skills.filter((skill) => {
      const state = skillState(skill);
      if (stateFilter !== "all" && state !== stateFilter) return false;
      if (!q) return true;
      return (
        skill.id.toLowerCase().includes(q) ||
        skill.name.toLowerCase().includes(q) ||
        skill.category.toLowerCase().includes(q) ||
        skill.description.toLowerCase().includes(q)
      );
    });
  }, [skills, query, stateFilter]);

  return (
    <section
      className="my-6 overflow-hidden rounded-xl border border-border bg-graphite/80"
      data-testid="academy-live-skills"
      aria-label="Live skills registry"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-viz-purple">
            Live capability registry
          </p>
          <h3 className="mt-1 text-base font-semibold text-text-primary">
            All skills: operational, blocked, and pending
          </h3>
          <p className="mt-1 text-xs text-text-muted">
            {skills.length} skills returned by GET /api/capabilities/skills.
            Pending skills have no wired workflow and return 409 skill_not_wired.
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void load()}
          disabled={loading}
          data-testid="academy-skills-refresh"
        >
          <RefreshCw
            className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")}
            aria-hidden
          />
          Refresh
        </Button>
      </div>

      {!loading && !error && skills.length > 0 && (
        <div className="flex flex-wrap gap-2 border-b border-border/70 px-5 py-3">
          {(
            [
              ["all", "All", skills.length],
              ["operational", "Operational", counts.operational],
              ["blocked", "Wired but blocked", counts.blocked],
              ["pending", "Pending", counts.pending],
            ] as const
          ).map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              onClick={() => setStateFilter(value)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                stateFilter === value
                  ? "border-neon-green/50 bg-neon-green/10 text-neon-green"
                  : "border-border bg-surface text-text-secondary hover:border-border-hover"
              )}
              data-testid={`academy-skills-filter-${value}`}
            >
              {label}: {count}
            </button>
          ))}
        </div>
      )}

      <div className="px-5 py-4">
        <PanelStatus loading={loading} error={error} onRetry={() => void load()} />
        {!loading && !error && (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
                  aria-hidden
                />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Filter skills by id, name, category..."
                  className="h-9 pl-9 text-xs"
                  aria-label="Filter skills"
                  data-testid="academy-skills-search"
                />
              </div>
              <span className="text-[11px] text-text-muted">
                Showing {filtered.length} of {skills.length}
              </span>
            </div>

            <div className="max-h-[460px] overflow-auto rounded-lg border border-border">
              <table className="w-full min-w-[840px] border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 bg-surface text-[10px] uppercase tracking-wider text-text-muted">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Skill</th>
                    <th className="px-3 py-2 font-semibold">Category</th>
                    <th className="px-3 py-2 font-semibold">State</th>
                    <th className="px-3 py-2 font-semibold">Required tools</th>
                    <th className="px-3 py-2 font-semibold">Missing tools</th>
                    <th className="px-3 py-2 font-semibold">Description</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((skill) => {
                    const state = skillState(skill);
                    return (
                      <tr
                        key={skill.id}
                        data-testid={`academy-skill-row-${skill.id}`}
                        data-state={state}
                        className="border-t border-border/60 align-top hover:bg-surface/60"
                      >
                        <td className="px-3 py-2">
                          <p className="font-medium text-text-primary">
                            {skill.name}
                          </p>
                          <code className="text-[10px] text-text-muted">
                            {skill.id}
                          </code>
                        </td>
                        <td className="px-3 py-2 text-text-secondary">
                          {skill.category}
                        </td>
                        <td className="px-3 py-2">
                          <Badge
                            variant={
                              state === "operational"
                                ? "success"
                                : state === "blocked"
                                  ? "warning"
                                  : "secondary"
                            }
                            className="whitespace-nowrap text-[9px]"
                          >
                            {state === "blocked" ? "blocked" : state}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 font-mono text-[10px] text-text-secondary">
                          {skill.required_tools.length > 0
                            ? skill.required_tools.join(", ")
                            : "-"}
                        </td>
                        <td className="px-3 py-2 font-mono text-[10px] text-viz-orange">
                          {skill.missing_tools.length > 0
                            ? skill.missing_tools.join(", ")
                            : "-"}
                        </td>
                        <td className="max-w-[330px] px-3 py-2 text-text-secondary">
                          {skill.description}
                        </td>
                      </tr>
                    );
                  })}
                  {filtered.length === 0 && (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-3 py-6 text-center text-text-muted"
                      >
                        No skills match this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] text-text-muted">
              Verified snapshot summary: 9 operational, 1 wired but blocked
              (document-metadata-analysis, missing exiftool), 90 pending. The
              live counts above are computed from the current API response.
            </p>
          </>
        )}
      </div>
    </section>
  );
}

interface ToolStatusMap {
  [id: string]: CapabilityHealthStatus;
}

interface SkillStateMap {
  [id: string]: "operational" | "blocked" | "pending";
}

export function LiveAgentsPanel() {
  const [agents, setAgents] = useState<CapabilityAgentMapping[]>([]);
  const [toolStatus, setToolStatus] = useState<ToolStatusMap>({});
  const [skillStateMap, setSkillStateMap] = useState<SkillStateMap>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [agentRes, toolRes, skillRes] = await Promise.all([
        listCapabilityAgents(),
        listCapabilityTools(),
        listCapabilitySkills(),
      ]);
      const toolMap: ToolStatusMap = {};
      for (const tool of toolRes.tools) toolMap[tool.id] = tool.health_status;
      const skillMap: SkillStateMap = {};
      for (const skill of skillRes.skills) skillMap[skill.id] = skillState(skill);
      setAgents(agentRes.agents);
      setToolStatus(toolMap);
      setSkillStateMap(skillMap);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return agents;
    return agents.filter(
      (agent) =>
        agent.role.toLowerCase().includes(q) ||
        agent.name.toLowerCase().includes(q) ||
        (ROLE_DESCRIPTIONS[agent.role] ?? "").toLowerCase().includes(q)
    );
  }, [agents, query]);

  return (
    <section
      className="my-6 overflow-hidden rounded-xl border border-border bg-graphite/80"
      data-testid="academy-live-agents"
      aria-label="Live agents registry"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-viz-cyan">
            Live agent role mappings
          </p>
          <h3 className="mt-1 text-base font-semibold text-text-primary">
            All {agents.length || 12} agent roles with live tool and skill grants
          </h3>
          <p className="mt-1 text-xs text-text-muted">
            Source: GET /api/capabilities/agents, cross-referenced with live
            tool health and skill operational states. A grant does not make an
            unavailable tool or pending skill executable.
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void load()}
          disabled={loading}
        >
          <RefreshCw
            className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")}
            aria-hidden
          />
          Refresh
        </Button>
      </div>
      <div className="px-5 py-4">
        <PanelStatus loading={loading} error={error} onRetry={() => void load()} />
        {!loading && !error && (
          <>
            <div className="relative mb-4 max-w-md">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
                aria-hidden
              />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter agent roles..."
                className="h-9 pl-9 text-xs"
                aria-label="Filter agent roles"
              />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              {filtered.map((agent) => {
                const description =
                  ROLE_DESCRIPTIONS[agent.role] ??
                  "Specialist workspace role with granted tools and skills.";
                const operationalTools = agent.tools.filter(
                  (id) => toolStatus[id] === "operational"
                ).length;
                const operationalSkills = agent.skills.filter(
                  (id) => skillStateMap[id] === "operational"
                ).length;
                return (
                  <article
                    key={agent.role}
                    data-testid={`academy-agent-row-${agent.role}`}
                    className="rounded-lg border border-border bg-surface/70 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-semibold text-text-primary">
                          {agent.name || agent.role}
                        </h4>
                        <code className="text-[10px] text-text-muted">
                          {agent.role} · agent_db_id {agent.agent_db_id ?? "-"}
                        </code>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant="secondary" className="text-[9px]">
                          {agent.tools.length} tools
                        </Badge>
                        <Badge variant="secondary" className="text-[9px]">
                          {agent.skills.length} skills
                        </Badge>
                      </div>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-text-secondary">
                      {description}
                    </p>
                    <p className="mt-2 text-[10px] text-text-muted">
                      Operational grants right now: {operationalTools} of{" "}
                      {agent.tools.length} tools, {operationalSkills} of{" "}
                      {agent.skills.length} skills.
                    </p>

                    <div className="mt-3 space-y-2">
                      <div>
                        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                          Tools
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {agent.tools.map((toolId) => {
                            const status = toolStatus[toolId] ?? "unknown";
                            const operational = status === "operational";
                            return (
                              <span
                                key={toolId}
                                title={`${toolId}: ${status}`}
                                className={cn(
                                  "rounded border px-1.5 py-0.5 font-mono text-[9px]",
                                  operational
                                    ? "border-neon-green/25 bg-neon-green/5 text-neon-green"
                                    : "border-border bg-graphite text-text-muted"
                                )}
                              >
                                {toolId}
                                {!operational && (
                                  <span className="ml-1 opacity-75">
                                    ({status.replaceAll("_", " ")})
                                  </span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                          Skills
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {agent.skills.map((skillId) => {
                            const state = skillStateMap[skillId] ?? "pending";
                            return (
                              <span
                                key={skillId}
                                title={`${skillId}: ${state}`}
                                className={cn(
                                  "rounded border px-1.5 py-0.5 font-mono text-[9px]",
                                  state === "operational"
                                    ? "border-neon-green/25 bg-neon-green/5 text-neon-green"
                                    : state === "blocked"
                                      ? "border-viz-orange/25 bg-viz-orange/5 text-viz-orange"
                                      : "border-border bg-graphite text-text-muted"
                                )}
                              >
                                {skillId}
                                {state !== "operational" && (
                                  <span className="ml-1 opacity-75">
                                    ({state})
                                  </span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
              {filtered.length === 0 && (
                <p className="text-xs text-text-muted">
                  No agent roles match this filter.
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

interface ArtexStatusResponse {
  enabled?: boolean;
  base_url?: string;
  vendored_present?: boolean;
  license?: string;
  vendored?: {
    present?: boolean;
    path?: string;
    license?: string;
  };
  source_commit?: string;
  service?: {
    reachable?: boolean;
    health?: unknown;
    ready?: unknown;
    error?: string;
  };
  [key: string]: unknown;
}

interface ArtexCapability {
  capability: string;
  classification: string;
  notes?: string;
}

interface ArtexCapabilitiesResponse {
  total?: number;
  classification_counts?: Record<string, number>;
  capabilities?: ArtexCapability[];
}

const CLASS_NAMES: Record<string, string> = {
  A: "Directly reusable",
  B: "Adaptable with adapter",
  C: "Separate service",
  D: "Already exists in ELEVYN (do not duplicate)",
  E: "Incompatible / manual only",
  F: "Requires additional infrastructure",
  G: "Requires security redesign",
};

export function LiveArtexPanel() {
  const [status, setStatus] = useState<ArtexStatusResponse | null>(null);
  const [caps, setCaps] = useState<ArtexCapabilitiesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statusRes, capsRes] = await Promise.all([
        fetchJson<ArtexStatusResponse>("/api/artex/status"),
        fetchJson<ArtexCapabilitiesResponse>("/api/artex/capabilities"),
      ]);
      setStatus(statusRes);
      setCaps(capsRes);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const reachable = status?.service?.reachable === true;
  const enabled = status?.enabled === true;

  return (
    <section
      className="my-6 overflow-hidden rounded-xl border border-border bg-graphite/80"
      data-testid="academy-live-artex"
      aria-label="Live ARTEX status and capability matrix"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-viz-orange">
            Live ARTEX integration status
          </p>
          <h3 className="mt-1 text-base font-semibold text-text-primary">
            Service status and 30-capability classification matrix
          </h3>
          <p className="mt-1 text-xs text-text-muted">
            Source: GET /api/artex/status and GET /api/artex/capabilities.
            Reachability does not imply authenticated UI verification.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw
              className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")}
              aria-hidden
            />
            Refresh
          </Button>
          <a
            href="/artex"
            className="inline-flex h-8 items-center gap-1 rounded border border-border bg-surface px-2.5 text-xs text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary"
          >
            Open workspace
            <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        </div>
      </div>
      <div className="px-5 py-4">
        <PanelStatus loading={loading} error={error} onRetry={() => void load()} />
        {!loading && !error && status && caps && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-border bg-surface/70 p-3">
                <p className="text-[10px] uppercase tracking-wider text-text-muted">
                  Integration enabled
                </p>
                <p
                  className={cn(
                    "mt-1 flex items-center gap-1.5 text-sm font-semibold",
                    enabled ? "text-neon-green" : "text-status-warning"
                  )}
                >
                  {enabled ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden />
                  ) : (
                    <AlertTriangle className="h-4 w-4" aria-hidden />
                  )}
                  {enabled ? "Enabled" : "Disabled"}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface/70 p-3">
                <p className="text-[10px] uppercase tracking-wider text-text-muted">
                  Service reachable
                </p>
                <p
                  className={cn(
                    "mt-1 flex items-center gap-1.5 text-sm font-semibold",
                    reachable ? "text-neon-green" : "text-status-warning"
                  )}
                >
                  {reachable ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden />
                  ) : (
                    <ShieldAlert className="h-4 w-4" aria-hidden />
                  )}
                  {reachable ? "Reachable" : "Unreachable / unknown"}
                </p>
                <p className="mt-0.5 truncate font-mono text-[10px] text-text-muted">
                  {status.base_url ?? "base_url not reported"}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface/70 p-3">
                <p className="text-[10px] uppercase tracking-wider text-text-muted">
                  Vendored source
                </p>
                <p className="mt-1 text-sm font-semibold text-text-primary">
                  {(status.vendored_present ?? status.vendored?.present)
                    ? "Present"
                    : "Not detected"}
                </p>
                <p className="mt-0.5 truncate font-mono text-[10px] text-text-muted">
                  {status.license ??
                    status.vendored?.license ??
                    "license not reported"}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface/70 p-3">
                <p className="text-[10px] uppercase tracking-wider text-text-muted">
                  Capabilities classified
                </p>
                <p className="mt-1 text-sm font-semibold text-text-primary">
                  {caps.total ?? caps.capabilities?.length ?? 0}
                </p>
                <p className="mt-0.5 truncate font-mono text-[10px] text-text-muted">
                  commit {(status.source_commit ?? "unknown").slice(0, 12)}
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {Object.entries(caps.classification_counts ?? {})
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([cls, count]) => (
                  <span
                    key={cls}
                    title={CLASS_NAMES[cls] ?? "Classification"}
                    className="rounded-full border border-viz-orange/25 bg-viz-orange/5 px-2.5 py-1 text-[11px] text-viz-orange"
                  >
                    {cls}: {count} · {CLASS_NAMES[cls] ?? "Other"}
                  </span>
                ))}
            </div>

            <div className="mt-4 max-h-[340px] overflow-auto rounded-lg border border-border">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 bg-surface text-[10px] uppercase tracking-wider text-text-muted">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Class</th>
                    <th className="px-3 py-2 font-semibold">Capability</th>
                    <th className="px-3 py-2 font-semibold">Integration notes</th>
                  </tr>
                </thead>
                <tbody>
                  {(caps.capabilities ?? []).map((cap) => (
                    <tr
                      key={`${cap.classification}-${cap.capability}`}
                      className="border-t border-border/60 align-top"
                    >
                      <td className="px-3 py-2 font-mono font-semibold text-viz-orange">
                        {cap.classification}
                      </td>
                      <td className="px-3 py-2 font-medium text-text-primary">
                        {cap.capability}
                      </td>
                      <td className="px-3 py-2 text-text-secondary">
                        {cap.notes ?? "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] text-text-muted">
              Unverified here: authenticated ARTEX UI flows inside the iframe,
              native Go tests (no Go toolchain installed), and optional class
              F/G capabilities (Ghidra, Android, JEPA, web search).
            </p>
          </>
        )}
      </div>
    </section>
  );
}

export function LiveRegistryPanel({ widget }: { widget: LiveWidgetKind }) {
  if (widget === "tools") return <LiveToolsPanel />;
  if (widget === "skills") return <LiveSkillsPanel />;
  if (widget === "agents") return <LiveAgentsPanel />;
  return <LiveArtexPanel />;
}
