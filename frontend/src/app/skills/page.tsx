"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { BackButton } from "@/components/ui/back-button";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { DataTable } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Sparkles,
  Plus,
  Trash2,
  Edit2,
  AlertCircle,
  Info,
  BookOpen,
  Settings as SettingsIcon,
  RefreshCw,
} from "lucide-react";
import {
  getSkills,
  createSkill,
  updateSkill,
  deleteSkill,
  type Skill,
} from "@/lib/api";
import { CapabilitySkillsPanel } from "@/components/capabilities/CapabilitySkillsPanel";

export default function SkillsPage() {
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

  const loadSkills = useCallback(async () => {
    setError(null);
    try {
      const res = await getSkills();
      setSkills(res.skills);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load skills");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadSkills();
    }, 0);
    return () => clearTimeout(id);
  }, [loadSkills]);

  const refresh = useCallback(async () => {
    setLoading(true);
    await loadSkills();
    setLoading(false);
  }, [loadSkills]);

  const enabledCount = skills.filter((s) => s.is_enabled).length;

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

  const handleDelete = async (id: number) => {
    const skill = skills.find((s) => s.id === id);
    if (!skill || !window.confirm(`Delete skill '${skill.name}'?`)) return;
    try {
      await deleteSkill(id);
      await loadSkills();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete skill");
    }
  };

  const handleToggleEnabled = async (skill: Skill) => {
    try {
      await updateSkill(skill.id, { is_enabled: !skill.is_enabled });
      await loadSkills();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update skill");
    }
  };

  return (
    <PageShell sectionTitle="Skills" sectionSubtitle="AI Skills Library">
      <div className="p-6">
        <PageHeader
          title="Skills Library"
          subtitle="Searchable catalogue of AI skills plus the capability skill registry above. Capability skills execute only when their workflow and required tools are wired and operational."
          actions={<BackButton />}
        />

        <h2 className="mb-3 text-sm font-semibold tracking-tight text-text-primary">
          Detected capability skills
        </h2>
        <CapabilitySkillsPanel />

        <div className="grid gap-4 sm:grid-cols-4 mb-6">
          <SectionCard title="Total" accent="purple" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{skills.length}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">skills</p>
          </SectionCard>
          <SectionCard title="Enabled" accent="green" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{enabledCount}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">active</p>
          </SectionCard>
          <SectionCard title="Disabled" accent="orange" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{skills.length - enabledCount}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">inactive</p>
          </SectionCard>
          <SectionCard title="Execution history" accent="cyan" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-secondary">—</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">not recorded</p>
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

        <SectionCard title="Skill catalogue" description={`${skills.length} skill${skills.length !== 1 ? "s" : ""} in the library.`}>
          {loading ? (
            <div className="min-h-[300px] flex items-center justify-center">
              <div className="h-8 w-8 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin mb-3" />
              <p className="text-xs text-text-muted">Loading skills…</p>
            </div>
          ) : skills.length === 0 ? (
            <EmptyState
              title="No skills configured"
              description="Create your first AI skill with a name, description, and instructions."
              icon={Sparkles}
              accent="purple"
              actionLabel="Create skill"
              onAction={openCreateDialog}
            />
          ) : (
            <div className="space-y-3">
              {skills.map((skill) => (
                <div
                  key={skill.id}
                  className="rounded-lg border border-border bg-surface p-4 flex items-center justify-between gap-3 hover:border-border-hover transition-colors group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg border border-border flex items-center justify-center flex-shrink-0">
                      <Sparkles className="w-5 h-5 text-viz-purple" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h4 className="font-mono text-sm text-text-primary truncate">
                          {skill.name}
                        </h4>
                        <Badge
                          variant={skill.is_enabled ? "success" : "destructive"}
                          className="text-[10px] px-2 py-1"
                        >
                          {skill.is_enabled ? "Enabled" : "Disabled"}
                        </Badge>
                      </div>
                      <p className="text-[10px] text-text-muted mt-1 truncate">
                        {skill.description || "No description"}
                      </p>
                      <div className="mt-2 flex items-center gap-2 text-[10px] font-mono text-text-muted">
                        <span>Instructions:</span>
                        <span className="truncate max-w-[200px]">
                          {skill.instructions ?? "—"}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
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
                      variant="danger"
                      size="sm"
                      aria-label={`Delete ${skill.name}`}
                      title="Delete skill"
                      onClick={() => handleDelete(skill.id)}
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
          title="About skills"
          description="Skills store a name, description, instructions, and enabled state. Agent assignments, versioning, and execution history require backend support not yet implemented."
          accent="green"
        >
          <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
            <p className="text-[11px] leading-relaxed text-text-secondary">
              Skill execution history and agent assignments are not tracked in
              this build. These fields are intentionally left blank rather than
              fabricated.
            </p>
          </div>
        </SectionCard>

        <Dialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          title={editingId === null ? "Create Skill" : "Edit Skill"}
          description="Define the skill's name, description, instructions, and enabled state."
        >
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Skill name
              </label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g., log-analyzer"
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
                placeholder="What this skill does"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Instructions
              </label>
              <Textarea
                value={formInstructions}
                onChange={(e) => setFormInstructions(e.target.value)}
                placeholder="How to apply this skill"
                rows={3}
                className="text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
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
          </div>
          <div className="mt-6 flex gap-2">
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" disabled={!formName.trim() || saving} onClick={handleSave} isLoading={saving}>
              {saving ? "Saving…" : editingId === null ? "Create Skill" : "Save Changes"}
            </Button>
          </div>
        </Dialog>
      </div>
    </PageShell>
  );
}
