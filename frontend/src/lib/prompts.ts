import { fetchJson } from "./api";

export interface PromptTemplate {
  id: number;
  name: string;
  category: string;
  description: string;
  content: string;
  variables: string[];
  tags: string[];
  is_builtin: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface PromptCreateInput {
  name: string;
  content: string;
  category?: string;
  description?: string;
  variables?: string[];
  tags?: string[];
}

export async function listPrompts(params?: { category?: string; tag?: string; limit?: number; offset?: number }): Promise<{ templates: PromptTemplate[]; total: number }> {
  const qs = params ? `?${new URLSearchParams(params as unknown as Record<string, string>).toString()}` : "";
  return fetchJson(`/api/prompts${qs}`);
}

export async function getPrompt(templateId: number): Promise<PromptTemplate> {
  return fetchJson(`/api/prompts/${templateId}`);
}

export async function createPrompt(payload: PromptCreateInput): Promise<PromptTemplate> {
  return fetchJson("/api/prompts", { method: "POST", body: JSON.stringify(payload) });
}

export async function updatePrompt(templateId: number, payload: Partial<PromptCreateInput>): Promise<PromptTemplate> {
  return fetchJson(`/api/prompts/${templateId}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export async function deletePrompt(templateId: number): Promise<{ deleted: boolean }> {
  return fetchJson(`/api/prompts/${templateId}`, { method: "DELETE" });
}

export async function searchPrompts(q: string, limit = 20): Promise<PromptTemplate[]> {
  return fetchJson(`/api/prompts/search?q=${encodeURIComponent(q)}&limit=${limit}`);
}

export async function renderPrompt(templateId: number, variables: Record<string, string>): Promise<{ template_id: number; name: string; rendered: string; variables_used: Record<string, string> }> {
  return fetchJson(`/api/prompts/${templateId}/render`, { method: "POST", body: JSON.stringify({ variables }) });
}
