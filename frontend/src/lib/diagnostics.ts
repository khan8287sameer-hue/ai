/**
 * API client helpers for diagnostics and onboarding.
 * All requests go to the local backend (loopback only).
 */

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

export interface DiagnosticCheck {
  id: string;
  label: string;
  status: "ok" | "warn" | "fail" | "unavailable";
  detail: string;
  remediation: string | null;
  data: Record<string, unknown>;
}

export interface DiagnosticEnvironment {
  app_version: string;
  app_env: string;
  python: string;
  platform: string;
  database_path: string;
  backend_host: string;
  backend_port: number;
  frontend_origin: string;
}

export interface DiagnosticSummary {
  ok: number;
  warn: number;
  fail: number;
  unavailable: number;
  total: number;
}

export interface DiagnosticsResponse {
  generated_at: string;
  environment: DiagnosticEnvironment;
  summary: DiagnosticSummary;
  checks: DiagnosticCheck[];
}

export interface OnboardingStep {
  id: string;
  title: string;
  description: string;
  done: boolean;
  optional: boolean;
  action_href: string;
  action_label: string;
}

export interface OnboardingResponse {
  steps: OnboardingStep[];
  completed: number;
  total: number;
  ready: boolean;
}

export interface ExtractError {
  detail: string;
  type: string;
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

async function diagnosticsRequest<T>(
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

export async function getDiagnostics(): Promise<DiagnosticsResponse> {
  return diagnosticsRequest<DiagnosticsResponse>("/api/diagnostics");
}

export async function getOnboarding(): Promise<OnboardingResponse> {
  return diagnosticsRequest<OnboardingResponse>("/api/diagnostics/onboarding");
}

export function diagnosticStatusColor(
  status: string
): "success" | "warning" | "destructive" | "secondary" {
  switch (status) {
    case "ok":
      return "success";
    case "warn":
      return "warning";
    case "fail":
      return "destructive";
    case "unavailable":
      return "secondary";
    default:
      return "secondary";
  }
}
