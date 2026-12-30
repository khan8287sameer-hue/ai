/**
 * API client helpers for the custom VPN (WireGuard control plane).
 * All requests go to the local backend (loopback only).
 */

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

export interface VpnStatus {
  enabled_setting: boolean;
  wireguard_installed: boolean;
  wireguard_path: string;
  tunnel_running: boolean;
  interface: string;
  listen_port: string;
  address: string;
  dns: string;
  public_endpoint: string;
  server_public_key: string;
  peer_count: number;
  install_hint: string;
}

export interface VpnPeer {
  id: number;
  name: string;
  public_key: string;
  allowed_ips: string;
  endpoint: string;
  persistent_keepalive: number;
  enabled: boolean;
  has_private_key?: boolean;
  last_handshake_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface VpnPeerCreate {
  name: string;
  allowed_ips?: string;
  endpoint?: string;
  persistent_keepalive?: number;
}

function extractErrorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === "object") {
    const rec = body as Record<string, unknown>;
    const detail = rec.detail;
    if (typeof detail === "string" && detail.trim()) return detail;
    if (detail && typeof detail === "object" && !Array.isArray(detail)) {
      const nested = (detail as Record<string, unknown>).detail;
      if (typeof nested === "string" && nested.trim()) return nested;
    }
  }
  return fallback;
}

async function vpnRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...((init.headers as Record<string, string> | undefined) || {}),
    },
  });
  if (!res.ok) {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    throw new Error(extractErrorMessage(body, `Request failed (${res.status})`));
  }
  return (await res.json()) as T;
}

export async function getVpnStatus(): Promise<VpnStatus> {
  return vpnRequest<VpnStatus>("/api/vpn/status");
}

export async function setVpnEnabled(enabled: boolean): Promise<VpnStatus> {
  return vpnRequest<VpnStatus>("/api/vpn/toggle", {
    method: "POST",
    body: JSON.stringify({ enabled }),
  });
}

export async function listVpnPeers(): Promise<{ peers: VpnPeer[]; total: number }> {
  return vpnRequest<{ peers: VpnPeer[]; total: number }>("/api/vpn/peers");
}

export async function createVpnPeer(input: VpnPeerCreate): Promise<VpnPeer> {
  return vpnRequest<VpnPeer>("/api/vpn/peers", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateVpnPeer(
  id: number,
  input: Partial<VpnPeerCreate> & { enabled?: boolean }
): Promise<VpnPeer> {
  return vpnRequest<VpnPeer>(`/api/vpn/peers/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteVpnPeer(id: number): Promise<{ deleted: boolean }> {
  return vpnRequest<{ deleted: boolean }>(`/api/vpn/peers/${id}`, {
    method: "DELETE",
  });
}

export function vpnPeerConfigUrl(peerId: number): string {
  return `${BACKEND_URL}/api/vpn/peers/${peerId}/config`;
}

export function vpnServerConfigUrl(): string {
  return `${BACKEND_URL}/api/vpn/server-config`;
}
