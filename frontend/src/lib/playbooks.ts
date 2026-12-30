/**
 * API client helpers for Playbooks.
 * All requests go to the local backend (loopback only).
 * Playbooks are safe runbooks (checklist/prompt templates) rendered to
 * markdown; they never execute automatically.
 */

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

export interface PlaybookInput {
  key: string;
  label: string;
  type: "text" | "path" | "select";
  required: boolean;
  default?: string;
  options?: string[];
}

export interface PlaybookStep {
  title: string;
  description: string;
  optional?: boolean;
}

export interface Playbook {
  id: number;
  name: string;
  description: string;
  category: string;
  inputs: PlaybookInput[];
  steps: PlaybookStep[];
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
}

export interface PlaybooksResponse {
  playbooks: Playbook[];
  total: number;
}

export interface PlaybookCreate {
  name: string;
  description?: string;
  category?: string;
  inputs?: PlaybookInput[];
  steps: PlaybookStep[];
}

export interface PlaybookUpdate {
  name?: string;
  description?: string;
  category?: string;
  inputs?: PlaybookInput[];
  steps?: PlaybookStep[];
}

export interface RenderRequest {
  inputs: Record<string, string>;
}

export interface RenderResponse {
  playbook_id: number;
  name: string;
  markdown: string;
  compiled_steps: Array<{
    number: number;
    title: string;
    description: string;
    optional: boolean;
  }>;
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
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as Record<string, unknown> | undefined;
      if (first && typeof first.msg === "string") {
        return first.msg;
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

async function playbooksRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${BACKEND_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(options.headers as Record<string, string> | undefined),
    },
    ...options,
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

export async function listPlaybooks(): Promise<PlaybooksResponse> {
  return playbooksRequest<PlaybooksResponse>("/api/playbooks");
}

export async function getPlaybook(id: number): Promise<Playbook> {
  return playbooksRequest<Playbook>(`/api/playbooks/${id}`);
}

export async function createPlaybook(input: PlaybookCreate): Promise<Playbook> {
  return playbooksRequest<Playbook>("/api/playbooks", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updatePlaybook(id: number, input: PlaybookUpdate): Promise<Playbook> {
  return playbooksRequest<Playbook>(`/api/playbooks/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deletePlaybook(id: number): Promise<{ deleted: boolean }> {
  return playbooksRequest<{ deleted: boolean }>(`/api/playbooks/${id}`, {
    method: "DELETE",
  });
}

export async function renderPlaybook(
  id: number,
  input: RenderRequest
): Promise<RenderResponse> {
  return playbooksRequest<RenderResponse>(`/api/playbooks/${id}/render`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function categoryColor(category: string): "cyan" | "green" | "purple" | "magenta" | "orange" | "red" {
  switch (category) {
    case "security":
      return "red";
    case "research":
      return "purple";
    case "general":
      return "cyan";
    default:
      return "green";
  }
}
