"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { DataTable } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  BookOpen,
  Plus,
  Trash2,
  Edit2,
  RefreshCw,
  AlertCircle,
  Info,
  Search,
  X,
  Tag,
  FileText,
  Clock,
} from "lucide-react";
import {
  getKnowledgeDocuments,
  createKnowledgeDocument,
  updateKnowledgeDocument,
  deleteKnowledgeDocument,
  type KnowledgeDocument,
} from "@/lib/api";

const BASE_CATEGORIES = ["general", "architecture", "reference", "procedure", "research"];

function formatTimestamp(value: string): string {
  const iso = value.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value}Z`;
  return new Date(iso).toLocaleString();
}

function parseTags(raw: string): string[] {
  return raw.split(",").map((t) => t.trim()).filter(Boolean);
}

export default function KnowledgePage() {
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [queryInput, setQueryInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formContent, setFormContent] = useState("");
  const [formCategory, setFormCategory] = useState("general");
  const [formTags, setFormTags] = useState("");
  const [saving, setSaving] = useState(false);

  const loadDocuments = useCallback(async () => {
    setError(null);
    try {
      const res = await getKnowledgeDocuments({
        query: activeQuery || undefined,
        category: categoryFilter || undefined,
        limit: 200,
      });
      setDocuments(res.documents);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load knowledge documents");
    } finally {
      setLoading(false);
    }
  }, [activeQuery, categoryFilter]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadDocuments();
    }, 0);
    return () => clearTimeout(id);
  }, [loadDocuments]);

  const refresh = useCallback(async () => {
    await loadDocuments();
  }, [loadDocuments]);

  const categories = useMemo(() => {
    const seen = new Set(BASE_CATEGORIES);
    documents.forEach((d) => {
      if (d.category) seen.add(d.category);
    });
    return Array.from(seen).sort();
  }, [documents]);

  const tags = useMemo(() => {
    const seen = new Set<string>();
    documents.forEach((d) => {
      d.tags?.forEach((t) => seen.add(t));
    });
    return Array.from(seen).sort();
  }, [documents]);

  const openCreateDialog = () => {
    setEditingId(null);
    setFormTitle("");
    setFormContent("");
    setFormCategory("general");
    setFormTags("");
    setError(null);
    setDialogOpen(true);
  };

  const openEditDialog = (doc: KnowledgeDocument) => {
    setEditingId(doc.id);
    setFormTitle(doc.title);
    setFormContent(doc.content);
    setFormCategory(doc.category ?? "general");
    setFormTags(Array.isArray(doc.tags) ? doc.tags.join(", ") : "");
    setError(null);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    const title = formTitle.trim();
    if (!title || saving) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        title,
        content: formContent.trim(),
        category: formCategory.trim() || "general",
        tags: parseTags(formTags),
      };
      if (editingId === null) {
        await createKnowledgeDocument(payload);
      } else {
        await updateKnowledgeDocument(editingId, payload);
      }
      setDialogOpen(false);
      setEditingId(null);
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save document");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    const doc = documents.find((d) => d.id === id);
    if (!doc || !window.confirm(`Delete document '${doc.title}'?`)) return;
    try {
      await deleteKnowledgeDocument(id);
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete document");
    }
  };

  const handleSearch = () => {
    setActiveQuery(queryInput.trim());
  };

  const columns = useMemo<{ key: string; label: string }[]>(
    () => [
      { key: "title", label: "Document" },
      { key: "category", label: "Category" },
      { key: "updated", label: "Updated" },
    ],
    []
  );

  return (
    <PageShell sectionTitle="Knowledge Base" sectionSubtitle="Knowledge Intelligence Centre">
      <div className="p-6">
        <PageHeader
          title="Knowledge Intelligence Centre"
          subtitle="Manage knowledge sources, search indexed documents, and review ingestion status. Document data comes from the local knowledge base — nothing is fabricated."
        />

        <div className="grid gap-4 sm:grid-cols-4 mb-6">
          <SectionCard title="Documents" accent="purple" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{documents.length}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">indexed</p>
          </SectionCard>
          <SectionCard title="Categories" accent="cyan" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{categories.length}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">in use</p>
          </SectionCard>
          <SectionCard title="Tags" accent="magenta" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{tags.length}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">distinct</p>
          </SectionCard>
          <SectionCard title="Ingestion progress" accent="orange" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-secondary">—</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">not tracked</p>
          </SectionCard>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{error}</p>
            </div>
          </div>
        )}

        <SectionCard title="Document library" description="Search and filter your indexed knowledge documents.">
          <div className="flex flex-col sm:flex-row gap-3 mb-4">
            <div className="flex-1 min-w-0 relative">
              <Search className="absolute left-3 top-3 h-4 w-4 text-text-muted" />
              <Input
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSearch();
                }}
                placeholder="Search documents…"
                className="pl-9"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-auto rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setQueryInput("");
                setActiveQuery("");
                setCategoryFilter("");
              }}
            >
              <X className="w-3 h-3" />
            </Button>
            <Button variant="primary" size="sm" onClick={handleSearch}>
              Search
            </Button>
          </div>

          {loading ? (
            <div className="min-h-[300px] flex items-center justify-center">
              <div className="h-8 w-8 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin mb-3" />
              <p className="text-xs text-text-muted">Loading documents…</p>
            </div>
          ) : documents.length === 0 ? (
            <EmptyState
              title="No documents found"
              description={
                activeQuery || categoryFilter
                  ? "No documents match your current search or filter."
                  : "Create your first knowledge document to build the library."
              }
              icon={FileText}
              accent="purple"
              actionLabel="Create document"
              onAction={openCreateDialog}
            />
          ) : (
            <div className="space-y-3">
              {documents.map((doc) => (
                <div
                  key={doc.id}
                  className="rounded-lg border border-border bg-surface p-4 flex items-center justify-between gap-3 hover:border-border-hover transition-colors group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg border border-border flex items-center justify-center flex-shrink-0">
                      <FileText className="w-5 h-5 text-viz-cyan" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h4 className="font-mono text-sm text-text-primary truncate">
                          {doc.title}
                        </h4>
                        <Badge variant="secondary" className="text-[10px] px-2 py-1">
                          {doc.category ?? "general"}
                        </Badge>
                      </div>
                      <p className="text-[10px] text-text-muted mt-1 truncate max-w-[200px]">
                        {doc.content?.slice(0, 120)}…
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-muted">
                        {doc.tags?.map((tag) => (
                          <span key={tag} className="rounded border border-border/50 bg-black-deep px-2 py-0.5">
                            #{tag}
                          </span>
                        ))}
                        <span>·</span>
                        <span className="text-text-muted">{formatTimestamp(doc.updated_at)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Edit ${doc.title}`}
                      title="Edit document"
                      onClick={() => openEditDialog(doc)}
                    >
                      <Edit2 className="w-3 h-3" />
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      aria-label={`Delete ${doc.title}`}
                      title="Delete document"
                      onClick={() => handleDelete(doc.id)}
                    >
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="About knowledge data"
          description="Documents are stored in the local knowledge base. Indexing status, ingestion history, and relationship graphs require backend support not yet implemented."
          accent="green"
        >
          <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
            <p className="text-[11px] leading-relaxed text-text-secondary">
              Ingestion progress, citation display, and knowledge relationship
              graphs are not tracked in this build. These are shown as
              unavailable rather than fabricated.
            </p>
          </div>
        </SectionCard>

        <Dialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          title={editingId === null ? "Create Document" : "Edit Document"}
          description="Create or edit a knowledge document with title, content, category, and tags."
        >
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Title
              </label>
              <Input
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="Document title"
                autoFocus
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Content
              </label>
              <Textarea
                value={formContent}
                onChange={(e) => setFormContent(e.target.value)}
                placeholder="Document content"
                rows={4}
                className="text-xs font-mono"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                  Category
                </label>
                <select
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value)}
                  className="w-full rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                >
                  {BASE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                  Tags (comma-separated)
                </label>
                <Input
                  value={formTags}
                  onChange={(e) => setFormTags(e.target.value)}
                  placeholder="architecture, reference"
                />
              </div>
            </div>
          </div>
          <div className="mt-6 flex gap-2">
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" disabled={!formTitle.trim() || saving} onClick={handleSave} isLoading={saving}>
              {saving ? "Saving…" : editingId === null ? "Create Document" : "Save Changes"}
            </Button>
          </div>
        </Dialog>
      </div>
    </PageShell>
  );
}
