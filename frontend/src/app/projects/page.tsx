"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useProjects } from "@/hooks/use-projects";
import { useSidebar } from "@/hooks/use-sidebar";
import { useRef, useState } from "react";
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
} from "lucide-react";
import {
  getProjectFiles,
  uploadProjectFile,
  readProjectFile,
  deleteProjectFile,
  type ProjectFile,
} from "@/lib/api";
import type { Project } from "@/types";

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
  const { projects, loading, error, create, update, remove } = useProjects();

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
          sectionTitle="Projects"
          sectionSubtitle="Project management and workspace organization"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper>
          <ContentArea className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col">
                <h2 className="text-sm font-semibold text-text-primary">
                  Projects
                </h2>
                <p className="text-xs text-text-muted">
                  Organize your work into independent AI workspaces.
                </p>
              </div>
              <Button variant="primary" size="sm" onClick={openCreateDialog}>
                <Plus className="w-3 h-3" />
                New Project
              </Button>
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

            {loading && projects.length === 0 ? (
              <div className="flex items-center justify-center py-12">
                <p className="text-text-muted">Loading projects...</p>
              </div>
            ) : projects.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <FolderKanban className="w-12 h-12 text-text-muted mb-4" />
                <h3 className="text-sm font-semibold text-text-primary mb-2">
                  No projects yet
                </h3>
                <p className="text-xs text-text-muted max-w-xs px-4">
                  Create your first project to organize conversations, files,
                  and memories.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {projects.map((project) => (
                  <Card
                    key={project.id}
                    className="flex flex-col p-4 hover:border-border-hover transition-colors group"
                    data-testid={`project-card-${project.id}`}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <CardTitle className="text-sm break-words">
                          {project.name}
                        </CardTitle>
                        <Badge
                          variant="secondary"
                          className="shrink-0 text-[10px]"
                        >
                          {project.conversation_count || 0} conversations
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="flex-1 pb-3">
                      {project.description && (
                        <p className="mb-2 break-words text-xs text-text-muted">
                          {project.description}
                        </p>
                      )}
                      {project.instructions && (
                        <div className="mb-2">
                          <p className="mb-1 text-[10px] font-mono text-text-muted">
                            Instructions:
                          </p>
                          <p className="line-clamp-2 text-xs text-text-secondary">
                            {project.instructions}
                          </p>
                        </div>
                      )}
                      <div className="flex items-center gap-2 text-[10px] font-mono text-text-muted">
                        <span>{project.default_model}</span>
                      </div>
                    </CardContent>
                    <CardFooter className="mt-auto pt-3">
                      <div className="flex flex-wrap items-center gap-1">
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
                          aria-label={`Delete ${project.name}`}
                          title="Delete project"
                          disabled={busyId === project.id}
                          onClick={() => void handleDelete(project)}
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </CardFooter>
                  </Card>
                ))}
              </div>
            )}

            {/* Create / Edit Project Dialog */}
            {dialogOpen && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
                role="dialog"
                aria-modal="true"
                aria-label={
                  editingId === null ? "Create Project" : "Edit Project"
                }
              >
                <Card className="max-h-[90vh] w-full max-w-md overflow-y-auto p-6">
                  <CardHeader>
                    <CardTitle>
                      {editingId === null ? "Create Project" : "Edit Project"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div>
                        <label
                          htmlFor="project-name"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Name
                        </label>
                        <Input
                          id="project-name"
                          value={formName}
                          onChange={(e) => setFormName(e.target.value)}
                          placeholder="Project name"
                          autoFocus
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="project-description"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Description
                        </label>
                        <Input
                          id="project-description"
                          value={formDescription}
                          onChange={(e) => setFormDescription(e.target.value)}
                          placeholder="Short description"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="project-instructions"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Instructions
                        </label>
                        <Textarea
                          id="project-instructions"
                          value={formInstructions}
                          onChange={(e) => setFormInstructions(e.target.value)}
                          placeholder="Project-specific context or instructions"
                          rows={3}
                          className="text-xs"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="project-model"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Default model
                        </label>
                        <Input
                          id="project-model"
                          value={formModel}
                          onChange={(e) => setFormModel(e.target.value)}
                          placeholder="qwen3.5:4b"
                        />
                      </div>
                      {formError && (
                        <div
                          role="alert"
                          className="rounded-lg border border-ef4444/30 bg-ef4444/10 p-2.5"
                        >
                          <p className="text-xs text-ef4444">{formError}</p>
                        </div>
                      )}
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
                        disabled={!formName.trim() || saving}
                        onClick={handleSave}
                      >
                        {saving
                          ? "Saving..."
                          : editingId === null
                            ? "Create Project"
                            : "Save Changes"}
                      </Button>
                    </div>
                  </CardFooter>
                </Card>
              </div>
            )}

            {/* Project Files Dialog */}
            {filesProject && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
                role="dialog"
                aria-modal="true"
                aria-label={`Files for ${filesProject.name}`}
              >
                <Card className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden p-0">
                  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border p-4">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-text-primary">
                        Files - {filesProject.name}
                      </h3>
                      <p className="text-[11px] text-text-muted">
                        Project workspace files (stored locally, never
                        executed).
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Close files dialog"
                      onClick={closeFilesDialog}
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  </div>

                  <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
                    <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-2.5">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neon-green" />
                      <p className="text-[11px] leading-relaxed text-text-secondary">
                        Supported: TXT, MD, PDF, DOCX, CSV, JSON, PY, JS, TS,
                        TSX, HTML, CSS &middot; max 10 MB. Files are stored as data
                        only and are never executed. Text files can be
                        previewed below.
                      </p>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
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
                        {uploading ? "Uploading..." : "Upload"}
                      </Button>
                    </div>

                    {filesError && (
                      <div
                        role="alert"
                        className="rounded-lg border border-ef4444/30 bg-ef4444/10 p-2.5"
                      >
                        <p className="text-xs text-ef4444">{filesError}</p>
                      </div>
                    )}

                    {filesLoading ? (
                      <p className="py-8 text-center text-xs text-text-muted">
                        Loading files...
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
                                  {readingId === file.id
                                    ? "Reading..."
                                    : "Read"}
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
                        className="rounded-lg border border-border bg-black-deep"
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
                </Card>
              </div>
            )}
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
