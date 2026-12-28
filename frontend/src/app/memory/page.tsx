"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useMemory } from "@/hooks/use-memory";
import { useSidebar } from "@/hooks/use-sidebar";
import { useState } from "react";
import { cn } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Save, Trash2, Edit2, AlertTriangle } from "lucide-react";

const CATEGORIES = [
  "fact",
  "preference",
  "decision",
  "technical",
  "instruction",
  "objective",
];

export default function MemoryPage() {
  const { isCollapsed, isMobileOpen, toggleSidebar, openMobileSidebar, closeMobileSidebar } = useSidebar();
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

  const handleRetrievalToggle = async (enabled: boolean) => {
    try {
      await setRetrievalEnabled(enabled);
    } catch {
      // Error state is set by the hook and shown in the page banner.
    }
  };

  const handleCreate = async () => {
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
  };

  const handleSaveEdit = async () => {
    if (editingId === null || !editContent.trim() || savingEdit) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      await update(editingId, { content: editContent.trim() });
      setEditingId(null);
      setEditContent("");
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Failed to update memory"
      );
    } finally {
      setSavingEdit(false);
    }
  };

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

  const filteredMemories = memories.filter((m) => {
    if (selectedCategory && m.category !== selectedCategory) return false;
    if (searchQuery && !m.content.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    return true;
  });

  const categoryBadge = (category: string): "secondary" | "default" | "success" | "warning" | "destructive" => {
    const variants: Record<string, "secondary" | "default" | "success" | "warning" | "destructive"> = {
      fact: "secondary",
      preference: "default",
      decision: "success",
      technical: "secondary",
      instruction: "success",
      objective: "warning",
    };
    return variants[category] ?? "secondary";
  };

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
          sectionTitle="Memory"
          sectionSubtitle="Persistent memory for AI context"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper>
          <ContentArea className="space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <h2 className="text-sm font-semibold text-text-primary">Memory</h2>
                <p className="text-xs text-text-muted">
                  Persistent memories help the AI retain useful information
                  between conversations.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setOpenCreate(true)}
              >
                <Save className="w-3 h-3" />
                Add Memory
              </Button>
            </div>

            {error && (
              <div className="p-3 rounded-lg border border-ef4444/30 bg-ef4444/10">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-ef4444" />
                  <p className="text-xs text-ef4444">{error}</p>
                </div>
              </div>
            )}

            {/* Controls - wrap on narrow viewports to avoid horizontal overflow */}
            <div className="flex flex-col gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Search memories..."
                  aria-label="Search memories"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="min-w-0 flex-1 basis-44 rounded border border-border bg-black-deep px-3 py-2 text-xs placeholder:text-text-muted focus:border-neon-green focus:outline-none"
                />
                <select
                  value={selectedCategory ?? ""}
                  onChange={(e) =>
                    setSelectedCategory(e.target.value || null)
                  }
                  aria-label="Filter by category"
                  className="shrink-0 rounded border border-border bg-black-deep px-3 py-2 text-xs text-text-muted focus:border-neon-green focus:outline-none"
                >
                  <option value="">All Categories</option>
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-text-muted">
                  <input
                    type="checkbox"
                    checked={retrievalEnabled}
                    disabled={retrievalSaving}
                    onChange={(e) =>
                      void handleRetrievalToggle(e.target.checked)
                    }
                    className="h-4 w-4 rounded border-border accent-neon-green"
                  />
                  Enable memory retrieval
                  {retrievalSaving && (
                    <span className="text-[10px] text-text-muted">
                      (saving...)
                    </span>
                  )}
                </label>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleClear}
                  disabled={memories.length === 0}
                >
                  <Trash2 className="w-3 h-3" />
                  Clear All
                </Button>
              </div>
            </div>

            {loading ? (
              <div className="flex items-center justify-center py-12">
                <p className="text-text-muted">Loading memories...</p>
              </div>
            ) : filteredMemories.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 text-center">
                <Save className="w-12 h-12 text-text-muted mb-4" />
                <h3 className="text-sm font-semibold text-text-primary mb-2">
                  No memories yet
                </h3>
                <p className="text-xs text-text-muted max-w-xs px-4">
                  Add memory entries to provide context to the AI across
                  conversations.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredMemories.map((memory) => (
                  <Card
                    key={memory.id}
                    className="p-3 hover:border-border-hover transition-colors group"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <Badge variant={categoryBadge(memory.category)} className="text-[10px]">
                            {memory.category}
                          </Badge>
                          <Badge
                            variant={
                              memory.importance >= 7 ? "success" : "secondary"
                            }
                            className="text-[10px]"
                          >
                            Importance {memory.importance}
                          </Badge>
                          {memory.project_id && (
                            <Badge variant="default" className="text-[10px]">
                              Project
                            </Badge>
                          )}
                        </div>
                        <p className="text-sm text-text-primary break-words mb-2">
                          {memory.content}
                        </p>
                        <div className="flex items-center gap-3 text-[10px] text-text-muted">
                          <span>Source: {memory.source}</span>
                          <span>
                            {new Date(memory.created_at).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit memory ${memory.id}`}
                          title="Edit memory"
                          onClick={() => {
                            setEditingId(memory.id);
                            setEditContent(memory.content);
                            setEditError(null);
                          }}
                        >
                          <Edit2 className="w-3 h-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete memory ${memory.id}`}
                          title="Delete memory"
                          onClick={() => handleDelete(memory.id)}
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}

            {/* Create Memory Dialog */}
            {openCreate && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
                role="dialog"
                aria-modal="true"
                aria-label="Add Memory"
              >
                <Card className="w-full max-w-sm p-6">
                  <CardHeader>
                    <CardTitle>Add Memory</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <textarea
                        value={newContent}
                        onChange={(e) => setNewContent(e.target.value)}
                        placeholder="Enter memory content..."
                        autoFocus
                        className="w-full rounded border border-border bg-black-deep px-3 py-2 text-xs text-text-muted focus:border-neon-green focus:outline-none"
                        rows={3}
                      />
                      <select
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value)}
                        className="w-full rounded border border-border bg-black-deep px-3 py-2 text-xs text-text-muted focus:border-neon-green focus:outline-none"
                      >
                        {CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  </CardContent>
                  <CardFooter>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={creating}
                        onClick={() => setOpenCreate(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!newContent.trim() || creating}
                        onClick={handleCreate}
                      >
                        {creating ? "Saving..." : "Add Memory"}
                      </Button>
                    </div>
                  </CardFooter>
                </Card>
              </div>
            )}

            {/* Edit Memory Dialog */}
            {editingId !== null && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
                role="dialog"
                aria-modal="true"
                aria-label="Edit Memory"
              >
                <Card className="w-full max-w-sm p-6">
                  <CardHeader>
                    <CardTitle>Edit Memory</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <Input
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleSaveEdit();
                        }}
                        autoFocus
                      />
                      {editError && (
                        <div
                          role="alert"
                          className="rounded-lg border border-ef4444/30 bg-ef4444/10 p-2.5"
                        >
                          <p className="text-xs text-ef4444">{editError}</p>
                        </div>
                      )}
                    </div>
                  </CardContent>
                  <CardFooter>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={savingEdit}
                        onClick={() => {
                          setEditingId(null);
                          setEditError(null);
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!editContent.trim() || savingEdit}
                        onClick={() => void handleSaveEdit()}
                      >
                        {savingEdit ? "Saving..." : "Save"}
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
