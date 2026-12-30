"use client";

import { useCallback, useEffect, useState } from "react";
import { Shield } from "lucide-react";
import { getVpnStatus, setVpnEnabled, type VpnStatus } from "@/lib/vpn";
import { cn } from "@/lib/utils";

export const VPN_CHANGED_EVENT = "elevyn-vpn-changed";

/**
 * Compact header VPN toggle. Shows the real tunnel state; clicking toggles
 * after an explicit confirmation (Windows UAC may follow for the service
 * install). Disabled with a hint when WireGuard is not installed.
 */
export function VpnHeaderButton() {
  const [status, setStatus] = useState<VpnStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await getVpnStatus());
    } catch {
      setStatus(null);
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
    if (!status || busy || !installed) return;
    const turningOn = !running;
    const ok = window.confirm(
      turningOn
        ? "Turn the elevyn VPN tunnel ON? Windows may show a UAC prompt."
        : "Turn the elevyn VPN tunnel OFF?"
    );
    if (!ok) return;
    setBusy(true);
    try {
      const next = await setVpnEnabled(turningOn);
      setStatus(next);
      window.dispatchEvent(new Event(VPN_CHANGED_EVENT));
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "VPN toggle failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleToggle()}
      disabled={!installed || busy || loading}
      title={
        !installed
          ? "WireGuard not installed — open the VPN page for setup"
          : running
            ? "VPN tunnel ON — click to turn off"
            : "VPN tunnel OFF — click to turn on"
      }
      aria-label={running ? "Turn VPN off" : "Turn VPN on"}
      className={cn(
        "flex items-center gap-2 whitespace-nowrap rounded-lg border px-3 py-1.5 transition-colors",
        running
          ? "border-neon-green/40 bg-neon-green/10 text-neon-green hover:bg-neon-green/20"
          : "border-border bg-graphite/50 text-text-secondary hover:text-text-primary",
        (!installed || busy || loading) && "opacity-60 cursor-not-allowed"
      )}
    >
      <Shield className="h-3.5 w-3.5" aria-hidden />
      <span className="hidden text-xs sm:inline">VPN</span>
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          running ? "bg-neon-green" : "bg-status-disconnected"
        )}
      />
      <span className="text-[10px] font-semibold uppercase tracking-wider">
        {loading ? "…" : busy ? "…" : running ? "On" : "Off"}
      </span>
    </button>
  );
}
