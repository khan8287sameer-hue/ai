import { fetchJson } from "./api";

export interface ReportRecord {
  id: number;
  title: string;
  kind: string;
  case_id: number | null;
  format: string;
  summary: string;
  content: string;
  metadata: Record<string, unknown>;
  sha256: string;
  created_at?: string;
}

export interface ReportCreateInput {
  title: string;
  kind: string;
  content: string;
  case_id?: number | null;
  format?: string;
  summary?: string;
  metadata?: Record<string, unknown>;
}

export async function listReports(params?: {
  kind?: string;
  case_id?: number;
  limit?: number;
  offset?: number;
}): Promise<{ reports: ReportRecord[]; total: number }> {
  const qs = params ? `?${new URLSearchParams(params as unknown as Record<string, string>).toString()}` : "";
  return fetchJson(`/api/reports${qs}`);
}

export async function getReport(reportId: number): Promise<ReportRecord> {
  return fetchJson(`/api/reports/${reportId}`);
}

export async function createReport(payload: ReportCreateInput): Promise<ReportRecord> {
  return fetchJson("/api/reports", { method: "POST", body: JSON.stringify(payload) });
}

export async function deleteReport(reportId: number): Promise<{ deleted: boolean }> {
  return fetchJson(`/api/reports/${reportId}`, { method: "DELETE" });
}

export async function generateCaseReport(caseId: number, format = "markdown"): Promise<ReportRecord> {
  return fetchJson(`/api/reports/generate/case/${caseId}?format=${encodeURIComponent(format)}`, { method: "POST" });
}

export async function generateAuditReport(startDate: string, endDate: string, format = "markdown"): Promise<ReportRecord> {
  const qs = new URLSearchParams({ start_date: startDate, end_date: endDate, format }).toString();
  return fetchJson(`/api/reports/generate/audit?${qs}`, { method: "POST" });
}
