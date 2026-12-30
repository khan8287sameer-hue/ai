"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Shield, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getVpnStatus, setVpnEnabled, type VpnStatus } from "@/lib/vpn";
import { VPN_CHANGED_EVENT } from "@/components/vpn/VpnHeaderButton";
import { cn } from "@/lib/utils";

/**
 * Dashboard VPN toggle card. Reflects the real tunnel state from the backend:
 * ON only when the WireGuard tunnel service is actually running. Turning ON
 * installs the tunnel service (Windows UAC prompt may appear) after an
 * explicit in-page confirmation.
 */
export function VpnToggleCard() {
  const [status, setStatus] = useState<VpnStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setStatus(await getVpnStatus());
    } catch (err) {
      setError(err instanceof Error ? err.message : "VPN status unavailable");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void load();
    }, 0);
    const onChanged = () => {
      void load();
    };
    window.addEventListener(VPN_CHANGED_EVENT, onChanged);
    return () => {
      clearTimeout(id);
      window.removeEventListener(VPN_CHANGED_EVENT, onChanged);
    };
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
      const next = await setVpnEnabled(turningOn);
      setStatus(next);
      window.dispatchEvent(new Event(VPN_CHANGED_EVENT));
    } catch (err) {
      setError(err instanceof Error ? err.message : "VPN toggle failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="VPN"
      className="rounded-xl border border-border bg-surface p-4 flex flex-wrap items-center gap-4"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={cn(
            "h-10 w-10 rounded-lg border flex items-center justify-center shrink-0",
            running
              ? "border-neon-green/40 bg-neon-green/10 text-neon-green"
              : "border-border bg-black-deep/40 text-text-muted"
          )}
        >
          <Shield className="h-5 w-5" aria-hidden />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-text-primary">elevyn VPN</p>
          <p className="text-[11px] text-text-muted truncate">
            {loading
              ? "checking tunnel state…"
              : !installed
                ? "WireGuard not installed"
                : running
                  ? `tunnel "${status?.interface}" running · ${status?.peer_count ?? 0} peers`
                  : "tunnel off"}
          </p>
        </div>
      </div>

      <Badge variant={running ? "success" : "secondary"} className="text-[10px] px-2 py-1">
        {loading ? "…" : running ? "ON" : "OFF"}
      </Badge>

      {error && (
        <p role="alert" className="text-[11px] text-viz-red w-full break-words">
          {error}
        </p>
      )}

      <div className="flex items-center gap-2 ml-auto">
        <Button
          onClick={() => void handleToggle()}
          disabled={busy || loading || !installed}
          className={cn(running ? "" : "")}
          title={
            !installed
              ? "Install WireGuard for Windows first (see VPN page)"
              : running
                ? "Turn VPN tunnel off"
                : "Turn VPN tunnel on"
          }
        >
          <ShieldAlert className="h-4 w-4 mr-2" aria-hidden />
          {busy ? "Working…" : running ? "Turn OFF" : "Turn ON"}
        </Button>
        <Link
          href="/vpn"
          className="text-[11px] font-medium text-viz-cyan hover:underline underline-offset-4"
        >
          Manage peers
        </Link>
      </div>
    </section>
  );
}
