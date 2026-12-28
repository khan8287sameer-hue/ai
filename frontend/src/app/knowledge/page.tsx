"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useSidebar } from "@/hooks/use-sidebar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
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
} from "lucide-react";
import {
  getKnowledgeDocuments,
  createKnowledgeDocument,
  updateKnowledgeDocument,
  deleteKnowledgeDocument,
  type KnowledgeDocument,
} from "@/lib/api";

const BASE_CATEGORIES = [
  "general",
  "architecture",
  "reference",
  "procedure",
  "research",
];

function formatTimestamp(value: string): string {
  const iso =
    value.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value}Z`;
  return new Date(iso).toLocaleString();
}

function parseTags(raw: string): string[] {
  return raw
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

export default function KnowledgePage() {
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();

  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [queryInput, setQueryInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formContent, setFormContent] = useState("");
  const [formCategory, setFormCategory] = useState("general");
  const [formTags, setFormTags] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const loadDocuments = useCallback(
    async (query: string, category: string) => {
      try {
        const res = await getKnowledgeDocuments({
          query: query || undefined,
          category: category || undefined,
          limit: 200,
        });
        setDocuments(res.documents);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load knowledge documents"
        );
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      await loadDocuments(activeQuery, categoryFilter);
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [activeQuery, categoryFilter, loadDocuments]);

  const categories = useMemo(() => {
    const seen = new Set(BASE_CATEGORIES);
    documents.forEach((d) => {
      if (d.category) seen.add(d.category);
    });
    if (categoryFilter) seen.add(categoryFilter);
    return Array.from(seen);
  }, [documents, categoryFilter]);

  const reload = async () => {
    setError(null);
    setLoading(true);
    await loadDocuments(activeQuery, categoryFilter);
    setLoading(false);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setExpandedIds(new Set());
    setActiveQuery(queryInput.trim());
  };

  const handleClearSearch = () => {
    setQueryInput("");
    setError(null);
    setExpandedIds(new Set());
    setActiveQuery("");
  };

  const openCreateDialog = () => {
    setEditingId(null);
    setFormTitle("");
    setFormContent("");
    setFormCategory(categoryFilter || "general");
    setFormTags("");
    setError(null);
    setDialogOpen(true);
  };

  const openEditDialog = (doc: KnowledgeDocument) => {
    setEditingId(doc.id);
    setFormTitle(doc.title);
    setFormContent(doc.content);
    setFormCategory(doc.category || "general");
    setFormTags((doc.tags || []).join(", "));
    setError(null);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    const title = formTitle.trim();
    const content = formContent.trim();
    if (!title || !content || saving) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        title,
        content,
        category: formCategory.trim() || "general",
        tags: parseTags(formTags),
      };
      if (editingId === null) {
        await createKnowledgeDocument({ ...payload, source: "manual" });
      } else {
        await updateKnowledgeDocument(editingId, payload);
      }
      setDialogOpen(false);
      setEditingId(null);
      await loadDocuments(activeQuery, categoryFilter);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save knowledge document"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (doc: KnowledgeDocument) => {
    if (!window.confirm(`Delete knowledge document '${doc.title}'?`)) return;
    setBusyId(doc.id);
    setError(null);
    try {
      await deleteKnowledgeDocument(doc.id);
      setExpandedIds((prev) => {
        const next = new Set(prev);
        next.delete(doc.id);
        return next;
      });
      await loadDocuments(activeQuery, categoryFilter);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete knowledge document"
      );
    } finally {
      setBusyId(null);
    }
  };

  const toggleExpanded = (id: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const hasActiveFilter = Boolean(activeQuery || categoryFilter);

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
          sectionTitle="Knowledge Base"
          sectionSubtitle="Local knowledge documents with full-text search"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper>
          <ContentArea className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col">
                <h2 className="text-sm font-semibold text-text-primary">
                  Knowledge Base
                </h2>
                <p className="text-xs text-text-muted">
                  Store and search local reference documents.
                </p>
              </div>
              <Button variant="primary" size="sm" onClick={openCreateDialog}>
                <Plus className="w-3 h-3" />
                New Document
              </Button>
            </div>

            {/* Honest capability note */}
            <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-3">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
              <p className="text-[11px] leading-relaxed text-text-secondary">
                Documents are stored in the local SQLite database and indexed
                with FTS5 for full-text search.{" "}
                <span className="font-medium text-text-primary">
                  Automatic retrieval into chat responses (RAG) is not yet
                  implemented
                </span>{" "}
                - search here is the primary way to query the knowledge base.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-ef4444/30 bg-ef4444/10"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-ef4444" />
                  <p className="text-xs text-ef4444">{error}</p>
                </div>
              </div>
            )}

            {/* Search controls */}
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
                <Input
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder="Search documents (full-text)..."
                  aria-label="Search knowledge documents"
                  className="h-9 pl-8 pr-8 text-xs"
                />
                {queryInput && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-text-muted hover:text-text-primary"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setExpandedIds(new Set());
                  }}
                  aria-label="Filter by category"
                  className="h-9 rounded-md border border-border bg-black-deep px-2 text-xs text-text-secondary focus:outline-none focus:ring-2 focus:ring-neon-green"
                >
                  <option value="">All categories</option>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <Button type="submit" variant="secondary" size="sm">
                  Search
                </Button>
              </div>
            </form>

            {activeQuery && (
              <p className="text-[11px] text-text-muted">
                Results for &ldquo;{activeQuery}&rdquo; &middot; {documents.length} document
                {documents.length === 1 ? "" : "s"}
              </p>
            )}

            {loading ? (
              <div className="flex items-center justify-center py-12">
                <p className="text-text-muted">Loading documents...</p>
              </div>
            ) : documents.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <BookOpen className="w-12 h-12 text-text-muted mb-4" />
                <h3 className="text-sm font-semibold text-text-primary mb-2">
                  {hasActiveFilter
                    ? "No matching documents"
                    : "No knowledge documents yet"}
                </h3>
                <p className="text-xs text-text-muted max-w-xs px-4">
                  {hasActiveFilter
                    ? "Try a different search term or category, or clear the filters."
                    : "Add your first document to build a local, searchable knowledge base."}
                </p>
                {hasActiveFilter && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-3"
                    onClick={() => {
                      setQueryInput("");
                      setActiveQuery("");
                      setCategoryFilter("");
                    }}
                  >
                    Clear filters
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {documents.map((doc) => {
                  const expanded = expandedIds.has(doc.id);
                  const isLong = doc.content.length > 260;
                  return (
                    <Card
                      key={doc.id}
                      className="p-3 hover:border-border-hover transition-colors"
                      data-testid={`knowledge-card-${doc.id}`}
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="mb-1 flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-medium text-text-primary break-words">
                              {doc.title}
                            </h4>
                            <Badge variant="secondary" className="text-[10px]">
                              {doc.category}
                            </Badge>
                          </div>
                          <p
                            className={cn(
                              "whitespace-pre-wrap break-words text-xs leading-relaxed text-text-secondary",
                              !expanded && isLong && "line-clamp-4"
                            )}
                          >
                            {doc.content}
                          </p>
                          {isLong && (
                            <button
                              type="button"
                              onClick={() => toggleExpanded(doc.id)}
                              className="mt-1 text-[11px] font-medium text-neon-green hover:underline"
                            >
                              {expanded ? "Show less" : "Show more"}
                            </button>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-text-muted">
                            {doc.tags && doc.tags.length > 0 && (
                              <span className="flex flex-wrap items-center gap-1">
                                <Tag className="h-3 w-3" />
                                {doc.tags.map((tag) => (
                                  <Badge
                                    key={tag}
                                    variant="default"
                                    className="text-[10px]"
                                  >
                                    {tag}
                                  </Badge>
                                ))}
                              </span>
                            )}
                            <span>Source: {doc.source}</span>
                            <span>Updated {formatTimestamp(doc.updated_at)}</span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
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
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete ${doc.title}`}
                            title="Delete document"
                            disabled={busyId === doc.id}
                            onClick={() => handleDelete(doc)}
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}

            <div className="flex justify-end">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void reload()}
                disabled={loading}
              >
                <RefreshCw className="w-3 h-3" />
                Refresh
              </Button>
            </div>

            {/* Create / Edit Document Dialog */}
            {dialogOpen && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
                role="dialog"
                aria-modal="true"
                aria-label={
                  editingId === null
                    ? "Create Knowledge Document"
                    : "Edit Knowledge Document"
                }
              >
                <Card className="max-h-[90vh] w-full max-w-lg overflow-y-auto p-6">
                  <CardHeader>
                    <CardTitle>
                      {editingId === null
                        ? "New Knowledge Document"
                        : "Edit Knowledge Document"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div>
                        <label
                          htmlFor="doc-title"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Title
                        </label>
                        <Input
                          id="doc-title"
                          value={formTitle}
                          onChange={(e) => setFormTitle(e.target.value)}
                          placeholder="Document title"
                          autoFocus
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="doc-category"
                            className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                          >
                            Category
                          </label>
                          <Input
                            id="doc-category"
                            value={formCategory}
                            onChange={(e) => setFormCategory(e.target.value)}
                            placeholder="general"
                            list="knowledge-category-options"
                          />
                          <datalist id="knowledge-category-options">
                            {categories.map((cat) => (
                              <option key={cat} value={cat} />
                            ))}
                          </datalist>
                        </div>
                        <div>
                          <label
                            htmlFor="doc-tags"
                            className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                          >
                            Tags (comma separated)
                          </label>
                          <Input
                            id="doc-tags"
                            value={formTags}
                            onChange={(e) => setFormTags(e.target.value)}
                            placeholder="local-first, security"
                          />
                        </div>
                      </div>
                      <div>
                        <label
                          htmlFor="doc-content"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Content
                        </label>
                        <Textarea
                          id="doc-content"
                          value={formContent}
                          onChange={(e) => setFormContent(e.target.value)}
                          placeholder="Write the document content..."
                          rows={8}
                          className="text-xs"
                        />
                      </div>
                    </div>
                  </CardContent>
                  <CardFooter>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={saving}
                        onClick={() => setDialogOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={
                          !formTitle.trim() || !formContent.trim() || saving
                        }
                        onClick={handleSave}
                      >
                        {saving
                          ? "Saving..."
                          : editingId === null
                            ? "Create Document"
                            : "Save Changes"}
                      </Button>
                    </div>
                  </CardFooter>
                </Card>
              </div>
            )}
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
