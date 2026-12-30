"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AlertCircle, Play, Search, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import {
  executeCapabilitySkill,
  listCapabilityAgents,
  listCapabilitySkills,
  type CapabilityAgentMapping,
  type CapabilityExecution,
  type CapabilitySkill,
} from "@/lib/capabilities";

type BadgeVariant = "default" | "secondary" | "success" | "warning" | "destructive";

const SELECT_CLASS =
  "h-10 w-full rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green sm:w-auto";

function difficultyVariant(difficulty: string): BadgeVariant {
  const value = difficulty.trim().toLowerCase();
  if (value.includes("beginner") || value.includes("basic") || value === "low" || value.includes("easy")) {
    return "success";
  }
  if (value.includes("expert") || value.includes("advanced")) return "destructive";
  if (value.includes("intermediate") || value.includes("medium")) return "warning";
  return "secondary";
}

function riskVariant(risk: string): BadgeVariant {
  const value = risk.trim().toLowerCase();
  if (!value || value === "low" || value === "none") return "success";
  if (value === "medium") return "warning";
  if (value === "high" || value === "critical") return "destructive";
  return "secondary";
}

function executionVariant(status: string): BadgeVariant {
  const value = status.trim().toLowerCase();
  if (value === "completed" || value === "success" || value === "succeeded") return "success";
  if (value === "failed" || value === "error" || value === "timeout") return "destructive";
  if (value === "awaiting_approval" || value === "pending" || value === "running") return "warning";
  return "secondary";
}

