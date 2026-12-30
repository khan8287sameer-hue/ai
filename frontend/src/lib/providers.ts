/**
 * API client helpers for AI providers, hosted model routing and the local
 * secrets vault. All requests go to the local backend (loopback only).
 */

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

export interface Provider {
  id: number;
  name: string;
  kind: string;
  base_url: string;
  has_api_key: boolean;
  api_key_last4: string;
  enabled: boolean;
  default_model: string;
  models: string[];
  extra_headers: Record<string, string>;
  last_checked_at: string | null;
  last_status: string;
  last_error: string;
  created_at: string;
  updated_at: string;
}

export interface ProviderPreset {
  label: string;
  base_url: string;
  requires_key: boolean;
}

export interface ProvidersListResponse {
  providers: Provider[];
  total: number;
  presets: Record<string, ProviderPreset>;
}

export interface VaultSecret {
  id: number;
  name: string;
  kind: string;
  encryption: string;
  last4: string | null;
  hint: string;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
}

export interface VaultAuditEvent {
  id: number;
  secret_name: string;
  action: string;
  actor: string;
  metadata: Record<string, unknown>;
  prev_hash: string;
  entry_hash: string;
  created_at: string;
}

export interface EncryptionInfo {
  os_encryption_available: boolean;
  mode: "dpapi" | "insecure_base64";
}

export interface VaultSecretsResponse {
  secrets: VaultSecret[];
  encryption: EncryptionInfo;
  total: number;
}

export interface VaultAuditResponse {
  events: VaultAuditEvent[];
  total: number;
}

export interface ChatModelOption {
  provider_id: number | null;
  provider_name: string;
  kind: string;
  model: string;
  label: string;
  available: boolean;
}

export interface ChatModelsResponse {
  models: ChatModelOption[];
  ollama_connected: boolean;
  default_model: string;
}

export interface TestProviderResponse {
  ok: boolean;
  status: string;
  error: string | null;
  models: string[];
}

export interface ProviderInput {
  name: string;
  kind: string;
  base_url?: string;
  api_key?: string;
  default_model?: string;
  models?: string[];
  enabled?: boolean;
  extra_headers?: Record<string, string>;
}

export interface ProviderUpdateInput {
  name?: string;
  base_url?: string;
  default_model?: string;
  models?: string[];
  enabled?: boolean;
  api_key?: string;
  clear_api_key?: boolean;
  extra_headers?: Record<string, string>;
}

export interface VaultSecretInput {
  value: string;
  kind?: string;
  hint?: string;
}

function extractErrorMessage(errorBody: unknown, fallback: string): string {
  if (errorBody && typeof errorBody === "object") {
    const body = errorBody as Record<string, unknown>;
    const detail = body.detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }
    if (detail && typeof detail === "object" && !Array.isArray(detail)) {
      const nested = (detail as Record<string, unknown>).detail;
      if (typeof nested === "string" && nested.trim()) {
        return nested;
      }
    }
    if (typeof body.message === "string" && body.message.trim()) {
      return body.message;
    }
  }
  return fallback;
}

async function readErrorBody(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => "");
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function providerRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...((options.headers as Record<string, string> | undefined) ?? {}),
  };

  const response = await fetch(`${BACKEND_URL}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorBody = await readErrorBody(response);
    throw new Error(
      extractErrorMessage(
        errorBody,
        `Request failed with status ${response.status}`
      )
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

/* ------------------------------------------------------------------ */
/* Providers                                                          */
/* ------------------------------------------------------------------ */

export async function listProviders(): Promise<ProvidersListResponse> {
  return providerRequest<ProvidersListResponse>("/api/providers");
}

export async function createProvider(
  input: ProviderInput
): Promise<Provider> {
  return providerRequest<Provider>("/api/providers", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateProvider(
  id: number,
  input: ProviderUpdateInput
): Promise<Provider> {
  return providerRequest<Provider>(`/api/providers/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteProvider(id: number): Promise<void> {
  return providerRequest<void>(`/api/providers/${id}`, { method: "DELETE" });
}

export async function testProvider(
  id: number
): Promise<TestProviderResponse> {
  return providerRequest<TestProviderResponse>(`/api/providers/${id}/test`, {
    method: "POST",
  });
}

export async function getChatModelOptions(): Promise<ChatModelsResponse> {
  return providerRequest<ChatModelsResponse>("/api/providers/chat-models");
}

/* ------------------------------------------------------------------ */
/* Secrets vault                                                      */
/* ------------------------------------------------------------------ */

export async function listVaultSecrets(): Promise<VaultSecretsResponse> {
  return providerRequest<VaultSecretsResponse>("/api/vault/secrets");
}

export async function setVaultSecret(
  name: string,
  input: VaultSecretInput
): Promise<VaultSecret> {
  return providerRequest<VaultSecret>(
    `/api/vault/secrets/${encodeURIComponent(name)}`,
    { method: "PUT", body: JSON.stringify(input) }
  );
}

export async function deleteVaultSecret(
  name: string
): Promise<{ deleted: boolean }> {
  return providerRequest<{ deleted: boolean }>(
    `/api/vault/secrets/${encodeURIComponent(name)}`,
    { method: "DELETE" }
  );
}

export async function getVaultAudit(
  limit = 100
): Promise<VaultAuditResponse> {
  return providerRequest<VaultAuditResponse>(`/api/vault/audit?limit=${limit}`);
}
