"use client";

import { useCallback, useEffect, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import {
  AlertTriangle,
  Download,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
} from "lucide-react";
import {
  createVpnPeer,
  deleteVpnPeer,
  getVpnStatus,
  listVpnPeers,
  setVpnEnabled,
  updateVpnPeer,
  vpnPeerConfigUrl,
  vpnServerConfigUrl,
  type VpnPeer,
  type VpnStatus,
} from "@/lib/vpn";
import { EmptyState, LoadingState } from "@/components/ui/empty-state";

export default function VpnPage() {
  const [status, setStatus] = useState<VpnStatus | null>(null);
  const [peers, setPeers] = useState<VpnPeer[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [allowedIps, setAllowedIps] = useState("");
  const [endpoint, setEndpoint] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      const [s, p] = await Promise.all([getVpnStatus(), listVpnPeers()]);
      setStatus(s);
      setPeers(p.peers || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load VPN state");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(id);
  }, [load]);

  const running = status ? status.tunnel_running : false;
  const installed = status ? status.wireguard_installed : false;

  const handleToggle = async () => {
    if (!status || busy) return;
    const turningOn = !running;
    const ok = window.confirm(
      turningOn
        ? "Turn the elevyn VPN tunnel ON? Windows may show a UAC prompt to install the tunnel service."
        : "Turn the elevyn VPN tunnel OFF?"
    );
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      setStatus(await setVpnEnabled(turningOn));
    } catch (err) {
      setError(err instanceof Error ? err.message : "VPN toggle failed");
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || adding) return;
    setAdding(true);
    setError(null);
    try {
      const peer = await createVpnPeer({
        name: name.trim(),
        allowed_ips: allowedIps.trim(),
        endpoint: endpoint.trim(),
      });
      setPeers((prev) => [...prev, peer]);
      setAddOpen(false);
      setName("");
      setAllowedIps("");
      setEndpoint("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create peer");
    } finally {
      setAdding(false);
    }
  };

  const handleTogglePeer = async (peer: VpnPeer) => {
    try {
      const updated = await updateVpnPeer(peer.id, { enabled: !peer.enabled });
      setPeers((prev) => prev.map((p) => (p.id === peer.id ? updated : p)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update peer");
    }
  };

  const handleDelete = async (peer: VpnPeer) => {
    if (!window.confirm(`Delete VPN peer "${peer.name}"? Its key is revoked immediately.`)) return;
    try {
      await deleteVpnPeer(peer.id);
      setPeers((prev) => prev.filter((p) => p.id !== peer.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete peer");
    }
  };

  return (
    <PageShell sectionTitle="VPN">
      <div className="p-6">
        <PageHeader
          title="elevyn VPN"
          subtitle="Your own WireGuard VPN — peers, configs and tunnel control, all local."
        />

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{error}</p>
            </div>
          </div>
        )}

        <SectionCard title="Tunnel" description="WireGuard tunnel service on this machine.">
          {loading ? (
            <LoadingState message="Checking VPN status…" />
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <Badge variant={running ? "success" : "secondary"} className="text-[11px] px-3 py-1.5">
                  {running ? "● ON — tunnel running" : "○ OFF"}
                </Badge>
                <Button
                  onClick={() => void handleToggle()}
                  disabled={busy || !installed}
                  title={!installed ? "Install WireGuard for Windows first" : undefined}
                >
                  <Shield className="h-4 w-4 mr-2" aria-hidden />
                  {busy ? "Working…" : running ? "Turn OFF" : "Turn ON"}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
                  <RefreshCw className="h-3 w-3 mr-1" /> Refresh
                </Button>
              </div>

              {!installed && (
                <div className="rounded-lg border border-viz-amber/30 bg-viz-amber/5 p-4 text-sm text-text-secondary">
                  <p className="font-medium text-text-primary mb-1">WireGuard is not installed on this machine.</p>
                  <p>
                    elevyn generates all keys and configs for you, but never downloads drivers itself.
                    Install WireGuard for Windows once from{" "}
                    <a
                      href="https://www.wireguard.com/install/"
                      target="_blank"
                      rel="noreferrer"
                      className="text-viz-cyan underline underline-offset-2"
                    >
                      wireguard.com/install
                    </a>
                    , then come back here and press Turn ON (Windows UAC prompt will appear).
                  </p>
                </div>
              )}

              {status && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                  <div className="p-3 rounded border border-border/50">
                    <p className="text-text-muted text-[10px] uppercase tracking-wider">Interface</p>
                    <p className="font-mono text-text-primary mt-1">{status.interface}</p>
                  </div>
                  <div className="p-3 rounded border border-border/50">
                    <p className="text-text-muted text-[10px] uppercase tracking-wider">Listen port</p>
                    <p className="font-mono text-text-primary mt-1">{status.listen_port}</p>
                  </div>
                  <div className="p-3 rounded border border-border/50">
                    <p className="text-text-muted text-[10px] uppercase tracking-wider">Server address</p>
                    <p className="font-mono text-text-primary mt-1">{status.address}</p>
                  </div>
                  <div className="p-3 rounded border border-border/50">
                    <p className="text-text-muted text-[10px] uppercase tracking-wider">Server public key</p>
                    <p className="font-mono text-text-secondary mt-1 break-all">{status.server_public_key || "—"}</p>
                  </div>
                </div>
              )}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Peers (devices)" description="Each peer gets its own keypair. Private keys stay in the encrypted vault; download a peer config once and import it into WireGuard on that device.">
          <div className="flex items-center justify-between mb-4">
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4 mr-2" /> Add peer
            </Button>
            <a
              href={vpnServerConfigUrl()}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-viz-cyan hover:underline underline-offset-4"
            >
              <Download className="h-3.5 w-3.5" /> Server config (.conf)
            </a>
          </div>

          {loading ? (
            <LoadingState message="Loading peers…" />
          ) : peers.length === 0 ? (
            <EmptyState
              title="No peers yet"
              description="Add your first device (laptop, phone, server) to generate its WireGuard config."
              actionLabel="Add peer"
              onAction={() => setAddOpen(true)}
              icon={Shield}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="pb-3">Name</th>
                    <th className="pb-3">Tunnel IP</th>
                    <th className="pb-3">Public key</th>
                    <th className="pb-3">Status</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {peers.map((peer) => (
                    <tr key={peer.id} className="border-b border-border/50 hover:bg-surface-hover/30">
                      <td className="py-3 font-mono text-text-primary">{peer.name}</td>
                      <td className="py-3 font-mono text-text-secondary">{peer.allowed_ips}</td>
                      <td className="py-3 font-mono text-text-muted truncate max-w-[180px]">{peer.public_key}</td>
                      <td className="py-3">
                        <Badge variant={peer.enabled ? "success" : "secondary"} className="text-[9px] px-2 py-1">
                          {peer.enabled ? "enabled" : "disabled"}
                        </Badge>
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <a
                          href={vpnPeerConfigUrl(peer.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-viz-cyan hover:underline underline-offset-4 mr-3"
                        >
                          <Download className="h-3.5 w-3.5" /> .conf
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleTogglePeer(peer)}
                          className="text-[11px] font-medium text-text-secondary hover:text-text-primary underline underline-offset-4 mr-3"
                        >
                          {peer.enabled ? "Disable" : "Enable"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(peer)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-viz-red hover:underline underline-offset-4"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        <Dialog open={addOpen} onOpenChange={setAddOpen} title="Add VPN peer">
          <form onSubmit={handleCreate} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                Device name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. laptop, phone, office-pc"
                required
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                  Tunnel IP (leave blank = auto)
                </label>
                <Input
                  value={allowedIps}
                  onChange={(e) => setAllowedIps(e.target.value)}
                  placeholder="10.8.0.2/32"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">
                  Endpoint (server host:port, optional)
                </label>
                <Input
                  value={endpoint}
                  onChange={(e) => setEndpoint(e.target.value)}
                  placeholder="203.0.113.10:51820"
                />
              </div>
            </div>
            <p className="text-[11px] text-text-muted">
              A fresh Curve25519 keypair is generated. The private key is stored only in the
              encrypted vault; download the peer .conf once and import it into WireGuard on that device.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" type="button" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={adding || !name.trim()}>
                {adding ? "Creating…" : "Create peer"}
              </Button>
            </div>
          </form>
        </Dialog>
      </div>
    </PageShell>
  );
}
