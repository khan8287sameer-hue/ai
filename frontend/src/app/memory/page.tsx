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
  Save,
  Trash2,
  Edit2,
  AlertTriangle,
  Info,
  Clock,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { useMemory } from "@/hooks/use-memory";

const CATEGORIES = [
  "fact",
  "preference",
  "decision",
  "technical",
  "instruction",
  "objective",
];

function formatTimestamp(value: string): string {
  const iso =
    value.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value}Z`;
  return new Date(iso).toLocaleString();
}

function categoryVariant(category: string): "secondary" | "default" | "success" | "warning" | "destructive" {
  const variants: Record<string, "secondary" | "default" | "success" | "warning" | "destructive"> = {
    fact: "secondary",
    preference: "default",
    decision: "success",
    technical: "secondary",
    instruction: "success",
    objective: "warning",
  };
  return variants[category] ?? "secondary";
}

export default function MemoryPage() {
  const {
    memories,
    loading,
    error,
    retrievalEnabled,
    retrievalSaving,
    setRetrievalEnabled,
    create,
    update,
    remove,
    clear,
  } = useMemory();

  const [openCreate, setOpenCreate] = useState(false);
  const [newContent, setNewContent] = useState("");
  const [newCategory, setNewCategory] = useState("fact");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editContent, setEditContent] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const handleRetrievalToggle = useCallback(async (enabled: boolean) => {
    try {
      await setRetrievalEnabled(enabled);
    } catch {
      // Error state is set by the hook and shown in the page banner.
    }
  }, [setRetrievalEnabled]);

  const handleCreate = useCallback(async () => {
    if (!newContent.trim() || creating) return;
    setCreating(true);
    try {
      await create({
        content: newContent.trim(),
        category: newCategory,
        source: "manual",
        importance: 5,
      });
      setNewContent("");
      setOpenCreate(false);
    } catch {
      // Error already set by hook
    } finally {
      setCreating(false);
    }
  }, [newContent, newCategory, creating, create]);

  const handleSaveEdit = useCallback(async () => {
    if (editingId === null || !editContent.trim() || savingEdit) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      await update(editingId, { content: editContent.trim() });
      setEditingId(null);
      setEditContent("");
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to update memory");
    } finally {
      setSavingEdit(false);
    }
  }, [editingId, editContent, savingEdit, update]);

  const handleDelete = async (id: number) => {
    if (window.confirm("Delete this memory entry?")) {
      try {
        await remove(id);
      } catch {
        // Error already set by hook
      }
    }
  };

  const handleClear = async () => {
    if (window.confirm("Clear all memory entries? This cannot be undone.")) {
      try {
        await clear();
      } catch {
        // Error already set by hook
      }
    }
  };

  const filteredMemories = useMemo(() => {
    return memories.filter((m) => {
      if (selectedCategory && m.category !== selectedCategory) return false;
      if (searchQuery && !m.content.toLowerCase().includes(searchQuery.toLowerCase())) return false;
      return true;
    });
  }, [memories, selectedCategory, searchQuery]);

  const totalCount = memories.length;
  const byCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    memories.forEach((m) => {
      counts[m.category] = (counts[m.category] ?? 0) + 1;
    });
    return counts;
  }, [memories]);

  return (
    <PageShell sectionTitle="Memory" sectionSubtitle="AI Memory Management">
      <div className="p-6">
        <PageHeader
          title="Memory Management"
          subtitle="Persistent memories help the AI retain useful information between conversations. Saved data is distinct from model context."
        />

        <div className="grid gap-4 sm:grid-cols-4 mb-6">
          <SectionCard title="Total" accent="purple" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{totalCount}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">entries</p>
          </SectionCard>
          <SectionCard title="Retrieval" accent="green" padded={false} className="p-5">
            <span className={`text-3xl font-mono font-bold ${retrievalEnabled ? "text-neon-green" : "text-text-muted"}`}>
              {retrievalEnabled ? "On" : "Off"}
            </span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">context retrieval</p>
          </SectionCard>
          <SectionCard title="Categories" accent="cyan" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{Object.keys(byCategory).length}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">in use</p>
          </SectionCard>
          <SectionCard title="Source" accent="orange" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">manual</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">entry source</p>
          </SectionCard>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{error}</p>
            </div>
          </div>
        )}

        <SectionCard title="Controls" description="Manage memory retrieval and search your entries.">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-surface p-4">
              <label className="mb-2 block text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                Memory retrieval
              </label>
              <div className="flex items-center gap-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    checked={retrievalEnabled}
                    disabled={retrievalSaving}
                    onChange={(e) => void handleRetrievalToggle(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-neon-green"
                  />
                  Enable memory retrieval
                  {retrievalSaving && (
                    <span className="text-[10px] text-text-muted ml-1">(saving…)</span>
                  )}
                </label>
              </div>
              <p className="mt-2 text-[10px] text-text-muted">
                When enabled, saved memories can be retrieved as context for
                AI conversations.
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface p-4 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted mb-1">
                  Clear all memory
                </p>
                <p className="text-xs text-text-muted">
                  Removes all saved memory entries. Cannot be undone.
                </p>
              </div>
              <Button
                variant="danger"
                size="sm"
                disabled={totalCount === 0}
                onClick={handleClear}
              >
                <Trash2 className="w-3 h-3" />
                Clear All
              </Button>
            </div>
          </div>
        </SectionCard>

        <SectionCard title="Memory entries" description={`${filteredMemories.length} entr${filteredMemories.length !== 1 ? "y" : "ies"} match current filters.`}>
          <div className="flex flex-col sm:flex-row gap-3 mb-4">
            <div className="flex-1 min-w-0 relative">
              <Save className="absolute left-3 top-3 h-4 w-4 text-text-muted" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search memories…"
                className="pl-9"
              />
            </div>
            <select
              value={selectedCategory ?? ""}
              onChange={(e) => setSelectedCategory(e.target.value || null)}
              className="w-auto rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
            >
              <option value="">All Categories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="min-h-[300px] flex items-center justify-center">
              <div className="h-8 w-8 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin mb-3" />
              <p className="text-xs text-text-muted">Loading memories…</p>
            </div>
          ) : filteredMemories.length === 0 ? (
            <EmptyState
              title="No memories yet"
              description={
                searchQuery || selectedCategory
                  ? "No memories match your current search or filter."
                  : "Add memory entries to provide context to the AI across conversations."
              }
              icon={Save}
              accent="purple"
              actionLabel="Add memory"
              onAction={() => setOpenCreate(true)}
            />
          ) : (
            <DataTable
              columns={[
                { key: "content", label: "Content" },
                { key: "category", label: "Category" },
                { key: "source", label: "Source" },
                { key: "updated", label: "Updated" },
              ]}
              data={filteredMemories}
              rowKey="id"
              renderCell={(value, row) => {
                if (value === "content") {
                  return (
                    <p className="text-sm text-text-primary break-all">{row.content}</p>
                  );
                }
                if (value === "category") {
                  return (
                    <Badge variant={categoryVariant(row.category)} className="text-[10px]">
                      {row.category}
                    </Badge>
                  );
                }
                if (value === "source") {
                  return (
                    <span className="font-mono text-[10px] text-text-muted">{row.source}</span>
                  );
                }
                if (value === "updated") {
                  return (
                    <span className="font-mono text-[10px] text-text-muted">
                      {formatTimestamp(row.updated_at)}
                    </span>
                  );
                }
                return null;
              }}
            />
          )}
        </SectionCard>

        <SectionCard
          title="About memory data"
          description="Memory entries are persisted application data (saved manually). They are distinct from model context and conversation history."
          accent="green"
        >
          <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
            <p className="text-[11px] leading-relaxed text-text-secondary">
              Memory entries are created manually and stored locally. Retrieval
              as AI context depends on backend support. Importance scores and
              project associations are stored where provided.
            </p>
          </div>
        </SectionCard>

        <Dialog
          open={openCreate}
          onOpenChange={setOpenCreate}
          title="Add Memory"
          description="Create a new memory entry with content and category."
        >
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Content
              </label>
              <Textarea
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="Enter memory content…"
                autoFocus
                rows={3}
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Category
              </label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="w-full rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-6 flex gap-2">
            <Button variant="ghost" size="sm" disabled={creating} onClick={() => setOpenCreate(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" disabled={!newContent.trim() || creating} onClick={handleCreate} isLoading={creating}>
              {creating ? "Saving…" : "Add Memory"}
            </Button>
          </div>
        </Dialog>

        <Dialog
          open={editingId !== null}
          onOpenChange={(open) => {
            if (!open) setEditingId(null);
          }}
          title="Edit Memory"
          description="Update the content of this memory entry."
        >
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Content
              </label>
              <Input
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleSaveEdit();
                }}
                autoFocus
              />
            </div>
            {editError && (
              <div role="alert" className="rounded-lg border border-viz-red/30 bg-viz-red/5 p-2.5">
                <p className="text-xs text-viz-red">{editError}</p>
              </div>
            )}
          </div>
          <div className="mt-6 flex gap-2">
            <Button variant="ghost" size="sm" disabled={savingEdit} onClick={() => setEditingId(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" disabled={!editContent.trim() || savingEdit} onClick={handleSaveEdit} isLoading={savingEdit}>
              {savingEdit ? "Saving…" : "Save"}
            </Button>
          </div>
        </Dialog>
      </div>
    </PageShell>
  );
}
