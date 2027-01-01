"use client";

import { useCallback, useEffect, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/empty-state";
import { DataTable } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Briefcase, Plus, Trash2 } from "lucide-react";
import {
  addCaseItem,
  addTimelineEvent,
  closeCase,
  createCase,
  deleteCase,
  getCases,
  listCaseItems,
  listTimelineEvents,
  removeCaseItem,
  type CaseItemRecord,
  type CaseRecord,
  type TimelineEventRecord,
} from "@/lib/cases";

const SELECT_CLASS =
  "h-10 w-full rounded-md border border-border bg-black-deep px-3 text-sm text-text-primary";

function severityVariant(severity: string): "brand" | "destructive" | "warning" | "secondary" {
  if (severity === "critical") return "destructive";
  if (severity === "high") return "warning";
  if (severity === "medium") return "brand";
  return "secondary";
}

const ITEM_TYPES = ["note", "investigation", "asset", "finding", "evidence", "scan", "job", "observation", "report", "link"];

export default function CasesPage() {
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState("medium");
  const [owner, setOwner] = useState("local_user");
  const [tags, setTags] = useState("");

  const [selected, setSelected] = useState<CaseRecord | null>(null);
  const [items, setItems] = useState<CaseItemRecord[]>([]);
  const [timeline, setTimeline] = useState<TimelineEventRecord[]>([]);
  const [itemType, setItemType] = useState("note");
  const [itemId, setItemId] = useState("");
  const [itemTitle, setItemTitle] = useState("");
  const [eventType, setEventType] = useState("note");
  const [eventSummary, setEventSummary] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getCases();
      setCases(data.cases);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load cases.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const loadDetail = useCallback(async (caseId: number) => {
    const [itemData, timelineData] = await Promise.all([
      listCaseItems(caseId),
      listTimelineEvents(caseId),
    ]);
    setItems(itemData);
    setTimeline(timelineData);
  }, []);

  const selectCase = async (record: CaseRecord) => {
    setSelected(record);
    setActionError(null);
    try {
      await loadDetail(record.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to load case detail.");
    }
  };

  const handleCreate = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const created = await createCase({
        title: title.trim(),
        description,
        severity,
        owner: owner.trim() || "local_user",
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      });
      setCreateOpen(false);
      setTitle("");
      setDescription("");
      setTags("");
      setNotice(`Case created: ${created.title}`);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to create case.");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: number) => {
    setActionError(null);
    try {
      await deleteCase(id);
      if (selected?.id === id) setSelected(null);
      setNotice("Case deleted.");
      await load();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Failed to delete case.");
    }
  };

  const handleClose = async () => {
    if (!selected) return;
    setActionError(null);
    try {
      const updated = await closeCase(selected.id);
      setSelected(updated);
      setNotice("Case closed.");
      await load();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Failed to close case.");
    }
  };

  const handleAddItem = async () => {
    if (!selected) return;
    setBusy(true);
    setActionError(null);
    try {
      await addCaseItem(selected.id, {
        item_type: itemType,
        item_id: itemId.trim(),
        title: itemTitle.trim(),
      });
      setItemId("");
      setItemTitle("");
      await loadDetail(selected.id);
      setNotice("Evidence item added with SHA-256 chain hash.");
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Failed to add item.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddEvent = async () => {
    if (!selected) return;
    setBusy(true);
    setActionError(null);
    try {
      await addTimelineEvent(selected.id, { event_type: eventType, summary: eventSummary });
      setEventSummary("");
      await loadDetail(selected.id);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Failed to add timeline event.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell sectionTitle="Cases" sectionSubtitle="Investigation case workspace">
      <div className="p-6">
        <PageHeader
          title="Cases"
          subtitle="Investigations with linked evidence, findings and a full timeline."
          actions={
            <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden /> New case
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

        {loading ? (
          <LoadingState message="Loading cases…" />
        ) : error ? (
          <ErrorState title="Cases unavailable" message={error} onRetry={() => void load()} />
        ) : cases.length === 0 ? (
          <EmptyState
            title="No cases yet"
            description="Create your first case to link investigations, findings, evidence and reports into one workspace."
            icon={Briefcase}
            accent="purple"
            actionLabel="Create case"
            onAction={() => setCreateOpen(true)}
          />
        ) : (
          <SectionCard title="All cases" description={`${cases.length} case(s) in this workspace`}>
            <DataTable<CaseRecord>
              columns={[
                { key: "title", label: "Title" },
                { key: "severity", label: "Severity" },
                { key: "status", label: "Status" },
                { key: "owner", label: "Owner" },
                { key: "updated_at", label: "Updated" },
                { key: "actions", label: "Actions" },
              ]}
              data={cases}
              renderCell={(value, row, column) => {
                if (column.key === "severity") {
                  return <Badge variant={severityVariant(String(value))}>{String(value)}</Badge>;
                }
                if (column.key === "actions") {
                  return (
                    <span className="flex gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => void selectCase(row)}>
                        Open
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => void handleDelete(row.id)}>
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </Button>
                    </span>
                  );
                }
                if (column.key === "updated_at") {
                  return <span className="font-mono text-[11px]">{String(value ?? "—")}</span>;
                }
                return <span className="text-text-primary">{String(value ?? "—")}</span>;
              }}
            />
          </SectionCard>
        )}

        {selected && (
          <SectionCard title={selected.title} description={selected.description || "Case detail"} className="mt-6">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Badge variant={severityVariant(selected.severity)}>{selected.severity}</Badge>
              <Badge variant="secondary">{selected.status}</Badge>
              <span className="text-xs text-text-muted">Owner: {selected.owner}</span>
              {selected.status !== "closed" && (
                <Button size="sm" variant="secondary" onClick={() => void handleClose()}>
                  Close case
                </Button>
              )}
            </div>

            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted">Evidence items</h4>
            {items.length === 0 ? (
              <p className="mb-4 text-xs text-text-muted">No items linked yet.</p>
            ) : (
              <ul className="mb-4 space-y-2">
                {items.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-black-deep px-3 py-2 text-xs">
                    <Badge variant="brand">{item.item_type}</Badge>
                    <span className="text-text-primary">{item.title}</span>
                    <span className="font-mono text-[10px] text-text-muted">sha256 {item.sha256.slice(0, 12)}…</span>
                    <Button size="sm" variant="ghost" onClick={() => void removeCaseItem(selected.id, item.id).then(() => loadDetail(selected.id))}>
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <div className="mb-6 grid gap-2 sm:grid-cols-[160px_1fr_1fr_auto]">
              <select className={SELECT_CLASS} value={itemType} onChange={(e) => setItemType(e.target.value)} aria-label="Item type">
                {ITEM_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <Input value={itemId} onChange={(e) => setItemId(e.target.value)} placeholder="Item ID (e.g. investigation id)" aria-label="Item ID" />
              <Input value={itemTitle} onChange={(e) => setItemTitle(e.target.value)} placeholder="Item title" aria-label="Item title" />
              <Button size="sm" variant="primary" disabled={busy || !itemTitle.trim()} onClick={() => void handleAddItem()}>
                Add item
              </Button>
            </div>

            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted">Timeline</h4>
            {timeline.length === 0 ? (
              <p className="mb-4 text-xs text-text-muted">No timeline events yet.</p>
            ) : (
              <ol className="mb-4 space-y-1.5">
                {timeline.map((event) => (
                  <li key={event.id} className="text-xs text-text-secondary">
                    <span className="font-mono text-[10px] text-text-muted">{String(event.created_at ?? "")}</span>{" "}
                    <Badge variant="secondary">{event.event_type}</Badge> <span className="text-text-primary">{event.summary}</span>
                  </li>
                ))}
              </ol>
            )}
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <Input value={eventType} onChange={(e) => setEventType(e.target.value)} placeholder="Event type (e.g. note)" aria-label="Event type" />
              <Input value={eventSummary} onChange={(e) => setEventSummary(e.target.value)} placeholder="Timeline summary" aria-label="Timeline summary" />
              <Button size="sm" variant="secondary" disabled={busy || !eventSummary.trim()} onClick={() => void handleAddEvent()}>
                Add event
              </Button>
            </div>
          </SectionCard>
        )}

        <Dialog open={createOpen} onOpenChange={setCreateOpen} title="Create case" description="A case links investigations, evidence, findings and reports.">
          <div className="space-y-3">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Case title" aria-label="Case title" />
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description" aria-label="Case description" />
            <select className={SELECT_CLASS} value={severity} onChange={(e) => setSeverity(e.target.value)} aria-label="Severity">
              <option value="low">low</option>
              <option value="medium">medium</option>
              <option value="high">high</option>
              <option value="critical">critical</option>
            </select>
            <Input value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Owner" aria-label="Owner" />
            <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Tags (comma separated)" aria-label="Tags" />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button variant="primary" size="sm" disabled={busy || !title.trim()} onClick={() => void handleCreate()}>
                Create case
              </Button>
            </div>
          </div>
        </Dialog>
      </div>
    </PageShell>
  );
}
