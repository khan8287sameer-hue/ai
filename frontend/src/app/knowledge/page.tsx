"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Edit2,
  FileText,
  Info,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  getKnowledgeDocuments,
  createKnowledgeDocument,
  updateKnowledgeDocument,
  deleteKnowledgeDocument,
  type KnowledgeDocument,
} from "@/lib/api";
import {
  getRagStats,
  ingestFile,
  reindexDocument,
  searchRag,
  type RagIngestResult,
  type RagSearchMode,
  type RagSearchResult,
  type RagStats,
} from "@/lib/rag";

const BASE_CATEGORIES = ["general", "architecture", "reference", "procedure", "research"];

const ACCEPTED_UPLOAD_EXTENSIONS =
  ".txt,.md,.markdown,.py,.js,.jsx,.ts,.tsx,.json,.csv,.html,.htm,.css,.yml,.yaml,.sql,.xml,.ini,.toml,.log,.rst,.pdf,.docx";

function formatTimestamp(value: string): string {
  const iso = value.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value}Z`;
  return new Date(iso).toLocaleString();
}

function parseTags(raw: string): string[] {
  return raw.split(",").map((t) => t.trim()).filter(Boolean);
}

function ingestionSummary(result: RagIngestResult): string {
  const chunks = result.job.chunks_total;
  const embedded = result.embedding.embedded;
  const unavailable = result.embedding.unavailable;
  const parts = [`${chunks} chunk${chunks === 1 ? "" : "s"} indexed`];
  parts.push(`${embedded} embedded`);
  if (unavailable > 0) {
    parts.push(`${unavailable} keyword-only (embeddings unavailable)`);
  }
  return parts.join(" · ");
}

export default function KnowledgePage() {
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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

  // Index status
  const [stats, setStats] = useState<RagStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [reindexingId, setReindexingId] = useState<number | null>(null);

  // File ingestion
  const [ingestOpen, setIngestOpen] = useState(false);
  const [ingestInputKey, setIngestInputKey] = useState(0);
  const [ingestFileSel, setIngestFileSel] = useState<File | null>(null);
  const [ingestTitle, setIngestTitle] = useState("");
  const [ingestCategory, setIngestCategory] = useState("general");
  const [ingestTags, setIngestTags] = useState("");
  const [ingesting, setIngesting] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [ingestResult, setIngestResult] = useState<RagIngestResult | null>(null);

  // Semantic / hybrid search
  const [semQuery, setSemQuery] = useState("");
  const [semMode, setSemMode] = useState<RagSearchMode>("hybrid");
  const [semTopK, setSemTopK] = useState(5);
  const [semCategory, setSemCategory] = useState("");
  const [semResults, setSemResults] = useState<RagSearchResult[]>([]);
  const [semLoading, setSemLoading] = useState(false);
  const [semError, setSemError] = useState<string | null>(null);
  const [semSearched, setSemSearched] = useState(false);
  const [semEmbeddingModel, setSemEmbeddingModel] = useState("");
  const [expandedChunkId, setExpandedChunkId] = useState<number | null>(null);
  const [previewResult, setPreviewResult] = useState<RagSearchResult | null>(null);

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

  const loadStats = useCallback(async () => {
    try {
      setStatsError(null);
      const res = await getRagStats();
      setStats(res);
    } catch (err) {
      setStatsError(err instanceof Error ? err.message : "Failed to load index status");
    } finally {
      setStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadDocuments();
    }, 0);
    return () => clearTimeout(id);
  }, [loadDocuments]);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadStats();
    }, 0);
    return () => clearTimeout(id);
  }, [loadStats]);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadDocuments(), loadStats()]);
  }, [loadDocuments, loadStats]);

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
        setNotice(
          `Document “${title}” created. Click the index button on the document to build its chunk index for search.`
        );
      } else {
        await updateKnowledgeDocument(editingId, payload);
        setNotice(
          `Document “${title}” updated. Rebuild its index to refresh its searchable chunks.`
        );
      }
      setDialogOpen(false);
      setEditingId(null);
      await refreshAll();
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
      setNotice(`Document “${doc.title}” deleted along with its indexed chunks.`);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete document");
    }
  };

  const handleReindex = async (doc: KnowledgeDocument) => {
    if (reindexingId !== null) return;
    setReindexingId(doc.id);
    setError(null);
    setNotice(null);
    try {
      const result = await reindexDocument(doc.id);
      let message = `Indexed “${doc.title}”: ${ingestionSummary(result)}.`;
      if (result.embedding.unavailable > 0) {
        message += " Keyword search is active; embeddings unavailable — run Ollama and pull the embedding model to enable semantic search.";
      }
      setNotice(message);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to build index");
    } finally {
      setReindexingId(null);
    }
  };

  const openIngestDialog = () => {
    setIngestFileSel(null);
    setIngestTitle("");
    setIngestCategory("general");
    setIngestTags("");
    setIngestError(null);
    setIngestResult(null);
    setIngestInputKey((k) => k + 1);
    setIngestOpen(true);
  };

  const handleIngest = async () => {
    if (!ingestFileSel || ingesting) return;
    setIngesting(true);
    setIngestError(null);
    setIngestResult(null);
    try {
      const formData = new FormData();
      formData.append("file", ingestFileSel);
      if (ingestTitle.trim()) formData.append("title", ingestTitle.trim());
      formData.append("category", ingestCategory.trim() || "general");
      if (ingestTags.trim()) formData.append("tags", ingestTags.trim());
      const result = await ingestFile(formData);
      setIngestResult(result);
      await refreshAll();
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : "Failed to ingest file");
    } finally {
      setIngesting(false);
    }
  };

  const handleSearch = () => {
    setActiveQuery(queryInput.trim());
  };

  const handleSemanticSearch = async () => {
    const query = semQuery.trim();
    if (!query || semLoading) {
      if (!query) {
        setSemResults([]);
        setSemSearched(false);
        setSemError(null);
      }
      return;
    }
    setSemLoading(true);
    setSemError(null);
    try {
      const res = await searchRag({
        query,
        mode: semMode,
        top_k: semTopK,
        category: semCategory || undefined,
      });
      setSemResults(res.results);
      setSemEmbeddingModel(res.embedding_model);
      setSemSearched(true);
      setExpandedChunkId(null);
    } catch (err) {
      setSemResults([]);
      setSemSearched(true);
      setSemError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setSemLoading(false);
    }
  };

  const resetSemanticSearch = () => {
    setSemQuery("");
    setSemCategory("");
    setSemMode("hybrid");
    setSemTopK(5);
    setSemResults([]);
    setSemError(null);
    setSemSearched(false);
    setExpandedChunkId(null);
  };

  const embeddingIssue = Boolean(
    stats && (stats.unavailable_chunks > 0 || stats.last_embedding_error)
  );
  const allEmbedded = Boolean(
    stats &&
      stats.chunks > 0 &&
      stats.unavailable_chunks === 0 &&
      stats.pending_chunks === 0
  );

  return (
    <PageShell sectionTitle="Knowledge Base" sectionSubtitle="Knowledge Intelligence Centre">
      <div className="p-6">
        <PageHeader
          title="Knowledge Intelligence Centre"
          subtitle="Manage knowledge sources, ingest files, build local chunk indexes, and search with keyword, vector, or hybrid retrieval. Document data comes from the local knowledge base — nothing is fabricated."
        />

        <div className="grid gap-4 grid-cols-2 lg:grid-cols-4 mb-6">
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
            <span className="text-3xl font-mono font-bold text-text-primary">
              {stats ? `${stats.embedded_chunks}/${stats.chunks}` : "—"}
            </span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">
              {stats ? "chunks embedded" : "status unavailable"}
            </p>
          </SectionCard>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-viz-red shrink-0" />
              <p className="text-xs text-viz-red">{error}</p>
            </div>
          </div>
        )}

        {notice && (
          <div role="status" className="mb-4 rounded-lg border border-neon-green/30 bg-neon-green/5 p-3">
            <div className="flex items-start gap-2">
              <Info className="w-4 h-4 text-neon-green shrink-0 mt-0.5" />
              <p className="flex-1 text-xs text-text-secondary">{notice}</p>
              <button
                type="button"
                aria-label="Dismiss notice"
                onClick={() => setNotice(null)}
                className="rounded p-0.5 text-text-muted hover:text-text-primary"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        <SectionCard
          title="Index status"
          description="Local chunk index and embedding runtime status."
          accent={embeddingIssue ? "orange" : "cyan"}
        >
          {statsLoading && !stats ? (
            <div className="flex items-center gap-2 text-xs text-text-muted">
              <div className="h-4 w-4 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin" />
              Loading index status…
            </div>
          ) : statsError && !stats ? (
            <div className="rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
              <p className="text-xs text-viz-red">{statsError}</p>
            </div>
          ) : stats ? (
            <div className="space-y-3">
              <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
                <div className="rounded-lg border border-border bg-black-deep p-3">
                  <p className="text-[10px] uppercase tracking-wider text-text-muted">Documents</p>
                  <p className="mt-1 font-mono text-lg font-bold text-text-primary">{stats.documents}</p>
                </div>
                <div className="rounded-lg border border-border bg-black-deep p-3">
                  <p className="text-[10px] uppercase tracking-wider text-text-muted">Chunks</p>
                  <p className="mt-1 font-mono text-lg font-bold text-text-primary">{stats.chunks}</p>
                </div>
                <div className="rounded-lg border border-border bg-black-deep p-3">
                  <p className="text-[10px] uppercase tracking-wider text-text-muted">Embedded</p>
                  <p className="mt-1 font-mono text-lg font-bold text-neon-green">{stats.embedded_chunks}</p>
                </div>
                <div className="rounded-lg border border-border bg-black-deep p-3">
                  <p className="text-[10px] uppercase tracking-wider text-text-muted">Not embedded</p>
                  <p className="mt-1 font-mono text-lg font-bold text-status-warning">
                    {stats.unavailable_chunks + stats.pending_chunks}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-mono text-text-muted">
                <span>
                  Embedding model: <span className="text-text-primary">{stats.embedding_model}</span>
                </span>
                <span>
                  Ollama: <span className="text-text-primary">{stats.ollama_base_url}</span>
                </span>
                <span>
                  Extraction: text ready · PDF {stats.supported_extraction?.pdf ? "ready" : "unavailable"} · DOCX{" "}
                  {stats.supported_extraction?.docx ? "ready" : "unavailable"}
                </span>
              </div>

              {embeddingIssue ? (
                <div className="rounded-lg border border-status-warning/30 bg-status-warning/10 p-3">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" />
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs text-status-warning">
                        Keyword search active; embeddings unavailable — run Ollama and pull{" "}
                        <span className="font-mono">{stats.embedding_model}</span> to enable semantic search.
                      </p>
                      {stats.last_embedding_error && (
                        <p className="break-words text-[10px] font-mono text-text-muted">
                          {stats.last_embedding_error}
                        </p>
                      )}
                      {stats.unavailable_chunks > 0 && (
                        <p className="text-[10px] text-text-muted">
                          {stats.unavailable_chunks} chunk{stats.unavailable_chunks === 1 ? "" : "s"} stored without
                          embeddings (keyword-only). Rebuild the index after Ollama is available to embed them.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ) : stats.pending_chunks > 0 ? (
                <p className="text-[11px] text-text-muted">
                  {stats.pending_chunks} chunk{stats.pending_chunks === 1 ? "" : "s"} pending embedding; keyword
                  search is active in the meantime.
                </p>
              ) : allEmbedded ? (
                <div className="flex items-center gap-2 text-[11px] text-neon-green">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  All indexed chunks have local embeddings ({stats.embedding_model}).
                </div>
              ) : (
                <p className="text-[11px] text-text-muted">
                  No chunks indexed yet. Ingest a file or build an index for an existing document to enable search.
                </p>
              )}
            </div>
          ) : null}
        </SectionCard>

        <SectionCard
          title="Semantic search"
          description="Search indexed chunks with keyword (SQLite FTS5), vector (Ollama embeddings), or hybrid reciprocal rank fusion."
          accent="purple"
        >
          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-3 h-4 w-4 text-text-muted" />
              <Input
                value={semQuery}
                onChange={(e) => setSemQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleSemanticSearch();
                }}
                placeholder="Search indexed chunks…"
                className="pl-9"
                aria-label="Semantic search query"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={semMode}
                onChange={(e) => setSemMode(e.target.value as RagSearchMode)}
                aria-label="Search mode"
                className="rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
              >
                <option value="hybrid">Hybrid (keyword + vector)</option>
                <option value="keyword">Keyword (FTS5)</option>
                <option value="vector">Vector (embeddings)</option>
              </select>
              <select
                value={semCategory}
                onChange={(e) => setSemCategory(e.target.value)}
                aria-label="Search category filter"
                className="rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
              >
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={semTopK}
                onChange={(e) => setSemTopK(Number(e.target.value))}
                aria-label="Number of results"
                className="rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
              >
                {[3, 5, 10, 20].map((k) => (
                  <option key={k} value={k}>
                    Top {k}
                  </option>
                ))}
              </select>
              <Button
                variant="primary"
                size="sm"
                onClick={() => void handleSemanticSearch()}
                disabled={!semQuery.trim() || semLoading}
                isLoading={semLoading}
              >
                Search
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Reset semantic search"
                title="Reset semantic search"
                onClick={resetSemanticSearch}
              >
                <X className="w-3 h-3" />
              </Button>
            </div>

            {semError && (
              <div role="alert" className="rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-viz-red" />
                  <p className="text-xs text-viz-red">{semError}</p>
                </div>
              </div>
            )}

            {semLoading ? (
              <div className="flex items-center justify-center gap-2 py-8">
                <div className="h-5 w-5 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin" />
                <p className="text-xs text-text-muted">Searching indexed chunks…</p>
              </div>
            ) : !semSearched ? (
              <div className="flex items-start gap-2 rounded-lg border border-border bg-black-deep p-3">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" />
                <p className="text-[11px] leading-relaxed text-text-muted">
                  Enter a query to search chunk content. Vector and hybrid modes require local embeddings from
                  Ollama; if embeddings are unavailable, keyword results are still returned and vector results stay
                  empty rather than fabricated.
                </p>
              </div>
            ) : semResults.length === 0 && !semError ? (
              <EmptyState
                title="No matching chunks found"
                description="No indexed chunks matched this query. Try another query or mode, or build the document index first. Vector search requires local embeddings from Ollama."
                icon={Search}
                accent="purple"
                className="py-10"
              />
            ) : semResults.length > 0 ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-text-muted">
                  <span>
                    {semResults.length} result{semResults.length === 1 ? "" : "s"} · mode {semMode}
                  </span>
                  {semEmbeddingModel && <span>embedding model: {semEmbeddingModel}</span>}
                </div>
                {semResults.map((result) => {
                  const expanded = expandedChunkId === result.chunk_id;
                  return (
                    <div
                      key={result.chunk_id}
                      className="rounded-lg border border-border bg-surface p-4 hover:border-border-hover transition-colors"
                    >
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewResult(result)}
                            className="min-w-0 text-left"
                            title="Open chunk preview"
                          >
                            <h4 className="truncate font-mono text-sm text-text-primary hover:text-neon-green">
                              {result.title}
                            </h4>
                            <p className="mt-0.5 text-[10px] text-text-muted">
                              chunk #{result.chunk_index} · doc #{result.document_id} ·{" "}
                              {result.source || "unknown source"} · {result.category}
                            </p>
                          </button>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant={
                                result.match === "hybrid"
                                  ? "success"
                                  : result.match === "vector"
                                    ? "default"
                                    : "warning"
                              }
                              className="px-2 py-0.5 text-[10px]"
                            >
                              {result.match}
                            </Badge>
                            <Badge variant="secondary" className="px-2 py-0.5 text-[10px]">
                              score {result.score.toFixed(3)}
                            </Badge>
                          </div>
                        </div>
                        {result.embedding_status !== "embedded" && (
                          <p className="text-[10px] text-status-warning">
                            embedding: {result.embedding_status} (keyword-searchable only)
                          </p>
                        )}
                        <p
                          className={cn(
                            "whitespace-pre-wrap break-words text-xs leading-relaxed text-text-secondary",
                            expanded ? "" : "line-clamp-3"
                          )}
                        >
                          {result.content}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1 font-mono text-[10px] text-text-muted">
                            {result.tags?.map((tag) => (
                              <span
                                key={tag}
                                className="rounded border border-border/50 bg-black-deep px-2 py-0.5"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                          {result.content.length > 220 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedChunkId(expanded ? null : result.chunk_id)
                              }
                              className="inline-flex items-center gap-1 text-[10px] text-viz-cyan hover:text-neon-green"
                            >
                              {expanded ? (
                                <>
                                  <ChevronUp className="h-3 w-3" /> Less
                                </>
                              ) : (
                                <>
                                  <ChevronDown className="h-3 w-3" /> More
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        </SectionCard>

        <SectionCard title="Document library" description="Search and filter your indexed knowledge documents.">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" onClick={openCreateDialog}>
              <Plus className="w-3 h-3" />
              New Document
            </Button>
            <Button variant="secondary" size="sm" onClick={openIngestDialog}>
              <Upload className="w-3 h-3" />
              Ingest File
            </Button>
            <span className="text-[10px] text-text-muted">
              Upload .txt, .md, code, .json, .csv, .html, .pdf, .docx (max 10 MB)
            </span>
          </div>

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
                  : "Create your first knowledge document or ingest a file to build the library."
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
                  className="rounded-lg border border-border bg-surface p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:border-border-hover transition-colors group"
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
                      <p className="text-[10px] text-text-muted mt-1 truncate max-w-[260px]">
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
                  <div className="flex items-center gap-1 self-end sm:self-auto">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Build index for ${doc.title}`}
                      title="Build / rebuild index"
                      disabled={reindexingId === doc.id}
                      onClick={() => void handleReindex(doc)}
                    >
                      <RefreshCw
                        className={cn("w-3 h-3", reindexingId === doc.id && "animate-spin")}
                      />
                      <span className="ml-1 hidden md:inline">
                        {reindexingId === doc.id ? "Indexing…" : "Build index"}
                      </span>
                    </Button>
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
                      onClick={() => void handleDelete(doc.id)}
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
          description="Documents, chunks, embeddings, and ingestion jobs are stored locally in SQLite."
          accent="green"
        >
          <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
            <p className="text-[11px] leading-relaxed text-text-secondary">
              Manual documents and uploaded files are chunked and indexed locally. Embeddings are requested from
              your local Ollama runtime using the configured embedding model; when Ollama or the model is
              unavailable, chunks are marked unavailable and remain keyword-searchable via SQLite FTS5. Vector
              results are never fabricated — if embeddings are missing, vector search honestly returns no results.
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
            <Button variant="primary" size="sm" disabled={!formTitle.trim() || saving} onClick={() => void handleSave()} isLoading={saving}>
              {saving ? "Saving…" : editingId === null ? "Create Document" : "Save Changes"}
            </Button>
          </div>
        </Dialog>

        <Dialog
          open={ingestOpen}
          onOpenChange={setIngestOpen}
          title="Ingest File"
          description="Upload a document to extract text, build chunks, and attempt local embeddings."
        >
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                File (max 10 MB)
              </label>
              <input
                key={ingestInputKey}
                type="file"
                accept={ACCEPTED_UPLOAD_EXTENSIONS}
                onChange={(e) => {
                  setIngestFileSel(e.target.files?.[0] ?? null);
                  setIngestResult(null);
                  setIngestError(null);
                }}
                className="block w-full text-xs text-text-muted file:mr-3 file:rounded file:border-0 file:bg-neon-green/10 file:px-3 file:py-1.5 file:text-xs file:text-neon-green hover:file:bg-neon-green/20"
              />
              <p className="mt-1 break-all text-[10px] text-text-muted">
                Supported: txt, md, code, json, csv, html, css, yaml, sql, xml, ini, toml, log, rst, pdf, docx.
              </p>
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Title (optional)
              </label>
              <Input
                value={ingestTitle}
                onChange={(e) => setIngestTitle(e.target.value)}
                placeholder="Defaults to filename"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                  Category
                </label>
                <select
                  value={ingestCategory}
                  onChange={(e) => setIngestCategory(e.target.value)}
                  className="w-full rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                >
                  {categories.map((c) => (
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
                  value={ingestTags}
                  onChange={(e) => setIngestTags(e.target.value)}
                  placeholder="uploaded, docs"
                />
              </div>
            </div>

            {ingestError && (
              <div role="alert" className="rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
                <p className="text-xs text-viz-red">{ingestError}</p>
              </div>
            )}

            {ingestResult && (
              <div className="space-y-2 rounded-lg border border-border bg-black-deep p-3">
                <div className="flex items-start gap-2">
                  <Database className="mt-0.5 h-4 w-4 shrink-0 text-viz-cyan" />
                  <div className="min-w-0 space-y-1">
                    <p className="break-words text-xs text-text-primary">
                      Ingested “{ingestResult.document.title}” (#{ingestResult.document.id})
                    </p>
                    <p className="text-[11px] text-text-muted">{ingestionSummary(ingestResult)}</p>
                    <p className="text-[10px] font-mono text-text-muted">
                      job #{ingestResult.job.id} · {ingestResult.job.status} · embedding model:{" "}
                      {ingestResult.embedding.model}
                    </p>
                    {ingestResult.embedding.unavailable > 0 && (
                      <p className="text-[11px] text-status-warning">
                        Keyword search active; embeddings unavailable — run Ollama and pull{" "}
                        <span className="font-mono">{ingestResult.embedding.model}</span> to enable semantic
                        search.
                      </p>
                    )}
                    {ingestResult.embedding.error && ingestResult.embedding.unavailable > 0 && (
                      <p className="break-words text-[10px] font-mono text-text-muted">
                        {ingestResult.embedding.error}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="mt-6 flex gap-2">
            <Button variant="ghost" size="sm" disabled={ingesting} onClick={() => setIngestOpen(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!ingestFileSel || ingesting}
              onClick={() => void handleIngest()}
              isLoading={ingesting}
            >
              {ingesting ? "Ingesting…" : "Ingest & Index"}
            </Button>
          </div>
        </Dialog>

        <Dialog
          open={previewResult !== null}
          onOpenChange={(open) => {
            if (!open) setPreviewResult(null);
          }}
          title={previewResult?.title ?? "Chunk preview"}
          description={
            previewResult
              ? `Document #${previewResult.document_id} · chunk ${previewResult.chunk_index}`
              : undefined
          }
        >
          {previewResult && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-muted">
                <Badge variant="secondary">{previewResult.match}</Badge>
                <span>score {previewResult.score.toFixed(3)}</span>
                <span>source: {previewResult.source || "unknown"}</span>
                <span>category: {previewResult.category}</span>
                <span>embedding: {previewResult.embedding_status}</span>
              </div>
              {previewResult.tags?.length > 0 && (
                <div className="flex flex-wrap gap-1 font-mono text-[10px] text-text-muted">
                  {previewResult.tags.map((tag) => (
                    <span key={tag} className="rounded border border-border/50 bg-black-deep px-2 py-0.5">
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
              <div className="max-h-[50vh] overflow-y-auto rounded-md border border-border bg-black-deep p-3">
                <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-text-secondary">
                  {previewResult.content}
                </p>
              </div>
              <div className="flex justify-end">
                <Button variant="ghost" size="sm" onClick={() => setPreviewResult(null)}>
                  Close
                </Button>
              </div>
            </div>
          )}
        </Dialog>
      </div>
    </PageShell>
  );
}
