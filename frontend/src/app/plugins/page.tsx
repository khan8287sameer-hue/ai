"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/empty-state";
import { DataTable } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Download, Play, Plus, Puzzle, Trash2, Upload } from "lucide-react";
import {
  applyPlugin,
  createPlugin,
  exportPlugin,
  importPlugin,
  listPlugins,
  uninstallPlugin,
  type PluginRecord,
} from "@/lib/plugins";

const SELECT_CLASS =
  "h-10 w-full rounded-md border border-border bg-black-deep px-3 text-sm text-text-primary";

export default function PluginsPage() {
  const [plugins, setPlugins] = useState<PluginRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [version, setVersion] = useState("1.0.0");
  const [kind, setKind] = useState("prompt_pack");
  const [description, setDescription] = useState("");
  const [manifest, setManifest] = useState("{}");

  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setPlugins(await listPlugins());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load plugins.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const handleCreate = async () => {
    setBusy(true);
    setActionError(null);
    try {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(manifest || "{}") as Record<string, unknown>;
      } catch {
        setActionError("Manifest must be valid JSON.");
        setBusy(false);
        return;
      }
      await createPlugin({ name: name.trim(), version, kind, description, manifest: parsed });
      setOpen(false);
      setName("");
      setManifest("{}");
      setNotice("Plugin registered. Use Apply to create its resources.");
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to register plugin.");
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async (id: number) => {
    setActionError(null);
    try {
      const result = await applyPlugin(id);
      setNotice(`Plugin applied — ${result.created.length} resource(s) created${result.errors.length ? `, ${result.errors.length} error(s)` : ""}.`);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Apply failed.");
    }
  };

  const handleExport = async (plugin: PluginRecord) => {
    setActionError(null);
    try {
      const result = await exportPlugin(plugin.id);
      const bytes = Uint8Array.from(atob(result.zip_base64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: "application/zip" });
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = `${plugin.name}-${plugin.version}.zip`;
      a.click();
      URL.revokeObjectURL(href);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Export failed.");
    }
  };

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    setActionError(null);
    try {
      const plugin = await importPlugin(file);
      setNotice(`Plugin imported: ${plugin.name}`);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Import failed.");
    }
  };

  return (
    <PageShell sectionTitle="Plugins" sectionSubtitle="Plugin registry and packages">
      <div className="p-6">
        <PageHeader
          title="Plugins"
          subtitle="Prompt packs, playbook packs, webhook and MCP presets — apply, export or import as ZIP."
          actions={
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".zip"
                className="hidden"
                aria-label="Import plugin ZIP"
                onChange={(e) => void handleImport(e.target.files?.[0])}
              />
              <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>
                <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Import ZIP
              </Button>
              <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
                <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden /> New plugin
              </Button>
            </>
          }
        />

        {notice && (
          <p role="status" className="mb-4 rounded-md border border-brand-violet/30 bg-brand-violet/10 px-3 py-2 text-xs text-brand">
            {notice}
          </p>
        )}
        {actionError && (
          <p role="alert" className="mb-4 rounded-md border border-viz-red/30 bg-viz-red/[0.07] px-3 py-2 text-xs text-viz-red">
            {actionError}
          </p>
        )}

        {loading ? (
          <LoadingState message="Loading plugins…" />
        ) : error ? (
          <ErrorState title="Plugins unavailable" message={error} onRetry={() => void load()} />
        ) : plugins.length === 0 ? (
          <EmptyState
            title="No plugins installed"
            description="Register a plugin pack or import one from a ZIP package."
            icon={Puzzle}
            accent="purple"
            actionLabel="New plugin"
            onAction={() => setOpen(true)}
          />
        ) : (
          <SectionCard title="Installed plugins" description={`${plugins.length} plugin(s)`}>
            <DataTable<PluginRecord>
              columns={[
                { key: "name", label: "Name" },
                { key: "kind", label: "Kind" },
                { key: "version", label: "Version" },
                { key: "enabled", label: "Enabled" },
                { key: "actions", label: "Actions" },
              ]}
              data={plugins}
              renderCell={(value, row, column) => {
                if (column.key === "kind") return <Badge variant="brand">{String(value)}</Badge>;
                if (column.key === "enabled") return <Badge variant={value ? "success" : "secondary"}>{value ? "on" : "off"}</Badge>;
                if (column.key === "actions") {
                  return (
                    <span className="flex flex-wrap gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => void handleApply(row.id)}>
                        <Play className="mr-1 h-3.5 w-3.5" aria-hidden /> Apply
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void handleExport(row)}>
                        <Download className="mr-1 h-3.5 w-3.5" aria-hidden /> Export
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => void uninstallPlugin(row.id).then(() => load()).catch((e: unknown) => setActionError(e instanceof Error ? e.message : "Uninstall failed."))}>
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </Button>
                    </span>
                  );
                }
                return <span className="text-text-primary">{String(value ?? "—")}</span>;
              }}
            />
          </SectionCard>
        )}

        <Dialog open={open} onOpenChange={setOpen} title="Register plugin" description="Apply creates the resources described by the manifest.">
          <div className="space-y-3">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Plugin name (unique)" aria-label="Plugin name" />
            <Input value={version} onChange={(e) => setVersion(e.target.value)} placeholder="Version" aria-label="Plugin version" />
            <select className={SELECT_CLASS} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Plugin kind">
              <option value="prompt_pack">prompt_pack</option>
              <option value="playbook_pack">playbook_pack</option>
              <option value="webhook_preset">webhook_preset</option>
              <option value="mcp_preset">mcp_preset</option>
            </select>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description" aria-label="Plugin description" />
            <Textarea value={manifest} onChange={(e) => setManifest(e.target.value)} placeholder='Manifest JSON — e.g. {"templates":[...]}' aria-label="Manifest JSON" />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
              <Button variant="primary" size="sm" disabled={busy || !name.trim()} onClick={() => void handleCreate()}>
                Register plugin
              </Button>
            </div>
          </div>
        </Dialog>
      </div>
    </PageShell>
  );
}
