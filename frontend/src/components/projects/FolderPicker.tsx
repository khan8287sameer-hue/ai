"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Folder, FolderOpen, Plus, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  validateLocalPath,
  createLocalProject,
  type LocalProjectCreate,
} from "@/lib/api";

interface FolderPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onProjectCreated: (project: any) => void;
}

interface PathValidationResponse {
  valid: boolean;
  canonical_path: string;
  exists: boolean;
  is_directory: boolean;
  is_readable: boolean;
  warnings: string[];
  errors: string[];
  detected_tech: string[];
  git_info: any;
  package_manager: string;
  source_dirs: string[];
  build_commands: string[];
  test_commands: string[];
}

export function FolderPicker({
  open,
  onOpenChange,
  onProjectCreated,
}: FolderPickerProps) {
  const [selectedPath, setSelectedPath] = useState("");
  const [validation, setValidation] = useState<PathValidationResponse | null>(null);
  const [validating, setValidating] = useState(false);
  const [creating, setCreating] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const handlePickFolder = async () => {
    setPicking(true);
    setError(null);
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000"}/api/local-projects/pick-folder`,
        {
          method: "POST",
        },
      );
      if (!res.ok) {
        setError("Failed to open folder picker dialog.");
        return;
      }
      const data = await res.json();
      if (data.selected && data.path) {
        setSelectedPath(data.path);
        setProjectName(data.path.split(/[\\/]/).pop() || data.path);
        await handleValidatePath(data.path);
      } else {
        setError(data.message || "No folder selected.");
      }
    } catch (err) {
      setError("Failed to open folder picker dialog.");
    } finally {
      setPicking(false);
    }
  };

  const handleValidatePath = async (path: string) => {
    setValidating(true);
    setError(null);
    try {
      const result = await validateLocalPath(path);
      setValidation(result);
      if (result.valid && result.is_directory) {
        const suggestedName = path.split(/[\\/]/).filter(Boolean).pop() || path;
        setProjectName(suggestedName);
      }
    } catch (err) {
      setError("Failed to validate path.");
    } finally {
      setValidating(false);
    }
  };

  const handleCreateProject = async () => {
    if (!selectedPath || !projectName.trim()) {
      setError("Please select a folder and enter a project name.");
      return;
    }
    if (!validation || !validation.valid) {
      setError("Please select a valid folder.");
      return;
    }

    setCreating(true);
    setError(null);
    try {
      const project = await createLocalProject({
        name: projectName.trim(),
        absolute_path: validation.canonical_path,
        detected_tech: validation.detected_tech,
        package_manager: validation.package_manager,
        git_repository: validation.git_info.is_repo || false,
        git_branch: validation.git_info.branch || "",
        git_status: validation.git_info.status || "unknown",
        source_directories: validation.source_dirs,
        build_commands: validation.build_commands,
        test_commands: validation.test_commands,
      });
      onProjectCreated(project);
      onOpenChange(false);
      setSelectedPath("");
      setValidation(null);
      setProjectName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project.");
    } finally {
      setCreating(false);
    }
  };

  if (!open) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Select Local Folder"
      description="Choose a local folder to register as a project workspace."
    >
      <div className="flex flex-col gap-4">
        {/* Folder picker section */}
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="flex items-center gap-2 mb-3">
            <FolderOpen className="w-5 h-5 text-viz-cyan" />
            <span className="text-sm font-medium text-text-primary">Select Folder</span>
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={handlePickFolder}
                disabled={picking}
                isLoading={picking}
              >
                <Folder className="w-4 h-4" />
                Browse Folder
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const input = document.createElement("input");
                  input.type = "file";
                  input.webkitdirectory = true;
                  input.onchange = (e) => {
                    const file = (e.target as HTMLInputElement).files?.[0];
                    if (!file) return;
                    if (file.webkitRelativePath) {
                      const path = file.webkitRelativePath.split("/").slice(0, -1).join("/");
                      setSelectedPath(path);
                      setProjectName(path.split(/[\\/]/).pop() || path);
                      handleValidatePath(path);
                    } else if (file.webkitRelativePath) {
                      const path = file.webkitRelativePath.split("/").slice(0, -1).join("/");
                      setSelectedPath(path);
                      setProjectName(path.split(/[\\/]/).pop() || path);
                      handleValidatePath(path);
                    }
                  };
                  input.click();
                }}
                disabled={picking}
              >
                <input type="file" webkitdirectory hidden />
                Manual Path Entry
              </Button>
            </div>
            <div className="mt-2">
              <Input
                value={selectedPath}
                onChange={(e) => {
                  setSelectedPath(e.target.value);
                  if (e.target.value) {
                    handleValidatePath(e.target.value);
                  }
                }}
                placeholder="C:\\Users\\...\\my-project"
                disabled={picking}
              />
            </div>
          </div>
        </div>

        {/* Validation results */}
        {validation && (
          <div className="rounded-lg border border-border bg-surface p-4">
            <div className="flex items-center gap-2 mb-3">
              <FolderOpen className="w-4 h-4 text-viz-cyan" />
              <span className="text-sm font-medium text-text-primary">Validation Result</span>
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <Badge
                  variant={validation.valid ? "success" : "destructive"}
                  className="text-xs px-2 py-1"
                >
                  {validation.valid ? "Valid" : "Invalid"}
                </Badge>
                <Badge variant="secondary" className="text-xs px-2 py-1">
                  {validation.exists ? "Exists" : "Not Found"}
                </Badge>
                <Badge variant="secondary" className="text-xs px-2 py-1">
                  {validation.is_directory ? "Directory" : "Not Directory"}
                </Badge>
                <Badge variant={validation.is_readable ? "success" : "warning"}>
                  {validation.is_readable ? "Readable" : "Not Readable"}
                </Badge>
              </div>
              {validation.warnings.length > 0 && (
                <div className="flex items-start gap-2 mt-2">
                  <AlertCircle className="w-3 h-3 text-viz-orange" />
                  <span className="text-xs text-viz-orange">{validation.warnings[0]}</span>
                </div>
              )}
              {validation.errors.length > 0 && (
                <div className="flex items-start gap-2 mt-2">
                  <AlertCircle className="w-3 h-3 text-viz-red" />
                  <span className="text-xs text-viz-red">{validation.errors[0]}</span>
                </div>
              )}
              {validation.detected_tech.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-2">
                  <span className="text-xs font-semibold text-text-muted uppercase tracking-wider">Detected Tech:</span>
                  {validation.detected_tech.map((t) => (
                    <span key={t} className="rounded border border-viz-cyan/30 bg-viz-cyan/10 text-viz-cyan text-[10px] px-2 py-0.5">
                      {t}
                    </span>
                  ))}
                </div>
              )}
              {validation.git_info.is_repo && (
                <div className="flex items-center gap-2 mt-2 text-xs text-text-muted">
                  <span className="font-semibold">Git:</span>
                  <span>{validation.git_info.branch}</span>
                  <span className="text-[10px]">{validation.git_info.status}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Project creation form */}
        {validation && validation.valid && validation.is_directory && (
          <div className="rounded-lg border border-border bg-surface p-4">
            <div className="flex items-center gap-2 mb-3">
              <Plus className="w-4 h-4 text-viz-green" />
              <span className="text-sm font-medium text-text-primary">Register Project</span>
            </div>
            <div className="flex flex-col gap-2">
              <Input
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Project Name"
              />
            </div>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onOpenChange(false)}
                disabled={creating}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleCreateProject}
                disabled={creating || !projectName.trim()}
                isLoading={creating}
              >
                Register Project
              </Button>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-md border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{error}</p>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
