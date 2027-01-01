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
import { FileText, Plus, Trash2 } from "lucide-react";
import {
  createReport,
  deleteReport,
  generateCaseReport,
  listReports,
  type ReportRecord,
} from "@/lib/reports";

const SELECT_CLASS =
  "h-10 w-full rounded-md border border-border bg-black-deep px-3 text-sm text-text-primary";

export default function ReportsPage() {
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("platform");
  const [summary, setSummary] = useState("");
  const [content, setContent] = useState("");

  const [caseId, setCaseId] = useState("");
  const [genFormat, setGenFormat] = useState("markdown");

  const [viewing, setViewing] = useState<ReportRecord | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listReports();
      setReports(data.reports);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load reports.");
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

  const handleCreate = () =>
    run(async () => {
      await createReport({ title: title.trim(), kind, summary, content, format: "markdown" });
      setCreateOpen(false);
      setTitle("");
      setSummary("");
      setContent("");
    }, "Report created.");

  const handleGenerateCase = () =>
    run(async () => {
      await generateCaseReport(Number(caseId), genFormat);
    }, "Case report generated.");

  return (
    <PageShell sectionTitle="Reports" sectionSubtitle="Report generation centre">
      <div className="p-6">
        <PageHeader
          title="Reports"
          subtitle="Case, investigation, audit and platform reports with integrity hashes."
          actions={
            <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden /> New report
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

        <SectionCard title="Generate from case" description="Builds a Markdown, HTML or JSON report from a case, its items and timeline." className="mb-6">
          <div className="grid gap-2 sm:grid-cols-[1fr_180px_auto]">
            <Input value={caseId} onChange={(e) => setCaseId(e.target.value)} placeholder="Case ID" inputMode="numeric" aria-label="Case ID" />
            <select className={SELECT_CLASS} value={genFormat} onChange={(e) => setGenFormat(e.target.value)} aria-label="Format">
              <option value="markdown">markdown</option>
              <option value="html">html</option>
              <option value="json">json</option>
            </select>
            <Button size="sm" variant="secondary" disabled={busy || !caseId.trim()} onClick={() => void handleGenerateCase()}>
              Generate report
            </Button>
          </div>
        </SectionCard>

        {loading ? (
          <LoadingState message="Loading reports…" />
        ) : error ? (
          <ErrorState title="Reports unavailable" message={error} onRetry={() => void load()} />
        ) : reports.length === 0 ? (
          <EmptyState
            title="No reports yet"
            description="Generate a report from a case or write one manually."
            icon={FileText}
            accent="purple"
            actionLabel="New report"
            onAction={() => setCreateOpen(true)}
          />
        ) : (
          <SectionCard title="Report library" description={`${reports.length} report(s)`}>
            <DataTable<ReportRecord>
              columns={[
                { key: "title", label: "Title" },
                { key: "kind", label: "Kind" },
                { key: "format", label: "Format" },
                { key: "sha256", label: "SHA-256" },
                { key: "created_at", label: "Created" },
                { key: "actions", label: "Actions" },
              ]}
              data={reports}
              renderCell={(value, row, column) => {
                if (column.key === "kind" || column.key === "format") {
                  return <Badge variant="secondary">{String(value)}</Badge>;
                }
                if (column.key === "sha256") {
                  return <span className="font-mono text-[10px]">{String(value).slice(0, 16)}…</span>;
                }
                if (column.key === "actions") {
                  return (
                    <span className="flex gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => setViewing(row)}>View</Button>
                      <Button size="sm" variant="danger" onClick={() => void run(() => deleteReport(row.id).then(() => undefined), "Report deleted.")}>
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </Button>
                    </span>
                  );
                }
                return <span className="text-text-primary">{String(value ?? "—")}</span>;
              }}
            />
          </SectionCard>
        )}

        <Dialog open={createOpen} onOpenChange={setCreateOpen} title="Create report" description="Stored with a SHA-256 integrity hash.">
          <div className="space-y-3">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Report title" aria-label="Report title" />
            <select className={SELECT_CLASS} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Report kind">
              <option value="case">case</option>
              <option value="investigation">investigation</option>
              <option value="audit">audit</option>
              <option value="agent">agent</option>
              <option value="platform">platform</option>
            </select>
            <Input value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Summary" aria-label="Summary" />
            <Textarea value={content} onChange={(e) => setContent(e.target.value)} placeholder="Report content (Markdown)" aria-label="Report content" />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button variant="primary" size="sm" disabled={busy || !title.trim() || !content.trim()} onClick={() => void handleCreate()}>
                Create report
              </Button>
            </div>
          </div>
        </Dialog>

        <Dialog open={viewing !== null} onOpenChange={(open) => { if (!open) setViewing(null); }} title={viewing?.title ?? "Report"} description={viewing ? `${viewing.kind} · ${viewing.format}` : ""}>
          {viewing && (
            <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-black-deep p-4 font-mono text-[11px] leading-relaxed text-text-secondary">
              {viewing.content}
            </pre>
          )}
        </Dialog>
      </div>
    </PageShell>
  );
}
