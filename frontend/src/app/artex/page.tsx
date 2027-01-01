"use client";

import { useCallback, useEffect, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertTriangle,
  ExternalLink,
  RefreshCw,
  Rocket,
  Shield,
  Terminal,
} from "lucide-react";
import { EmptyState, LoadingState } from "@/components/ui/empty-state";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

interface ArtexStatus {
  enabled: boolean;
  base_url: string;
  service: {
    reachable: boolean;
    status_code: number | null;
    health: unknown;
    ready: unknown;
    error: string;
  };
  vendored: { present: boolean; path: string; license: string };
  source_commit: string;
}

interface Capability {
  capability: string;
  classification: string;
  notes: string;
}

const CLASS_LABELS: Record<string, string> = {
  A: "A · Directly reusable",
  B: "B · Via elevyn adapter",
  C: "C · Separate ARTEX service",
  D: "D · Already in elevyn.log",
  E: "E · Not integrated (documented)",
  F: "F · Extra infrastructure",
  G: "G · Needs security redesign",
};

export default function ArtexWorkspacePage() {
  const [status, setStatus] = useState<ArtexStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<Capability[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statusRes, capsRes] = await Promise.all([
        fetch(`${BACKEND_URL}/api/artex/status`),
        fetch(`${BACKEND_URL}/api/artex/capabilities`),
      ]);
      if (!statusRes.ok) throw new Error(`Status request failed (${statusRes.status})`);
      setStatus((await statusRes.json()) as ArtexStatus);
      if (capsRes.ok) {
        const caps = (await capsRes.json()) as { capabilities: Capability[] };
        setCapabilities(caps.capabilities || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load ARTEX status");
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

  const reachable = status ? status.service.reachable : false;
  const consoleUrl = status ? status.base_url : "http://127.0.0.1:8787";

  return (
    <PageShell sectionTitle="ARTEX Workspace">
      <div className="p-6">
        <PageHeader
          title="ARTEX Workspace"
          subtitle="The complete ARTEX platform, vendored inside elevyn.log and running as a local service on this machine."
        />

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-status-disconnected/30 bg-status-disconnected/5 p-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-status-disconnected" />
              <p className="text-xs text-status-disconnected">{error}</p>
            </div>
          </div>
        )}

        <SectionCard
          title="ARTEX Console"
          description="ARTEX runs as its own local service (built from third_party/artex). elevyn.log never contacts upstream ARTEX infrastructure."
        >
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <Badge variant={reachable ? "success" : "secondary"} className="text-[11px] px-3 py-1.5">
              {loading ? "Checking…" : reachable ? "● Reachable" : "○ Unavailable"}
            </Badge>
            {status && (
              <span className="text-[11px] font-mono text-text-muted">
                {status.base_url} · commit {status.source_commit.slice(0, 12)}
              </span>
            )}
            <Button
              onClick={() => {
                if (reachable) window.open(`${consoleUrl}/login`, "_blank", "noopener");
              }}
              disabled={!reachable || loading}
            >
              <Rocket className="h-4 w-4 mr-2" />
              Open ARTEX Console
              <ExternalLink className="h-3 w-3 ml-2" />
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className="h-3 w-3 mr-1" /> Refresh
            </Button>
          </div>

          {loading ? (
            <LoadingState message="Checking ARTEX service…" />
          ) : !reachable ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-text-secondary">
                ARTEX is not running yet. Start the complete vendored stack with one command
                (Docker required), then refresh this page:
              </p>
              <div className="rounded-lg border border-border bg-black-deep p-4 font-mono text-xs text-text-secondary overflow-x-auto">
                <div className="flex items-center gap-2 mb-2 text-text-muted">
                  <Terminal className="h-3.5 w-3.5" />
                  <span className="text-[10px] uppercase tracking-wider">PowerShell — one time per start</span>
                </div>
                <code className="block whitespace-pre-wrap break-all">
                  $env:POSTGRES_PASSWORD = &quot;&lt;strong-local-password&gt;&quot;{"\n"}
                  $env:ARTEX_RUNNER_TOKEN = &quot;&lt;random-local-token&gt;&quot;{"\n"}
                  cd third_party\artex{"\n"}
                  docker compose up -d --build postgres artex artex-runner
                </code>
              </div>
              <p className="text-xs text-text-muted">
                First build pulls digest-pinned base images and builds Go + web locally.
                elevyn.log itself keeps working fully while ARTEX is down.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-text-secondary">
                ARTEX is reachable at <span className="font-mono text-text-primary">{consoleUrl}</span> and
                proxied same-origin through elevyn below. Prefer a full window? Use
                “Open ARTEX Console” above. Results synced back appear in elevyn OSINT/Security Center.
              </p>
              <div className="rounded-lg border border-border overflow-hidden bg-black-deep">
                <iframe
                  title="ARTEX Console"
                  src={`${BACKEND_URL}/artex-app/login`}
                  className="w-full h-[70vh] border-0"
                />
              </div>
            </div>
          )}
        </SectionCard>

        <div className="grid gap-4 sm:grid-cols-3 mb-6">
          <Card className="p-4 border border-border/50">
            <CardHeader>
              <CardTitle className="text-base">Vendored source</CardTitle>
              <CardDescription className="text-[11px]">
                {status ? (status.vendored.present ? "present in third_party/artex" : "missing") : "—"}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-xs text-text-secondary break-all">
                {status ? status.vendored.path : "third_party/artex"}
              </p>
              <p className="text-xs text-text-muted mt-1">{status ? status.vendored.license : "AGPL-3.0"}</p>
            </CardContent>
          </Card>
          <Card className="p-4 border border-border/50">
            <CardHeader>
              <CardTitle className="text-base">Service detail</CardTitle>
              <CardDescription className="text-[11px]">Health probe result</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-xs text-text-secondary break-all">
                {status
                  ? status.service.error || `HTTP ${status.service.status_code ?? "—"}`
                  : "—"}
              </p>
            </CardContent>
          </Card>
          <Card className="p-4 border border-border/50 bg-black-deep/30">
            <CardHeader>
              <CardTitle className="text-base">Safety boundary</CardTitle>
              <CardDescription className="text-[11px]">Unchanged by this integration</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-xs text-text-secondary">
                <Shield className="h-3.5 w-3.5 inline mr-1" />
                ARTEX execution stays inside its isolated runner. Active work still
                needs explicit authorization and scope.
              </p>
            </CardContent>
          </Card>
        </div>

        <SectionCard
          title="Capability Map"
          description="Every ARTEX capability classified for elevyn.log. Class D items already exist natively and are not duplicated."
        >
          {capabilities.length === 0 ? (
            <EmptyState
              title="No capability data"
              description="The compatibility matrix could not be loaded from the backend."
              icon={Shield}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="pb-3">Capability</th>
                    <th className="pb-3">Class</th>
                    <th className="pb-3">Integration note</th>
                  </tr>
                </thead>
                <tbody>
                  {capabilities.map((cap) => (
                    <tr key={cap.capability} className="border-b border-border/50 hover:bg-surface-hover/30">
                      <td className="py-2.5 font-mono text-text-secondary">{cap.capability}</td>
                      <td className="py-2.5">
                        <Badge variant="secondary" className="text-[9px] px-2 py-1 whitespace-nowrap">
                          {CLASS_LABELS[cap.classification] || cap.classification}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-text-secondary">{cap.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      </div>
    </PageShell>
  );
}
