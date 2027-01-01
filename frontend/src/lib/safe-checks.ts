import { fetchJson } from "./api";

export interface SafeCheckRun {
  id: number;
  kind: "domain" | "secrets";
  target: string;
  status: string;
  score: number;
  findings: SafeFinding[];
  summary: Record<string, unknown>;
  error: string;
  case_id: number | null;
  report_id: number | null;
  created_at: string;
}

export interface SafeFinding {
  id: string;
  title: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  explanation: string;
  fix: string;
  mitre: { tactic: string; technique: string };
  evidence: string;
}

export interface SafeCheckRunRequest {
  kind: "domain" | "secrets";
  target: string;
  create_case?: boolean;
}

export interface SafeScore {
  score: number | null;
  run: SafeCheckRun | null;
}

export async function runSafeCheck(payload: SafeCheckRunRequest): Promise<any> {
  return fetchJson("/api/safe-checks/run", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function listSafeCheckRuns(kind?: "domain" | "secrets", limit = 20): Promise<{ runs: SafeCheckRun[]; total: number }> {
  const params = new URLSearchParams();
  if (kind) params.append("kind", kind);
  params.append("limit", String(limit));
  return fetchJson(`/api/safe-checks/runs?${params.toString()}`);
}

export async function getLatestSafeScore(): Promise<SafeScore> {
  return fetchJson("/api/safe-checks/score/latest");
}

export async function getSafeCheckRun(runId: number): Promise<SafeCheckRun> {
  return fetchJson(`/api/safe-checks/runs/${runId}`);
}