function humanize(value: string): string {
  const spaced = value.replace(/_/g, " ").trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : "—";
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n… [truncated ${text.length - maxChars} chars]`;
}

function stepToText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const titleKeys = ["title", "name", "step", "action", "task", "label"];
    const detailKeys = ["description", "instruction", "instructions", "text", "detail"];
    const pick = (keys: string[]): string | null => {
      for (const key of keys) {
        const entry = record[key];
        if (typeof entry === "string" && entry.trim()) return entry.trim();
      }
      return null;
    };
    const title = pick(titleKeys);
    const detail = pick(detailKeys);
    if (title && detail && title !== detail) return `${title} — ${detail}`;
    if (title) return title;
    if (detail) return detail;
    try {
      return JSON.stringify(value);
    } catch {
      return "";
    }
  }
  return "";
}

/** Extract readable workflow steps from the loosely-typed workflow field. */
function workflowSteps(workflow: unknown): string[] {
  if (Array.isArray(workflow)) {
    return workflow.map(stepToText).filter((step) => step.trim().length > 0);
  }
  if (workflow && typeof workflow === "object") {
    const record = workflow as Record<string, unknown>;
    for (const key of ["steps", "workflow", "actions", "phases", "items"]) {
      const candidate = record[key];
      if (Array.isArray(candidate)) {
        const steps = candidate
          .map(stepToText)
          .filter((step) => step.trim().length > 0);
        if (steps.length > 0) return steps;
      }
      if (typeof candidate === "string" && candidate.trim()) return [candidate];
    }
  }
  return [];
}

function isFileSkill(skill: CapabilitySkill): boolean {
  if (skill.required_tools.includes("file-info")) return true;
  const required = skill.input_schema.required;
  if (Array.isArray(required) && required.includes("path")) return true;
  return /file/i.test(`${skill.id} ${skill.category} ${skill.name}`);
}

function DetailField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-text-muted">
        {label}
      </p>
      <div className="text-xs text-text-primary">{children}</div>
    </div>
  );
}

export function CapabilitySkillsPanel() {
  const [skills, setSkills] = useState<CapabilitySkill[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [operationalOnly, setOperationalOnly] = useState(false);

  const [selectedSkill, setSelectedSkill] = useState<CapabilitySkill | null>(null);

  const [executeSkill, setExecuteSkill] = useState<CapabilitySkill | null>(null);
  const [targetInput, setTargetInput] = useState("");
  const [executing, setExecuting] = useState(false);
  const [execError, setExecError] = useState<string | null>(null);
  const [execResult, setExecResult] = useState<CapabilityExecution | null>(null);

  const [agents, setAgents] = useState<CapabilityAgentMapping[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(true);
  const [agentsError, setAgentsError] = useState<string | null>(null);

  const loadSeq = useRef(0);

  const loadSkills = useCallback(async (): Promise<void> => {
    const seq = ++loadSeq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await listCapabilitySkills({
        category: category || undefined,
        q: search.trim() || undefined,
      });
      if (seq !== loadSeq.current) return;
      setSkills(res.skills);
      setTotal(res.total);
      setCategories((prev) => {
        const next = new Set(prev);
        res.skills.forEach((skill) => {
          if (skill.category) next.add(skill.category);
        });
        return [...next].sort();
      });
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setError(err instanceof Error ? err.message : "Failed to load capability skills");
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [category, search]);

  const loadAgents = useCallback(async (): Promise<void> => {
    setAgentsLoading(true);
    setAgentsError(null);
    try {
      const res = await listCapabilityAgents();
      setAgents(res.agents);
    } catch (err) {
      setAgentsError(
        err instanceof Error ? err.message : "Failed to load agent mappings"
      );
    } finally {
      setAgentsLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadSkills();
    }, search ? 300 : 0);
    return () => clearTimeout(id);
  }, [loadSkills, search]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadAgents();
    }, 0);
    return () => clearTimeout(id);
  }, [loadAgents]);

  const visibleSkills = operationalOnly
    ? skills.filter((skill) => skill.operational)
    : skills;
  const operationalCount = skills.filter((skill) => skill.operational).length;

  const openExecute = (skill: CapabilitySkill) => {
    setExecuteSkill(skill);
    setTargetInput("");
    setExecError(null);
    setExecResult(null);
  };

  const closeExecute = () => {
    setExecuteSkill(null);
    setExecError(null);
    setExecResult(null);
  };

  const executeIsFile = executeSkill ? isFileSkill(executeSkill) : false;

  const runExecute = async () => {
    if (!executeSkill || executing) return;
    setExecuting(true);
    setExecError(null);
    const value = targetInput.trim();
    try {
      const result = await executeCapabilitySkill(executeSkill.id, {
        inputs: executeIsFile
          ? value
            ? { path: value }
            : {}
          : value
            ? { target: value }
            : {},
      });
      setExecResult(result);
    } catch (err) {
      setExecError(err instanceof Error ? err.message : "Execution failed");
    } finally {
      setExecuting(false);
    }
  };

  const workflowText =
    selectedSkill && typeof selectedSkill.workflow === "string" && selectedSkill.workflow.trim()
      ? selectedSkill.workflow
      : null;
  const steps = selectedSkill ? workflowSteps(selectedSkill.workflow) : [];

  return (
    <SectionCard
      title="Capability skills"
      description="Guided skills built on detected tools. A skill is operational only when all of its required tools are available."
      className="mb-6"
    >
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search skills…"
            aria-label="Search capability skills"
            className="h-10 pl-9"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Filter by category"
          className={SELECT_CLASS}
        >
          <option value="">All categories</option>
          {categories.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <label className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 text-xs text-text-secondary">
          <input
            type="checkbox"
            checked={operationalOnly}
            onChange={(e) => setOperationalOnly(e.target.checked)}
            className="h-4 w-4 rounded border-border accent-neon-green"
          />
          Operational only
        </label>
      </div>

      <p className="mb-4 text-xs text-text-muted">
        operational <span className="font-mono text-text-primary">{operationalCount}</span> · total{" "}
        <span className="font-mono text-text-primary">{total}</span>
      </p>

      {error && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-viz-red" />
          <p className="min-w-0 flex-1 text-xs text-viz-red">{error}</p>
          <Button variant="secondary" size="sm" onClick={() => void loadSkills()}>
            Retry
          </Button>
        </div>
      )}

      {loading && skills.length === 0 ? (
        <div className="flex min-h-[240px] flex-col items-center justify-center">
          <div className="mb-3 h-8 w-8 animate-spin rounded-full border-2 border-border/50 border-t-viz-cyan" />
          <p className="text-xs text-text-muted">Loading capability skills…</p>
        </div>
      ) : visibleSkills.length === 0 ? (
        <EmptyState
          title="No capability skills found"
          description={
            operationalOnly
              ? "No operational skills match the current filters. Turn off “Operational only” to see skills that still need setup."
              : "No skills match the current filters. Try clearing the search."
          }
          icon={Sparkles}
          accent="purple"
        />
      ) : (
        <div className="space-y-2">
          {visibleSkills.map((skill) => (
            <button
              key={skill.id}
              type="button"
              onClick={() => setSelectedSkill(skill)}
              className="block w-full rounded-lg border border-border bg-surface p-4 text-left transition-colors hover:border-border-hover"
            >
              <span className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border">
                  <Sparkles className="h-5 w-5 text-viz-purple" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-mono text-sm text-text-primary">
                      {skill.name}
                    </span>
                    {skill.category ? (
                      <Badge variant="secondary" className="px-2 py-1 text-[10px]">
                        {skill.category}
                      </Badge>
                    ) : null}
                    {skill.difficulty ? (
                      <Badge
                        variant={difficultyVariant(skill.difficulty)}
                        className="px-2 py-1 text-[10px]"
                      >
                        {skill.difficulty}
                      </Badge>
                    ) : null}
                    {skill.risk ? (
                      <Badge variant={riskVariant(skill.risk)} className="px-2 py-1 text-[10px]">
                        Risk: {skill.risk}
                      </Badge>
                    ) : null}
                    <Badge
                      variant={skill.operational ? "success" : "warning"}
                      className="px-2 py-1 text-[10px]"
                    >
                      {skill.operational ? "Operational" : "Needs setup"}
                    </Badge>
                  </span>
                  <span className="mt-1 block truncate text-[11px] text-text-muted">
                    {skill.description || "No description"}
                  </span>
                  {!skill.operational && skill.missing_tools.length > 0 ? (
                    <span className="mt-1 block truncate text-[11px] text-status-warning">
                      Missing: {skill.missing_tools.join(", ")}
                    </span>
                  ) : null}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="mt-6 border-t border-border/50 pt-4">
        <h4 className="mb-1 text-xs font-semibold text-text-primary">Agent assignments</h4>
        <p className="mb-3 text-[11px] text-text-muted">
          Which tools and skills each agent role is mapped to.
        </p>
        {agentsLoading ? (
          <p className="text-xs text-text-muted">Loading agent mappings…</p>
        ) : agentsError ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-viz-red">Agent mapping unavailable: {agentsError}</p>
            <Button variant="ghost" size="sm" onClick={() => void loadAgents()}>
              Retry
            </Button>
          </div>
        ) : agents.length === 0 ? (
          <p className="text-xs text-text-muted">No agent mappings reported.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[320px] text-left text-xs">
              <thead>
                <tr className="border-b border-border/60 text-[10px] uppercase tracking-wider text-text-muted">
                  <th className="px-3 py-2 font-medium">Role</th>
                  <th className="px-3 py-2 font-medium">Tools</th>
                  <th className="px-3 py-2 font-medium">Skills</th>
                </tr>
              </thead>
              <tbody>
                {agents.map((agent, index) => (
                  <tr
                    key={`${agent.role}-${agent.agent_db_id ?? index}`}
                    className="border-b border-border/40 last:border-0"
                  >
                    <td className="px-3 py-2 font-mono text-text-primary">
                      {agent.role || "—"}
                      {agent.agent_db_id !== null ? (
                        <span className="ml-2 text-text-muted">#{agent.agent_db_id}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 font-mono text-text-secondary">
                      {agent.tools.length}
                    </td>
                    <td className="px-3 py-2 font-mono text-text-secondary">
                      {agent.skills.length}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog
        open={selectedSkill !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedSkill(null);
        }}
        title={selectedSkill ? selectedSkill.name : "Skill details"}
        description={selectedSkill?.category || "Capability skill"}
      >
        {selectedSkill && (
          <div className="max-h-[70vh] overflow-y-auto pr-1">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant={selectedSkill.operational ? "success" : "warning"}
                  className="text-[10px]"
                >
                  {selectedSkill.operational ? "Operational" : "Needs setup"}
                </Badge>
                {selectedSkill.difficulty ? (
                  <Badge
                    variant={difficultyVariant(selectedSkill.difficulty)}
                    className="text-[10px]"
                  >
                    {selectedSkill.difficulty}
                  </Badge>
                ) : null}
                {selectedSkill.risk ? (
                  <Badge variant={riskVariant(selectedSkill.risk)} className="text-[10px]">
                    Risk: {selectedSkill.risk}
                  </Badge>
                ) : null}
                {selectedSkill.version ? (
                  <Badge variant="default" className="text-[10px]">
                    v{selectedSkill.version}
                  </Badge>
                ) : null}
                <Badge
                  variant={
                    selectedSkill.test_status === "passed"
                      ? "success"
                      : selectedSkill.test_status === "partial"
                        ? "warning"
                        : "secondary"
                  }
                  className="text-[10px]"
                >
                  Tests: {humanize(selectedSkill.test_status)}
                </Badge>
              </div>

              <p className="text-xs leading-relaxed text-text-secondary">
                {selectedSkill.description || "No description provided."}
              </p>

              <div>
                <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-text-muted">
                  Instructions
                </p>
                <p className="whitespace-pre-wrap break-words rounded-lg border border-border bg-surface p-3 text-xs leading-relaxed text-text-secondary">
                  {selectedSkill.instructions || "No instructions provided."}
                </p>
              </div>

              <DetailField label="Required tools">
                {selectedSkill.required_tools.length > 0 ? (
                  <span className="flex flex-wrap gap-1.5">
                    {selectedSkill.required_tools.map((tool) => (
                      <Badge
                        key={tool}
                        variant="secondary"
                        className="normal-case tracking-normal"
                      >
                        {tool}
                      </Badge>
                    ))}
                  </span>
                ) : (
                  "None listed"
                )}
              </DetailField>

              {!selectedSkill.operational && selectedSkill.missing_tools.length > 0 ? (
                <div className="rounded-lg border border-status-warning/30 bg-status-warning/5 p-3">
                  <p className="text-[11px] text-status-warning">
                    Missing tools: {selectedSkill.missing_tools.join(", ")}. Install them and
                    refresh tool detection before this skill can run.
                  </p>
                </div>
              ) : null}

              <DetailField label="Permissions">
                {selectedSkill.permissions.length > 0 ? (
                  <span className="flex flex-wrap gap-1.5">
                    {selectedSkill.permissions.map((permission) => (
                      <Badge
                        key={permission}
                        variant="default"
                        className="normal-case tracking-normal"
                      >
                        {permission}
                      </Badge>
                    ))}
                  </span>
                ) : (
                  "None listed"
                )}
              </DetailField>

              {selectedSkill.category ? (
                <DetailField label="Category">{selectedSkill.category}</DetailField>
              ) : null}
              <DetailField label="Timeout">{selectedSkill.timeout_seconds}s</DetailField>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-text-muted">
                    Input schema
                  </p>
                  <pre className="max-h-32 overflow-auto rounded-lg border border-border bg-black-deep p-2 font-mono text-[10px] text-text-secondary">
                    {JSON.stringify(selectedSkill.input_schema, null, 2)}
                  </pre>
                </div>
                <div>
                  <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-text-muted">
                    Output schema
                  </p>
                  <pre className="max-h-32 overflow-auto rounded-lg border border-border bg-black-deep p-2 font-mono text-[10px] text-text-secondary">
                    {JSON.stringify(selectedSkill.output_schema, null, 2)}
                  </pre>
                </div>
              </div>

              {selectedSkill.docs ? (
                <div>
                  <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-text-muted">
                    Documentation
                  </p>
                  <p className="whitespace-pre-wrap break-words rounded-lg border border-border bg-surface p-3 font-mono text-[11px] leading-relaxed text-text-secondary">
                    {selectedSkill.docs}
                  </p>
                </div>
              ) : null}

              {workflowText ? (
                <div>
                  <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-text-muted">
                    Workflow
                  </p>
                  <p className="whitespace-pre-wrap break-words rounded-lg border border-border bg-surface p-3 text-xs leading-relaxed text-text-secondary">
                    {workflowText}
                  </p>
                </div>
              ) : steps.length > 0 ? (
                <div>
                  <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-text-muted">
                    Workflow steps
                  </p>
                  <ol className="list-decimal space-y-1 pl-5">
                    {steps.map((step, index) => (
                      <li
                        key={index}
                        className="whitespace-pre-wrap break-words text-xs leading-relaxed text-text-secondary"
                      >
                        {step}
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => openExecute(selectedSkill)}
              >
                <Play className="mr-1.5 h-3.5 w-3.5" />
                Execute skill
              </Button>
              {!selectedSkill.operational ? (
                <span className="text-[11px] text-text-muted">
                  This skill needs setup
                  {selectedSkill.missing_tools.length > 0
                    ? ` (missing: ${selectedSkill.missing_tools.join(", ")})`
                    : ""}
                  ; execution is blocked until those tools are installed.
                </span>
              ) : null}
            </div>
          </div>
        )}
      </Dialog>

      <Dialog
        open={executeSkill !== null}
        onOpenChange={(open) => {
          if (!open) closeExecute();
        }}
        title={executeSkill ? `Execute "${executeSkill.name}"` : "Execute skill"}
        description={
          executeSkill
            ? `${executeSkill.category || "Skill"} · risk ${executeSkill.risk || "—"}`
            : undefined
        }
      >
        {executeSkill && (
          <div className="max-h-[70vh] overflow-y-auto pr-1">
            <div className="space-y-3">
              {!executeSkill.operational && executeSkill.missing_tools.length > 0 ? (
                <div className="rounded-lg border border-status-warning/30 bg-status-warning/5 p-3">
                  <p className="text-[11px] leading-relaxed text-status-warning">
                    Missing tools: {executeSkill.missing_tools.join(", ")}. Execution is blocked
                    (HTTP 409 missing_tools) until they are installed.
                  </p>
                </div>
              ) : null}

              <div>
                <label
                  htmlFor="cap-skill-target"
                  className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                >
                  {executeIsFile ? "File path" : "Target"}
                </label>
                <Input
                  id="cap-skill-target"
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  placeholder={
                    executeIsFile ? "e.g., C:\\path\\to\\file" : "e.g., example.com or a URL"
                  }
                  className={executeIsFile ? "font-mono" : undefined}
                  disabled={executing}
                  autoFocus
                />
              </div>

              {execError && (
                <div
                  role="alert"
                  className="rounded-lg border border-viz-red/30 bg-viz-red/5 p-2.5"
                >
                  <p className="text-xs text-viz-red">{execError}</p>
                </div>
              )}

              {execResult?.status === "awaiting_approval" && (
                <div className="rounded-lg border border-status-warning/30 bg-status-warning/5 p-3">
                  <p className="text-xs leading-relaxed text-status-warning">
                    Awaiting approval
                    {execResult.approval_id !== null ? ` (#${execResult.approval_id})` : ""}.
                    Approve it in the Terminal approvals queue, then execute again.
                  </p>
                </div>
              )}

              {execResult && (
                <div className="rounded-lg border border-border bg-surface p-3">
                  <div className="mb-1.5 flex flex-wrap items-center gap-2">
                    <Badge variant={executionVariant(execResult.status)} className="text-[10px]">
                      {humanize(execResult.status)}
                    </Badge>
                    {execResult.duration_ms !== null ? (
                      <span className="font-mono text-[10px] text-text-muted">
                        {execResult.duration_ms} ms
                      </span>
                    ) : null}
                    {execResult.approval_id !== null ? (
                      <span className="font-mono text-[10px] text-text-muted">
                        approval #{execResult.approval_id}
                      </span>
                    ) : null}
                  </div>
                  {execResult.output ? (
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-text-primary">
                      {truncateText(execResult.output, 8000)}
                    </pre>
                  ) : (
                    <p className="text-[11px] text-text-muted">No output.</p>
                  )}
                  {execResult.error ? (
                    <p className="mt-2 whitespace-pre-wrap break-all font-mono text-[11px] text-viz-red">
                      {execResult.error}
                    </p>
                  ) : null}
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="ghost" size="sm" disabled={executing} onClick={closeExecute}>
                Close
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={executing}
                isLoading={executing}
                onClick={() => void runExecute()}
              >
                <Play className="mr-1.5 h-3.5 w-3.5" />
                {executing ? "Executing…" : "Execute"}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </SectionCard>
  );
}
