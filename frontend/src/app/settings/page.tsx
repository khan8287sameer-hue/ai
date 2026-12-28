"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useSettings } from "@/hooks/use-settings";
import { useBackup } from "@/hooks/use-backup";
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
  Cpu,
  RefreshCw,
  AlertTriangle,
  DatabaseBackup,
  Download,
  RotateCcw,
} from "lucide-react";

function formatBackupSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatBackupDate(value: string): string {
  const iso =
    value.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value}Z`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function SettingsPage() {
  const { isCollapsed, isMobileOpen, toggleSidebar, openMobileSidebar, closeMobileSidebar } = useSidebar();
  const {
    settings,
    loading,
    error,
    loadSettings,
    update,
    reset,
  } = useSettings();
  const {
    backups,
    loading: backupsLoading,
    error: backupError,
    loadBackups,
    create: createBackup,
    restore: restoreBackup,
  } = useBackup();

  const [pendingChanges, setPendingChanges] = useState<Record<string, string>>({});
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [busyBackup, setBusyBackup] = useState<string | null>(null);

  useEffect(() => {
    void loadBackups();
  }, [loadBackups]);

  const handleCreateBackup = async () => {
    setBackupNotice(null);
    setBusyBackup("__create__");
    try {
      const backup = await createBackup();
      setBackupNotice(`Backup created: ${backup.filename}`);
    } catch {
      // Error state is set by the hook.
    } finally {
      setBusyBackup(null);
    }
  };

  const handleRestoreBackup = async (filename: string) => {
    if (
      !window.confirm(
        `Restore database from backup '${filename}'? The current database will be replaced by this backup.`
      )
    )
      return;
    setBackupNotice(null);
    setBusyBackup(filename);
    try {
      await restoreBackup(filename);
      setPendingChanges({});
      await loadSettings();
      setBackupNotice(`Database restored from ${filename}.`);
    } catch {
      // Error state is set by the hook.
    } finally {
      setBusyBackup(null);
    }
  };

  const handleInputChange = (key: string, value: string) => {
    setPendingChanges((prev) => ({ ...prev, [key]: value }));
  };

  const handleUpdate = async () => {
    if (Object.keys(pendingChanges).length === 0) return;
    try {
      await update(pendingChanges);
      setPendingChanges({});
    } catch {
      // Error already set by hook
    }
  };

  const handleReset = async () => {
    if (window.confirm("Reset all settings to default values?")) {
      try {
        await reset();
        setPendingChanges({});
      } catch {
        // Error already set by hook
      }
    }
  };

  const handleDiscard = () => {
    setPendingChanges({});
  };

  const isChanged = (key: string) => pendingChanges[key] !== undefined &&
    pendingChanges[key] !== (settings[key] ?? "");

  const settingRows: Array<{
    key: string;
    label: string;
    desc: string;
    type: "text" | "number" | "boolean";
  }> = [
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
      type: "boolean",
    },
    {
      key: "memory_retrieval_enabled",
      label: "Memory Retrieval",
      desc: "Include saved global and project memories as context in chat requests",
      type: "boolean",
    },
    {
      key: "thinking_enabled",
      label: "Model Thinking",
      desc: "Let reasoning models think before answering. Keep off on CPU-only machines: thinking is slow, hidden while in progress, and shares the output token budget.",
      type: "boolean",
    },
  ];

  const hasChanges = Object.keys(pendingChanges).length > 0;

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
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
                <h2 className="text-sm font-semibold text-text-primary">Settings</h2>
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
                        {row.type === "boolean" ? (
                          <select
                            aria-label={row.label}
                            value={currentVal === "true" ? "true" : "false"}
                            onChange={(e) =>
                              handleInputChange(row.key, e.target.value)
                            }
                            className="h-9 w-32 rounded-md border border-border bg-black-deep px-3 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                          >
                            <option value="true">true</option>
                            <option value="false">false</option>
                          </select>
                        ) : (
                          <Input
                            type={row.type}
                            aria-label={row.label}
                            value={currentVal}
                            onChange={(e) =>
                              handleInputChange(row.key, e.target.value)
                            }
                            className="w-32 text-xs"
                          />
                        )}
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

            {/* Backup & Restore */}
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle>Backup &amp; Restore</CardTitle>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busyBackup !== null}
                    onClick={() => void handleCreateBackup()}
                  >
                    <DatabaseBackup className="w-3 h-3" />
                    {busyBackup === "__create__"
                      ? "Creating..."
                      : "Create Backup"}
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {backupError && (
                  <div
                    role="alert"
                    className="mb-3 rounded-lg border border-ef4444/30 bg-ef4444/10 p-2.5"
                  >
                    <p className="text-xs text-ef4444">{backupError}</p>
                  </div>
                )}
                {backupNotice && (
                  <div className="mb-3 rounded-lg border border-neon-green/30 bg-neon-green/10 p-2.5">
                    <p className="text-xs text-neon-green">{backupNotice}</p>
                  </div>
                )}
                <p className="mb-3 text-[11px] leading-relaxed text-text-muted">
                  Backups are local copies of the SQLite database stored in the
                  application&apos;s backup folder. Restoring replaces the
                  current database, so create a fresh backup first if needed.
                </p>
                {backupsLoading && backups.length === 0 ? (
                  <p className="py-4 text-center text-xs text-text-muted">
                    Loading backups...
                  </p>
                ) : backups.length === 0 ? (
                  <p className="py-4 text-center text-xs text-text-muted">
                    No backups yet. Create one to snapshot the current database.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {backups.map((backup) => (
                      <li
                        key={backup.filename}
                        className="flex flex-col gap-2 rounded-lg border border-border/60 bg-black-deep/40 p-2.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-mono text-[11px] text-text-primary">
                            {backup.filename}
                          </p>
                          <p className="text-[10px] text-text-muted">
                            {formatBackupSize(backup.size_bytes)} &middot;{" "}
                            {formatBackupDate(backup.created_at)} &middot; checksum{" "}
                            {backup.checksum.slice(0, 12)}...
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyBackup !== null}
                            onClick={() =>
                              void handleRestoreBackup(backup.filename)
                            }
                          >
                            <RotateCcw className="w-3 h-3" />
                            {busyBackup === backup.filename
                              ? "Restoring..."
                              : "Restore"}
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 flex justify-end">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={backupsLoading || busyBackup !== null}
                    onClick={() => void loadBackups()}
                  >
                    <Download className="w-3 h-3" />
                    Refresh
                  </Button>
                </div>
              </CardContent>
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
