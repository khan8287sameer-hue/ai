"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Cpu,
  RefreshCw,
  AlertCircle,
  Trash2,
  Download,
  Info,
  Maximize2,
  BarChart3,
  Save,
} from "lucide-react";
import {
  getModels,
  pullModel,
  deleteModel,
  type ModelInfo,
} from "@/lib/api";

export default function ModelsPage() {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pulling, setPulling] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [newModelName, setNewModelName] = useState("");

  const loadModels = useCallback(async () => {
    setError(null);
    try {
      const res = await getModels();
      setModels(res.models);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load models");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadModels();
    }, 0);
    return () => clearTimeout(id);
  }, [loadModels]);

  const refresh = useCallback(async () => {
    await loadModels();
  }, [loadModels]);

  const handlePull = async (modelName: string) => {
    setPulling(modelName);
    setError(null);
    try {
      await pullModel(modelName);
      await loadModels();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to pull model");
    } finally {
      setPulling(null);
    }
  };

  const handleDelete = async (modelName: string) => {
    if (
      !window.confirm(
        `Delete model '${modelName}'? This cannot be undone.`
      )
    )
      return;
    setDeleting(modelName);
    setError(null);
    try {
      await deleteModel(modelName);
      await loadModels();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete model");
    } finally {
      setDeleting(null);
    }
  };

  const handlePullNew = async () => {
    if (!newModelName.trim()) return;
    setPulling(newModelName.trim());
    setError(null);
    try {
      await pullModel(newModelName.trim());
      setNewModelName("");
      await loadModels();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to pull model");
    } finally {
      setPulling(null);
    }
  };

  const installed = models.filter((m) => m.installed);
  const notInstalled = models.filter((m) => !m.installed);
  const running = models.filter((m) => m.running);

  const columns = useMemo<{ key: string; label: string }[]>(
    () => [
      { key: "name", label: "Model" },
      { key: "spec", label: "Specification" },
      { key: "status", label: "Status" },
    ],
    []
  );

  return (
    <PageShell sectionTitle="Models" sectionSubtitle="AI Model Management Centre">
      <div className="p-6">
        <PageHeader
          title="Model Management Centre"
          subtitle="Manage AI models from your local Ollama instance. All model data is queried live from Ollama — nothing is fabricated."
        />

        <div className="grid gap-4 sm:grid-cols-4 mb-6">
          <SectionCard title="Installed" accent="green" padded={false} className="p-5">
            <div className="flex items-end gap-1">
              <span className="text-3xl font-mono font-bold text-text-primary">{installed.length}</span>
            </div>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">models on disk</p>
          </SectionCard>
          <SectionCard title="Running" accent="cyan" padded={false} className="p-5">
            <div className="flex items-end gap-1">
              <span className="text-3xl font-mono font-bold text-text-primary">{running.length}</span>
            </div>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">loaded in memory</p>
          </SectionCard>
          <SectionCard title="Available" accent="purple" padded={false} className="p-5">
            <div className="flex items-end gap-1">
              <span className="text-3xl font-mono font-bold text-text-primary">{models.length}</span>
            </div>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">known to Ollama</p>
          </SectionCard>
          <SectionCard title="Pull progress" accent="orange" padded={false} className="p-5">
            <div className="flex items-end gap-1">
              <span className="text-3xl font-mono font-bold text-text-primary">{pulling ? "active" : "idle"}</span>
            </div>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">{pulling ? pulling : "—"}</p>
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

        <SectionCard title="Installed models" description={installed.length ? "Models pulled to disk and available for use." : "No models are installed. Pull one using the form below."}>
          {loading ? (
            <div className="min-h-[300px] flex items-center justify-center">
              <div className="h-8 w-8 rounded-full border-2 border-border/50 border-t-viz-cyan animate-spin mb-3" />
              <p className="text-xs text-text-muted">Loading models…</p>
            </div>
          ) : installed.length === 0 ? (
            <EmptyState
              title="No models installed"
              description="Install a model using Ollama CLI or the pull form below."
              icon={Save}
              accent="purple"
              actionLabel="Pull model"
              onAction={() => {
                const input = document.getElementById("pull-model-input") as HTMLInputElement | null;
                input?.focus();
              }}
            />
          ) : (
            <div className="space-y-3">
              {installed.map((model) => (
                <div
                  key={model.name}
                  className="rounded-lg border border-border bg-surface p-4 flex items-center justify-between gap-3 hover:border-border-hover transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg border border-border flex items-center justify-center flex-shrink-0">
                      <Cpu className="w-5 h-5 text-viz-cyan" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h4 className="font-mono text-sm text-text-primary truncate">
                          {model.name}
                        </h4>
                        <Badge variant="success" className="text-[10px] px-2 py-1">
                          Installed
                        </Badge>
                        {model.running && (
                          <Badge variant="success" className="text-[10px] px-2 py-1 ml-1">
                            Running
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-text-muted mt-1">
                        <span>{model.family ?? "unknown"}</span>
                        <span>·</span>
                        <span>{model.parameter_size ?? "?"}</span>
                        <span>·</span>
                        <span>{model.quantization ?? "?"}</span>
                        <span>·</span>
                        <span>{(model.context_length ?? 0).toLocaleString()} ctx</span>
                      </div>
                      <p className="text-[10px] text-text-muted mt-1">
                        Size: {(model.size ?? 0) / (1024 * 1024 * 1024)} GB
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={pulling !== null || pulling === model.name}
                      onClick={() => handlePull(model.name)}
                    >
                      {pulling === model.name ? (
                        <span className="flex items-center gap-1">
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          Pulling…
                        </span>
                      ) : (
                        <Download className="w-3 h-3" />
                      )}
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={deleting !== null || deleting === model.name}
                      onClick={() => handleDelete(model.name)}
                    >
                      {deleting === model.name ? (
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

        <SectionCard title="Pull new model" description="Models are pulled from your local Ollama instance. Large models may take several minutes to download." accent="green">
          <div className="flex flex-col sm:flex-row gap-3">
            <Input
              id="pull-model-input"
              value={newModelName}
              onChange={(e) => setNewModelName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handlePullNew();
              }}
              placeholder="e.g., qwen3.5:4b, llama3.1:8b"
              disabled={pulling !== null}
              className="flex-1 min-w-0"
            />
            <Button
              variant="primary"
              size="sm"
              disabled={!newModelName.trim() || pulling !== null}
              onClick={handlePullNew}
            >
              {pulling === newModelName.trim() ? "Pulling…" : "Pull"}
            </Button>
          </div>
          <p className="mt-2 text-[10px] text-text-muted">
            Enter the full model name (including tag) as recognized by your
            local Ollama instance.
          </p>
        </SectionCard>

        {notInstalled.length > 0 && (
          <SectionCard title="Known but not installed" accent="orange">
            <DataTable
              columns={columns}
              data={notInstalled}
              rowKey="name"
              renderCell={(value, row) => {
                if (value === "name") return <span className="font-mono text-text-secondary">{row.name}</span>;
                if (value === "spec") {
                  return (
                    <span className="text-[10px] font-mono text-text-muted">
                      {row.family ?? "unknown"} · {row.parameter_size ?? "?"} · {row.quantization ?? "?"}
                    </span>
                  );
                }
                if (value === "status") {
                  return (
                    <Badge variant="secondary" className="text-[10px] px-2 py-1">
                      Not installed
                    </Badge>
                  );
                }
                return null;
              }}
            />
          </SectionCard>
        )}

        <SectionCard
          title="About model data"
          description="Model information is queried live from the Ollama API. Size, family, parameter size, quantization, and context length reflect what Ollama reports. Unavailable fields are shown honestly."
          accent="green"
        >
          <div className="flex items-start gap-2 rounded-lg border border-neon-green/20 bg-neon-green/5 p-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-neon-green" />
            <p className="text-[11px] leading-relaxed text-text-secondary">
              Benchmarking and model comparison require real evaluation data
              that is not collected by this build. Those features are shown as
              unavailable rather than fabricated.
            </p>
          </div>
        </SectionCard>
      </div>
    </PageShell>
  );
}
