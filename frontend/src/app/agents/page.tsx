"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useSidebar } from "@/hooks/use-sidebar";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Bot,
  Plus,
  Trash2,
  Edit2,
  RefreshCw,
  AlertCircle,
} from "lucide-react";
import {
  getAgents,
  createAgent,
  updateAgent,
  deleteAgent,
  Agent,
} from "@/lib/api";

export default function AgentsPage() {
  const { isCollapsed, isMobileOpen, toggleSidebar, openMobileSidebar, closeMobileSidebar } = useSidebar();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openCreate, setOpenCreate] = useState(false);
  const [newAgentName, setNewAgentName] = useState("");
  const [newAgentInstructions, setNewAgentInstructions] = useState("");
  const [newAgentModel, setNewAgentModel] = useState("qwen3.5:4b");

  const loadAgents = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getAgents();
      setAgents(res.agents);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load agents");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    const load = async () => {
      await loadAgents();
    };
    void load();
  }, []);

  const handleCreate = async () => {
    if (!newAgentName.trim()) return;
    try {
      await createAgent({
        name: newAgentName.trim(),
        instructions: newAgentInstructions.trim(),
        model: newAgentModel,
      });
      setNewAgentName("");
      setNewAgentInstructions("");
      setNewAgentModel("qwen3.5:4b");
      setOpenCreate(false);
      await loadAgents();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create agent");
    }
  };

  const handleDelete = async (id: number) => {
    if (
      !window.confirm(`Delete agent '${agents.find((a) => a.id === id)?.name}'?`)
    )
      return;
    try {
      await deleteAgent(id);
      await loadAgents();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete agent");
    }
  };

  const handleToggleEnabled = async (agent: Agent) => {
    try {
      await updateAgent(agent.id, {
        is_enabled: !agent.is_enabled,
      });
      await loadAgents();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update agent");
    }
  };

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        activeSection="agents"
        setActiveSection={() => {}}
        isMobileOpen={isMobileOpen}
        onMobileClose={closeMobileSidebar}
      />
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0 relative",
          isCollapsed ? "md:ml-16" : "md:ml-64"
        )}
      >
        <Header
          sectionTitle="Agents"
          sectionSubtitle="AI agent management and configuration"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper>
          <ContentArea className="space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <h1 className="text-sm font-semibold text-text-primary">
                  Agents
                </h1>
                <p className="text-xs text-text-muted">
                  Configure autonomous AI agents with defined permissions.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setOpenCreate(true)}
              >
                <Plus className="w-3 h-3" />
                New Agent
              </Button>
            </div>

            {error && (
              <div className="p-3 rounded-lg border border-ef4444/30 bg-ef4444/10">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-ef4444" />
                  <p className="text-xs text-ef4444">{error}</p>
                </div>
              </div>
            )}

            {loading ? (
              <div className="flex items-center justify-center py-12">
                <p className="text-text-muted">Loading agents...</p>
              </div>
            ) : agents.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 text-center">
                <Bot className="w-12 h-12 text-text-muted mb-4" />
                <h3 className="text-sm font-semibold text-text-primary mb-2">
                  No agents configured
                </h3>
                <p className="text-xs text-text-muted max-w-xs px-4">
                  Create your first AI agent with defined permissions and
                  instructions.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {agents.map((agent) => (
                  <Card
                    key={agent.id}
                    className="p-3 hover:border-border-hover transition-colors group"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className="text-sm font-medium text-text-primary truncate">
                            {agent.name}
                          </h4>
                          <Badge
                            variant={
                              agent.is_enabled ? "success" : "destructive"
                            }
                            className="text-[10px] px-2 py-1"
                          >
                            {agent.is_enabled ? "Enabled" : "Disabled"}
                          </Badge>
                          <Badge
                            variant={agent.is_active ? "success" : "secondary"}
                            className="text-[10px] px-2 py-1 ml-1"
                          >
                            {agent.is_active ? "Active" : "Idle"}
                          </Badge>
                        </div>
                        {agent.instructions && (
                          <p className="text-xs text-text-muted mb-2 truncate">
                            {agent.instructions}
                          </p>
                        )}
                        <div className="flex items-center gap-2 text-[10px] font-mono text-text-muted">
                          <span>Model: {agent.model}</span>
                          <span>Profile: {agent.permission_profile}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            handleToggleEnabled(agent)
                          }
                        >
                          {agent.is_enabled ? "Disable" : "Enable"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDelete(agent.id)}
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}

            {/* Create Agent Dialog */}
            {openCreate && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
                <Card className="w-full max-w-md p-6">
                  <CardHeader>
                    <CardTitle>Create Agent</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <Input
                        value={newAgentName}
                        onChange={(e) => setNewAgentName(e.target.value)}
                        placeholder="Agent name"
                        autoFocus
                      />
                      <textarea
                        value={newAgentInstructions}
                        onChange={(e) =>
                          setNewAgentInstructions(e.target.value)
                        }
                        placeholder="Agent instructions (system prompt)"
                        autoFocus
                        rows={3}
                        className="w-full rounded border border-border bg-black-deep px-3 py-2 text-xs text-text-muted focus:border-neon-green focus:outline-none"
                      />
                      <div>
                        <label className="text-[10px] text-text-muted mb-1 block">
                          Model
                        </label>
                        <Input
                          value={newAgentModel}
                          onChange={(e) => setNewAgentModel(e.target.value)}
                          placeholder="qwen3.5:4b"
                          className="w-full rounded border border-border bg-black-deep px-3 py-2 text-xs text-text-muted focus:border-neon-green focus:outline-none"
                        />
                      </div>
                    </div>
                  </CardContent>
                  <CardFooter>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setOpenCreate(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!newAgentName.trim()}
                        onClick={handleCreate}
                      >
                        Create Agent
                      </Button>
                    </div>
                  </CardFooter>
                </Card>
              </div>
            )}
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
