"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useProjects } from "@/hooks/use-projects";
import { useSidebar } from "@/hooks/use-sidebar";
import { useEffect, useState } from "react";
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
import {
  FolderKanban,
  FileText,
  Plus,
  Trash2,
  Edit2,
  Settings,
} from "lucide-react";

export default function ProjectsPage() {
  const { isCollapsed, isMobileOpen, toggleSidebar, openMobileSidebar, closeMobileSidebar } = useSidebar();
  const {
    projects,
    loading,
    error,
    create,
    update,
    remove,
    loadProjects,
  } = useProjects();

  const [openCreate, setOpenCreate] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const handleCreate = async () => {
    if (!newProjectName.trim()) return;
    try {
      await create({ name: newProjectName.trim() });
      setNewProjectName("");
      setOpenCreate(false);
    } catch (err) {
      // Error already set by hook
    }
  };

  const handleDelete = async (id: number) => {
    if (window.confirm("Delete this project? Conversations will be orphaned (kept without a project). Files and memories will be deleted.")) {
      try {
        await remove(id);
      } catch (err) {
        // Error already set by hook
      }
    }
  };

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        activeSection="projects"
        setActiveSection={() => {}}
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
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <h1 className="text-sm font-semibold text-text-primary">Projects</h1>
                <p className="text-xs text-text-muted">
                  Organize your work into independent AI workspaces.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setOpenCreate(true)}
              >
                <Plus className="w-3 h-3" />
                New Project
              </Button>
            </div>

            {error && (
              <div className="p-3 rounded-lg border border-ef4444/30 bg-ef4444/10">
                <p className="text-xs text-ef4444">{error}</p>
              </div>
            )}

            {loading ? (
              <div className="flex items-center justify-center py-12">
                <p className="text-text-muted">Loading projects...</p>
              </div>
            ) : projects.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 text-center">
                <FolderKanban className="w-12 h-12 text-text-muted mb-4" />
                <h3 className="text-sm font-semibold text-text-primary mb-2">
                  No projects yet
                </h3>
                <p className="text-xs text-text-muted max-w-xs px-4">
                  Create your first project to organize conversations,
                  files, and memories.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {projects.map((project) => (
                  <Card
                    key={project.id}
                    className="p-4 hover:border-border-hover transition-colors group"
                  >
                    <CardHeader>
                      <div className="flex items-center justify-between">
                        <CardTitle className="text-sm">{project.name}</CardTitle>
                        <Badge variant="secondary" className="text-[10px]">
                          {project.conversation_count || 0} conversations
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent>
                      {project.description && (
                        <p className="text-xs text-text-muted mb-3">
                          {project.description}
                        </p>
                      )}
                      {project.instructions && (
                        <div className="mb-3">
                          <p className="text-[10px] font-mono text-text-muted mb-1">
                            Instructions:
                          </p>
                          <p className="text-xs text-text-secondary line-clamp-2">
                            {project.instructions}
                          </p>
                        </div>
                      )}
                      <div className="flex items-center gap-2 text-[10px] font-mono text-text-muted">
                        <span>{project.default_model}</span>
                      </div>
                    </CardContent>
                    <CardFooter>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setNewProjectName(project.name);
                            setOpenCreate(true);
                          }}
                        >
                          <Edit2 className="w-3 h-3" />
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => handleDelete(project.id)}
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </CardFooter>
                  </Card>
                ))}
              </div>
            )}

            {/* Create Project Dialog */}
            {openCreate && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
                <Card className="w-full max-w-sm p-6">
                  <CardHeader>
                    <CardTitle>Create Project</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <Input
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      placeholder="Project name"
                      autoFocus
                    />
                  </CardContent>
                  <CardFooter>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setOpenCreate(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!newProjectName.trim()}
                        onClick={handleCreate}
                      >
                        Create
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
