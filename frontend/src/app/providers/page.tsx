"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Plus,
  Trash2,
  Edit2,
  RefreshCw,
  AlertTriangle,
  ShieldCheck,
  Lock,
  Key,
  Monitor,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  listProviders,
  createProvider,
  updateProvider,
  deleteProvider,
  testProvider,
  listVaultSecrets,
  setVaultSecret,
  deleteVaultSecret,
  getVaultAudit,
  Provider,
  ProviderPreset,
  VaultSecret,
  VaultAuditEvent,
  EncryptionInfo,
} from "@/lib/providers";

type ProviderForm = {
  name: string;
  kind: string;
  base_url: string;
  api_key: string;
  default_model: string;
  models: string;
  enabled: boolean;
};

type VaultForm = {
  name: string;
  value: string;
  kind: string;
  hint: string;
};

type TestState = {
  ok: boolean;
  status: string;
  error: string | null;
  models: string[];
};

export default function ProvidersPage() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [presets, setPresets] = useState<Record<string, ProviderPreset>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [vaultSecrets, setVaultSecrets] = useState<VaultSecret[]>([]);
  const [encryption, setEncryption] = useState<EncryptionInfo | null>(null);
  const [vaultLoading, setVaultLoading] = useState(false);

  const [auditOpen, setAuditOpen] = useState(false);
  const [auditEvents, setAuditEvents] = useState<VaultAuditEvent[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const [openAdd, setOpenAdd] = useState(false);
  const [editingProvider, setEditingProvider] = useState<Provider | null>(null);
  const [form, setForm] = useState<ProviderForm>({
    name: "",
    kind: "ollama",
    base_url: "",
    api_key: "",
    default_model: "",
    models: "",
    enabled: true,
  });
  const [clearApiKey, setClearApiKey] = useState(false);
  const [savingProvider, setSavingProvider] = useState(false);

  const [testResults, setTestResults] = useState<Record<number, TestState>>(
    {}
  );
  const [testingId, setTestingId] = useState<number | null>(null);
  const [deleteProviderId, setDeleteProviderId] = useState<number | null>(
    null
  );

  const [openVault, setOpenVault] = useState(false);
  const [editingSecret, setEditingSecret] = useState<VaultSecret | null>(null);
  const [vaultForm, setVaultForm] = useState<VaultForm>({
    name: "",
    value: "",
    kind: "api_key",
    hint: "",
  });
  const [savingVault, setSavingVault] = useState(false);
  const [deleteSecretName, setDeleteSecretName] = useState<string | null>(
    null
  );

  const presetByKind = useMemo(() => presets, [presets]);

  const loadProviders = useCallback(async () => {
    setError(null);
    try {
      const res = await listProviders();
      setProviders(res.providers);
      setPresets(res.presets);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load providers"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadVault = useCallback(async () => {
    setVaultLoading(true);
    try {
      const res = await listVaultSecrets();
      setVaultSecrets(res.secrets);
      setEncryption(res.encryption);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load secrets vault"
      );
    } finally {
      setVaultLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadProviders();
      void loadVault();
    }, 0);
    return () => clearTimeout(id);
  }, [loadProviders, loadVault]);

  const handleSaveProvider = useCallback(async () => {
    const values = { ...form };
    if (!values.name.trim()) {
      setError("Provider name is required");
      return;
    }
    if (values.kind !== "ollama" && values.kind !== "custom" && !values.base_url) {
      setError("Base URL is required for this provider");
      return;
    }
    const preset = presetByKind[values.kind];
    const requiresKey = preset ? preset.requires_key : false;
    if (requiresKey && !values.api_key && !editingProvider?.has_api_key) {
      setError("API key is required for this provider");
      return;
    }

    const models = values.models
      .split(/[,\n]+/)
      .map((m) => m.trim())
      .filter(Boolean);

    const payload: Record<string, unknown> = {
      name: values.name.trim(),
      kind: values.kind,
      base_url: values.base_url.trim() || undefined,
      default_model: values.default_model.trim(),
      models,
      enabled: values.enabled,
    };
    if (values.api_key) {
      payload.api_key = values.api_key;
    }
    if (editingProvider && clearApiKey) {
      payload.clear_api_key = true;
    }

    setSavingProvider(true);
    setError(null);
    try {
      if (editingProvider) {
        await updateProvider(editingProvider.id, payload as never);
      } else {
        await createProvider(payload as never);
      }
      setForm({
        name: "",
        kind: "ollama",
        base_url: "",
        api_key: "",
        default_model: "",
        models: "",
        enabled: true,
      });
      setClearApiKey(false);
      setEditingProvider(null);
      setOpenAdd(false);
      await loadProviders();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save provider"
      );
    } finally {
      setSavingProvider(false);
    }
  }, [form, editingProvider, clearApiKey, presetByKind, loadProviders]);

  const handleTestProvider = async (id: number) => {
    setTestingId(id);
    try {
      const res = await testProvider(id);
      setTestResults((prev) => ({ ...prev, [id]: res }));
      await loadProviders();
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [id]: {
          ok: false,
          status: "error",
          error:
            err instanceof Error ? err.message : "Connection test failed",
          models: [],
        },
      }));
      await loadProviders();
    } finally {
      setTestingId(null);
    }
  };

  const handleToggleEnabled = async (provider: Provider) => {
    setError(null);
    try {
      await updateProvider(provider.id, {
        enabled: !provider.enabled,
      } as never);
      await loadProviders();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update provider"
      );
    }
  };

  const handleDeleteProvider = (id: number, name: string) => {
    if (!window.confirm(`Delete provider '${name}'? This also removes its stored API key.`)) {
      return;
    }
    setDeleteProviderId(id);
    (async () => {
      try {
        await deleteProvider(id);
        setDeleteProviderId(null);
        await loadProviders();
      } catch (err) {
        setDeleteProviderId(null);
        setError(
          err instanceof Error ? err.message : "Failed to delete provider"
        );
      }
    })();
  };

  const resetForm = useCallback((provider?: Provider) => {
    if (provider) {
      setForm({
        name: provider.name,
        kind: provider.kind,
        base_url: provider.base_url,
        api_key: "",
        default_model: provider.default_model,
        models: provider.models.join("\n"),
        enabled: provider.enabled,
      });
      setClearApiKey(false);
      setEditingProvider(provider);
    } else {
      setForm({
        name: "",
        kind: "ollama",
        base_url: "",
        api_key: "",
        default_model: "",
        models: "",
        enabled: true,
      });
      setClearApiKey(false);
      setEditingProvider(null);
    }
  }, []);

  const presetOptions = useMemo(() => {
    return Object.entries(presetByKind).map(([kind, meta]) => ({
      kind,
      label: meta.label,
    }));
  }, [presetByKind]);

  const handleKindChange = (kind: string) => {
    const preset = presetByKind[kind];
    setForm((prev) => ({
      ...prev,
      kind,
      base_url: kind === "ollama" ? "" : preset?.base_url ?? "",
    }));
  };

  /* ------------------------------------------------------------------ */
  /* Secrets vault                                                      */
  /* ------------------------------------------------------------------ */

  const handleSaveVaultSecret = useCallback(async () => {
    const values = { ...vaultForm };
    if (!values.name.trim()) {
      setError("Secret name is required");
      return;
    }
    if (!values.value.trim()) {
      setError("Secret value is required");
      return;
    }
    setSavingVault(true);
    setError(null);
    try {
      await setVaultSecret(values.name.trim(), {
        value: values.value,
        kind: values.kind,
        hint: values.hint,
      });
      setVaultForm({ name: "", value: "", kind: "api_key", hint: "" });
      setEditingSecret(null);
      setOpenVault(false);
      await loadVault();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save secret");
    } finally {
      setSavingVault(false);
    }
  }, [vaultForm, editingSecret, loadVault]);

  const handleDeleteVaultSecret = (name: string) => {
    if (!window.confirm(`Delete secret '${name}'?`)) {
      return;
    }
    setDeleteSecretName(name);
    (async () => {
      try {
        await deleteVaultSecret(name);
        setDeleteSecretName(null);
        await loadVault();
      } catch (err) {
        setDeleteSecretName(null);
        setError(err instanceof Error ? err.message : "Failed to delete secret");
      }
    })();
  };

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    try {
      const res = await getVaultAudit(100);
      setAuditEvents(res.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load audit log");
    } finally {
      setAuditLoading(false);
    }
  }, []);

  /* ------------------------------------------------------------------ */
  /* Render                                                             */
  /* ------------------------------------------------------------------ */

  const osWarning =
    encryption && !encryption.os_encryption_available
      ? "OS-level encryption is unavailable on this machine; secrets are stored as clearly-flagged base64."
      : null;

  return (
    <PageShell sectionTitle="AI Providers">
      <div className="p-6">
        <PageHeader
          title="AI Providers & Secrets Vault"
          subtitle="Connect hosted AI models (OpenAI, Anthropic, Google, and more) alongside local Ollama. API keys are encrypted at rest in the local secrets vault."
        />

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-status-disconnected/30 bg-status-disconnected/5 p-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-status-disconnected" />
              <p className="text-xs text-status-disconnected">{error}</p>
            </div>
          </div>
        )}

        {/* Info banner */}
        <SectionCard
          title="How provider keys are handled"
          description="API keys are encrypted at rest locally and never sent to the frontend in plain text."
          accent="cyan"
        >
          <div className="flex items-start gap-2 rounded-lg border border-border bg-black-deep p-3">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-viz-cyan" />
            <p className="text-[11px] leading-relaxed text-text-secondary">
              API keys are stored in the local secrets vault and encrypted at
              rest.{" "}
              {encryption?.os_encryption_available ? (
                <span className="text-neon-green">Using Windows DPAPI.</span>
              ) : (
                <span className="text-viz-orange">
                  {osWarning ?? "OS encryption unavailable."}
                </span>
              )}
              Requests are sent only to the provider endpoint you configure.
              Ollama remains fully local and requires no API key.
            </p>
          </div>
        </SectionCard>

        {/* Providers */}
        <SectionCard title="Providers" description="Configure and manage AI providers.">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  resetForm();
                  setOpenAdd(true);
                }}
              >
                <Plus className="h-4 w-4 mr-2" /> Add Provider
              </Button>
            </div>
            {loading && (
              <span className="text-xs text-text-muted">Loading…</span>
            )}
          </div>

          {loading ? (
            <div className="min-h-[200px] flex items-center justify-center">
              <div className="flex flex-col items-center">
                <RefreshCw className="h-6 w-6 animate-spin text-viz-cyan mb-2" />
                <p className="text-xs text-text-muted">Loading providers…</p>
              </div>
            </div>
          ) : providers.length === 0 ? (
            <EmptyState
              title="No providers configured"
              description="Add your first AI provider to route chats to hosted models."
              icon={Monitor}
              actionLabel="Add Provider"
              onAction={() => {
                resetForm();
                setOpenAdd(true);
              }}
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {providers.map((provider) => {
                const test = testResults[provider.id];
                const isOllama = provider.kind === "ollama";
                const modelsDisplay =
                  provider.models.length > 0
                    ? provider.models.slice(0, 3).join(", ") +
                      (provider.models.length > 3
                        ? ` +${provider.models.length - 3}`
                        : "")
                    : provider.default_model || "—";
                return (
                  <SectionCard
                    key={provider.id}
                    title={provider.name}
                    bordered
                    padded={false}
                    className="p-4"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <Badge
                        variant={
                          provider.kind === "ollama"
                            ? "success"
                            : "secondary"
                        }
                        className="text-[10px]"
                      >
                        {provider.kind}
                      </Badge>
                      <button
                        type="button"
                        onClick={() =>
                          handleToggleEnabled(provider)
                        }
                        className="rounded-md p-1.5 text-text-muted hover:bg-surface-hover focus:outline-none"
                        aria-label={`${provider.enabled ? "Disable" : "Enable"} ${provider.name}`}
                      >
                        {provider.enabled ? (
                          <ShieldCheck className="h-4 w-4 text-neon-green" />
                        ) : (
                          <Lock className="h-4 w-4" />
                        )}
                      </button>
                    </div>

                    <div className="mb-2">
                      <p className="text-[10px] text-text-muted uppercase tracking-wider">Base URL</p>
                      <p className="text-xs font-mono text-text-secondary truncate" title={provider.base_url}>
                        {provider.base_url || "—"}
                      </p>
                    </div>

                    <div className="mb-2">
                      <p className="text-[10px] text-text-muted uppercase tracking-wider">Default model</p>
                      <p className="text-xs font-mono text-text-secondary">
                        {provider.default_model || "—"}
                      </p>
                    </div>

                    <div className="mb-3">
                      <p className="text-[10px] text-text-muted uppercase tracking-wider">Models</p>
                      <p className="text-xs text-text-secondary truncate" title={modelsDisplay}>
                        {modelsDisplay}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 mb-3">
                      <p className="text-[10px] text-text-muted uppercase tracking-wider flex-1">Status</p>
                      <Badge
                        variant={
                          provider.last_status === "ok"
                            ? "success"
                            : provider.last_status === "error"
                              ? "destructive"
                              : "secondary"
                        }
                        className="text-[10px] px-2 py-1"
                      >
                        {provider.last_status}
                      </Badge>
                      {provider.last_error && (
                        <span className="ml-2 text-[10px] text-status-disconnected" title={provider.last_error}>
                          {provider.last_error.slice(0, 60)}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 mb-3">
                      <p className="text-[10px] text-text-muted uppercase tracking-wider flex-1">API key</p>
                      {isOllama ? (
                        <span className="text-xs text-text-muted">Not required</span>
                      ) : provider.has_api_key ? (
                        <>
                          <span className="text-xs font-mono text-text-secondary">
                            …{provider.api_key_last4}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleTestProvider(provider.id)}
                            disabled={testingId === provider.id}
                            className="text-xs underline underline-offset-4 hover:text-viz-cyan"
                          >
                            Test connection
                          </button>
                          {testingId === provider.id && (
                            <span className="text-xs text-text-muted">Testing…</span>
                          )}
                          {test && test.ok && (
                            <span className="ml-2 text-xs text-neon-green">
                              {test.models.length
                                ? `${test.models.length} model(s) found`
                                : "Connected"}
                            </span>
                          )}
                          {test && !test.ok && test.error && (
                            <span className="ml-2 text-xs text-status-disconnected" title={test.error}>
                              {test.error.slice(0, 60)}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-xs text-status-disconnected">No key</span>
                      )}
                    </div>

                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          resetForm(provider);
                          setOpenAdd(true);
                        }}
                        disabled={savingProvider}
                      >
                        <Edit2 className="h-4 w-4 mr-1.5" /> Edit
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() =>
                          handleDeleteProvider(provider.id, provider.name)
                        }
                        disabled={savingProvider || deleteProviderId === provider.id}
                      >
                        <Trash2 className="h-4 w-4 mr-1.5" /> Delete
                      </Button>
                    </div>
                  </SectionCard>
                );
              })}
            </div>
          )}
        </SectionCard>

        {/* Add / Edit Provider dialog */}
        <Dialog
          open={openAdd}
          onOpenChange={setOpenAdd}
          title={
            editingProvider ? "Edit Provider" : "Add Provider"
          }
          description={
            editingProvider
              ? "Change provider settings. Leave the API key blank to keep the current key."
              : "API keys are stored encrypted in the local secrets vault."
          }
        >
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Provider name
              </label>
              <Input
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="e.g. My OpenAI"
                autoFocus
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Kind
              </label>
              <select
                value={form.kind}
                onChange={(e) => handleKindChange(e.target.value)}
                className="w-full rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
              >
                {presetOptions.map((opt) => (
                  <option key={opt.kind} value={opt.kind}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Base URL
              </label>
              <Input
                value={form.base_url}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, base_url: e.target.value }))
                }
                placeholder={form.kind === "ollama" ? "http://127.0.0.1:11434" : "https://..."}
              />
              <p className="text-[10px] text-text-muted">
                Presets auto-fill the base URL. Required for custom providers.
              </p>
            </div>
            {(presetByKind[form.kind]?.requires_key ??
              form.kind !== "ollama") && (
              <div>
                <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                  API key
                </label>
                <Input
                  type="password"
                  value={form.api_key}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, api_key: e.target.value }))
                  }
                  placeholder={
                    editingProvider && editingProvider.has_api_key
                      ? "Leave blank to keep current key"
                      : "sk-..."
                  }
                />
                {editingProvider && editingProvider.has_api_key && (
                  <div className="flex items-center gap-2 mt-1">
                    <input
                      type="checkbox"
                      checked={clearApiKey}
                      onChange={() => setClearApiKey(!clearApiKey)}
                      className="rounded border-border bg-black-deep text-neon-green focus:ring-neon-green"
                    />
                    <label className="text-[10px] text-text-muted cursor-pointer">
                      Clear stored key
                    </label>
                  </div>
                )}
              </div>
            )}
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Default model
              </label>
              <Input
                value={form.default_model}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, default_model: e.target.value }))
                }
                placeholder="e.g. gpt-4o"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Known models (comma or newline separated)
              </label>
              <Textarea
                value={form.models}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, models: e.target.value }))
                }
                placeholder="gpt-4o\ngpt-4o-mini"
                rows={2}
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                id="provider-enabled"
                type="checkbox"
                checked={form.enabled}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, enabled: e.target.checked }))
                }
                className="rounded border-border bg-black-deep text-neon-green focus:ring-neon-green"
              />
              <label htmlFor="provider-enabled" className="text-[10px] text-text-muted cursor-pointer">
                Enabled
              </label>
            </div>
          </div>
          <div className="mt-6 flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={savingProvider}
              onClick={() => {
                setOpenAdd(false);
                setError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={
                !form.name.trim() || savingProvider || testingId !== null
              }
              onClick={handleSaveProvider}
              isLoading={savingProvider}
            >
              {editingProvider ? "Save Changes" : "Add Provider"}
            </Button>
          </div>
        </Dialog>

        {/* Secrets Vault */}
        <SectionCard
          title="Secrets Vault"
          description="Stored credentials used by providers, encrypted at rest."
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setVaultForm({ name: "", value: "", kind: "api_key", hint: "" });
                setEditingSecret(null);
                setOpenVault(true);
              }}
            >
              <Plus className="h-4 w-4 mr-2" /> Add Secret
            </Button>
            {vaultLoading && <span className="text-xs text-text-muted">Loading…</span>}
          </div>

          {vaultLoading ? (
            <div className="min-h-[200px] flex items-center justify-center">
              <p className="text-xs text-text-muted">Loading secrets…</p>
            </div>
          ) : vaultSecrets.length === 0 ? (
            <EmptyState
              title="No secrets stored"
              description="Add a secret such as an API key to the vault."
              icon={Key}
              actionLabel="Add Secret"
              onAction={() => {
                setVaultForm({ name: "", value: "", kind: "api_key", hint: "" });
                setEditingSecret(null);
                setOpenVault(true);
              }}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-surface-hover border-b border-border/50">
                    <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                      Name
                    </th>
                    <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                      Kind
                    </th>
                    <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                      Encryption
                    </th>
                    <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                      Last 4
                    </th>
                    <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                      Hint
                    </th>
                    <th className="px-4 py-3 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                      Updated
                    </th>
                    <th className="px-4 py-3 text-right text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {vaultSecrets.map((secret) => (
                    <tr key={secret.name} className="hover:bg-surface-hover transition-colors">
                      <td className="px-4 py-3 text-text-primary font-mono">
                        {secret.name}
                      </td>
                      <td className="px-4 py-3 text-text-secondary">
                        <Badge variant="secondary" className="text-[10px]">
                          {secret.kind}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-text-secondary">
                        {secret.encryption === "dpapi" ? (
                          <Badge variant="success" className="text-[10px]">
                            DPAPI
                          </Badge>
                        ) : (
                          <Badge variant="warning" className="text-[10px]">
                            base64
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-text-secondary font-mono">
                        {secret.last4 || "—"}
                      </td>
                      <td className="px-4 py-3 text-text-secondary truncate">
                        {secret.hint || "—"}
                      </td>
                      <td className="px-4 py-3 text-text-secondary text-xs">
                        {secret.updated_at ? (
                          <time>{new Date(secret.updated_at).toLocaleString()}</time>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setVaultForm({
                              name: secret.name,
                              value: "",
                              kind: secret.kind,
                              hint: secret.hint,
                            });
                            setEditingSecret(secret);
                            setOpenVault(true);
                          }}
                        >
                          <Edit2 className="h-4 w-4 mr-1.5" />
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => handleDeleteVaultSecret(secret.name)}
                          disabled={deleteSecretName === secret.name || savingVault}
                        >
                          <Trash2 className="h-4 w-4 mr-1.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Audit log collapsible */}
          <div className="mt-6">
            <button
              type="button"
              onClick={() => {
                setAuditOpen(!auditOpen);
                if (auditOpen === false) {
                  void loadAudit();
                }
              }}
              className="flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
            >
              {auditOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              Audit log (latest 100)
            </button>
            {auditOpen && (
              <SectionCard className="mt-3" bordered>
                {auditLoading ? (
                  <p className="p-3 text-xs text-text-muted">Loading audit log…</p>
                ) : auditEvents.length === 0 ? (
                  <p className="p-3 text-xs text-text-muted">No audit events.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-surface-hover border-b border-border/50">
                          <th className="px-4 py-2 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                            Time
                          </th>
                          <th className="px-4 py-2 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                            Secret
                          </th>
                          <th className="px-4 py-2 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                            Action
                          </th>
                          <th className="px-4 py-2 text-left text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                            Metadata
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {auditEvents.map((event) => (
                          <tr key={event.id}>
                            <td className="px-4 py-2 text-text-secondary font-mono">
                              {new Date(event.created_at).toLocaleString()}
                            </td>
                            <td className="px-4 py-2 text-text-secondary font-mono">
                              {event.secret_name}
                            </td>
                            <td className="px-4 py-2 text-text-secondary">
                              {event.action}
                            </td>
                            <td className="px-4 py-2 text-text-secondary truncate">
                              {JSON.stringify(event.metadata)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </SectionCard>
            )}
          </div>
        </SectionCard>

        {/* Add / Edit Secret dialog */}
        <Dialog
          open={openVault}
          onOpenChange={setOpenVault}
          title={editingSecret ? "Edit Secret" : "Add Secret"}
          description="Secret values are encrypted at rest. Only metadata is ever returned."
        >
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Name
              </label>
              <Input
                value={vaultForm.name}
                onChange={(e) =>
                  setVaultForm((prev) => ({ ...prev, name: e.target.value }))
                }
                placeholder="e.g. my-api-key"
                disabled={!!editingSecret}
                autoFocus
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Value
              </label>
              <Input
                type="password"
                value={vaultForm.value}
                onChange={(e) =>
                  setVaultForm((prev) => ({ ...prev, value: e.target.value }))
                }
                placeholder="sk-..."
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Kind
              </label>
              <select
                value={vaultForm.kind}
                onChange={(e) =>
                  setVaultForm((prev) => ({ ...prev, kind: e.target.value }))
                }
                className="w-full rounded-md border border-border bg-black-deep px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
              >
                <option value="api_key">API key</option>
                <option value="token">Token</option>
                <option value="password">Password</option>
                <option value="generic">Generic</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Hint (non-sensitive)
              </label>
              <Input
                value={vaultForm.hint}
                onChange={(e) =>
                  setVaultForm((prev) => ({ ...prev, hint: e.target.value }))
                }
                placeholder="Optional hint"
              />
            </div>
          </div>
          <div className="mt-6 flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={savingVault}
              onClick={() => {
                setOpenVault(false);
                setError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!vaultForm.name.trim() || savingVault}
              onClick={handleSaveVaultSecret}
              isLoading={savingVault}
            >
              {editingSecret ? "Save Changes" : "Add Secret"}
            </Button>
          </div>
        </Dialog>
      </div>
    </PageShell>
  );
}
