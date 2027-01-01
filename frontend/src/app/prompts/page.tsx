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
import { MessageSquareText, Play, Plus, Search, Trash2 } from "lucide-react";
import {
  createPrompt,
  deletePrompt,
  listPrompts,
  renderPrompt,
  searchPrompts,
  type PromptTemplate,
} from "@/lib/prompts";

export default function PromptsPage() {
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("general");
  const [description, setDescription] = useState("");
  const [content, setContent] = useState("");
  const [variables, setVariables] = useState("");

  const [rendering, setRendering] = useState<PromptTemplate | null>(null);
  const [renderValues, setRenderValues] = useState<Record<string, string>>({});
  const [rendered, setRendered] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = query.trim() ? { templates: await searchPrompts(query.trim()) } : await listPrompts();
      setTemplates(data.templates);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load prompt templates.");
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const handleCreate = async () => {
    setBusy(true);
    setActionError(null);
    try {
      await createPrompt({
        name: name.trim(),
        content,
        category,
        description,
        variables: variables.split(",").map((v) => v.trim()).filter(Boolean),
      });
      setCreateOpen(false);
      setName("");
      setContent("");
      setVariables("");
      setNotice("Prompt template created.");
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to create template.");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: number) => {
    setActionError(null);
    try {
      await deletePrompt(id);
      setNotice("Template deleted.");
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to delete template.");
    }
  };

  const handleRender = async () => {
    if (!rendering) return;
    setBusy(true);
    setActionError(null);
    try {
      const result = await renderPrompt(rendering.id, renderValues);
      setRendered(result.rendered);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Render failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell sectionTitle="Prompt Library" sectionSubtitle="Reusable prompt templates">
      <div className="p-6">
        <PageHeader
          title="Prompt Library"
          subtitle="Reusable templates with {{variables}} — render, copy into chat or agent runs."
          actions={
            <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden /> New template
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

        <div className="relative mb-6 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search templates…" aria-label="Search templates" className="pl-9" />
        </div>

        {loading ? (
          <LoadingState message="Loading prompt templates…" />
        ) : error ? (
          <ErrorState title="Prompt library unavailable" message={error} onRetry={() => void load()} />
        ) : templates.length === 0 ? (
          <EmptyState
            title="No prompt templates"
            description="Create a reusable template with {{variables}} for repeatable prompts."
            icon={MessageSquareText}
            accent="purple"
            actionLabel="New template"
            onAction={() => setCreateOpen(true)}
          />
        ) : (
          <SectionCard title="Templates" description={`${templates.length} template(s)`}>
            <DataTable<PromptTemplate>
              columns={[
                { key: "name", label: "Name" },
                { key: "category", label: "Category" },
                { key: "variables", label: "Variables" },
                { key: "is_builtin", label: "Type" },
                { key: "actions", label: "Actions" },
              ]}
              data={templates}
              renderCell={(value, row, column) => {
                if (column.key === "variables") {
                  const vars = Array.isArray(value) ? (value as string[]) : [];
                  return <span className="font-mono text-[11px]">{vars.length ? vars.map((v) => `{{${v}}}`).join(" ") : "—"}</span>;
                }
                if (column.key === "is_builtin") {
                  return <Badge variant={value ? "brand" : "secondary"}>{value ? "builtin" : "custom"}</Badge>;
                }
                if (column.key === "actions") {
                  return (
                    <span className="flex gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => { setRendering(row); setRendered(null); setRenderValues({}); }}>
                        <Play className="mr-1 h-3.5 w-3.5" aria-hidden /> Render
                      </Button>
                      {!row.is_builtin && (
                        <Button size="sm" variant="danger" onClick={() => void handleDelete(row.id)}>
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      )}
                    </span>
                  );
                }
                return <span className="text-text-primary">{String(value ?? "—")}</span>;
              }}
            />
          </SectionCard>
        )}

        <Dialog open={createOpen} onOpenChange={setCreateOpen} title="New prompt template" description="Use {{variable}} placeholders in the content.">
          <div className="space-y-3">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Template name" aria-label="Template name" />
            <Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category" aria-label="Category" />
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description" aria-label="Description" />
            <Textarea value={content} onChange={(e) => setContent(e.target.value)} placeholder="Prompt content with {{variables}}" aria-label="Prompt content" />
            <Input value={variables} onChange={(e) => setVariables(e.target.value)} placeholder="Variables (comma separated)" aria-label="Variables" />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button variant="primary" size="sm" disabled={busy || !name.trim() || !content.trim()} onClick={() => void handleCreate()}>
                Create template
              </Button>
            </div>
          </div>
        </Dialog>

        <Dialog open={rendering !== null} onOpenChange={(open) => { if (!open) setRendering(null); }} title={rendering ? `Render: ${rendering.name}` : "Render"} description="Fill the variables to render this template.">
          {rendering && (
            <div className="space-y-3">
              <p className="whitespace-pre-wrap rounded-lg border border-border bg-black-deep p-3 font-mono text-[11px] text-text-secondary">{rendering.content}</p>
              {rendering.variables.map((v) => (
                <Input
                  key={v}
                  value={renderValues[v] ?? ""}
                  onChange={(e) => setRenderValues((prev) => ({ ...prev, [v]: e.target.value }))}
                  placeholder={`{{${v}}}`}
                  aria-label={`Variable ${v}`}
                />
              ))}
              {rendered !== null && (
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-brand-violet/30 bg-brand-violet/5 p-3 font-mono text-[11px] text-text-primary">{rendered}</pre>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="ghost" size="sm" onClick={() => setRendering(null)}>Close</Button>
                <Button variant="primary" size="sm" disabled={busy} onClick={() => void handleRender()}>Render</Button>
              </div>
            </div>
          )}
        </Dialog>
      </div>
    </PageShell>
  );
}
