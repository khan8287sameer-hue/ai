"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { DataTable } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Bot,
  Plus,
  Trash2,
  Edit2,
  Info,
  AlertCircle,
  RefreshCw,
  Play,
  StopCircle,
  Settings as SettingsIcon,
  Cpu,
  LayoutGrid,
} from "lucide-react";
import {
  getAgents,
  createAgent,
  updateAgent,
  deleteAgent,
  type Agent,
} from "@/lib/api";

const AGENT_ICONS: Record<string, typeof Bot> = {
  analyst: LayoutGrid,
  researcher: Cpu,
  operator: Play,
  auditor: LayoutGrid,
};

const RISK_COLORS: Record<string, string> = {
  low: "text-neon-green",
  medium: "text-viz-orange",
  high: "text-viz-red",
  critical: "text-viz-magenta",
};

export default function AgentsPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openCreate, setOpenCreate] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [newAgentName, setNewAgentName] = useState("");
  const [newAgentRole, setNewAgentRole] = useState("analyst");
  const [newAgentInstructions, setNewAgentInstructions] = useState("");
  const [newAgentModel, setNewAgentModel] = useState("qwen3.5:4b");
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const loadAgents = useCallback(async () => {
    setError(null);
    try {
      const res = await getAgents();
      setAgents(res.agents);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load agents");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadAgents();
    }, 0);
    return () => clearTimeout(id);
  }, [loadAgents]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await loadAgents();
    setRefreshing(false);
  }, [loadAgents]);

  const handleSave = useCallback(async () => {
    const name = newAgentName.trim();
    if (!name || saving) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name,
        instructions: newAgentInstructions.trim(),
        model: newAgentModel.trim() || "qwen3.5:4b",
        permission_profile: newAgentRole,
      };
      if (editingId === null) {
        await createAgent(payload);
      } else {
        await updateAgent(editingId, payload);
      }
      setNewAgentName("");
      setNewAgentRole("analyst");
      setNewAgentInstructions("");
      setNewAgentModel("qwen3.5:4b");
      setEditingId(null);
      setOpenCreate(false);
      await loadAgents();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save agent");
    } finally {
      setSaving(false);
    }
  }, [newAgentName, newAgentRole, newAgentInstructions, newAgentModel, editingId, saving, loadAgents]);

  const handleDelete = async (id: number) => {
    const agent = agents.find((a) => a.id === id);
    if (!agent || !window.confirm(`Delete agent '${agent.name}'?`)) return;
    try {
      await deleteAgent(id);
      await loadAgents();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete agent");
    }
  };

  const handleToggleEnabled = async (agent: Agent) => {
    try {
      await updateAgent(agent.id, { is_enabled: !agent.is_enabled });
      await loadAgents();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update agent");
    }
  };

  const handleEdit = (agent: Agent) => {
    setEditingId(agent.id);
    setNewAgentName(agent.name);
    setNewAgentRole(agent.permission_profile || "analyst");
    setNewAgentInstructions(agent.instructions || "");
    setNewAgentModel(agent.model || "qwen3.5:4b");
    setOpenCreate(true);
  };

  const enabledCount = agents.filter((a) => a.is_enabled).length;
  const activeCount = agents.filter((a) => a.is_active).length;
  const profileCount = new Set(agents.map((a) => a.permission_profile || "analyst")).size;

  const columns = useMemo<{ key: string; label: string }[]>(
    () => [
      { key: "name", label: "Agent" },
      { key: "role", label: "Role" },
      { key: "model", label: "Model" },
      { key: "status", label: "Status" },
      { key: "actions", label: "Actions" },
    ],
    []
  );

  return (
    <PageShell sectionTitle="Agents" sectionSubtitle="AI Agent Operations Centre">
      <div className="p-6">
        <PageHeader
          title="Agent Operations Centre"
          subtitle="Configure, enable, and monitor AI agent profiles. Assign agents to jobs in the orchestration Runs workspace."
        />

        <div className="grid gap-4 sm:grid-cols-4 mb-6">
          {[enabledCount, activeCount, agents.length, profileCount].map((value, i) => {
            const labels = [
              "Enabled",
              "Active",
              "Total agents",
              "Permission profiles",
            ];
            const variants = ["green", "cyan", "purple", "orange"] as const;
            return (
              <SectionCard
                key={i}
                title={labels[i]}
                accent={variants[i]}
                padded={false}
                className="p-5"
              >
                <div className="flex items-end gap-1">
                  <span className="text-3xl font-mono font-bold text-text-primary">
                    {value}
                  </span>
                </div>
                <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">
                  {labels[i]}
                </p>
              </SectionCard>
            );
          })}
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{error}</p>
            </div>
          </div>
        )}

        <SectionCard title="Agents" description={`${agents.length} agent profile${agents.length !== 1 ? "s" : ""} configured.`}>
          {loading ? (
            <div className="min-h-[300px] flex items-center justify-center">
              <LoadingState message="Loading agents…" />
            </div>
          ) : agents.length === 0 ? (
            <EmptyState
              title="No agents configured"
              description="Create your first AI agent with defined permissions and instructions."
              icon={Bot}
              accent="purple"
              actionLabel="Create agent"
              onAction={() => setOpenCreate(true)}
            />
          ) : (
            <DataTable
              columns={columns}
              data={agents}
              rowKey="id"
              renderCell={(value, row, col) => {
                if (col.key === "name") return <span key="name">{row.name}</span>;
                if (col.key === "role") {
                  const Icon = AGENT_ICONS[row.permission_profile?.toLowerCase() ?? "analyst"] ?? Bot;
                  return (
                    <span className="flex items-center gap-1.5">
                      <Icon className="h-3 w-3 text-text-secondary" />
                      {row.permission_profile ?? "analyst"}
                    </span>
                  );
                }
                if (col.key === "model") {
                  return (
                    <span className="font-mono text-text-secondary">{row.model}</span>
                  );
                }
                if (col.key === "status") {
                  return (
                    <Badge
                      variant={row.is_enabled ? "success" : "destructive"}
                      className="text-[10px] px-2 py-1"
                    >
                      {row.is_enabled ? "Enabled" : "Disabled"}
                    </Badge>
                  );
                }
                if (col.key === "actions") {
                  return (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleEdit(row)}
                        aria-label={`Edit ${row.name}`}
                        data-testid={`edit-agent-${row.id}`}
                      >
                        <Edit2 className="h-3 w-3" aria-hidden />
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleToggleEnabled(row)}
                        aria-label={`${row.is_enabled ? "Disable" : "Enable"} ${row.name}`}
                        data-testid={`toggle-agent-${row.id}`}
                      >
                        {row.is_enabled ? "Disable" : "Enable"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleDelete(row.id)}
                        aria-label={`Delete ${row.name}`}
                        data-testid={`delete-agent-${row.id}`}
                      >
                        <Trash2 className="h-3 w-3" aria-hidden />
                        Delete
                      </Button>
                    </div>
                  );
                }
                return <span>{String(value ?? "")}</span>;
              }}
            />
          )}
        </SectionCard>

        <SectionCard
          title="About agents"
          description="Agent records store identity, instructions, model assignment, and permission profile. Orchestrated jobs and terminal/guard approvals run from the Runs workspace."
          accent="green"
        >
          <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
            <p className="text-[11px] leading-relaxed text-text-secondary">
              Agents are configuration records used by orchestrated runs and
              tool grants. Enabling/disabling controls whether an agent is
              eligible for use. Delete, edit, enable/disable and role changes
              take effect immediately.{" "}
              <a href="/runs" className="text-viz-cyan hover:underline">
                Open Runs
              </a>
              .
            </p>
          </div>
        </SectionCard>

        <Dialog
          open={openCreate}
          onOpenChange={(open) => {
            setOpenCreate(open);
            if (!open) setEditingId(null);
          }}
          title={editingId === null ? "Create Agent" : "Edit Agent"}
          description="Define the agent's identity, role, instructions, and model assignment."
        >
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Agent name
              </label>
              <Input
                value={newAgentName}
                onChange={(e) => setNewAgentName(e.target.value)}
                placeholder="e.g., Security Analyst"
                autoFocus
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Role / permission profile
              </label>
              <select
                value={newAgentRole}
                onChange={(e) => setNewAgentRole(e.target.value)}
                className="w-full rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
              >
                <option value="analyst">Analyst</option>
                <option value="researcher">Researcher</option>
                <option value="operator">Operator</option>
                <option value="auditor">Auditor</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Instructions
              </label>
              <textarea
                value={newAgentInstructions}
                onChange={(e) => setNewAgentInstructions(e.target.value)}
                placeholder="Describe what this agent does and its constraints."
                rows={3}
                className="w-full rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-muted focus:outline-none focus:ring-2 focus:ring-neon-green"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Model
              </label>
              <Input
                value={newAgentModel}
                onChange={(e) => setNewAgentModel(e.target.value)}
                placeholder="qwen3.5:4b"
              />
            </div>
          </div>
          <div className="mt-6 flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => {
                setOpenCreate(false);
                setEditingId(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!newAgentName.trim() || saving}
              onClick={handleSave}
              isLoading={saving}
            >
              {editingId === null ? "Create Agent" : "Save Changes"}
            </Button>
          </div>
        </Dialog>
      </div>
    </PageShell>
  );
}

function LoadingState({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16">
      <div className="h-8 w-8 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin mb-3" />
      <p className="text-xs text-text-muted">{message}</p>
    </div>
  );
}
