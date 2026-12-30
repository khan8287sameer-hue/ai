/**
 * API client helpers for knowledge ingestion and hybrid RAG search.
 * All requests go to the local backend (loopback only).
 */

import type { KnowledgeDocument } from "@/lib/api";

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

export type RagSearchMode = "hybrid" | "keyword" | "vector";

export type RagJobStatus =
  | "pending"
  | "running"
  | "completed"
  | "partial"
  | "failed"
  | "cancelled";

export interface RagJob {
  id: number;
  document_id: number | null;
  status: RagJobStatus;
  source_name: string;
  chunks_total: number;
  chunks_done: number;
  error: string;
  created_at: string;
  completed_at: string | null;
}

export interface RagExtractionCapabilities {
  text: boolean;
  pdf: boolean;
  docx: boolean;
}

export interface RagStats {
  documents: number;
  chunks: number;
  embedded_chunks: number;
  pending_chunks: number;
  unavailable_chunks: number;
  embedding_model: string;
  ollama_base_url: string;
  last_embedding_error: string;
  supported_extensions: string[];
  supported_extraction: RagExtractionCapabilities;
}

export interface RagSearchResult {
  chunk_id: number;
  document_id: number;
  title: string;
  content: string;
  category: string;
  source: string;
  chunk_index: number;
  score: number;
  match: "keyword" | "vector" | "hybrid";
  embedding_status: string;
  tags: string[];
}

export interface RagSearchResponse {
  query: string;
  mode: RagSearchMode;
  results: RagSearchResult[];
  total: number;
  embedding_model: string;
}

export interface RagEmbeddingSummary {
  model: string;
  embedded: number;
  unavailable: number;
  error: string;
}

export interface RagIngestDocument extends KnowledgeDocument {
  chunk_count?: number;
  embedded_count?: number;
}

export interface RagIngestResult {
  document: RagIngestDocument;
  job: RagJob;
  embedding: RagEmbeddingSummary;
  filename?: string;
}

export interface RagChunk {
  id: number;
  document_id: number;
  chunk_index: number;
  content: string;
  token_estimate: number;
  embedding_model: string;
  embedding_status: string;
  metadata: Record<string, unknown>;
  created_at: string;
  has_embedding: boolean;
}

export interface RagChunksResponse {
  chunks: RagChunk[];
  total: number;
}

export interface RagJobsResponse {
  jobs: RagJob[];
  total: number;
}

export interface RagTextIngestInput {
  title: string;
  content: string;
  category?: string;
  tags?: string[];
  source?: string;
  source_name?: string;
}

export interface RagSearchParams {
  query: string;
  top_k?: number;
  category?: string;
  mode?: RagSearchMode;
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

async function ragRequest<T>(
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

export async function getRagStats(): Promise<RagStats> {
  return ragRequest<RagStats>("/api/rag/stats");
}

export async function ingestText(
  input: RagTextIngestInput
): Promise<RagIngestResult> {
  return ragRequest<RagIngestResult>("/api/rag/ingest/text", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function ingestFile(
  formData: FormData
): Promise<RagIngestResult> {
  return ragRequest<RagIngestResult>("/api/rag/ingest/file", {
    method: "POST",
    body: formData,
  });
}

export async function reindexDocument(
  documentId: number
): Promise<RagIngestResult> {
  return ragRequest<RagIngestResult>(
    `/api/rag/documents/${documentId}/reindex`,
    { method: "POST" }
  );
}

export async function searchRag(
  params: RagSearchParams
): Promise<RagSearchResponse> {
  const search = new URLSearchParams();
  search.set("q", params.query);
  if (params.top_k !== undefined) search.set("top_k", String(params.top_k));
  if (params.category) search.set("category", params.category);
  if (params.mode) search.set("mode", params.mode);
  return ragRequest<RagSearchResponse>(`/api/rag/search?${search.toString()}`);
}

export async function getRagJobs(limit = 50): Promise<RagJobsResponse> {
  return ragRequest<RagJobsResponse>(`/api/rag/jobs?limit=${limit}`);
}

export async function getRagChunks(
  documentId?: number,
  limit = 200
): Promise<RagChunksResponse> {
  const search = new URLSearchParams();
  if (documentId !== undefined) search.set("document_id", String(documentId));
  search.set("limit", String(limit));
  return ragRequest<RagChunksResponse>(
    `/api/rag/chunks?${search.toString()}`
  );
}

export async function deleteDocumentChunks(
  documentId: number
): Promise<{ document_id: number; deleted_chunks: number }> {
  return ragRequest<{ document_id: number; deleted_chunks: number }>(
    `/api/rag/documents/${documentId}/chunks`,
    { method: "DELETE" }
  );
}
