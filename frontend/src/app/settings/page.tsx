"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useSettings } from "@/hooks/use-settings";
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
import { Cpu, RefreshCw, AlertTriangle } from "lucide-react";

export default function SettingsPage() {
  const { isCollapsed, isMobileOpen, toggleSidebar, openMobileSidebar, closeMobileSidebar } = useSidebar();
  const {
    settings,
    loading,
    error,
    update,
    reset,
  } = useSettings();

  const [pendingChanges, setPendingChanges] = useState<Record<string, string>>({});

  const handleInputChange = (key: string, value: string) => {
    setPendingChanges((prev) => ({ ...prev, [key]: value }));
  };

  const handleUpdate = async () => {
    if (Object.keys(pendingChanges).length === 0) return;
    try {
      await update(pendingChanges);
      setPendingChanges({});
    } catch (err) {
      // Error already set by hook
    }
  };

  const handleReset = async () => {
    if (window.confirm("Reset all settings to default values?")) {
      try {
        await reset();
        setPendingChanges({});
      } catch (err) {
        // Error already set by hook
      }
    }
  };

  const handleDiscard = () => {
    setPendingChanges({});
  };

  const isChanged = (key: string) => pendingChanges[key] !== undefined &&
    pendingChanges[key] !== (settings[key] ?? "");

  const settingRows: Array<{ key: string; label: string; desc: string; type: "text" | "number" }> = [
    {
      key: "default_model",
      label: "Default Model",
      desc: "Default model used for new conversations",
      type: "text",
    },
    {
      key: "temperature",
      label: "Temperature",
      desc: "Sampling temperature (0.0 - 2.0)",
      type: "number",
    },
    {
      key: "context_length",
      label: "Context Length",
      desc: "Maximum context window in tokens",
      type: "number",
    },
    {
      key: "max_tokens",
      label: "Max Output Tokens",
      desc: "Maximum tokens to generate per response",
      type: "number",
    },
    {
      key: "top_p",
      label: "Top-p",
      desc: "Nucleus sampling parameter",
      type: "number",
    },
    {
      key: "top_k",
      label: "Top-k",
      desc: "Top-k sampling parameter",
      type: "number",
    },
    {
      key: "repeat_penalty",
      label: "Repeat Penalty",
      desc: "Penalty for repeated tokens",
      type: "number",
    },
    {
      key: "streaming_enabled",
      label: "Streaming",
      desc: "Enable streaming responses",
      type: "text",
    },
    {
      key: "memory_retrieval_enabled",
      label: "Memory Retrieval",
      desc: "Enable memory context in conversations",
      type: "text",
    },
  ];

  const hasChanges = Object.keys(pendingChanges).length > 0;

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        activeSection="settings"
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
          sectionTitle="Settings"
          sectionSubtitle="Application configuration and preferences"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper>
          <ContentArea className="max-w-2xl space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <h1 className="text-sm font-semibold text-text-primary">Settings</h1>
                <p className="text-xs text-text-muted">
                  Configure application preferences and generation settings.
                </p>
              </div>
              <Button variant="danger" size="sm" onClick={handleReset}>
                <RefreshCw className="w-3 h-3" />
                Reset Defaults
              </Button>
            </div>

            {error && (
              <div className="p-3 rounded-lg border border-ef4444/30 bg-ef4444/10">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-ef4444" />
                  <p className="text-xs text-ef4444">{error}</p>
                </div>
              </div>
            )}

            <Card>
              <CardHeader>
                <CardTitle>Generation Settings</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {settingRows.map((row) => {
                    const currentVal = pendingChanges[row.key] ?? settings[row.key] ?? "";
                    return (
                      <div
                        key={row.key}
                        className="p-3 rounded-lg border border-border/50 hover:border-border/70 transition-colors"
                      >
                        <div className="flex items-center justify-between mb-1">
                          <div>
                            <p className="text-xs font-medium text-text-primary">
                              {row.label}
                            </p>
                            <p className="text-[10px] text-text-muted">
                              {row.desc}
                            </p>
                          </div>
                          {isChanged(row.key) && (
                            <Badge variant="secondary" className="text-[10px]">
                              Changed
                            </Badge>
                          )}
                        </div>
                        <Input
                          type={row.type}
                          value={currentVal}
                          onChange={(e) => handleInputChange(row.key, e.target.value)}
                          className="w-32 text-xs"
                        />
                      </div>
                    );
                  })}
                </div>
              </CardContent>
              <CardFooter>
                <div className="flex gap-2">
                  {hasChanges && (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={loading}
                      onClick={handleUpdate}
                    >
                      Save Changes
                    </Button>
                  )}
                  {hasChanges && (
                    <Button variant="ghost" size="sm" onClick={handleDiscard}>
                      Discard
                    </Button>
                  )}
                </div>
              </CardFooter>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>System Information</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <Cpu className="w-4 h-4 text-text-muted" />
                    <div>
                      <p className="text-xs font-medium text-text-primary">
                        Default Model
                      </p>
                      <p className="text-xs text-text-muted font-mono">
                        {settings.default_model || "qwen3.5:4b"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="w-4 h-4 rounded bg-neon-green/20 border border-neon-green/30 flex items-center justify-center">
                      <span className="text-[10px] text-neon-green">Local</span>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-text-primary">
                        AI Runtime
                      </p>
                      <p className="text-xs text-text-muted">
                        Ollama (local, 127.0.0.1:11434)
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="w-4 h-4 rounded bg-neon-green/20 border border-neon-green/30 flex items-center justify-center">
                      <span className="text-[10px] text-neon-green">Local</span>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-text-primary">
                        Database
                      </p>
                      <p className="text-xs text-text-muted font-mono">
                        data/elevyn.db (SQLite)
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
