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
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Cpu, RefreshCw, AlertCircle, Trash2, Download } from "lucide-react";
import { getModels, pullModel, deleteModel, ModelInfo } from "@/lib/api";

export default function ModelsPage() {
  const { isCollapsed, isMobileOpen, toggleSidebar, openMobileSidebar, closeMobileSidebar } = useSidebar();
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pulling, setPulling] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [newModelName, setNewModelName] = useState("");

  const loadModels = useCallback(async () => {
    setLoading(true);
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
    void (async () => {
      await loadModels();
    })();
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
          sectionTitle="Models"
          sectionSubtitle="AI model management and configuration"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper>
          <ContentArea className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col">
                <h2 className="text-sm font-semibold text-text-primary">
                  Models
                </h2>
                <p className="text-xs text-text-muted">
                  Manage AI models from your local Ollama instance.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  const input = document.getElementById(
                    "pull-model-input"
                  ) as HTMLInputElement | null;
                  input?.scrollIntoView({ behavior: "smooth", block: "center" });
                  input?.focus();
                }}
                disabled={pulling !== null}
              >
                <Download className="w-3 h-3" />
                Pull Model
              </Button>
            </div>

            {error && (
              <div className="p-3 rounded-lg border border-ef4444/30 bg-ef4444/10">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-ef4444" />
                  <p className="text-xs text-ef4444">{error}</p>
                </div>
              </div>
            )}

            {/* Pull new model input */}
            <Card className="p-4">
              <CardHeader>
                <CardTitle>Pull New Model</CardTitle>
              </CardHeader>
              <CardContent>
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
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!newModelName.trim() || pulling !== null}
                    onClick={handlePullNew}
                  >
                    {pulling === newModelName.trim() ? "Pulling..." : "Pull"}
                  </Button>
                </div>
                <p className="text-[10px] text-text-muted mt-2">
                  Models are pulled from your local Ollama instance. Large
                  models may take several minutes to download.
                </p>
              </CardContent>
            </Card>

            {/* Installed models */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>Installed Models</CardTitle>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={loadModels}
                    aria-label="Refresh models"
                    title="Refresh models"
                  >
                    <RefreshCw
                      className={cn("w-3 h-3", loading && "animate-spin")}
                    />
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {loading ? (
                  <div className="flex items-center justify-center py-12">
                    <p className="text-text-muted">Loading models...</p>
                  </div>
                ) : models.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-24 text-center">
                    <Cpu className="w-12 h-12 text-text-muted mb-4" />
                    <h3 className="text-sm font-semibold text-text-primary mb-2">
                      No models installed
                    </h3>
                    <p className="text-xs text-text-muted max-w-xs px-4">
                      Install a model using Ollama CLI or the pull form above.
                    </p>
                    <p className="text-[10px] text-text-muted mt-2">
                      ollama pull qwen3.5:4b
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {models.map((model) => (
                      <Card
                        key={model.name}
                        className="p-3 hover:border-border-hover transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 mb-1">
                              <h4 className="text-sm font-medium text-text-primary truncate">
                                {model.name}
                              </h4>
                              <Badge
                                variant="success"
                                className="text-[10px] px-2 py-1"
                              >
                                Installed
                              </Badge>
                            </div>
                            <div className="flex items-center gap-3 text-[10px] font-mono text-text-muted">
                              <span>{model.family || "unknown"}</span>
                              <span>{model.parameter_size || "?"}</span>
                              <span>{model.quantization || "?"}</span>
                              <span>
                                {(model.context_length || 0).toLocaleString()} ctx
                              </span>
                            </div>
                            <p className="text-xs text-text-muted mt-1">
                              Size:{" "}
                              {((model.size ?? 0) / (1024 * 1024 * 1024)).toFixed(
                                2
                              )}{" "}
                              GB
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={pulling !== null || pulling === model.name}
                              onClick={() => handlePull(model.name)}
                              aria-label={`Pull ${model.name}`}
                              title={`Pull ${model.name} again (re-downloads from Ollama)`}
                            >
                              {pulling === model.name ? (
                                <span className="flex items-center gap-1">
                                  <RefreshCw className="w-3 h-3 animate-spin" />
                                  Pulling...
                                </span>
                              ) : (
                                <Download className="w-3 h-3" />
                              )}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={deleting !== null || deleting === model.name}
                              onClick={() => handleDelete(model.name)}
                              aria-label={`Delete ${model.name}`}
                              title={`Delete ${model.name}`}
                            >
                              {deleting === model.name ? (
                                <span className="flex items-center gap-1">
                                  <RefreshCw className="w-3 h-3 animate-spin" />
                                </span>
                              ) : (
                                <Trash2 className="w-3 h-3" />
                              )}
                            </Button>
                          </div>
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
