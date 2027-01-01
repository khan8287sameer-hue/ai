"use client";

import { useCallback, useEffect, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/empty-state";
import { DataTable } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Plus, Send, Trash2, Webhook } from "lucide-react";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  deliverWebhook,
  listWebhookDeliveries,
  listWebhookEndpoints,
  type WebhookDelivery,
  type WebhookEndpoint,
} from "@/lib/webhooks";

export default function WebhooksPage() {
  const [endpoints, setEndpoints] = useState<WebhookEndpoint[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState("*");
  const [secret, setSecret] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [endpointData, deliveryData] = await Promise.all([
        listWebhookEndpoints(),
        listWebhookDeliveries(),
      ]);
      setEndpoints(endpointData);
      setDeliveries(deliveryData.deliveries);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load webhooks.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const handleCreate = async () => {
    setBusy(true);
    setActionError(null);
    try {
      await createWebhookEndpoint({
        name: name.trim(),
        url: url.trim(),
        event_types: events.split(",").map((e) => e.trim()).filter(Boolean),
        secret,
      });
      setOpen(false);
      setName("");
      setUrl("");
      setEvents("*");
      setSecret("");
      setNotice("Webhook endpoint created.");
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to create endpoint.");
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async (endpointId: number) => {
    setActionError(null);
    try {
      const result = await deliverWebhook({
        endpoint_id: endpointId,
        event_type: "webhook_received",
        payload: { source: "elevyn.log", test: true },
        async_delivery: false,
      });
      setNotice(result.delivered ? "Test delivery succeeded." : "Test delivery queued or failed — see delivery log.");
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Test delivery failed.");
    }
  };

  return (
    <PageShell sectionTitle="Webhooks" sectionSubtitle="Webhook endpoints and deliveries">
      <div className="p-6">
        <PageHeader
          title="Webhooks"
          subtitle="Outbound event notifications, HMAC-signed when a secret is set."
          actions={
            <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden /> New endpoint
            </Button>
          }
        />

        {notice && (
          <p role="status" className="mb-4 rounded-md border border-brand-violet/30 bg-brand-violet/10 px-3 py-2 text-xs text-brand">
            {notice}
          </p>
        )}
        {actionError && (
          <p role="alert" className="mb-4 rounded-md border border-viz-red/30 bg-viz-red/[0.07] px-3 py-2 text-xs text-viz-red">
            {actionError}
          </p>
        )}

        {loading ? (
          <LoadingState message="Loading webhooks…" />
        ) : error ? (
          <ErrorState title="Webhooks unavailable" message={error} onRetry={() => void load()} />
        ) : endpoints.length === 0 ? (
          <EmptyState
            title="No webhook endpoints"
            description="Add an endpoint to receive platform events by HTTP POST."
            icon={Webhook}
            accent="purple"
            actionLabel="New endpoint"
            onAction={() => setOpen(true)}
          />
        ) : (
          <div className="space-y-6">
            <SectionCard title="Endpoints" description="Secrets are masked and only shown in full at creation.">
              <DataTable<WebhookEndpoint>
                columns={[
                  { key: "name", label: "Name" },
                  { key: "url", label: "URL" },
                  { key: "event_types", label: "Events" },
                  { key: "enabled", label: "Enabled" },
                  { key: "last_status", label: "Last status" },
                  { key: "actions", label: "Actions" },
                ]}
                data={endpoints}
                renderCell={(value, row, column) => {
                  if (column.key === "event_types") {
                    return <span className="font-mono text-[11px]">{Array.isArray(value) ? (value as string[]).join(", ") : String(value)}</span>;
                  }
                  if (column.key === "enabled") return <Badge variant={value ? "success" : "secondary"}>{value ? "on" : "off"}</Badge>;
                  if (column.key === "actions") {
                    return (
                      <span className="flex gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => void handleTest(row.id)}>
                          <Send className="mr-1 h-3.5 w-3.5" aria-hidden /> Test
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => void deleteWebhookEndpoint(row.id).then(() => load()).catch((e: unknown) => setActionError(e instanceof Error ? e.message : "Delete failed."))}>
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      </span>
                    );
                  }
                  return <span className="text-text-primary">{String(value ?? "—")}</span>;
                }}
              />
            </SectionCard>

            <SectionCard title="Recent deliveries" description="Latest outbound delivery attempts.">
              {deliveries.length === 0 ? (
                <p className="text-xs text-text-muted">No deliveries yet — use Test on an endpoint.</p>
              ) : (
                <DataTable<WebhookDelivery>
                  columns={[
                    { key: "endpoint_id", label: "Endpoint" },
                    { key: "event_type", label: "Event" },
                    { key: "status_code", label: "Status" },
                    { key: "delivered", label: "Delivered" },
                    { key: "created_at", label: "Created" },
                  ]}
                  data={deliveries}
                  renderCell={(value, _row, column) => {
                    if (column.key === "delivered") return <Badge variant={value ? "success" : "destructive"}>{value ? "yes" : "no"}</Badge>;
                    return <span className="text-text-primary">{String(value ?? "—")}</span>;
                  }}
                />
              )}
            </SectionCard>
          </div>
        )}

        <Dialog open={open} onOpenChange={setOpen} title="New webhook endpoint" description="POSTs JSON events. Use * for all events or a comma list.">
          <div className="space-y-3">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Endpoint name" aria-label="Endpoint name" />
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/hook" aria-label="Endpoint URL" />
            <Input value={events} onChange={(e) => setEvents(e.target.value)} placeholder="Event types (* or case_created, job_completed)" aria-label="Event types" />
            <Input value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Signing secret (optional)" aria-label="Signing secret" />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
              <Button variant="primary" size="sm" disabled={busy || !name.trim() || !url.trim()} onClick={() => void handleCreate()}>
                Create endpoint
              </Button>
            </div>
          </div>
        </Dialog>
      </div>
    </PageShell>
  );
}
