"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  ExternalLink,
  PlugZap,
  RefreshCw,
  Save,
  Sparkles,
  Wifi,
} from "lucide-react";
import {
  getRuntimeStatus,
  getModels,
  type ModelsResponse,
  type RuntimeStatus,
} from "@/lib/api";
import { setActiveModel, type SystemTelemetry } from "@/lib/dashboard";
import type { VizOverview } from "@/lib/visualizations";
import { cn } from "@/lib/utils";
import { formatLatency, DashPanel, DashError, LoadingPulse, MetricChip, toErrorMessage } from "./cmdk-ui";

export interface ModelProviderPanelProps {
  overview: VizOverview | null;
  telemetry: SystemTelemetry | null;
  overviewError: string | null;
  telemetryError: string | null;
  loading: boolean;
  onRefresh: () => void;
  onModelChanged: () => void;
}

export function ModelProviderPanel({
  overview,
  telemetry,
  overviewError,
  telemetryError,
  loading,
  onRefresh,
  onModelChanged,
}: ModelProviderPanelProps) {
  const [draftModel, setDraftModel] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applySuccess, setApplySuccess] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    message: string;
    snapshot?: RuntimeStatus;
  } | null>(null);
  const [availability, setAvailability] = useState<{
    latencyMs: number;
    data: ModelsResponse;
    checkedAt: string;
  } | null>(null);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [refreshingAvail, setRefreshingAvail] = useState(false);

  const runtime = overview?.runtime ?? null;
  const models = runtime?.models ?? [];
  const activeModel = runtime?.current_model ?? telemetry?.ollama.active_model ?? "";
  const selectedModel = draftModel ?? activeModel;
  const selectedMeta = models.find((m) => m.name === selectedModel) ?? null;
  const usage = overview?.model_usage.models ?? [];
  const maxUsage = Math.max(1, ...usage.map((u) => u.messages));
  const connected = telemetry ? telemetry.ollama.connected : runtime?.ollama_connected ?? false;

  const handleApplyModel = useCallback(async () => {
    if (!selectedModel) return;
    setApplying(true);
    setApplyError(null);
    setApplySuccess(null);
    try {
      const result = await setActiveModel(selectedModel);
      setApplySuccess(`Active model set to ${result.model} and persisted in application settings.`);
      setDraftModel(null);
      onModelChanged();
    } catch (err) {
      setApplyError(toErrorMessage(err, "Could not switch the active model."));
    } finally {
      setApplying(false);
    }
  }, [selectedModel, onModelChanged]);

  const handleTestConnectivity = useCallback(async () => {
    setTesting(true);
    setTestResult(null);
    const started = performance.now();
    try {
      const snapshot = await getRuntimeStatus();
      const latency = performance.now() - started;
      setTestResult({
        ok: snapshot.ollama_connected,
        latencyMs: latency,
        message: snapshot.ollama_connected
          ? `Ollama reachable at ${snapshot.ollama_url} · active model ${snapshot.current_model ?? "—"} · ${snapshot.active_models.length} loaded`
          : `Backend responded but Ollama is not reachable at ${snapshot.ollama_url}`,
        snapshot,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        latencyMs: performance.now() - started,
        message: toErrorMessage(err, "Connectivity test failed."),
      });
    } finally {
      setTesting(false);
    }
  }, []);

  const handleRefreshAvailability = useCallback(async () => {
    setRefreshingAvail(true);
    setAvailabilityError(null);
    const started = performance.now();
    try {
      const data = await getModels();
      setAvailability({
        latencyMs: performance.now() - started,
        data,
        checkedAt: new Date().toISOString(),
      });
      onRefresh();
    } catch (err) {
      setAvailabilityError(toErrorMessage(err, "Could not refresh model availability."));
    } finally {
      setRefreshingAvail(false);
    }
  }, [onRefresh]);

  const status = telemetryError && overviewError && !telemetry && !overview
    ? "error"
    : loading && !overview && !telemetry
      ? "loading"
      : telemetryError || overviewError
        ? "degraded"
        : !connected
          ? "degraded"
          : models.length === 0
            ? "empty"
            : "live";

  const errorMessage = telemetryError || overviewError;

  return (
    <DashPanel
      testId="model-provider-panel"
      eyebrow="Model & provider control"
      title="Model & Provider Control"
      subtitle="Inspect and switch the active local model. Switching validates the choice against models actually installed in Ollama and persists it for new conversations."
      icon={Cpu}
      accent="orange"
      source="api/system/telemetry + api/visualizations/overview.runtime + api/models"
      updatedAt={overview?.generated_at ?? telemetry?.generated_at}
      status={status}
      statusLabel={
        status === "loading"
          ? "Loading"
          : !connected
            ? "Ollama offline"
            : `${models.length} installed · ${telemetry?.ollama.running_models.length ?? runtime?.active_models.length ?? 0} loaded`
      }
      onRetry={onRefresh}
      footer={
        <span>
          The active model is read from the persisted{" "}
          <code className="font-mono text-text-secondary">default_model</code> application setting.
          Additional local or cloud providers and API keys can be managed in{" "}
          <a href="/providers" className="text-viz-cyan hover:underline">
            Providers
          </a>{" "}
          (keys are stored in the local vault and never displayed here).
        </span>
      }
    >
      {status === "error" ? (
        <DashError testId="model-provider-error" message={errorMessage ?? "Model data unavailable."} onRetry={onRefresh} />
      ) : status === "loading" ? (
        <LoadingPulse label="Loading model and provider state…" />
      ) : (
        <div className="space-y-4">
          {errorMessage && (telemetry || overview) && (
            <div className="rounded-lg border border-viz-orange/30 bg-viz-orange/[0.07] px-3 py-2 text-[11px] text-viz-orange">
              Partial refresh error: {errorMessage}. Showing the last loaded model state.
            </div>
          )}

          {/* Provider connectivity + active model */}
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3.5" data-testid="provider-ollama-card">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "flex h-8 w-8 items-center justify-center rounded-lg border",
                      connected
                        ? "border-viz-green/30 bg-viz-green/10 text-viz-green"
                        : "border-viz-red/30 bg-viz-red/10 text-viz-red"
                    )}
                  >
                    <PlugZap className="h-4 w-4" aria-hidden />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-text-primary">Ollama · local provider</p>
                    <p className="font-mono text-[10px] text-text-muted">
                      {runtime?.ollama_url ?? telemetry?.ollama.url ?? "http://127.0.0.1:11434"}
                    </p>
                  </div>
                </div>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em]",
                    connected
                      ? "border-viz-green/30 bg-viz-green/10 text-viz-green"
                      : "border-viz-red/30 bg-viz-red/10 text-viz-red"
                  )}
                >
                  <span className={cn("h-1.5 w-1.5 rounded-full", connected ? "bg-viz-green" : "bg-viz-red")} />
                  {connected ? "connected" : "offline"}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-white/[0.05] bg-black/25 px-2.5 py-2">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-text-muted">Installed</p>
                  <p className="mt-0.5 font-mono text-base font-semibold text-text-primary">
                    {telemetry?.ollama.installed_models ?? availability?.data.models.length ?? runtime?.models.length ?? "—"}
                  </p>
                </div>
                <div className="rounded-lg border border-white/[0.05] bg-black/25 px-2.5 py-2">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-text-muted">Loaded</p>
                  <p className="mt-0.5 font-mono text-base font-semibold text-text-primary">
                    {telemetry?.ollama.running_models.length ?? runtime?.active_models.length ?? "—"}
                  </p>
                </div>
                <div className="rounded-lg border border-white/[0.05] bg-black/25 px-2.5 py-2">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-text-muted">Managed proc</p>
                  <p className="mt-0.5 font-mono text-xs font-semibold text-text-primary">
                    {telemetry?.ollama.control.managed_process
                      ? `PID ${telemetry.ollama.control.pid}`
                      : "external / none"}
                  </p>
                </div>
              </div>
              {telemetry?.ollama.error && !connected && (
                <p className="mt-2.5 rounded-md border border-viz-red/25 bg-viz-red/[0.07] px-2.5 py-1.5 text-[11px] text-viz-red">
                  {telemetry.ollama.error}
                </p>
              )}
              {runtime?.active_models && runtime.active_models.length > 0 && (
                <p className="mt-2.5 truncate font-mono text-[10px] text-text-secondary">
                  loaded in VRAM: {runtime.active_models.join(", ")}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
                  Active model
                </p>
                <span className="font-mono text-[10px] text-viz-cyan" data-testid="active-model-name">
                  {activeModel || "—"}
                </span>
              </div>

              <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                <label className="min-w-0 flex-1">
                  <span className="sr-only">Model to activate</span>
                  <select
                    data-testid="model-select"
                    value={selectedModel}
                    onChange={(e) => {
                      setDraftModel(e.target.value);
                      setApplyError(null);
                      setApplySuccess(null);
                    }}
                    disabled={models.length === 0 || applying}
                    className="dash-input w-full rounded-lg border border-white/[0.1] bg-black/45 px-2.5 py-2 font-mono text-xs text-text-primary focus:border-viz-orange/50 focus:outline-none focus:ring-2 focus:ring-viz-orange/30 disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {models.length === 0 && <option value="">No models installed</option>}
                    {models.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name}
                        {m.running ? " · loaded" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  data-testid="model-apply"
                  onClick={handleApplyModel}
                  disabled={!selectedModel || applying || selectedModel === activeModel || models.length === 0}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-viz-orange/40 bg-viz-orange/10 px-3 py-2 text-xs font-medium text-viz-orange transition-colors hover:bg-viz-orange/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-orange/50 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {applying ? <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Save className="h-3.5 w-3.5" aria-hidden />}
                  {applying ? "Validating…" : selectedModel === activeModel ? "Active" : "Switch model"}
                </button>
              </div>

              {applyError && (
                <p role="alert" data-testid="model-apply-error" className="mt-2 flex items-start gap-1.5 rounded-md border border-viz-red/30 bg-viz-red/[0.08] px-2.5 py-2 text-[11px] text-viz-red">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                  {applyError}
                </p>
              )}
              {applySuccess && (
                <p data-testid="model-apply-success" className="mt-2 flex items-start gap-1.5 rounded-md border border-viz-green/30 bg-viz-green/[0.08] px-2.5 py-2 text-[11px] text-viz-green">
                  <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                  {applySuccess}
                </p>
              )}

              {selectedMeta && (
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <dt className="text-text-muted">Family</dt>
                    <dd className="font-mono text-text-secondary">{selectedMeta.family ?? "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-text-muted">Parameters</dt>
                    <dd className="font-mono text-text-secondary">{selectedMeta.parameter_size ?? "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-text-muted">Quantization</dt>
                    <dd className="font-mono text-text-secondary">{selectedMeta.quantization ?? "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-text-muted">Context</dt>
                    <dd className="font-mono text-text-secondary">
                      {selectedMeta.context_length ? selectedMeta.context_length.toLocaleString() : "—"}
                    </dd>
                  </div>
                  <div className="col-span-2 flex flex-wrap items-center gap-1.5 pt-1">
                    <dt className="text-text-muted">Capabilities</dt>
                    {selectedMeta.capabilities.length > 0 ? (
                      selectedMeta.capabilities.map((cap) => (
                        <span key={cap} className="rounded border border-viz-cyan/25 bg-viz-cyan/[0.07] px-1.5 py-px font-mono text-[10px] text-viz-cyan">
                          {cap}
                        </span>
                      ))
                    ) : (
                      <dd className="text-text-muted">not reported by Ollama</dd>
                    )}
                  </div>
                </dl>
              )}
            </div>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="model-test-connectivity"
              onClick={handleTestConnectivity}
              disabled={testing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-viz-cyan/30 bg-viz-cyan/[0.07] px-3 py-1.5 text-xs font-medium text-viz-cyan transition-colors hover:bg-viz-cyan/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/50 disabled:opacity-50"
            >
              <Wifi className={cn("h-3.5 w-3.5", testing && "animate-pulse")} aria-hidden />
              {testing ? "Testing…" : "Test connectivity"}
            </button>
            <button
              type="button"
              data-testid="model-refresh-availability"
              onClick={handleRefreshAvailability}
              disabled={refreshingAvail}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-text-primary transition-colors hover:border-viz-cyan/40 hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/50 disabled:opacity-50"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", refreshingAvail && "animate-spin")} aria-hidden />
              {refreshingAvail ? "Refreshing…" : "Refresh availability"}
            </button>
            <Link
              href="/models"
              data-testid="model-open-management"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-text-primary transition-colors hover:border-viz-cyan/40 hover:text-viz-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-viz-cyan/50"
            >
              Open model management
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>

          {(testResult || availability || availabilityError) && (
            <div className="space-y-1.5 text-[11px]">
              {testResult && (
                <p
                  data-testid="model-test-result"
                  className={cn(
                    "flex items-start gap-1.5 rounded-md border px-2.5 py-2",
                    testResult.ok
                      ? "border-viz-green/25 bg-viz-green/[0.06] text-text-secondary"
                      : "border-viz-red/30 bg-viz-red/[0.07] text-viz-red"
                  )}
                >
                  <CheckCircle2 className={cn("mt-0.5 h-3 w-3 shrink-0", testResult.ok ? "text-viz-green" : "text-viz-red")} aria-hidden />
                  <span>
                    <span className="font-medium text-text-primary">Connectivity test · {formatLatency(testResult.latencyMs)}:</span>{" "}
                    {testResult.message}
                  </span>
                </p>
              )}
              {availability && (
                <p data-testid="model-availability-result" className="flex items-start gap-1.5 rounded-md border border-viz-cyan/25 bg-viz-cyan/[0.05] px-2.5 py-2 text-text-secondary">
                  <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-viz-cyan" aria-hidden />
                  <span>
                    Availability refreshed in {formatLatency(availability.latencyMs)} · {availability.data.models.length} installed model{availability.data.models.length === 1 ? "" : "s"} · default reported as <code className="font-mono text-text-primary">{availability.data.default_model ?? "—"}</code> (checked {new Date(availability.checkedAt).toLocaleTimeString()})
                  </span>
                </p>
              )}
              {availabilityError && (
                <p role="alert" className="rounded-md border border-viz-red/30 bg-viz-red/[0.07] px-2.5 py-2 text-viz-red">
                  Availability refresh failed: {availabilityError}
                </p>
              )}
            </div>
          )}

          {/* Installed models table + recent usage */}
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5" data-testid="installed-models">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
                Installed local models ({models.length})
              </p>
              {models.length === 0 ? (
                <p className="mt-2 rounded-lg border border-dashed border-white/[0.08] px-3 py-4 text-center text-[11px] text-text-muted">
                  {connected
                    ? "Ollama reports no installed models. Pull a model from Model Management to get started."
                    : "Model list unavailable while Ollama is offline."}
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {models.map((m) => {
                    const isActive = m.name === activeModel;
                    return (
                      <li
                        key={m.name}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2",
                          isActive
                            ? "border-viz-orange/35 bg-viz-orange/[0.06]"
                            : "border-white/[0.055] bg-black/20"
                        )}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-mono text-[11px] font-medium text-text-primary">
                            {m.name}
                            {isActive && <span className="ml-2 rounded-full border border-viz-orange/35 bg-viz-orange/10 px-1.5 py-px text-[9px] font-semibold uppercase tracking-[0.08em] text-viz-orange">active</span>}
                          </p>
                          <p className="truncate text-[10px] text-text-muted">
                            {[m.family, m.parameter_size, m.quantization, m.size ? `${(m.size / 1024 ** 3).toFixed(2)} GB` : null].filter(Boolean).join(" · ") || "metadata not reported"}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em]",
                            m.running
                              ? "border-viz-green/30 bg-viz-green/10 text-viz-green"
                              : "border-white/[0.08] bg-white/[0.03] text-text-muted"
                          )}
                        >
                          {m.running ? "loaded" : "idle"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5" data-testid="model-usage">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
                Recent usage recorded in messages
              </p>
              {usage.length === 0 ? (
                <p className="mt-2 rounded-lg border border-dashed border-white/[0.08] px-3 py-4 text-center text-[11px] text-text-muted">
                  No messages recorded yet, so no model usage exists.
                </p>
              ) : (
                <ul className="mt-2.5 space-y-2.5">
                  {usage.map((u) => (
                    <li key={u.model}>
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate font-mono text-text-primary">{u.model}</span>
                        <span className="shrink-0 font-mono text-text-secondary">
                          {u.messages} msg · {u.assistant_messages} assistant
                          {u.errors > 0 && <span className="ml-1.5 text-viz-red">{u.errors} err</span>}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-viz-orange/80 to-viz-magenta/80"
                          style={{ width: `${Math.max(4, (u.messages / maxUsage) * 100)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-2.5">
                <MetricChip
                  label="Token usage"
                  value="Not recorded"
                  sublabel={overview?.model_usage.token_note ?? "Waiting for overview data."}
                  tone="slate"
                />
              </div>
              <Link
                href="/models"
                className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-medium text-viz-cyan hover:underline"
              >
                Manage models &amp; pull new ones <ArrowRight className="h-3 w-3" aria-hidden />
              </Link>
            </div>
          </div>
        </div>
      )}
    </DashPanel>
  );
}
