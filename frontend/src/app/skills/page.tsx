"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useSidebar } from "@/hooks/use-sidebar";
import { useCallback, useEffect, useState } from "react";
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
  Plus,
  Trash2,
  Edit2,
  AlertCircle,
  Info,
  Sparkles,
} from "lucide-react";
import {
  getSkills,
  createSkill,
  updateSkill,
  deleteSkill,
  type Skill,
} from "@/lib/api";

export default function SkillsPage() {
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();

  const [skills, setSkills] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formInstructions, setFormInstructions] = useState("");
  const [formEnabled, setFormEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const loadSkills = useCallback(async () => {
    try {
      const res = await getSkills();
      setSkills(res.skills);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load skills");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      await loadSkills();
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [loadSkills]);

  const openCreateDialog = () => {
    setEditingId(null);
    setFormName("");
    setFormDescription("");
    setFormInstructions("");
    setFormEnabled(true);
    setError(null);
    setDialogOpen(true);
  };

  const openEditDialog = (skill: Skill) => {
    setEditingId(skill.id);
    setFormName(skill.name);
    setFormDescription(skill.description ?? "");
    setFormInstructions(skill.instructions ?? "");
    setFormEnabled(skill.is_enabled);
    setError(null);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    const name = formName.trim();
    if (!name || saving) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name,
        description: formDescription.trim(),
        instructions: formInstructions.trim(),
        is_enabled: formEnabled,
      };
      if (editingId === null) {
        await createSkill(payload);
      } else {
        await updateSkill(editingId, payload);
      }
      setDialogOpen(false);
      setEditingId(null);
      await loadSkills();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save skill");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (skill: Skill) => {
    setBusyId(skill.id);
    setError(null);
    try {
      await updateSkill(skill.id, { is_enabled: !skill.is_enabled });
      await loadSkills();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update skill");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (skill: Skill) => {
    if (!window.confirm(`Delete skill '${skill.name}'?`)) return;
    setBusyId(skill.id);
    setError(null);
    try {
      await deleteSkill(skill.id);
      await loadSkills();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete skill");
    } finally {
      setBusyId(null);
    }
  };

  const enabledCount = skills.filter((s) => s.is_enabled).length;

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
          sectionTitle="Skills"
          sectionSubtitle="Local skill registry and capability definitions"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper>
          <ContentArea className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col">
                <h2 className="text-sm font-semibold text-text-primary">
                  Skills
                </h2>
                <p className="text-xs text-text-muted">
                  Define reusable capabilities and toggle them on or off.
                </p>
              </div>
              <Button variant="primary" size="sm" onClick={openCreateDialog}>
                <Plus className="w-3 h-3" />
                New Skill
              </Button>
            </div>

            {/* Honest capability note */}
            <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-3">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
              <p className="text-[11px] leading-relaxed text-text-secondary">
                Skills are stored locally in SQLite and can be created,
                edited, enabled, or disabled.{" "}
                <span className="font-medium text-text-primary">
                  Skill execution and automatic injection into chat are not yet
                  implemented
                </span>{" "}
                - this page manages the registry only.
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

            {!loading && skills.length > 0 && (
              <p className="text-[11px] text-text-muted">
                {skills.length} skill{skills.length === 1 ? "" : "s"} &middot;{" "}
                {enabledCount} enabled
              </p>
            )}

            {loading ? (
              <div className="flex items-center justify-center py-12">
                <p className="text-text-muted">Loading skills...</p>
              </div>
            ) : skills.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <Sparkles className="w-12 h-12 text-text-muted mb-4" />
                <h3 className="text-sm font-semibold text-text-primary mb-2">
                  No skills defined
                </h3>
                <p className="text-xs text-text-muted max-w-xs px-4">
                  Create your first skill to record a reusable capability and
                  its instructions.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {skills.map((skill) => (
                  <Card
                    key={skill.id}
                    className="p-3 hover:border-border-hover transition-colors group"
                    data-testid={`skill-card-${skill.id}`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-medium text-text-primary truncate max-w-full">
                            {skill.name}
                          </h4>
                          <Badge
                            variant={skill.is_enabled ? "success" : "secondary"}
                            className="text-[10px] px-2 py-1"
                          >
                            {skill.is_enabled ? "Enabled" : "Disabled"}
                          </Badge>
                        </div>
                        <p className="text-xs text-text-muted mb-2 break-words">
                          {skill.description || "No description"}
                        </p>
                        {skill.instructions && (
                          <div className="rounded border border-border/60 bg-black-deep px-2 py-1.5">
                            <p className="mb-0.5 text-[10px] font-medium uppercase tracking-wider text-text-muted">
                              Instructions
                            </p>
                            <p className="whitespace-pre-wrap break-words text-[11px] text-text-secondary">
                              {skill.instructions}
                            </p>
                          </div>
                        )}
                        <p className="mt-2 text-[10px] text-text-muted">
                          Updated{" "}
                          {new Date(
                            skill.updated_at.endsWith("Z") ||
                              /[+-]\d{2}:?\d{2}$/.test(skill.updated_at)
                              ? skill.updated_at
                              : `${skill.updated_at}Z`
                          ).toLocaleString()}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyId === skill.id}
                          onClick={() => handleToggleEnabled(skill)}
                        >
                          {skill.is_enabled ? "Disable" : "Enable"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit ${skill.name}`}
                          title="Edit skill"
                          onClick={() => openEditDialog(skill)}
                        >
                          <Edit2 className="w-3 h-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete ${skill.name}`}
                          title="Delete skill"
                          disabled={busyId === skill.id}
                          onClick={() => handleDelete(skill)}
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}

            {/* Create / Edit Skill Dialog */}
            {dialogOpen && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
                role="dialog"
                aria-modal="true"
                aria-label={editingId === null ? "Create Skill" : "Edit Skill"}
              >
                <Card className="max-h-[90vh] w-full max-w-md overflow-y-auto p-6">
                  <CardHeader>
                    <CardTitle>
                      {editingId === null ? "Create Skill" : "Edit Skill"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div>
                        <label
                          htmlFor="skill-name"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Name
                        </label>
                        <Input
                          id="skill-name"
                          value={formName}
                          onChange={(e) => setFormName(e.target.value)}
                          placeholder="e.g., summarize-document"
                          autoFocus
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="skill-description"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Description
                        </label>
                        <Input
                          id="skill-description"
                          value={formDescription}
                          onChange={(e) => setFormDescription(e.target.value)}
                          placeholder="What this skill does"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="skill-instructions"
                          className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted"
                        >
                          Instructions
                        </label>
                        <Textarea
                          id="skill-instructions"
                          value={formInstructions}
                          onChange={(e) => setFormInstructions(e.target.value)}
                          placeholder="Step-by-step instructions for this skill"
                          rows={4}
                          className="text-xs"
                        />
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-text-secondary">
                        <input
                          type="checkbox"
                          checked={formEnabled}
                          onChange={(e) => setFormEnabled(e.target.checked)}
                          className="h-4 w-4 rounded border-border accent-neon-green"
                        />
                        Enabled
                      </label>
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
                            ? "Create Skill"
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
