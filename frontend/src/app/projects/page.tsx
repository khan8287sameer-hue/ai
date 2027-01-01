"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Folder,
  FolderKanban,
  FileText,
  Plus,
  Trash2,
  Edit2,
  Upload,
  Eye,
  X,
  AlertCircle,
  Info,
  Download,
  RefreshCw,
  Save,
  Terminal,
} from "lucide-react";
import {
  getProjectFiles,
  uploadProjectFile,
  readProjectFile,
  deleteProjectFile,
  type ProjectFile,
} from "@/lib/api";
import type { Project } from "@/types";
import { useProjects } from "@/hooks/use-projects";
import { useSidebar } from "@/hooks/use-sidebar";
import { FolderPicker } from "@/components/projects/FolderPicker";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestamp(value: string): string {
  const iso =
    value.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value}Z`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function ProjectsPage() {
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();
  const { projects, loading, error, loadProjects, create, update, remove } = useProjects();

  // Create / edit dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formInstructions, setFormInstructions] = useState("");
  const [formModel, setFormModel] = useState("qwen3.5:4b");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  // Folder picker dialog state
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);

  // Handle new project created from folder picker
  const handleProjectCreated = () => {
    setDialogOpen(false);
    setFolderPickerOpen(false);
    void loadProjects();
  };

  // Files dialog state
  const [filesProject, setFilesProject] = useState<Project | null>(null);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [readingId, setReadingId] = useState<number | null>(null);
  const [fileView, setFileView] = useState<{
    id: number;
    filename: string;
    content: string | null;
    message?: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const openCreateDialog = () => {
    setEditingId(null);
    setFormName("");
    setFormDescription("");
    setFormInstructions("");
    setFormModel("qwen3.5:4b");
    setFormError(null);
    setDialogOpen(true);
  };

  const openEditDialog = (project: Project) => {
    setEditingId(project.id);
    setFormName(project.name);
    setFormDescription(project.description ?? "");
    setFormInstructions(project.instructions ?? "");
    setFormModel(project.default_model || "qwen3.5:4b");
    setFormError(null);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    const name = formName.trim();
    if (!name || saving) return;
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        name,
        description: formDescription.trim(),
        instructions: formInstructions.trim(),
        default_model: formModel.trim() || "qwen3.5:4b",
      };
      if (editingId === null) {
        await create(payload);
      } else {
        await update(editingId, payload);
      }
      setDialogOpen(false);
      setEditingId(null);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save project"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (project: Project) => {
    if (
      !window.confirm(
        `Delete project '${project.name}'? Conversations will be kept without a project. Files and memories belonging to this project will be deleted.`
      )
    )
      return;
    setBusyId(project.id);
    try {
      await remove(project.id);
    } catch {
      // Error already set by hook
    } finally {
      setBusyId(null);
    }
  };

  // --- Project files -------------------------------------------------------

  const loadFiles = async (projectId: number) => {
    setFilesError(null);
    try {
      const rows = await getProjectFiles(projectId);
      setFiles(rows);
    } catch (err) {
      setFilesError(
        err instanceof Error ? err.message : "Failed to load files"
      );
    }
  };

  const openFilesDialog = async (project: Project) => {
    setFilesProject(project);
    setFiles([]);
    setFilesError(null);
    setSelectedFile(null);
    setFileView(null);
    setFilesLoading(true);
    await loadFiles(project.id);
    setFilesLoading(false);
  };

  const closeFilesDialog = () => {
    setFilesProject(null);
    setFiles([]);
    setFilesError(null);
    setSelectedFile(null);
    setFileView(null);
    setReadingId(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleUpload = async () => {
    if (!filesProject || !selectedFile || uploading) return;
    setUploading(true);
    setFilesError(null);
    try {
      await uploadProjectFile(filesProject.id, selectedFile);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await loadFiles(filesProject.id);
    } catch (err) {
      setFilesError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleReadFile = async (file: ProjectFile) => {
    if (!filesProject) return;
    setReadingId(file.id);
    setFilesError(null);
    setFileView(null);
    try {
      const res = await readProjectFile(filesProject.id, file.id);
      setFileView({
        id: file.id,
        filename: res.original_filename || file.original_filename,
        content: res.content,
        message: res.message,
      });
    } catch (err) {
      setFilesError(
        err instanceof Error ? err.message : "Failed to read file"
      );
    } finally {
      setReadingId(null);
    }
  };

  const handleDeleteFile = async (file: ProjectFile) => {
    if (!filesProject) return;
    if (!window.confirm(`Delete file '${file.original_filename}'?`)) return;
    setFilesError(null);
    try {
      await deleteProjectFile(filesProject.id, file.id);
      if (fileView?.id === file.id) setFileView(null);
      await loadFiles(filesProject.id);
    } catch (err) {
      setFilesError(
        err instanceof Error ? err.message : "Failed to delete file"
      );
    }
  };

  const totalConversations = useMemo(
    () =>
      projects.reduce((sum, p) => sum + (p.conversation_count || 0), 0),
    [projects]
  );

  return (
    <PageShell sectionTitle="Projects" sectionSubtitle="Project Management Workspace">
      <div className="p-6">
        <PageHeader
          title="Project Management"
          subtitle="Organize your work into independent AI workspaces with files, memories, and project-specific settings."
        />
        <div className="flex gap-2 mb-6">
          <Button variant="secondary" size="sm" onClick={() => setFolderPickerOpen(true)}>
            <Folder className="w-3 h-3" />
            Select Local Folder
          </Button>
        </div>

        <div className="grid gap-4 sm:grid-cols-4 mb-6">
          <SectionCard title="Projects" accent="purple" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{projects.length}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">workspaces</p>
          </SectionCard>
          <SectionCard title="Conversations" accent="cyan" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{totalConversations}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">across projects</p>
          </SectionCard>
          <SectionCard title="Files" accent="green" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-secondary">—</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">per project</p>
          </SectionCard>
          <SectionCard title="AI sessions" accent="orange" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-secondary">—</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">project-specific</p>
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

        <SectionCard title="Project workspaces" description={`${projects.length} project${projects.length !== 1 ? "s" : ""} configured.`}>
          {loading && projects.length === 0 ? (
            <div className="min-h-[300px] flex items-center justify-center">
              <div className="h-8 w-8 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin mb-3" />
              <p className="text-xs text-text-muted">Loading projects…</p>
            </div>
          ) : projects.length === 0 ? (
            <EmptyState
              title="No projects yet"
              description="Create your first project to organize conversations, files, and memories."
              icon={FolderKanban}
              accent="purple"
              actionLabel="Create project"
              onAction={openCreateDialog}
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {projects.map((project) => (
                <div
                  key={project.id}
                  className="rounded-lg border border-border bg-surface p-5 flex flex-col hover:border-border-hover transition-colors group"
                >
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                      <FolderKanban className="w-5 h-5 text-viz-purple" />
                      <span className="ml-1 text-xs font-semibold text-text-secondary uppercase tracking-wider">
                        Workspace
                      </span>
                    </div>
                    <Badge
                      variant="secondary"
                      className="text-[10px] px-2 py-1"
                    >
                      {project.conversation_count || 0} conversations
                    </Badge>
                  </div>
                  <h4 className="font-mono text-sm text-text-primary truncate mb-1">
                    {project.name}
                  </h4>
                  {project.description && (
                    <p className="text-[10px] text-text-muted mb-3 line-clamp-2">
                      {project.description}
                    </p>
                  )}
                  <div className="space-y-1.5 text-[10px] font-mono text-text-muted mb-4">
                    <div className="flex items-center gap-1">
                      <Save className="w-3 h-3 text-text-secondary" />
                      <span>Default model: {project.default_model}</span>
                    </div>
                    {project.instructions && (
                      <div className="flex items-center gap-1">
                        <Terminal className="w-3 h-3 text-text-secondary" />
                        <span>Instructions set</span>
                      </div>
                    )}
                  </div>
                  <div className="mt-auto flex gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void openFilesDialog(project)}
                      title="Manage project files"
                    >
                      <FileText className="w-3 h-3" />
                      Files
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Edit ${project.name}`}
                      title="Edit project"
                      onClick={() => openEditDialog(project)}
                    >
                      <Edit2 className="w-3 h-3" />
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={busyId === project.id}
                      onClick={() => void handleDelete(project)}
                    >
                      {busyId === project.id ? (
                        <RefreshCw className="w-3 h-3 animate-spin" />
                      ) : (
                        <Trash2 className="w-3 h-3" />
                      )}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="About projects"
          description="Projects organize conversations, files, and memories into independent AI workspaces. Register a local folder to edit its files, inspect Git history, or run code audits."
          accent="green"
        >
          <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
            <p className="text-[11px] leading-relaxed text-text-secondary">
              Project files can be uploaded, read, and deleted here. Project-linked
              conversations are available through the project API and Chat workspace,
              and registered local folders can be opened in the Editor, Git, and
              Code Audit modules.
            </p>
          </div>
        </SectionCard>

        {/* Create / Edit Project Dialog */}
        <Dialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          title={editingId === null ? "Create Project" : "Edit Project"}
          description="Create or edit a project workspace with name, description, instructions, and default model."
        >
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Project name
              </label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Project name"
                autoFocus
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Description
              </label>
              <Input
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Short description"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Instructions
              </label>
              <Textarea
                value={formInstructions}
                onChange={(e) => setFormInstructions(e.target.value)}
                placeholder="Project-specific context or instructions"
                rows={3}
                className="text-xs font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Default model
              </label>
              <Input
                value={formModel}
                onChange={(e) => setFormModel(e.target.value)}
                placeholder="qwen3.5:4b"
              />
            </div>
            {formError && (
              <div role="alert" className="rounded-lg border border-viz-red/30 bg-viz-red/5 p-2.5">
                <p className="text-xs text-viz-red">{formError}</p>
              </div>
            )}
          </div>
          <div className="mt-6 flex gap-2">
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" disabled={!formName.trim() || saving} onClick={handleSave} isLoading={saving}>
              {saving ? "Saving…" : editingId === null ? "Create Project" : "Save Changes"}
            </Button>
          </div>
        </Dialog>

        {/* Folder Picker Dialog */}
        <FolderPicker
          open={folderPickerOpen}
          onOpenChange={setFolderPickerOpen}
          onProjectCreated={handleProjectCreated}
        />

        {/* Project Files Dialog */}
        {filesProject && (
          <Dialog
            open={!!filesProject}
            onOpenChange={(open) => {
              if (!open) closeFilesDialog();
            }}
            title={`Files — ${filesProject.name}`}
            description="Project workspace files (stored locally, never executed)."
          >
            <div className="flex flex-col gap-3">
              <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-2.5">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neon-green" />
                <p className="text-[11px] leading-relaxed text-text-secondary">
                  Supported: TXT, MD, PDF, DOCX, CSV, JSON, PY, JS, TS, TSX,
                  HTML, CSS · max 10 MB. Files are stored as data only and are
                  never executed. Text files can be previewed below.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 items-center">
                <input
                  ref={fileInputRef}
                  type="file"
                  aria-label="Choose file to upload"
                  onChange={(e) =>
                    setSelectedFile(e.target.files?.[0] ?? null)
                  }
                  disabled={uploading}
                  className="min-w-0 flex-1 rounded-md border border-border bg-black-deep px-2 py-1.5 text-xs text-text-secondary file:mr-2 file:rounded file:border-0 file:bg-surface file:px-2 file:py-1 file:text-xs file:text-text-primary"
                />
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!selectedFile || uploading}
                  onClick={() => void handleUpload()}
                >
                  <Upload className="w-3 h-3" />
                  {uploading ? "Uploading…" : "Upload"}
                </Button>
              </div>

              {filesError && (
                <div role="alert" className="rounded-lg border border-viz-red/30 bg-viz-red/5 p-2.5">
                  <p className="text-xs text-viz-red">{filesError}</p>
                </div>
              )}

              {filesLoading ? (
                <p className="py-8 text-center text-xs text-text-muted">
                  Loading files…
                </p>
              ) : files.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border p-6 text-center">
                  <FileText className="mx-auto mb-2 h-8 w-8 text-text-muted" />
                  <p className="text-xs text-text-muted">
                    No files uploaded to this project yet.
                  </p>
                </div>
              ) : (
                <ul className="space-y-2">
                  {files.map((file) => (
                    <li
                      key={file.id}
                      className="rounded-lg border border-border/60 bg-black-deep/40 p-2.5"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-text-primary">
                            {file.original_filename}
                          </p>
                          <p className="text-[10px] text-text-muted">
                            {formatFileSize(file.file_size)} &middot;{" "}
                            {file.mime_type} &middot;{" "}
                            {formatTimestamp(file.created_at)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={readingId === file.id}
                            onClick={() => void handleReadFile(file)}
                          >
                            <Eye className="w-3 h-3" />
                            {readingId === file.id ? "Reading…" : "Read"}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete file ${file.original_filename}`}
                            title="Delete file"
                            onClick={() => void handleDeleteFile(file)}
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {fileView && (
                <div
                  data-testid="file-preview"
                  className="rounded-lg border border-border bg-black-deep mt-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
                    <p className="truncate text-xs font-medium text-text-primary">
                      Preview: {fileView.filename}
                    </p>
                    <button
                      type="button"
                      onClick={() => setFileView(null)}
                      aria-label="Close preview"
                      className="rounded p-0.5 text-text-muted hover:text-text-primary"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {fileView.content !== null ? (
                    <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-[11px] text-text-secondary">
                      {fileView.content || "(empty file)"}
                    </pre>
                  ) : (
                    <p className="p-3 text-xs text-text-muted">
                      {fileView.message ||
                        "This file type cannot be previewed as text."}
                    </p>
                  )}
                </div>
              )}
            </div>
          </Dialog>
        )}
      </div>
    </PageShell>
  );
}
