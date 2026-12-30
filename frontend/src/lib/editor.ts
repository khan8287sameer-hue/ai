/**
 * API client and types for the Code Editor module.
 *
 * All file operations go to the local backend (loopback only) and are scoped to
 * the root of a registered local project. The backend enforces path-traversal /
 * symlink-escape protection, size limits, conflict detection and audit logging.
 * No external network calls are made.
 */

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

export interface EditorProject {
  id: number;
  name: string;
  absolute_path: string;
  detected_tech: string[];
  git_repository: boolean;
  git_branch: string;
  status: string;
  available: boolean;
}

export interface TreeEntry {
  name: string;
  path: string;
  type: "file" | "dir";
  size?: number;
}

export interface TreeResponse {
  project_id: number;
  path: string;
  entries: TreeEntry[];
  truncated: boolean;
}

export interface FileResponse {
  path: string;
  content: string;
  language: string;
  size: number;
  sha256: string;
  mtime: string;
  truncated: boolean;
}

export interface SaveFilePayload {
  path: string;
  content: string;
  expected_sha256?: string | null;
}

export interface CreateFilePayload {
  path: string;
  content?: string;
}

export interface FolderPayload {
  path: string;
}

export interface RenamePayload {
  from_path: string;
  to_path: string;
}

export interface DeleteResult {
  deleted: boolean;
  path: string;
  type: "file" | "dir";
}

export interface SearchResult {
  path: string;
  line: number | null;
  preview: string;
  match: "name" | "content";
}

export interface SearchResponse {
  results: SearchResult[];
  truncated: boolean;
}

export interface Revision {
  id: number;
  project_id: number;
  path: string;
  action: string;
  previous_sha256: string;
  new_sha256: string;
  created_at: string;
}

export interface RevisionsResponse {
  revisions: Revision[];
}

export interface OpenFile {
  path: string;
  content: string;
  language: string;
  size: number;
  sha256: string;
  mtime: string;
  dirty: boolean;
}

interface EditorErrorBody {
  detail?: unknown;
  message?: string;
  type?: string;
  [key: string]: unknown;
}

/**
 * Extract a human-readable message from a FastAPI error body.
 * Handles `{detail: "..."}`, `{detail: {detail, type, ...}}` (dict detail from
 * EditorError) and `{detail: [{msg, ...}]}` (422 validation errors).
 */
function extractEditorMessage(errorBody: unknown, fallback: string): string {
  if (errorBody && typeof errorBody === "object") {
    const body = errorBody as EditorErrorBody;
    const detail = body.detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }
    if (detail && typeof detail === "object" && !Array.isArray(detail)) {
      const nested = (detail as EditorErrorBody).detail;
      if (typeof nested === "string" && nested.trim()) {
        return nested;
      }
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as EditorErrorBody | undefined;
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

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${BACKEND_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...options.headers,
    },
    ...options,
  });

  if (!response.ok) {
    const errorBody = await readErrorBody(response);
    throw new Error(
      extractEditorMessage(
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

function queryString(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

/**
 * List registered local projects with an honest availability flag.
 */
export async function listEditorProjects(): Promise<EditorProject[]> {
  const data = await request<{ projects: EditorProject[] }>(
    `/api/editor/projects`
  );
  return data.projects;
}

/**
 * List one directory level of a project (lazy tree loading).
 */
export async function listTree(
  projectId: number,
  path: string
): Promise<TreeResponse> {
  return request<TreeResponse>(
    `/api/editor/projects/${projectId}/tree${queryString({ path })}`
  );
}

/**
 * Read a text file from a project.
 */
export async function readFile(
  projectId: number,
  path: string
): Promise<FileResponse> {
  return request<FileResponse>(
    `/api/editor/projects/${projectId}/file${queryString({ path })}`
  );
}

/**
 * Save a file (with optional optimistic-concurrency SHA-256 check).
 */
export async function saveFile(
  projectId: number,
  payload: SaveFilePayload
): Promise<FileResponse> {
  return request<FileResponse>(
    `/api/editor/projects/${projectId}/file`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    }
  );
}

/**
 * Create a new file in a project.
 */
export async function createFile(
  projectId: number,
  payload: CreateFilePayload
): Promise<FileResponse> {
  return request<FileResponse>(
    `/api/editor/projects/${projectId}/file`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

/**
 * Create a new folder in a project.
 */
export async function createFolder(
  projectId: number,
  payload: FolderPayload
): Promise<DeleteResult> {
  return request<DeleteResult>(
    `/api/editor/projects/${projectId}/folder`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

/**
 * Rename or move a file/folder inside a project.
 */
export async function renamePath(
  projectId: number,
  payload: RenamePayload
): Promise<{ from: string; to: string; type: "file" | "dir" }> {
  return request<{ from: string; to: string; type: "file" | "dir" }>(
    `/api/editor/projects/${projectId}/rename`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

/**
 * Delete a file or empty folder from a project.
 */
export async function deletePath(
  projectId: number,
  path: string
): Promise<DeleteResult> {
  return request<DeleteResult>(
    `/api/editor/projects/${projectId}/file${queryString({ path })}`,
    { method: "DELETE" }
  );
}

/**
 * Search project filenames and optionally file contents.
 */
export async function searchProject(
  projectId: number,
  query: string,
  options: { searchContent?: boolean; limit?: number } = {}
): Promise<SearchResponse> {
  return request<SearchResponse>(
    `/api/editor/projects/${projectId}/search${queryString({
      q: query,
      content: options.searchContent === true ? "true" : "false",
      limit: options.limit ?? 50,
    })}`
  );
}

/**
 * List revision metadata for a project (optionally one path).
 */
export async function listRevisions(
  projectId: number,
  options: { path?: string | null; limit?: number } = {}
): Promise<RevisionsResponse> {
  return request<RevisionsResponse>(
    `/api/editor/projects/${projectId}/revisions${queryString({
      path: options.path ?? undefined,
      limit: options.limit ?? 20,
    })}`
  );
}
