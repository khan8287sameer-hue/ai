"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Brain,
  Cpu,
  RefreshCw,
  AlertTriangle,
  DatabaseBackup,
  Download,
  RotateCcw,
  ShieldAlert,
  Save,
  PlugZap,
  Terminal,
} from "lucide-react";
import { useSettings } from "@/hooks/use-settings";
import { useBackup } from "@/hooks/use-backup";

function formatBackupSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatBackupDate(value: string): string {
  const iso =
    value.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value}Z`;
  return new Date(iso).toLocaleString();
}

interface SettingRow {
  key: string;
  label: string;
  desc: string;
  type: "text" | "number" | "boolean";
  section: string;
}

const SETTING_ROWS: SettingRow[] = [
  {
    key: "default_model",
    label: "Default Model",
    desc: "Default model used for new conversations",
    type: "text",
    section: "ai",
  },
  {
    key: "temperature",
    label: "Temperature",
    desc: "Sampling temperature (0.0 - 2.0)",
    type: "number",
    section: "ai",
  },
  {
    key: "context_length",
    label: "Context Length",
    desc: "Maximum context window in tokens",
    type: "number",
    section: "ai",
  },
  {
    key: "max_tokens",
    label: "Max Output Tokens",
    desc: "Maximum tokens to generate per response",
    type: "number",
    section: "ai",
  },
  {
    key: "top_p",
    label: "Top-p",
    desc: "Nucleus sampling parameter",
    type: "number",
    section: "ai",
  },
  {
    key: "top_k",
    label: "Top-k",
    desc: "Top-k sampling parameter",
    type: "number",
    section: "ai",
  },
  {
    key: "repeat_penalty",
    label: "Repeat Penalty",
    desc: "Penalty for repeated tokens",
    type: "number",
    section: "ai",
  },
  {
    key: "streaming_enabled",
    label: "Streaming Responses",
    desc: "Enable streaming responses in chat",
    type: "boolean",
    section: "ai",
  },
  {
    key: "memory_retrieval_enabled",
    label: "Memory Retrieval",
    desc: "Include saved memories as context in chat requests",
    type: "boolean",
    section: "memory",
  },
  {
    key: "thinking_enabled",
    label: "Model Thinking",
    desc: "Let reasoning models think before answering. Keep off on CPU-only machines.",
    type: "boolean",
    section: "ai",
  },
  {
    key: "beginner_mode",
    label: "Beginner Mode",
    desc: "Enable guided workflows, safe tools, plain-language findings, and auto safety checks for new users.",
    type: "boolean",
    section: "general",
  },
  {
    key: "monitoring_enabled",
    label: "Automatic Monitoring",
    desc: "Enable hourly background checks on watched domains and folders for changes (DNS, certificates, files).",
    type: "boolean",
    section: "system",
  },
];

const SECTIONS: Array<{ id: string; label: string; desc: string; icon: React.ElementType }> = [
  { id: "general", label: "General", desc: "Application preferences and where they are stored", icon: Save },
  { id: "ai", label: "AI Providers", desc: "Model selection and generation parameters", icon: PlugZap },
  { id: "memory", label: "Memory", desc: "Persistent memory and retrieval", icon: Brain },
  { id: "terminal", label: "Terminal", desc: "Integrated terminal and approval safeguards", icon: Terminal },
  { id: "backup", label: "Backup & Recovery", desc: "Database backups and restore", icon: DatabaseBackup },
  { id: "system", label: "System", desc: "Runtime, database, and security notes", icon: Cpu },
];

export default function SettingsPage() {
  const {
    settings,
    loading,
    error,
    loadSettings,
    update: updateSettings,
    reset: resetSettings,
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
  const [activeSection, setActiveSection] = useState("general");

  useEffect(() => {
    void loadBackups();
  }, [loadBackups]);

  const handleCreateBackup = useCallback(async () => {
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
  }, [createBackup]);

  const handleRestoreBackup = useCallback(async (filename: string) => {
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
  }, [restoreBackup, loadSettings]);

  const handleInputChange = (key: string, value: string) => {
    setPendingChanges((prev) => ({ ...prev, [key]: value }));
  };

  const handleUpdate = useCallback(async () => {
    if (Object.keys(pendingChanges).length === 0) return;
    try {
      await updateSettings(pendingChanges);
      setPendingChanges({});
    } catch {
      // Error already set by hook
    }
  }, [updateSettings, pendingChanges]);

  const handleReset = useCallback(async () => {
    if (window.confirm("Reset all settings to default values?")) {
      try {
        await resetSettings();
        setPendingChanges({});
      } catch {
        // Error already set by hook
      }
    }
  }, [resetSettings]);

  const handleDiscard = () => {
    setPendingChanges({});
  };

  const isChanged = (key: string) =>
    pendingChanges[key] !== undefined &&
    pendingChanges[key] !== (settings[key] ?? "");

  const hasChanges = Object.keys(pendingChanges).length > 0;

  const rowsBySection = useMemo(() => {
    const map: Record<string, SettingRow[]> = {};
    SETTING_ROWS.forEach((row) => {
      if (!map[row.section]) map[row.section] = [];
      map[row.section].push(row);
    });
    return map;
  }, []);

  return (
    <PageShell sectionTitle="Settings" sectionSubtitle="System Configuration Centre">
      <div className="p-6">
        <PageHeader
          title="System Configuration"
          subtitle="Organized configuration groups. Changes are saved explicitly — nothing is written until you confirm."
        />

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{error}</p>
            </div>
          </div>
        )}

        {/* Section navigation */}
        <div role="tablist" aria-label="Settings sections" className="flex gap-1 mb-6 overflow-x-auto scrollbar-hide sm:no-overflow">
          {SECTIONS.map((section) => {
            const rows = rowsBySection[section.id] ?? [];
            const changedInSection = rows.some((r) => isChanged(r.key));
            return (
              <button
                key={section.id}
                type="button"
                role="tab"
                id={`settings-tab-${section.id}`}
                aria-selected={activeSection === section.id}
                aria-controls="settings-tabpanel"
                onClick={() => setActiveSection(section.id)}
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap",
                  activeSection === section.id
                    ? "border-neon-green bg-neon-green/10 text-neon-green"
                    : changedInSection
                    ? "border-viz-orange/40 bg-viz-orange/5 text-viz-orange"
                    : "border-border bg-surface text-text-secondary hover:border-border-hover hover:text-text-primary"
                )}
              >
                <section.icon className="w-3 h-3" />
                {section.label}
                {changedInSection && (
                  <span className="ml-1 h-1.5 w-1.5 rounded-full bg-viz-orange" />
                )}
              </button>
            );
          })}
        </div>

        {/* Active section content */}
        <div id="settings-tabpanel" role="tabpanel" aria-labelledby={`settings-tab-${activeSection}`}>
        {activeSection === "backup" ? (
        <SectionCard title="Backup & Restore" description="Local copies of the SQLite database stored in the application's backup folder." accent="orange">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <Button
              variant="secondary"
              size="sm"
              disabled={busyBackup !== null}
              onClick={() => void handleCreateBackup()}
            >
              <DatabaseBackup className="w-3 h-3" />
              {busyBackup === "__create__" ? "Creating…" : "Create Backup"}
            </Button>
          </div>
          {backupError && (
            <div role="alert" className="mb-3 rounded-lg border border-viz-red/30 bg-viz-red/5 p-2.5">
              <p className="text-xs text-viz-red">{backupError}</p>
            </div>
          )}
          {backupNotice && (
            <div role="status" className="mb-3 rounded-lg border border-neon-green/30 bg-neon-green/10 p-2.5">
              <p className="text-xs text-neon-green">{backupNotice}</p>
            </div>
          )}
          <p className="mb-3 text-[11px] leading-relaxed text-text-muted">
            Backups are local copies of the SQLite database. Restoring replaces
            the current database, so create a fresh backup first if needed.
          </p>
          {backupsLoading && backups.length === 0 ? (
            <p className="py-4 text-center text-xs text-text-muted">
              Loading backups…
            </p>
          ) : backups.length === 0 ? (
            <p className="py-4 text-center text-xs text-text-muted">
              No backups yet. Create one to snapshot the current database.
            </p>
          ) : (
            <ul className="space-y-2">
              {backups.map((backup: { filename: string; size_bytes: number; created_at: string; checksum: string }) => (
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
                      {backup.checksum.slice(0, 12)}…
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busyBackup !== null}
                      onClick={() => void handleRestoreBackup(backup.filename)}
                    >
                      <RotateCcw className="w-3 h-3" />
                      {busyBackup === backup.filename
                        ? "Restoring…"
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
        </SectionCard>
        ) : activeSection === "system" ? (
        <>
        <SectionCard title="System Information" description="Runtime, database, and security notes." accent="green">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Cpu className="w-4 h-4 text-text-muted" />
              <div>
                <p className="text-xs font-medium text-text-primary">
                  Default Model
                </p>
                <p className="text-xs text-text-muted font-mono">
                  {settings.default_model || "—"}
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
                  Local Ollama runtime. Live connection status is displayed in
                  Providers and Models.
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
                <p className="text-xs text-text-muted">
                  Local SQLite database managed by the backend process.
                </p>
              </div>
            </div>
          </div>
        </SectionCard>

        <SectionCard
          title="Security"
          description="No API keys or secrets are exposed in frontend responses. All credential handling is server-side."
          accent="red"
        >
          <div className="flex items-start gap-2 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-viz-red" />
            <p className="text-[11px] leading-relaxed text-text-secondary">
              The terminal and AI subsystems run locally. Secret management is
              handled server-side and never transmitted to the browser.
            </p>
          </div>
        </SectionCard>

        <SectionCard
          title="Automatic Monitoring"
          description="Enable background checks on watched domains and folders."
          accent="green"
        >
          {rowsBySection["system"]?.map((row) => (
            <div key={row.key} className="flex items-center justify-between gap-4 py-3 border-b border-border/50 last:border-0">
              <div>
                <p className="text-sm font-medium text-text-primary">{row.label}</p>
                <p className="text-xs text-text-muted">{row.desc}</p>
              </div>
              <div className="flex items-center gap-2">
                {row.type === "boolean" && (
                  <select
                    value={pendingChanges[row.key] ?? settings[row.key] ?? "false"}
                    onChange={(e) => handleInputChange(row.key, e.target.value)}
                    className="h-10 w-auto rounded-md border border-border bg-black-deep px-3 text-sm text-text-primary"
                  >
                    <option value="true">Enabled</option>
                    <option value="false">Disabled</option>
                  </select>
                )}
                {row.type === "text" && (
                  <input
                    value={pendingChanges[row.key] ?? settings[row.key] ?? ""}
                    onChange={(e) => handleInputChange(row.key, e.target.value)}
                    className="h-10 w-full max-w-xs rounded-md border border-border bg-black-deep px-3 text-sm text-text-primary"
                  />
                )}
                {row.type === "number" && (
                  <input
                    type="number"
                    value={pendingChanges[row.key] ?? settings[row.key] ?? ""}
                    onChange={(e) => handleInputChange(row.key, e.target.value)}
                    className="h-10 w-auto rounded-md border border-border bg-black-deep px-3 text-sm text-text-primary"
                  />
                )}
              </div>
            </div>
          ))}
        </SectionCard>
        </>
        ) : (
        <SectionCard
          title={SECTIONS.find((s) => s.id === activeSection)?.label ?? activeSection}
          description={SECTIONS.find((s) => s.id === activeSection)?.desc}
          accent={activeSection === "ai" ? "purple" : "green"}
        >
          {loading ? (
            <div className="min-h-[300px] flex items-center justify-center">
              <div className="h-8 w-8 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin mb-3" />
              <p className="text-xs text-text-muted">Loading settings…</p>
            </div>
          ) : (
            <>
              {activeSection === "general" && (
                <div className="rounded-lg border border-border/50 p-3 text-[11px] leading-relaxed text-text-secondary">
                  ELEVYN.LOG is local-first. The backend binds to loopback and all
                  application settings are stored in the local SQLite database.
                  There are no cloud sync, telemetry, or language preferences to
                  configure in this build. Use the other tabs to adjust AI
                  generation, memory retrieval, terminal safeguards, backups,
                  and system details.
                </div>
              )}
              {activeSection === "terminal" && (
                <div className="rounded-lg border border-border/50 p-3 text-[11px] leading-relaxed text-text-secondary">
                  Terminal sessions run in a local PTY. Commands that match a
                  deny policy or require approval are intercepted by the local
                  guard; approvals are reviewed in the Terminal AI assistant and
                  Security modules. Terminal-specific limits are shown in the
                  Terminal module rather than duplicated here.
                </div>
              )}
              {rowsBySection[activeSection]?.map((row) => {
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
              <div className="mt-4 flex gap-2">
                {hasChanges && (
                  <Button variant="primary" size="sm" disabled={loading} onClick={handleUpdate}>
                    Save Changes
                  </Button>
                )}
                {hasChanges && (
                  <Button variant="ghost" size="sm" onClick={handleDiscard}>
                    Discard
                  </Button>
                )}
                <Button variant="danger" size="sm" onClick={handleReset}>
                  <RefreshCw className="w-3 h-3" />
                  Reset Defaults
                </Button>
              </div>
            </>
          )}
        </SectionCard>

        )}
        </div>
      </div>
    </PageShell>
  );
}
