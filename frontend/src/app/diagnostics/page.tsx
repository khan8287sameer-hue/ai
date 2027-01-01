"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  RefreshCw,
  Copy,
  CheckCircle,
  AlertTriangle,
  AlertCircle,
  Circle,
} from "lucide-react";
import {
  getDiagnostics,
  getOnboarding,
  DiagnosticCheck,
  OnboardingStep,
  diagnosticStatusColor,
} from "@/lib/diagnostics";

function formatRelativeTime(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  return `${diffDays}d ago`;
}

function dataToText(data: Record<string, unknown>): string {
  const lines: string[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (value === null || value === undefined) continue;
    const text = typeof value === "object" ? JSON.stringify(value) : String(value);
    lines.push(`${key}: ${text}`);
  }
  return lines.join("\n");
}

export default function DiagnosticsPage() {
  const [diagnostics, setDiagnostics] = useState<
    Awaited<ReturnType<typeof getDiagnostics>> | null
  >(null);
  const [onboarding, setOnboarding] = useState<
    Awaited<ReturnType<typeof getOnboarding>> | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copyCopied, setCopyCopied] = useState(false);
  const [expandedChecks, setExpandedChecks] = useState<Set<string>>(() => new Set());

  const toggleCheckData = (id: string) => {
    setExpandedChecks((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [diag, onboard] = await Promise.all([
        getDiagnostics(),
        getOnboarding(),
      ]);
      setDiagnostics(diag);
      setOnboarding(onboard);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load diagnostics");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(id);
  }, [load]);

  const handleRefresh = () => {
    void load();
  };

  const handleCopyReport = () => {
    if (!diagnostics) return;
    const parts: string[] = [];
    parts.push(`elevyn.log Diagnostics Report`);
    parts.push(`Generated: ${diagnostics.generated_at}`);
    parts.push(``);
    parts.push(`Environment:`);
    for (const [key, value] of Object.entries(diagnostics.environment)) {
      parts.push(`  ${key}: ${value}`);
    }
    parts.push(``);
    parts.push(`Summary:`);
    parts.push(`  ok: ${diagnostics.summary.ok}`);
    parts.push(`  warn: ${diagnostics.summary.warn}`);
    parts.push(`  fail: ${diagnostics.summary.fail}`);
    parts.push(`  unavailable: ${diagnostics.summary.unavailable}`);
    parts.push(`  total: ${diagnostics.summary.total}`);
    parts.push(``);
    parts.push(`Checks:`);
    for (const check of diagnostics.checks) {
      parts.push(`  - [${check.status.toUpperCase()}] ${check.label}: ${check.detail}`);
      if (check.remediation) parts.push(`    remediation: ${check.remediation}`);
    }
    parts.push(``);
    if (onboarding) {
      parts.push(`Onboarding:`);
      parts.push(`  completed: ${onboarding.completed}/${onboarding.total}`);
      parts.push(`  ready: ${onboarding.ready}`);
      for (const step of onboarding.steps) {
        parts.push(`  - [${step.done ? "X" : " "}] ${step.title}: ${step.description}`);
      }
    }
    navigator.clipboard.writeText(parts.join("\n"));
    setCopyCopied(true);
    setTimeout(() => setCopyCopied(false), 2000);
  };

  if (loading) {
    return (
      <PageShell sectionTitle="Diagnostics">
        <div className="p-6">
          <PageHeader title="Diagnostics" subtitle="Real environment checks and onboarding checklist." />
          <div className="min-h-[300px] flex items-center justify-center">
            <p className="text-xs text-text-muted">Loading diagnostics…</p>
          </div>
        </div>
      </PageShell>
    );
  }

  if (error) {
    return (
      <PageShell sectionTitle="Diagnostics">
        <div className="p-6">
          <PageHeader title="Diagnostics" subtitle="Real environment checks and onboarding checklist." />
          <div role="alert" className="rounded-lg border border-status-disconnected/30 bg-status-disconnected/5 p-6">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-status-disconnected" />
              <p className="text-xs text-status-disconnected">{error}</p>
            </div>
          </div>
        </div>
      </PageShell>
    );
  }

  const diag = diagnostics!;
  const onboard = onboarding!;
  const requiredDone = onboard.steps.filter((s) => !s.optional && s.done).length;
  const requiredTotal = onboard.steps.filter((s) => !s.optional).length;

  return (
    <PageShell sectionTitle="Diagnostics">
      <div className="p-6">
        <PageHeader
          title="Diagnostics"
          subtitle="Real environment checks with honest errors/unavailable states, plus an onboarding checklist."
        />

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-status-disconnected/30 bg-status-disconnected/5 p-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-status-disconnected" />
              <p className="text-xs text-status-disconnected">{error}</p>
            </div>
          </div>
        )}

        {/* Onboarding checklist */}
        <SectionCard title="Onboarding Checklist" description="Steps derived from diagnostics and database state.">
          <div className="mb-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium text-text-secondary">
                {onboard.completed} / {onboard.total} steps
              </span>
              <span className="text-xs font-medium text-text-primary">
                {onboard.ready ? "Ready" : "Not ready"}
              </span>
            </div>
            <div className="w-full bg-surface-hover rounded-full h-2">
              <div
                className="bg-neon-green h-2 rounded-full transition-all duration-300"
                style={{ width: `${Math.round((onboard.completed / onboard.total) * 100)}%` }}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {onboard.steps.map((step) => (
              <div
                key={step.id}
                className={cn(
                  "p-3 rounded border flex items-start gap-3",
                  step.done ? "border-neon-green/30 bg-neon-green/5" : "border-border/50"
                )}
              >
                <div className="mt-0.5 shrink-0">
                  {step.done ? (
                    <CheckCircle className="h-4 w-4 text-neon-green" />
                  ) : step.optional ? (
                    <Circle className="h-4 w-4 text-text-muted" />
                  ) : (
                    <Circle className="h-4 w-4 text-text-muted" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="text-[10px] font-medium text-text-primary">
                      {step.title}
                    </span>
                    {step.done && (
                      <Badge variant="success" className="text-[9px] px-1.5 py-0.5">
                        Done
                      </Badge>
                    )}
                    {!step.done && !step.optional && (
                      <Badge variant="destructive" className="text-[9px] px-1.5 py-0.5">
                        Required
                      </Badge>
                    )}
                    {step.optional && (
                      <Badge variant="secondary" className="text-[9px] px-1.5 py-0.5">
                        Optional
                      </Badge>
                    )}
                  </div>
                  <p className="text-[10px] text-text-secondary">{step.description}</p>
                </div>
                <Link href={step.action_href} className="text-xs text-viz-cyan hover:underline ml-auto shrink-0">
                  {step.action_label}
                </Link>
              </div>
            ))}
          </div>
        </SectionCard>

        {/* Summary cards */}
        <SectionCard title="Summary" description={`ok: ${diag.summary.ok} · warn: ${diag.summary.warn} · fail: ${diag.summary.fail} · unavailable: ${diag.summary.unavailable}`}>
          <div className="grid gap-4 sm:grid-cols-4">
            {[
              { label: "OK", value: diag.summary.ok, color: "success" as const },
              { label: "Warn", value: diag.summary.warn, color: "warning" as const },
              { label: "Fail", value: diag.summary.fail, color: "destructive" as const },
              { label: "Unavailable", value: diag.summary.unavailable, color: "secondary" as const },
            ].map((card) => (
              <div key={card.label} className="p-4 rounded border text-center">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">{card.label}</span>
                <span className="mt-1 block text-lg font-mono text-text-primary">{card.value}</span>
              </div>
            ))}
          </div>
        </SectionCard>

        {/* Environment */}
        <SectionCard title="Environment" description="Runtime and platform information.">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: "Version", value: diag.environment.app_version },
              { label: "App env", value: diag.environment.app_env },
              { label: "Python", value: diag.environment.python },
              { label: "Platform", value: diag.environment.platform },
              { label: "Database path", value: diag.environment.database_path },
              { label: "Backend host", value: diag.environment.backend_host },
              { label: "Backend port", value: String(diag.environment.backend_port) },
              { label: "Frontend origin", value: diag.environment.frontend_origin },
            ].map((item) => (
              <div key={item.label} className="p-3 rounded border">
                <span className="text-[10px] font-medium text-text-muted">{item.label}</span>
                <p className="text-[10px] font-mono text-text-secondary truncate" title={item.value}>
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        </SectionCard>

        {/* Checks */}
        <SectionCard title="Checks" description="Real probes — failures and unavailable states are reported honestly.">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={handleRefresh}>
                <RefreshCw className="h-3 w-3 mr-1" /> Refresh
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleCopyReport}
                disabled={copyCopied}
              >
                {copyCopied ? (
                  <>
                    <CheckCircle className="h-3 w-3 mr-1" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3 mr-1" /> Copy Report
                  </>
                )}
              </Button>
            </div>
          </div>
          <div className="space-y-2">
            {diag.checks.map((check) => (
              <div key={check.id}>
              <div
                className="p-3 rounded border flex items-start gap-3"
              >
                <div className="mt-0.5 shrink-0">
                  <Badge variant={diagnosticStatusColor(check.status)} className="text-[9px] px-2 py-0.5">
                    {check.status}
                  </Badge>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="text-xs font-medium text-text-primary">{check.label}</span>
                  </div>
                  <p className="text-[10px] text-text-secondary">{check.detail}</p>
                  {check.remediation && (
                    <p className="text-[10px] text-text-muted mt-1">
                      <span className="font-semibold">Remediation: </span>{check.remediation}
                    </p>
                  )}
                </div>
                {Object.keys(check.data || {}).length > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleCheckData(check.id)}
                    aria-expanded={expandedChecks.has(check.id)}
                    className="text-[10px] underline underline-offset-4 hover:text-text-primary shrink-0"
                  >
                    {expandedChecks.has(check.id) ? "Hide" : "Data"}
                  </button>
                )}
              </div>
              {expandedChecks.has(check.id) && Object.keys(check.data || {}).length > 0 && (
                <pre className="mt-2 w-full overflow-x-auto rounded bg-black-deep p-2 text-[10px] text-text-secondary">
                  {JSON.stringify(check.data, null, 2)}
                </pre>
              )}
              </div>
            ))}
          </div>
        </SectionCard>
      </div>
    </PageShell>
  );
}