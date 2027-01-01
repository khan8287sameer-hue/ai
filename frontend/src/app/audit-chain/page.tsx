"use client";

import { useCallback, useEffect, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard, SectionCardGrid } from "@/components/ui/section-card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/empty-state";
import { DataTable } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Plus, ScrollText, ShieldCheck } from "lucide-react";
import {
  appendAuditEvent,
  getAuditStats,
  listAuditEvents,
  verifyAuditChain,
  type AuditEventRecord,
  type AuditStats,
} from "@/lib/audit-chain";

export default function AuditChainPage() {
  const [events, setEvents] = useState<AuditEventRecord[]>([]);
  const [stats, setStats] = useState<AuditStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const [open, setOpen] = useState(false);
  const [eventType, setEventType] = useState("");
  const [category, setCategory] = useState("platform");
  const [summary, setSummary] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [eventData, statData] = await Promise.all([listAuditEvents(), getAuditStats()]);
      setEvents(eventData.events);
      setStats(statData);
      setVerified(statData.chain_verified);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load audit chain.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const handleVerify = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const result = await verifyAuditChain();
      setVerified(result.verified);
      setNotice(result.verified ? "Audit chain integrity verified." : "Chain integrity BROKEN — a record was altered.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleAppend = async () => {
    setBusy(true);
    setActionError(null);
    try {
      await appendAuditEvent({ event_type: eventType.trim(), category, summary });
      setOpen(false);
      setEventType("");
      setSummary("");
      setNotice("Event appended to the hash chain.");
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to append event.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell sectionTitle="Audit Chain" sectionSubtitle="Tamper-evident audit log">
      <div className="p-6">
        <PageHeader
          title="Audit Chain"
          subtitle="Every entry is hash-linked to the previous one — tampering breaks the chain."
          actions={
            <>
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => void handleVerify()}>
                <ShieldCheck className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Verify chain
              </Button>
              <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
                <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Append event
              </Button>
            </>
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

        {stats && (
          <SectionCardGrid className="mb-6">
            <SectionCard title="Total events" accent="purple" padded={false} className="p-5">
              <p className="text-2xl font-semibold text-text-primary">{stats.total_events}</p>
            </SectionCard>
            <SectionCard title="Chain integrity" accent="purple" padded={false} className="p-5">
              <Badge variant={verified ? "success" : "destructive"}>{verified ? "Verified" : "Broken / unknown"}</Badge>
            </SectionCard>
            <SectionCard title="Categories" accent="purple" padded={false} className="p-5">
              <p className="text-xs text-text-secondary">{Object.entries(stats.categories).map(([k, v]) => `${k}: ${v}`).join(" · ") || "—"}</p>
            </SectionCard>
            <SectionCard title="Last hash" accent="purple" padded={false} className="p-5">
              <p className="truncate font-mono text-[11px] text-text-secondary">{stats.last_hash ?? "—"}</p>
            </SectionCard>
          </SectionCardGrid>
        )}

        {loading ? (
          <LoadingState message="Loading audit chain…" />
        ) : error ? (
          <ErrorState title="Audit chain unavailable" message={error} onRetry={() => void load()} />
        ) : events.length === 0 ? (
          <EmptyState
            title="No audit events"
            description="Append the first event to start the hash-linked chain."
            icon={ScrollText}
            accent="purple"
            actionLabel="Append event"
            onAction={() => setOpen(true)}
          />
        ) : (
          <SectionCard title="Chain events" description="Newest first. Each hash covers the previous hash and this record.">
            <DataTable<AuditEventRecord>
              columns={[
                { key: "id", label: "#" },
                { key: "event_type", label: "Event" },
                { key: "category", label: "Category" },
                { key: "summary", label: "Summary" },
                { key: "entry_hash", label: "Hash" },
                { key: "created_at", label: "Created" },
              ]}
              data={events}
              renderCell={(value, _row, column) => {
                if (column.key === "entry_hash") {
                  return <span className="font-mono text-[10px]">{String(value).slice(0, 16)}…</span>;
                }
                if (column.key === "event_type" || column.key === "category") {
                  return <Badge variant="secondary">{String(value)}</Badge>;
                }
                return <span className="text-text-primary">{String(value ?? "—")}</span>;
              }}
            />
          </SectionCard>
        )}

        <Dialog open={open} onOpenChange={setOpen} title="Append audit event" description="The event is hash-linked to the previous chain entry.">
          <div className="space-y-3">
            <Input value={eventType} onChange={(e) => setEventType(e.target.value)} placeholder="Event type (e.g. manual_review)" aria-label="Event type" />
            <Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category" aria-label="Category" />
            <Textarea value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Summary" aria-label="Summary" />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
              <Button variant="primary" size="sm" disabled={busy || !eventType.trim()} onClick={() => void handleAppend()}>
                Append to chain
              </Button>
            </div>
          </div>
        </Dialog>
      </div>
    </PageShell>
  );
}
