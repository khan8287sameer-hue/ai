"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import {
  createFile,
  createFolder,
  deletePath,
  listEditorProjects,
  listTree,
  readFile,
  renamePath,
  saveFile,
  searchProject,
  type EditorProject,
  type OpenFile,
  type SearchResult,
  type TreeResponse,
} from "@/lib/editor";
import { PageShell } from "@/components/layout/page-shell";
import { Header } from "@/components/layout/header";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/empty-state";
import { FileTree } from "@/components/editor/FileTree";
import { TabBar } from "@/components/editor/TabBar";
import { cn } from "@/lib/utils";
import { formatRelativeTime } from "@/lib/utils";
import {
  Plus,
  RefreshCw,
  Folder,
  FileText,
  X,
  ChevronRight,
  AlertCircle,
  Save as SaveIcon,
  Trash2,
  Edit3,
} from "lucide-react";

const CodeEditor = dynamic(
  () =>
    import("@/components/editor/CodeEditor").then((mod) => mod.CodeEditor),
  {
    ssr: false,
    loading: () => (
      <div className="h-full w-full flex items-center justify-center text-text-muted text-[11px]">
        Loading editor…
      </div>
    ),
  }
);

interface ConflictState {
  path: string;
}

export default function EditorPage() {
  const router = useRouter();

  // ------------------------------------------------------------------
  // State (declared before any callback that touches their setters)
  // ------------------------------------------------------------------
  const [projects, setProjects] = useState<EditorProject[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(
    null
  );
  const [selectedProject, setSelectedProject] = useState<EditorProject | null>(
    null
  );
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tree, setTree] = useState<TreeResponse | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [currentDir, setCurrentDir] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [openFiles, setOpenFiles] = useState<OpenFile[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [savingPaths, setSavingPaths] = useState<Set<string>>(new Set());

  const [createDialog, setCreateDialog] = useState<{
    open: boolean;
    type: "file" | "folder";
  } | null>(null);
  const [newName, setNewName] = useState("");
  const [createLoading, setCreateLoading] = useState(false);

  const [renameDialog, setRenameDialog] = useState<{
    open: boolean;
    path: string;
  } | null>(null);
  const [renameName, setRenameName] = useState("");
  const [renameLoading, setRenameLoading] = useState(false);

  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    path: string;
    type: "file" | "dir";
  } | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const [conflictDialog, setConflictDialog] = useState<ConflictState | null>(
    null
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);

  // ------------------------------------------------------------------
  // Projects
  // ------------------------------------------------------------------
  const loadProjects = useCallback(async () => {
    setLoadingProjects(true);
    setError(null);
    try {
      const list = await listEditorProjects();
      setProjects(list);
      if (list.length && selectedProjectId === null) {
        setSelectedProjectId(list[0].id);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load projects."
      );
    } finally {
      setLoadingProjects(false);
    }
  }, [selectedProjectId]);

  useEffect(() => {
    let mounted = true;
    const id = setTimeout(() => {
      if (mounted) void loadProjects();
    }, 0);
    return () => {
      mounted = false;
      clearTimeout(id);
    };
  }, [loadProjects]);

  // ------------------------------------------------------------------
  // Tree / directory browsing
  // ------------------------------------------------------------------
  const loadTree = useCallback(
    async (projectId: number, dirPath: string) => {
      setTreeLoading(true);
      setError(null);
      try {
        const data = await listTree(projectId, dirPath);
        setTree(data);
        setCurrentDir(data.path);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load folder."
        );
      } finally {
        setTreeLoading(false);
      }
    }, []
  );

  const selectProject = useCallback(
    (projectId: number) => {
      const project = projects.find((p) => p.id === projectId);
      setSelectedProjectId(projectId);
      setSelectedProject(project ?? null);
      setTree(null);
      setCurrentDir("");
      setDrawerOpen(false);
      setOpenFiles([]);
      setActivePath(null);
      if (project) {
        void loadTree(projectId, "");
      }
    }, [projects, loadTree]);

  const handleDirClick = useCallback(
    (dirPath: string) => {
      if (!selectedProjectId) return;
      void loadTree(selectedProjectId, dirPath);
    }, [selectedProjectId, loadTree]);

  // ------------------------------------------------------------------
  // Open files / editor
  // ------------------------------------------------------------------
  const activeFile = useMemo(
    () => openFiles.find((f) => f.path === activePath),
    [openFiles, activePath]
  );
  const isDirty = useMemo(
    () => openFiles.some((f) => f.dirty),
    [openFiles]
  );

  const openFile = useCallback(
    async (projectId: number, filePath: string) => {
      if (openFiles.some((f) => f.path === filePath)) {
        setActivePath(filePath);
        return;
      }
      setError(null);
      try {
        const data = await readFile(projectId, filePath);
        setOpenFiles((prev) => [...prev, { ...data, dirty: false }]);
        setActivePath(filePath);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to open file."
        );
      }
    }, [openFiles, readFile]);

  const handleFileClick = useCallback(
    (filePath: string) => {
      if (!selectedProjectId) return;
      void openFile(selectedProjectId, filePath);
    }, [selectedProjectId, openFile]);

  const handleChange = useCallback(
    (path: string, value: string) => {
      setOpenFiles((prev) =>
        prev.map((f) =>
          f.path === path ? { ...f, content: value, dirty: true } : f
        )
      );
    }, []);

  const performSave = useCallback(
    async (path: string) => {
      if (!selectedProjectId) return;
      const file = openFiles.find((f) => f.path === path);
      if (!file || savingPaths.has(path)) return;
      setError(null);
      setSavingPaths((prev) => new Set(prev).add(path));
      try {
        const saved = await saveFile(selectedProjectId, {
          path: file.path,
          content: file.content,
          expected_sha256: file.sha256 || undefined,
        });
        setOpenFiles((prev) =>
          prev.map((f) =>
            f.path === saved.path
              ? { ...saved, dirty: false, content: saved.content }
              : f
          )
        );
        if (activePath === file.path) {
          setActivePath(saved.path);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const isConflict =
          message.includes("changed on disk") ||
          message.includes("no longer exists");
        if (isConflict) {
          setConflictDialog({ path: file.path });
        } else {
          setError(message || "Failed to save file.");
        }
      } finally {
        setSavingPaths((prev) => {
          const next = new Set(prev);
          next.delete(path);
          return next;
        });
      }
    }, [selectedProjectId, openFiles, savingPaths, saveFile]);

  const saveActiveFile = useCallback(() => {
    if (activeFile) {
      void performSave(activeFile.path);
    }
  }, [activeFile, performSave]);

  const reloadFromDisk = useCallback(async (path: string) => {
    if (!selectedProjectId) return;
    setError(null);
    try {
      const data = await readFile(selectedProjectId, path);
      setOpenFiles((prev) =>
        prev.map((f) =>
          f.path === path
            ? { ...data, dirty: false, content: data.content }
            : f
        )
      );
      setActivePath(path);
      setConflictDialog(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to reload from disk."
      );
    }
  }, [selectedProjectId, readFile]);

  const overwriteSave = useCallback(async (path: string) => {
    if (!selectedProjectId) return;
    const file = openFiles.find((f) => f.path === path);
    if (!file) return;
    setError(null);
    setSavingPaths((prev) => new Set(prev).add(path));
    try {
      const saved = await saveFile(selectedProjectId, {
        path: file.path,
        content: file.content,
      });
      setOpenFiles((prev) =>
        prev.map((f) =>
          f.path === saved.path
            ? { ...saved, dirty: false, content: saved.content }
            : f
        )
      );
      setConflictDialog(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to overwrite file."
      );
    } finally {
      setSavingPaths((prev) => {
        const next = new Set(prev);
        next.delete(path);
        return next;
      });
    }
  }, [selectedProjectId, openFiles, saveFile]);

  // ------------------------------------------------------------------
  // Create / rename / delete
  // ------------------------------------------------------------------
  const refreshTree = useCallback(() => {
    if (!selectedProjectId) return;
    void loadTree(selectedProjectId, currentDir);
  }, [selectedProjectId, loadTree, currentDir]);

  const handleCreate = useCallback(async () => {
    if (!selectedProjectId || !createDialog) return;
    const path =
      currentDir && !newName.startsWith(currentDir)
        ? `${currentDir}/${newName}`
        : newName;
    if (!path) return;
    setError(null);
    setCreateLoading(true);
    try {
      if (createDialog.type === "folder") {
        await createFolder(selectedProjectId, { path });
      } else {
        await createFile(selectedProjectId, { path, content: "" });
        await openFile(selectedProjectId, path);
      }
      setCreateDialog(null);
      setNewName("");
      await refreshTree();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create.");
    } finally {
      setCreateLoading(false);
    }
  }, [selectedProjectId, createDialog, currentDir, newName, refreshTree]);

  const handleRename = useCallback(async () => {
    if (!selectedProjectId || !renameDialog) return;
    const fromPath = renameDialog.path;
    const toPath = renameName.trim();
    if (!toPath || toPath === fromPath) {
      setRenameDialog(null);
      return;
    }
    setError(null);
    setRenameLoading(true);
    try {
      const result = await renamePath(selectedProjectId, {
        from_path: fromPath,
        to_path: toPath,
      });
      setOpenFiles((prev) =>
        prev.map((f) =>
          f.path === fromPath
            ? { ...f, path: result.to, content: f.content, dirty: f.dirty }
            : f
        )
      );
      if (activePath === fromPath) {
        setActivePath(result.to);
      }
      setRenameDialog(null);
      setRenameName("");
      await refreshTree();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rename.");
    } finally {
      setRenameLoading(false);
    }
  }, [selectedProjectId, renameDialog, renameName, refreshTree]);

  const handleDelete = useCallback(async () => {
    if (!selectedProjectId || !deleteDialog) return;
    setError(null);
    setDeleteLoading(true);
    try {
      await deletePath(selectedProjectId, deleteDialog.path);
      setOpenFiles((prev) =>
        prev.filter((f) => f.path !== deleteDialog.path)
      );
      if (activePath === deleteDialog.path) {
        const remaining = openFiles.filter(
          (f) => f.path !== deleteDialog.path
        );
        setActivePath(remaining.length ? remaining[0].path : null);
      }
      setDeleteDialog(null);
      await refreshTree();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete.");
    } finally {
      setDeleteLoading(false);
    }
  }, [selectedProjectId, deleteDialog, openFiles, activePath, refreshTree]);

  // ------------------------------------------------------------------
  // Search
  // ------------------------------------------------------------------
  const handleSearchChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const value = event.target.value;
      setSearchQuery(value);
      setSearchOpen(true);
      if (!value.trim()) {
        setSearchResults([]);
        return;
      }
      if (!selectedProjectId) return;
      void (async () => {
        setSearchLoading(true);
        try {
          const data = await searchProject(selectedProjectId, value, {
            searchContent: false,
            limit: 10,
          });
          setSearchResults(data.results);
        } catch {
          setSearchResults([]);
        } finally {
          setSearchLoading(false);
        }
      })();
    }, [selectedProjectId]);

  // ------------------------------------------------------------------
  // Keyboard shortcut: Ctrl/Cmd + S
  // ------------------------------------------------------------------
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "s") {
        event.preventDefault();
        void saveActiveFile();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [saveActiveFile]);

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------
  const hasProjects = projects.length > 0;
  const projectSelect = hasProjects ? (
    <select
      value={String(selectedProjectId ?? "")}
      onChange={(event) => {
        const id = Number(event.target.value) || null;
        if (id) {
          setSelectedProjectId(id);
          void selectProject(id);
        }
      }}
      disabled={loadingProjects}
      className="rounded border border-border bg-black-deep px-2.5 py-1.5 text-[11px] font-mono text-text-secondary focus:border-viz-cyan/60 focus:outline-none disabled:opacity-50"
    >
      <option value="">Select a project</option>
      {projects.map((project) => (
        <option key={project.id} value={String(project.id)}>
          {project.name}
        </option>
      ))}
    </select>
  ) : null;

  const noProjectEmpty = !hasProjects && !loadingProjects ? (
    <EmptyState
      title="No local projects registered"
      description={
        "Register a local project folder before you can edit its files. " +
        "Open the Projects page to register one."
      }
      actionLabel="Register a local project"
      onAction={() => router.push("/projects")}
      accent="cyan"
      className="mt-4"
    />
  ) : null;

  const saveButton = (
    <Button
      onClick={() => void saveActiveFile()}
      disabled={!activeFile || !activeFile.dirty || savingPaths.size > 0}
      className="flex items-center gap-1.5 text-[11px] px-3"
    >
      <SaveIcon className="h-3.5 w-3.5" aria-hidden />
      {savingPaths.size > 0 ? "Saving…" : activeFile?.dirty ? "Save" : "Saved"}
    </Button>
  );

  const toolbar = (
    <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 shrink-0 border-b border-border/60 bg-black-deep/50 backdrop-blur px-4 py-3 sticky top-0 z-20">
      <div className="flex items-center gap-3 flex-wrap">
        <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
          Project
        </label>
        {projectSelect}
        {loadingProjects && (
          <span className="flex h-6 w-6 items-center justify-center rounded border border-border text-[10px] text-text-muted">
            <span className="h-3 w-3 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin" />
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 flex-wrap sm:ml-auto">
        <input
          type="text"
          placeholder="Search files…"
          value={searchQuery}
          onChange={handleSearchChange}
          className="flex h-9 w-[200px] rounded-md border border-border bg-black-deep px-2.5 text-xs text-text-secondary placeholder:text-text-muted focus:border-viz-cyan/60 focus:outline-none"
        />
        {searchLoading && (
          <span className="text-[10px] text-text-muted">Searching…</span>
        )}
        <Button
          onClick={() => void refreshTree()}
          className="flex h-8 w-8 items-center justify-center rounded border border-border bg-white/[0.03] text-text-secondary hover:text-neon-green"
          disabled={treeLoading}
        >
          <span className="sr-only">Refresh tree</span>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
        </Button>
        <Button
          onClick={() => {
            setCreateDialog({ open: true, type: "file" });
            setNewName(currentDir ? `${currentDir}/` : "");
          }}
          className="flex items-center gap-1.5 text-[11px] px-3"
          disabled={!selectedProjectId}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          New file
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setCreateDialog({ open: true, type: "folder" });
            setNewName(currentDir ? `${currentDir}/` : "");
          }}
          className="flex items-center gap-1.5 text-[11px] px-3"
          disabled={!selectedProjectId}
        >
          <Folder className="h-3.5 w-3.5" aria-hidden />
          New folder
        </Button>
        {selectedProjectId && saveButton}
        <span className="text-[10px] text-text-muted ml-3">
          {selectedProject?.name ?? "No project selected"}
        </span>
      </div>
    </div>
  );

  const statusBar = (
    <div className="flex shrink-0 items-center justify-between border-t border-border/60 bg-black-deep/50 px-3 py-1.5 text-[10px]">
      <div className="flex items-center gap-3 text-text-secondary">
        {activeFile ? (
          <>
            <Badge variant="secondary">{activeFile.language}</Badge>
            <span>
              {(activeFile.size / 1024).toFixed(2)} KB
            </span>
            <span>
              {formatRelativeTime(activeFile.mtime)}
            </span>
            <span className="font-mono">
              {activeFile.sha256.slice(0, 7)}
            </span>
          </>
        ) : (
          <span>No file open</span>
        )}
      </div>
      <div className="flex items-center gap-2 text-text-secondary">
        {isDirty && (
          <span className="flex items-center gap-1 text-neon-green">
            <span className="h-1.5 w-1.5 rounded-full bg-neon-green animate-pulse" />
            Unsaved changes
          </span>
        )}
      </div>
    </div>
  );

  const editorPane = (
    <div className="flex-1 min-w-0 flex-col min-h-0 bg-black-deep">
      {hasProjects && selectedProject ? (
        <>
          <div className="flex shrink-0 flex-col gap-1 border-b border-border/60 px-3 py-2 bg-black-deep/40">
            {currentDir && (
              <div className="flex items-center gap-1 text-[10px] text-text-muted">
                <button
                  type="button"
                  onClick={() =>
                    selectedProjectId && void loadTree(selectedProjectId, "")
                  }
                  className="flex items-center gap-0.5 hover:text-text-primary"
                >
                  <span className="sr-only">Go to project root</span>
                  root
                </button>
                {currentDir.split("/").map((segment, index) => {
                  const path = currentDir
                    .split("/")
                    .slice(0, index + 1)
                    .join("/");
                  return (
                    <span key={index} className="flex items-center gap-1">
                      <ChevronRight className="h-3 w-3" aria-hidden />
                      <button
                        type="button"
                        onClick={() =>
                          selectedProjectId &&
                          void loadTree(selectedProjectId, path)
                        }
                        className="flex items-center gap-0.5 hover:text-text-primary"
                      >
                        {segment}
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10px] text-text-secondary">
                <FileText className="h-3.5 w-3.5" aria-hidden />
                <span className="truncate max-w-[220px]">
                  {activePath ?? "Select a file to begin editing"}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {activePath ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setRenameDialog({ open: true, path: activePath });
                        setRenameName(activePath);
                      }}
                      className="flex h-6 w-6 items-center justify-center rounded border border-border text-[10px] text-text-secondary hover:text-text-primary"
                      title="Rename"
                      aria-label="Rename file"
                    >
                      <span className="sr-only">Rename file</span>
                      <Edit3 className="h-3.5 w-3.5" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteDialog({
                          open: true,
                          path: activePath,
                          type: "file",
                        })
                      }
                      className="flex h-6 w-6 items-center justify-center rounded border border-border text-[10px] text-text-secondary hover:text-viz-red"
                      title="Delete"
                      aria-label="Delete file"
                    >
                      <span className="sr-only">Delete file</span>
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDrawerOpen((o) => !o)}
                    className="flex h-6 w-6 items-center justify-center rounded border border-border text-[10px] text-text-secondary hover:text-text-primary"
                    aria-label="Toggle file tree"
                  >
                    <span className="sr-only">Toggle file tree</span>
                    <Folder className="h-3.5 w-3.5" aria-hidden />
                  </button>
                )}
              </div>
            </div>
          </div>
          <TabBar
            openFiles={openFiles}
            activePath={activePath ?? null}
            onTabClick={(path) => {
              if (path === "__new__") {
                setCreateDialog({ open: true, type: "file" });
                setNewName(currentDir ? `${currentDir}/` : "");
                return;
              }
              if (!selectedProjectId) return;
              void openFile(selectedProjectId, path);
            }}
            onClose={(path) => {
              setOpenFiles((prev) => prev.filter((f) => f.path !== path));
              if (activePath === path) {
                const remaining = openFiles.filter((f) => f.path !== path);
                setActivePath(
                  remaining.length ? remaining[0].path : null
                );
              }
            }}
            onSave={(path) => {
              void performSave(path);
            }}
            saving={savingPaths.size > 0}
          />
          <div className="flex-1 min-h-0 relative overflow-hidden">
            {activeFile ? (
              <CodeEditor
                value={activeFile.content}
                language={activeFile.language}
                onChange={(value) => handleChange(activeFile.path, value)}
                onSave={() => void saveActiveFile()}
                height="100%"
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center text-text-muted">
                <EmptyState
                  title="Open a file to edit"
                  description={
                    "Select a file from the tree or create a new file to start editing."
                  }
                  className="max-w-md"
                />
              </div>
            )}
          </div>
          {statusBar}
        </>
      ) : (
        <div className="flex-1 min-h-0 flex items-center justify-center p-6">
          {loadingProjects ? (
            <LoadingState message="Loading projects…" />
          ) : noProjectEmpty}
        </div>
      )}
    </div>
  );

  const treePanel = (
    <div className="flex flex-col min-h-0 border-r border-border/60 bg-black-deep">
      <FileTree
        projectId={selectedProjectId ?? 0}
        path={currentDir}
        entries={tree?.entries ?? []}
        loading={treeLoading}
        selectedPath={activePath ?? null}
        currentDir={currentDir}
        onFileClick={handleFileClick}
        onDirClick={handleDirClick}
      />
    </div>
  );

  return (
    <PageShell
      sectionTitle="Code Editor"
      sectionSubtitle="Local-first text editor for registered local projects"
    >
      {toolbar}

      <div className="flex-1 min-h-0 relative overflow-hidden">
        {/* Desktop file tree panel */}
        <div className="hidden md:flex md:w-64 md:shrink-0">{treePanel}</div>

        {/* Mobile file tree drawer */}
        <div
          className={cn(
            "fixed inset-y-0 left-0 z-50 w-64 bg-surface border-r border-border/60 transition-transform duration-300 ease-out",
            drawerOpen ? "translate-x-0" : "-translate-x-full",
            "md:hidden"
          )}
        >
          <div className="flex items-center justify-between px-3 py-2 border-b border-border/60 bg-black-deep/40">
            <span className="text-[10px] font-medium text-text-secondary">Files</span>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="rounded p-1.5 text-text-muted hover:text-text-primary"
              aria-label="Close file tree"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
          {treePanel}
        </div>

        <div className="flex-1 min-w-0 min-h-0">{editorPane}</div>
      </div>

      {/* Search results dropdown */}
      {searchOpen && searchQuery.trim() && selectedProjectId && (
        <div className="absolute inset-x-0 top-[3.5rem] z-40 mt-1 max-h-64 w-[320px] overflow-y-auto border border-border rounded-md bg-surface shadow-lg">
          {searchLoading ? (
            <div className="p-2 text-[10px] text-text-muted">Searching…</div>
          ) : searchResults.length === 0 ? (
            <div className="px-2 py-2 text-[10px] text-text-muted">No results</div>
          ) : (
            <div className="py-1">
              {searchResults.map((result, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={() => {
                    setSearchOpen(false);
                    setSearchQuery("");
                    if (selectedProjectId) {
                      void openFile(selectedProjectId, result.path);
                    }
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                >
                  <FileText className="h-3 w-3" aria-hidden />
                  <span className="truncate">{result.path}</span>
                  {result.match === "content" && result.line != null && (
                    <span className="ml-auto text-[9px] text-text-muted">
                      L{result.line}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create file / folder dialog */}
      <Dialog
        open={!!createDialog}
        onOpenChange={(open) => {
          if (!open) setCreateDialog(null);
          else setSearchOpen(false);
        }}
        title={createDialog?.type === "folder" ? "New folder" : "New file"}
        description="Enter the path relative to the project root."
      >
        <div className="flex flex-col gap-3">
          <Input
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder={
              currentDir ? `${currentDir}/new-file.txt` : "new-file.txt"
            }
            disabled={createLoading}
          />
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => setCreateDialog(null)}
              disabled={createLoading}
            >
              Cancel
            </Button>
            <Button
              onClick={() => void handleCreate()}
              disabled={createLoading || !newName.trim()}
            >
              {createLoading ? "Creating…" : "Create"}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Rename dialog */}
      <Dialog
        open={!!renameDialog}
        onOpenChange={(open) => {
          if (!open) setRenameDialog(null);
          else setSearchOpen(false);
        }}
        title="Rename"
        description="Enter the new path relative to the project root."
      >
        <div className="flex flex-col gap-3">
          <Input
            value={renameName}
            onChange={(event) => setRenameName(event.target.value)}
            disabled={renameLoading}
          />
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => setRenameDialog(null)}
              disabled={renameLoading}
            >
              Cancel
            </Button>
            <Button
              onClick={() => void handleRename()}
              disabled={renameLoading || !renameName.trim()}
            >
              {renameLoading ? "Renaming…" : "Rename"}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Delete confirmation dialog */}
      <Dialog
        open={!!deleteDialog}
        onOpenChange={(open) => {
          if (!open) setDeleteDialog(null);
          else setSearchOpen(false);
        }}
        title="Delete"
        description="This cannot be undone. Only empty folders can be deleted."
      >
        <div className="flex flex-col gap-3">
          <p className="text-xs text-text-secondary">
            Delete <span className="font-mono">{deleteDialog?.path ?? ""}</span>?
          </p>
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => setDeleteDialog(null)}
              disabled={deleteLoading}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => void handleDelete()}
              disabled={deleteLoading}
            >
              {deleteLoading ? "Deleting…" : "Delete"}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Save conflict dialog */}
      <Dialog
        open={!!conflictDialog}
        onOpenChange={(open) => {
          if (!open) setConflictDialog(null);
        }}
        title="Save conflict"
        description="The file changed on disk since you opened it."
      >
        <div className="flex flex-col gap-3">
          <p className="text-xs text-text-secondary">
            Choose how to proceed with{" "}
            <span className="font-mono">{conflictDialog?.path ?? ""}</span>.
          </p>
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                if (conflictDialog) void reloadFromDisk(conflictDialog.path);
              }}
            >
              Reload from disk
            </Button>
            <Button
              onClick={() => {
                if (conflictDialog) void overwriteSave(conflictDialog.path);
              }}
            >
              Overwrite
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Error banner */}
      {error && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 rounded-md border border-viz-red/30 bg-viz-red/10 px-4 py-3 text-[11px] text-viz-red shadow-xl">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" aria-hidden />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="ml-2 rounded p-1 text-viz-red hover:bg-viz-red/20"
            aria-label="Dismiss error"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      )}
    </PageShell>
  );
}
