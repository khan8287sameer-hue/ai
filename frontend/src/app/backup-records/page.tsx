"use client";

import { useCallback, useEffect, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/empty-state";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DatabaseBackup, Play, Square, Trash2 } from "lucide-react";
import {
  cleanupBackups,
  getSchedulerStatus,
  listBackupRecords,
  runBackupNow,
  startBackupScheduler,
  stopBackupScheduler,
  type BackupRecord,
  type SchedulerStatus,
} from "@/lib/backup-records";

function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export default function BackupRecordsPage() {
  const [records, setRecords] = useState<BackupRecord[]>([]);
  const [scheduler, setScheduler] = useState<SchedulerStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [retention, setRetention] = useState("10");
  const [intervalHours, setIntervalHours] = useState("24");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [recordData, statusData] = await Promise.all([listBackupRecords(), getSchedulerStatus()]);
      setRecords(recordData.records);
      setScheduler(statusData);
      setIntervalHours(String(statusData.interval_hours));
      setRetention(String(statusData.retention_count));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load backup records.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
      setNotice(ok);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell sectionTitle="Backup Records" sectionSubtitle="Backup history and schedule">
      <div className="p-6">
        <PageHeader
          title="Backup Records"
          subtitle="Database backup history with checksums, retention and an optional schedule."
          actions={
            <Button variant="primary" size="sm" disabled={busy} onClick={() => void run(async () => { await runBackupNow(); }, "Backup created.")}>
              <Play className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Run backup now
            </Button>
          }
        />

        {notice && (
          <p role="status" className="mb-4 rounded-md border border-brand-violet/30 bg-brand-violet/10 px-3 py-2 text-xs text-brand">
            {notice}
          </p>
        )}
        {actionError && (
          <p role="alert" className="mb-4 rounded-md border border-viz-red/30 bg-viz-red/[0.07] px-3 py-2 text-xs text-viz-red">
            {actionError}
          </p>
        )}

        <SectionCard title="Scheduled backups" description={scheduler ? `Status: ${scheduler.enabled ? "enabled" : "disabled"} · every ${scheduler.interval_hours}h · keep ${scheduler.retention_count} · last run ${scheduler.last_run_at || "never"}` : "Scheduler status unavailable."} className="mb-6">
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto_auto]">
            <Input value={intervalHours} onChange={(e) => setIntervalHours(e.target.value)} placeholder="Interval (hours)" inputMode="numeric" aria-label="Interval hours" />
            <Input value={retention} onChange={(e) => setRetention(e.target.value)} placeholder="Keep last N backups" inputMode="numeric" aria-label="Retention count" />
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(async () => { await startBackupScheduler({ interval_hours: Number(intervalHours) || 24, retention_count: Number(retention) || 10 }); }, "Backup scheduler started.")}>
              Start scheduler
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(async () => { await stopBackupScheduler(); }, "Backup scheduler stopped.")}>
              <Square className="mr-1 h-3.5 w-3.5" aria-hidden /> Stop
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(async () => { const r = await cleanupBackups(Number(retention) || 10); setNotice(`Cleanup removed ${r.removed} old backup(s).`); }, "Cleanup complete.")}>
              <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden /> Cleanup
            </Button>
          </div>
          <p className="mt-3 text-[11px] text-text-muted">
            Enabling the schedule here also requires <span className="font-mono">backup_schedule_enabled=true</span> in Settings — the worker checks it hourly.
          </p>
        </SectionCard>

        {loading ? (
          <LoadingState message="Loading backup records…" />
        ) : error ? (
          <ErrorState title="Backup records unavailable" message={error} onRetry={() => void load()} />
        ) : records.length === 0 ? (
          <EmptyState
            title="No backups recorded"
            description="Run a backup now to create a checksummed database snapshot."
            icon={DatabaseBackup}
            accent="purple"
            actionLabel="Run backup now"
            onAction={() => void run(async () => { await runBackupNow(); }, "Backup created.")}
          />
        ) : (
          <SectionCard title="Backup history" description={`${records.length} record(s)`}>
            <DataTable<BackupRecord>
              columns={[
                { key: "filename", label: "File" },
                { key: "trigger_type", label: "Trigger" },
                { key: "status", label: "Status" },
                { key: "size_bytes", label: "Size" },
                { key: "sha256", label: "SHA-256" },
                { key: "created_at", label: "Created" },
              ]}
              data={records}
              renderCell={(value, _row, column) => {
                if (column.key === "status") return <Badge variant={value === "completed" ? "success" : "destructive"}>{String(value)}</Badge>;
                if (column.key === "size_bytes") return <span className="font-mono text-[11px]">{formatBytes(Number(value ?? 0))}</span>;
                if (column.key === "sha256") return <span className="font-mono text-[10px]">{String(value ?? "—").slice(0, 16)}…</span>;
                return <span className="text-text-primary">{String(value ?? "—")}</span>;
              }}
            />
          </SectionCard>
        )}
      </div>
    </PageShell>
  );
}
