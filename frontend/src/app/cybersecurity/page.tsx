"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Activity,
  AlertCircle,
  Bot,
  FolderKanban,
  Info,
  PlugZap,
  Radar,
  RefreshCw,
  Save,
  ShieldAlert,
  Terminal,
  Wrench,
  type LucideIcon,
} from "lucide-react";

// ---- Cybersecurity API types (inline until lib/cyber-api.ts is built) ----

export interface CyberToolResponse {
  id: number;
  tool_id: string;
  name: string;
  category: string;
  description: string;
  version: string;
  installation_status: string;
  availability_status: string;
  os_compatibility: string[];
  required_permissions: string[];
  input_schema: Record<string, unknown>;
  output_schema: Record<string, unknown>;
  risk_classification: string;
  network_requirements: string[];
  execution_method: string;
  documentation: string;
  test_status: string;
  detected_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CyberAssessmentResponse {
  id: string;
  name: string;
  description: string;
  domain: string;
  target: string;
  authorized_scope: string;
  excluded_targets: string[];
  permitted_operations: string[];
  rate_limit_per_minute: number;
  max_duration_seconds: number;
  network_permission: boolean;
  status: string;
  approval_state: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface CyberFindingResponse {
  id: string;
  assessment_id: string | null;
  tool_id: number | null;
  skill_id: number | null;
  domain: string;
  title: string;
  description: string;
  risk_level: string;
  cvss_score: number | null;
  cvss_vector: string | null;
  deduplication_key: string;
  evidence: string[];
  remediation: string;
  source_tool: string;
  source_skill: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface CyberAssetInventoryResponse {
  id: number;
  assessment_id: string | null;
  asset_type: string;
  asset_value: string;
  parent_asset_id: number | null;
  ports: string[];
  services: string[];
  technologies: string[];
  certificate_info: Record<string, unknown>;
  geolocation: Record<string, unknown>;
  first_discovered: string;
  last_seen: string;
  is_active: boolean;
}

export interface CyberThreatIntelResponse {
  id: number;
  ioc_type: string;
  ioc_value: string;
  reputation_score: number | null;
  reputation_label: string;
  source: string;
  confidence: number;
  tags: string[];
  evidence: Record<string, unknown>;
  retrieved_at: string;
  expires_at: string | null;
}

// ---- API fetchers ----
async function fetchCyberTools(): Promise<CyberToolResponse[]> {
  const res = await fetch("http://127.0.0.1:8000/api/cybersecurity/tools");
  if (!res.ok) return [];
  const data = await res.json();
  return data.tools || [];
}

async function fetchCyberAssessments(): Promise<CyberAssessmentResponse[]> {
  const res = await fetch("http://127.0.0.1:8000/api/cybersecurity/assessments");
  if (!res.ok) return [];
  const data = await res.json();
  return data.assessments || [];
}

async function fetchCyberFindings(): Promise<CyberFindingResponse[]> {
  const res = await fetch("http://127.0.0.1:8000/api/cybersecurity/findings");
  if (!res.ok) return [];
  const data = await res.json();
  return data.findings || [];
}

async function fetchCyberAssets(): Promise<CyberAssetInventoryResponse[]> {
  const res = await fetch("http://127.0.0.1:8000/api/cybersecurity/assets");
  if (!res.ok) return [];
  const data = await res.json();
  return data.assets || [];
}

async function fetchCyberThreatIntel(): Promise<CyberThreatIntelResponse[]> {
  const res = await fetch("http://127.0.0.1:8000/api/cybersecurity/threat-intel");
  if (!res.ok) return [];
  const data = await res.json();
  return data.records || [];
}

const RISK_BADGE: Record<string, string> = {
  low: "border-viz-green/30 bg-viz-green/10 text-viz-green",
  medium: "border-viz-orange/30 bg-viz-orange/10 text-viz-orange",
  high: "border-orange-400/40 bg-orange-400/10 text-orange-300",
  critical: "border-viz-red/40 bg-viz-red/10 text-viz-red",
};

const TOOL_CATEGORY_ICON: Record<string, typeof PlugZap> = {
  reconnaissance: Radar,
  web_app_security: Terminal,
  vulnerability_assessment: ShieldAlert,
  network_security: Activity,
  source_code_security: Save,
  cloud_infrastructure: FolderKanban,
  osint_threat_intel: Bot,
  digital_forensics: Bot,
  malware_analysis: Bot,
  security_automation: PlugZap,
  utility: Terminal,
};

export default function CybersecurityPage() {
  const [tools, setTools] = useState<CyberToolResponse[]>([]);
  const [assessments, setAssessments] = useState<CyberAssessmentResponse[]>([]);
  const [findings, setFindings] = useState<CyberFindingResponse[]>([]);
  const [assets, setAssets] = useState<CyberAssetInventoryResponse[]>([]);
  const [threatIntel, setThreatIntel] = useState<CyberThreatIntelResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("overview");

  const loadAll = useCallback(async () => {
    try {
      const [t, a, f, as, ti] = await Promise.allSettled([
        fetchCyberTools(),
        fetchCyberAssessments(),
        fetchCyberFindings(),
        fetchCyberAssets(),
        fetchCyberThreatIntel(),
      ]);
      if (t.status === "fulfilled") setTools(t.value);
      if (a.status === "fulfilled") setAssessments(a.value);
      if (f.status === "fulfilled") setFindings(f.value);
      if (as.status === "fulfilled") setAssets(as.value);
      if (ti.status === "fulfilled") setThreatIntel(ti.value);
      if (
        t.status === "rejected" &&
        a.status === "rejected" &&
        f.status === "rejected" &&
        as.status === "rejected" &&
        ti.status === "rejected"
      ) {
        setError("Failed to load cybersecurity data");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load cybersecurity data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Initial fetch: state updates happen only after async responses resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAll();
  }, [loadAll]);

  const handleRefresh = () => {
    setLoading(true);
    setError(null);
    void loadAll();
  };

  const criticalCount = findings.filter((f) => f.risk_level === "critical").length;
  const highCount = findings.filter((f) => f.risk_level === "high").length;
  const installedTools = tools.filter((t) => t.installation_status === "installed").length;
  const runningAssessments = assessments.filter((a) => a.status === "running").length;

  return (
    <PageShell sectionTitle="Cybersecurity" sectionSubtitle="Cybersecurity Operations Centre">
      <div className="p-6">
        <PageHeader
          title="Cybersecurity Operations Centre"
          subtitle="Real local security tools, skills, assessments, and findings. No fabricated data."
        />

        <div className="flex items-center justify-between mb-4">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className="flex items-center gap-2 rounded-lg border border-border bg-black-deep px-3 py-2 text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-50 transition-colors"
          >
            {loading ? (
              <div className="h-3 w-3 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin" />
            ) : (
              <RefreshCw className="w-3 h-3" />
            )}
            <span>Refresh data</span>
          </button>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{error}</p>
            </div>
          </div>
        )}

        {/* Overview metrics */}
        <div className="grid gap-4 sm:grid-cols-4 mb-6">
          <SectionCard title="Tools" accent="purple" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{tools.length}</span>
            <p className="mt-1 text-[10px] text-text-secondary uppercase tracking-wider">
              {installedTools} installed
            </p>
          </SectionCard>
          <SectionCard title="Assessments" accent="cyan" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{assessments.length}</span>
            <p className="mt-1 text-[10px] text-text-secondary uppercase tracking-wider">
              {runningAssessments} running
            </p>
          </SectionCard>
          <SectionCard title="Findings" accent="orange" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{findings.length}</span>
            <p className="mt-1 text-[10px] text-text-secondary uppercase tracking-wider">
              {criticalCount + highCount} critical/high
            </p>
          </SectionCard>
          <SectionCard title="Assets" accent="green" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{assets.length}</span>
            <p className="mt-1 text-[10px] text-text-secondary uppercase tracking-wider">discovered</p>
          </SectionCard>
        </div>

        {/* Tab navigation */}
        <div className="flex gap-1 overflow-x-auto scrollbar-hide sm:no-overflow mb-6">
          {(
            [
              { id: "overview", label: "Overview", icon: Activity },
              { id: "tools", label: "Tool Registry", icon: Wrench },
              { id: "skills", label: "Skills Library", icon: Bot },
              { id: "assessments", label: "Assessments", icon: Radar },
              { id: "findings", label: "Findings", icon: ShieldAlert },
              { id: "assets", label: "Asset Inventory", icon: Save },
              { id: "threat-intel", label: "Threat Intel", icon: Save },
            ] as { id: string; label: string; icon: LucideIcon }[]
          ).map((tab) => {
            const active = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap",
                  active
                    ? "border-neon-green bg-neon-green/10 text-neon-green"
                    : "border-transparent text-text-secondary hover:border-border-hover hover:text-text-primary"
                )}
              >
                <Icon className="w-3 h-3" aria-hidden />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab content */}
        <SectionCard title={activeTab.charAt(0).toUpperCase() + activeTab.slice(1)}>
          {loading && (
            <div className="min-h-[300px] flex items-center justify-center">
              <div className="h-8 w-8 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin mb-3" />
              <p className="text-xs text-text-muted">Loading cybersecurity data…</p>
            </div>
          )}

          {activeTab === "overview" && (
            <div className="space-y-6">
              <div className="rounded-lg border border-border bg-surface p-6">
                <h3 className="text-sm font-semibold text-text-primary mb-4">Recent Findings</h3>
                {findings.length === 0 ? (
                  <EmptyState
                    title="No findings yet"
                    description="Run an assessment to generate security findings."
                    icon={ShieldAlert}
                    accent="green"
                  />
                ) : (
                  <div className="space-y-3">
                    {findings.slice(0, 8).map((f) => (
                      <div
                        key={f.id}
                        className="rounded border border-border/60 bg-black-deep/40 p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 mb-1">
                              <h4 className="font-mono text-sm text-text-primary truncate">
                                {f.title}
                              </h4>
                              <Badge
                                variant="secondary"
                                className={cn("text-[10px] px-2 py-1", RISK_BADGE[f.risk_level])}
                              >
                                {f.risk_level}
                              </Badge>
                            </div>
                            <p className="text-[10px] text-text-muted truncate max-w-[200px]">
                              {f.description}
                            </p>
                            <p className="mt-1 text-[10px] text-text-muted font-mono">
                              {f.domain} · {f.source_tool || "manual"}
                            </p>
                          </div>
                          <Badge
                            variant={f.status === "resolved" ? "success" : "secondary"}
                            className="text-[10px] px-2 py-1 shrink-0"
                          >
                            {f.status}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-border bg-surface p-6">
                <h3 className="text-sm font-semibold text-text-primary mb-4">Recent Assessments</h3>
                {assessments.length === 0 ? (
                  <p className="text-xs text-text-muted">No assessments yet.</p>
                ) : (
                  <div className="space-y-3">
                    {assessments.slice(0, 8).map((a) => (
                      <div
                        key={a.id}
                        className="rounded border border-border/60 bg-black-deep/40 p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 mb-1">
                              <h4 className="font-mono text-sm text-text-primary truncate">
                                {a.name}
                              </h4>
                              <Badge variant="secondary" className="text-[10px] px-2 py-1">
                                {a.domain}
                              </Badge>
                            </div>
                            <p className="text-[10px] text-text-muted truncate max-w-[200px]">
                              {a.target}
                            </p>
                            <p className="mt-1 text-[10px] text-text-muted font-mono">
                              {a.authorized_scope} · {a.approval_state}
                            </p>
                          </div>
                          <Badge
                            variant={a.status === "completed" ? "success" : "secondary"}
                            className="text-[10px] px-2 py-1 shrink-0"
                          >
                            {a.status}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === "tools" && (
            <div className="space-y-4">
              <p className="text-[10px] text-text-secondary">
                Cybersecurity tools detected on the local system. Installation
                status is verified — nothing is claimed as installed unless
                detected on this machine.
              </p>
              <DataTable
                columns={[
                  { key: "name", label: "Tool" },
                  { key: "category", label: "Category" },
                  { key: "status", label: "Status" },
                  { key: "version", label: "Version" },
                  { key: "risk", label: "Risk" },
                ]}
                data={tools}
                rowKey="tool_id"
                renderCell={(value, row) => {
                  if (value === "name") {
                    const Icon =
                      TOOL_CATEGORY_ICON[
                        row.category as keyof typeof TOOL_CATEGORY_ICON
                      ] ?? Terminal;
                    return (
                      <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 text-text-secondary" />
                        <span className="font-mono text-sm text-text-primary">{row.name}</span>
                      </div>
                    );
                  }
                  if (value === "category") {
                    return (
                      <span className="text-xs text-text-secondary">
                        {row.category.replace(/_/g, " ")}
                      </span>
                    );
                  }
                  if (value === "status") {
                    return (
                      <Badge
                        variant={
                          row.installation_status === "installed"
                            ? "success"
                            : row.installation_status === "not_installed"
                            ? "secondary"
                            : "destructive"
                        }
                        className="text-[10px] px-2 py-1"
                      >
                        {row.installation_status}
                      </Badge>
                    );
                  }
                  if (value === "version") {
                    return (
                      <span className="text-xs font-mono text-text-secondary">
                        {row.version || "—"}
                      </span>
                    );
                  }
                  if (value === "risk") {
                    return (
                      <Badge
                        variant="secondary"
                        className={cn("text-[10px] px-2 py-1", RISK_BADGE[row.risk_classification])}
                      >
                        {row.risk_classification}
                      </Badge>
                    );
                  }
                  return null;
                }}
              />
            </div>
          )}

          {activeTab === "skills" && (
            <EmptyState
              title="Skills Library"
              description="Cybersecurity skills library — reusable security workflows. Coming in a future phase."
              icon={Bot}
              accent="purple"
            />
          )}

          {activeTab === "assessments" && (
            <div className="space-y-4">
              <p className="text-[10px] text-text-secondary">
                Authorized security assessments with scope controls and approval
                workflow. Create assessments to run authorized security testing.
              </p>
              {assessments.length === 0 ? (
                <EmptyState
                  title="No assessments yet"
                  description="Create your first authorized security assessment."
                  icon={Radar}
                  accent="cyan"
                />
              ) : (
                <DataTable
                  columns={[
                    { key: "name", label: "Assessment" },
                    { key: "domain", label: "Domain" },
                    { key: "target", label: "Target" },
                    { key: "status", label: "Status" },
                    { key: "approval", label: "Approval" },
                  ]}
                  data={assessments}
                  rowKey="id"
                  renderCell={(value, row) => {
                    if (value === "name") {
                      return <span className="font-mono text-sm text-text-primary">{row.name}</span>;
                    }
                    if (value === "domain") {
                      return <span className="text-xs text-text-secondary">{row.domain}</span>;
                    }
                    if (value === "target") {
                      return <span className="text-xs font-mono text-text-secondary">{row.target}</span>;
                    }
                    if (value === "status") {
                      return (
                        <Badge
                          variant={
                            row.status === "completed"
                              ? "success"
                              : row.status === "running"
                              ? "secondary"
                              : "destructive"
                          }
                          className="text-[10px] px-2 py-1"
                        >
                          {row.status}
                        </Badge>
                      );
                    }
                    if (value === "approval") {
                      return (
                        <Badge
                          variant="secondary"
                          className="text-[10px] px-2 py-1"
                        >
                          {row.approval_state}
                        </Badge>
                      );
                    }
                    return null;
                  }}
                />
              )}
            </div>
          )}

          {activeTab === "findings" && (
            <div className="space-y-4">
              <p className="text-[10px] text-text-secondary">
                Security findings from tool and skill executions. Findings are
                deduplicated and assigned risk levels based on real evidence.
              </p>
              {findings.length === 0 ? (
                <EmptyState
                  title="No findings yet"
                  description="Run an assessment to generate security findings."
                  icon={ShieldAlert}
                  accent="orange"
                />
              ) : (
                <DataTable
                  columns={[
                    { key: "title", label: "Finding" },
                    { key: "domain", label: "Domain" },
                    { key: "risk", label: "Risk" },
                    { key: "status", label: "Status" },
                  ]}
                  data={findings}
                  rowKey="id"
                  renderCell={(value, row) => {
                    if (value === "title") {
                      return <span className="font-mono text-sm text-text-primary">{row.title}</span>;
                    }
                    if (value === "domain") {
                      return <span className="text-xs text-text-secondary">{row.domain}</span>;
                    }
                    if (value === "risk") {
                      return (
                        <Badge
                          variant="secondary"
                          className={cn("text-[10px] px-2 py-1", RISK_BADGE[row.risk_level])}
                        >
                          {row.risk_level}
                        </Badge>
                      );
                    }
                    if (value === "status") {
                      return (
                        <Badge
                          variant={row.status === "resolved" ? "success" : "secondary"}
                          className="text-[10px] px-2 py-1"
                        >
                          {row.status}
                        </Badge>
                      );
                    }
                    return null;
                  }}
                />
              )}
            </div>
          )}

          {activeTab === "assets" && (
            <div className="space-y-4">
              <p className="text-[10px] text-text-secondary">
                Discovered assets from reconnaissance and assessment sessions.
                Nothing is shown unless discovered by a real tool execution.
              </p>
              {assets.length === 0 ? (
                <EmptyState
                  title="No assets discovered"
                  description="Run a reconnaissance assessment to discover assets."
                  icon={Save}
                  accent="green"
                />
              ) : (
                <DataTable
                  columns={[
                    { key: "type", label: "Type" },
                    { key: "value", label: "Value" },
                    { key: "services", label: "Services" },
                    { key: "status", label: "Status" },
                  ]}
                  data={assets}
                  rowKey="id"
                  renderCell={(value, row) => {
                    if (value === "type") {
                      return <span className="font-mono text-xs text-text-secondary">{row.asset_type}</span>;
                    }
                    if (value === "value") {
                      return <span className="font-mono text-sm text-text-primary">{row.asset_value}</span>;
                    }
                    if (value === "services") {
                      return (
                        <span className="text-xs text-text-secondary">
                          {row.services.length > 0 ? row.services.join(", ") : "—"}
                        </span>
                      );
                    }
                    if (value === "status") {
                      return (
                        <Badge
                          variant={row.is_active ? "success" : "secondary"}
                          className="text-[10px] px-2 py-1"
                        >
                          {row.is_active ? "Active" : "Inactive"}
                        </Badge>
                      );
                    }
                    return null;
                  }}
                />
              )}
            </div>
          )}

          {activeTab === "threat-intel" && (
            <div className="space-y-4">
              <p className="text-[10px] text-text-secondary">
                Threat intelligence indicators from reputable public sources.
                Indicators are enriched with reputation scores and evidence.
              </p>
              {threatIntel.length === 0 ? (
                <EmptyState
                  title="No threat intelligence"
                  description="Threat intel indicators appear when imported or discovered."
                  icon={Save}
                  accent="purple"
                />
              ) : (
                <DataTable
                  columns={[
                    { key: "type", label: "IOC Type" },
                    { key: "value", label: "Value" },
                    { key: "reputation", label: "Reputation" },
                    { key: "source", label: "Source" },
                  ]}
                  data={threatIntel}
                  rowKey="id"
                  renderCell={(value, row) => {
                    if (value === "type") {
                      return <span className="font-mono text-xs text-text-secondary">{row.ioc_type}</span>;
                    }
                    if (value === "value") {
                      return <span className="font-mono text-sm text-text-primary truncate max-w-[200px]">{row.ioc_value}</span>;
                    }
                    if (value === "reputation") {
                      return (
                        <Badge
                          variant="secondary"
                          className="text-[10px] px-2 py-1"
                        >
                          {row.reputation_label || "unknown"}
                        </Badge>
                      );
                    }
                    if (value === "source") {
                      return <span className="text-xs text-text-secondary">{row.source}</span>;
                    }
                    return null;
                  }}
                />
              )}
            </div>
          )}
        </SectionCard>
      </div>
    </PageShell>
  );
}
