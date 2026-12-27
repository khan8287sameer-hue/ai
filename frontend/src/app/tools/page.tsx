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
  Terminal,
  Plus,
  Trash2,
  RefreshCw,
  AlertCircle,
} from "lucide-react";

export default function ToolsPage() {
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();
  const [tools, setTools] = useState<Tool[]>([]);
  const [executions, setExecutions] = useState<ToolExecution[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openCreate, setOpenCreate] = useState(false);
  const [newToolName, setNewToolName] = useState("");
  const [newToolCommand, setNewToolCommand] = useState("");

  interface Tool {
    id: number;
    name: string;
    description: string;
    tool_type: string;
    command_template: string;
    allowed_paths: string[];
    allowed_args: string[];
    is_enabled: boolean;
    requires_approval: boolean;
    timeout_seconds: number;
    max_output_size: number;
    created_at: string;
    updated_at: string;
  }

  interface ToolExecution {
    id: number;
    tool_id: number;
    agent_id: number | null;
    command_executed: string;
    status: string;
    exit_code: number | null;
    output: string | null;
    error_output: string | null;
    execution_time_ms: number | null;
    started_at: string;
    completed_at: string | null;
  }

  const loadTools = async () => {
    setLoading(true);
    setError(null);
    try {
      // TODO: Implement getTools API call
      setTools([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tools");
    } finally {
      setLoading(false);
    }
  };

  const loadExecutions = async () => {
    try {
      // TODO: Implement list tool executions API call
      setExecutions([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load executions");
    }
  };

  useEffect(() => {
    const load = async () => {
      await loadTools();
      await loadExecutions();
    };
    void load();
  }, []);

  const handleCreate = async () => {
    if (!newToolName.trim()) return;
    try {
      // TODO: Implement createTool API call
      setNewToolName("");
      setNewToolCommand("");
      setOpenCreate(false);
      await loadTools();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create tool");
    }
  };

  const handleExecute = async (_toolId: number, _command: string) => {
    try {
      // TODO: Implement execute tool API call
      await loadExecutions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to execute tool");
    }
  };

  const handleDelete = async (id: number) => {
    if (
      !window.confirm(`Delete tool '${tools.find((t) => t.id === id)?.name}'?`)
    )
      return;
    try {
      // TODO: Implement delete tool API call
      await loadTools();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete tool");
    }
  };

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        activeSection="tools"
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
          sectionTitle="Tools"
          sectionSubtitle="Controlled tool execution and approval"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper>
          <ContentArea className="space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <h1 className="text-sm font-semibold text-text-primary">
                  Tools
                </h1>
                <p className="text-xs text-text-muted">
                  Controlled tool execution engine with permission boundaries.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setOpenCreate(true)}
              >
                <Plus className="w-3 h-3" />
                New Tool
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
                <p className="text-text-muted">Loading tools...</p>
              </div>
            ) : tools.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 text-center">
                <Terminal className="w-12 h-12 text-text-muted mb-4" />
                <h3 className="text-sm font-semibold text-text-primary mb-2">
                  No tools configured
                </h3>
                <p className="text-xs text-text-muted max-w-xs px-4">
                  Create your first tool with defined permissions and commands.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {tools.map((tool) => (
                  <Card
                    key={tool.id}
                    className="p-3 hover:border-border-hover transition-colors group"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className="text-sm font-medium text-text-primary truncate">
                            {tool.name}
                          </h4>
                          <Badge
                            variant={tool.is_enabled ? "success" : "destructive"}
                            className="text-[10px] px-2 py-1"
                          >
                            {tool.is_enabled ? "Enabled" : "Disabled"}
                          </Badge>
                          <Badge
                            variant="secondary"
                            className="text-[10px] px-2 py-1 ml-1"
                          >
                            {tool.requires_approval ? "Approval Required" : "Auto"}
                          </Badge>
                        </div>
                        <p className="text-xs text-text-muted mb-1">
                          {tool.description || "No description"}
                        </p>
                        <div className="flex items-center gap-2 text-[10px] font-mono text-text-muted">
                          <span>{tool.tool_type}</span>
                          <span>{tool.timeout_seconds}s timeout</span>
                          <span>
                            {(tool.max_output_size || 0 / (1024 * 1024)).toFixed(1)} MB max
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={!tool.is_enabled}
                          onClick={() => {
                            // TODO: Implement toggle
                          }}
                        >
                          {tool.is_enabled ? "Disable" : "Enable"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDelete(tool.id)}
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}

            {/* Create Tool Dialog */}
            {openCreate && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
                <Card className="w-full max-w-sm p-6">
                  <CardHeader>
                    <CardTitle>Create Tool</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <Input
                        value={newToolName}
                        onChange={(e) => setNewToolName(e.target.value)}
                        placeholder="Tool name"
                        autoFocus
                      />
                      <Input
                        value={newToolCommand}
                        onChange={(e) => setNewToolCommand(e.target.value)}
                        placeholder="Command template (e.g., ls {args})"
                      />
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
                        disabled={!newToolName.trim()}
                        onClick={handleCreate}
                      >
                        Create Tool
                      </Button>
                    </div>
                  </CardFooter>
                </Card>
              </div>
            )}

            {/* Tool Executions */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>Execution History</CardTitle>
                  <Button variant="ghost" size="sm" onClick={loadExecutions}>
                    <RefreshCw className="w-3 h-3" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {executions.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <Terminal className="w-12 h-12 text-text-muted mb-4" />
                    <h3 className="text-sm font-semibold text-text-primary mb-2">
                      No executions yet
                    </h3>
                    <p className="text-xs text-text-muted max-w-xs px-4">
                      Tool executions will appear here once you start running tools.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {executions.map((exec: ToolExecution) => (
                      <Card key={exec.id} className="p-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex-1">
                            <p className="text-sm font-medium text-text-primary truncate">
                              {exec.command_executed}
                            </p>
                            <p className="text-xs text-text-muted">
                              {exec.tool_id} •
                              {new Date(exec.started_at).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </p>
                          </div>
                          <Badge
                            variant={
                              exec.status === "completed"
                                ? "success"
                                : exec.status === "error"
                                ? "destructive"
                                : "secondary"
                            }
                            className="text-[10px] px-2 py-1"
                          >
                            {exec.status}
                          </Badge>
                        </div>
                        {exec.output && (
                          <div className="mt-2 pt-2 border-t border-border/50">
                            <p className="text-xs text-text-primary font-mono break-all">
                              {exec.output}
                            </p>
                          </div>
                        )}
                      </Card>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
