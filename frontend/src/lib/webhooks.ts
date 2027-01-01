import { fetchJson } from "./api";

export interface WebhookEndpoint {
  id: number;
  name: string;
  url: string;
  event_types: string[];
  secret: string;
  enabled: boolean;
  last_status: number | null;
  last_error: string;
  last_delivery_at: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface WebhookDelivery {
  id: number;
  endpoint_id: number;
  event_type: string;
  payload: Record<string, unknown>;
  status_code: number | null;
  error: string;
  delivered: boolean;
  created_at?: string;
}

export async function listWebhookEndpoints(enabled?: boolean): Promise<WebhookEndpoint[]> {
  const qs = enabled !== undefined ? `?enabled=${enabled}` : "";
  return fetchJson(`/api/webhooks/endpoints${qs}`);
}

export async function createWebhookEndpoint(payload: { name: string; url: string; event_types?: string[]; secret?: string; enabled?: boolean }): Promise<WebhookEndpoint> {
  return fetchJson("/api/webhooks/endpoints", { method: "POST", body: JSON.stringify(payload) });
}

export async function getWebhookEndpoint(endpointId: number): Promise<WebhookEndpoint> {
  return fetchJson(`/api/webhooks/endpoints/${endpointId}`);
}

export async function updateWebhookEndpoint(endpointId: number, payload: Partial<WebhookEndpoint>): Promise<WebhookEndpoint> {
  return fetchJson(`/api/webhooks/endpoints/${endpointId}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export async function deleteWebhookEndpoint(endpointId: number): Promise<{ deleted: boolean }> {
  return fetchJson(`/api/webhooks/endpoints/${endpointId}`, { method: "DELETE" });
}

export async function deliverWebhook(payload: { endpoint_id: number; event_type: string; payload?: Record<string, unknown>; async_delivery?: boolean }): Promise<Record<string, unknown>> {
  return fetchJson("/api/webhooks/deliver", { method: "POST", body: JSON.stringify(payload) });
}

export async function listWebhookDeliveries(params?: { endpoint_id?: number; event_type?: string; limit?: number; offset?: number }): Promise<{ deliveries: WebhookDelivery[]; total: number }> {
  const qs = params ? `?${new URLSearchParams(params as unknown as Record<string, string>).toString()}` : "";
  return fetchJson(`/api/webhooks/deliveries${qs}`);
}
