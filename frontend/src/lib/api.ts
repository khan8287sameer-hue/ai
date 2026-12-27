/**
 * API client for communicating with the elevyn.log backend.
 *
 * All requests go to http://127.0.0.1:8000/api (loopback only).
 * No external network calls are made.
 */

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

export interface ChatStreamEvent {
  content?: string;
  done?: boolean;
  error?: string;
  model?: string;
}

export interface ModelInfo {
  name: string;
  size?: number;
  family?: string;
  parameter_size?: string;
  quantization?: string;
  context_length?: number;
  installed: boolean;
  running: boolean;
}

export interface ModelsResponse {
  models: ModelInfo[];
  default_model?: string;
}

export interface RuntimeStatus {
  ollama_connected: boolean;
  ollama_url: string;
  current_model: string | null;
  active_models: string[];
}

async function fetchJson<T>(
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
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(
      errorBody.detail || `Request failed with status ${response.status}`
    );
  }

  return response.json();
}

export async function getRuntimeStatus(): Promise<RuntimeStatus> {
  return fetchJson<RuntimeStatus>("/api/runtime/status");
}

export async function getModels(): Promise<ModelsResponse> {
  return fetchJson<ModelsResponse>("/api/models");
}

export async function sendChatMessage(
  body: {
    request_id: string;
    model: string;
    messages: Array<{ role: string; content: string }>;
    temperature?: number;
    context_length?: number;
    max_tokens?: number;
    stream?: boolean;
  },
  onEvent: (event: ChatStreamEvent) => void,
  onComplete: () => void,
  onError: (error: string) => void
): Promise<string> {
  const requestId = body.request_id;
  const response = await fetch(`${BACKEND_URL}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify({
      ...body,
      stream: true,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    onError(errorBody.detail || `Request failed with status ${response.status}`);
    onComplete();
    return requestId;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    onError("No response body available");
    onComplete();
    return requestId;
  }

  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || ""; // keep incomplete line in buffer

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith("data: ")) continue;

        const dataStr = trimmed.slice(6);
        try {
          const event: ChatStreamEvent = JSON.parse(dataStr);

          if (event.error) {
            onError(event.error);
            onComplete();
            return requestId;
          }

          if (event.done) {
            onComplete();
            return requestId;
          }

          if (event.content) {
            onEvent({ content: event.content, done: false });
          }
        } catch {
          // Ignore malformed SSE lines
        }
      }
    }
  } catch (err) {
    onError(err instanceof Error ? err.message : "Stream error");
  } finally {
    reader.releaseLock();
  }

  return requestId;
}

export async function stopGeneration(requestId: string): Promise<{ stopped: boolean }> {
  const response = await fetch(`${BACKEND_URL}/api/chat/stop`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ request_id: requestId }),
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(
      errorBody.detail || `Request failed with status ${response.status}`
    );
  }

  return response.json();
}
