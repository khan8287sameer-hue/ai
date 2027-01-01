"use client";

import { useCallback, useEffect, useState } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/empty-state";
import { DataTable } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { CalendarClock, Play, Plus, Trash2, Zap } from "lucide-react";
import { listPlaybooks, type Playbook } from "@/lib/playbooks";
import {
  createPlaybookRun,
  createSchedule,
  createTrigger,
  deleteSchedule,
  deleteTrigger,
  fireAutomationEvent,
  listPlaybookRuns,
  listSchedules,
  listTriggers,
  listValidEvents,
  type AutomationSchedule,
  type AutomationTrigger,
  type PlaybookRun,
} from "@/lib/automation";

const SELECT_CLASS =
  "h-10 w-full rounded-md border border-border bg-black-deep px-3 text-sm text-text-primary";

export default function AutomationPage() {
  const [playbooks, setPlaybooks] = useState<Playbook[]>([]);
  const [schedules, setSchedules] = useState<AutomationSchedule[]>([]);
  const [triggers, setTriggers] = useState<AutomationTrigger[]>([]);
  const [runs, setRuns] = useState<PlaybookRun[]>([]);
  const [validEvents, setValidEvents] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [schedulePlaybookId, setSchedulePlaybookId] = useState("");
  const [scheduleName, setScheduleName] = useState("");
  const [scheduleInterval, setScheduleInterval] = useState("60");

  const [triggerOpen, setTriggerOpen] = useState(false);
  const [triggerPlaybookId, setTriggerPlaybookId] = useState("");
  const [triggerEvent, setTriggerEvent] = useState("case_created");

  const [fireOpen, setFireOpen] = useState(false);
  const [fireEventName, setFireEventName] = useState("case_created");
  const [firePayload, setFirePayload] = useState("{}");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pb, schedulesData, triggersData, runsData, eventsData] = await Promise.all([
        listPlaybooks(),
        listSchedules(),
        listTriggers(),
        listPlaybookRuns(),
        listValidEvents(),
      ]);
      setPlaybooks(pb.playbooks);
      setSchedules(schedulesData);
      setTriggers(triggersData);
      setRuns(runsData.runs);
      setValidEvents(eventsData.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load automation.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
      setNotice(ok);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell sectionTitle="Automation" sectionSubtitle="Scheduled and event-triggered playbooks">
      <div className="p-6">
        <PageHeader
          title="Automation"
          subtitle="Schedules, event triggers and playbook runs."
          actions={
            <>
              <Button variant="secondary" size="sm" onClick={() => setFireOpen(true)}>
                <Zap className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Fire event
              </Button>
              <Button variant="primary" size="sm" onClick={() => setScheduleOpen(true)}>
                <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden /> New schedule
              </Button>
            </>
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
          <LoadingState message="Loading automation…" />
        ) : error ? (
          <ErrorState title="Automation unavailable" message={error} onRetry={() => void load()} />
        ) : (
          <div className="space-y-6">
            <SectionCard title="Schedules" description="Playbooks that run on an interval.">
              {schedules.length === 0 ? (
                <EmptyState title="No schedules" description="Create a schedule to run a playbook automatically." icon={CalendarClock} accent="purple" actionLabel="New schedule" onAction={() => setScheduleOpen(true)} />
              ) : (
                <DataTable<AutomationSchedule>
                  columns={[
                    { key: "name", label: "Name" },
                    { key: "playbook_id", label: "Playbook ID" },
                    { key: "interval_minutes", label: "Every (min)" },
                    { key: "enabled", label: "Enabled" },
                    { key: "next_run_at", label: "Next run" },
                    { key: "actions", label: "Actions" },
                  ]}
                  data={schedules}
                  renderCell={(value, row, column) => {
                    if (column.key === "enabled") return <Badge variant={value ? "success" : "secondary"}>{value ? "on" : "off"}</Badge>;
                    if (column.key === "actions") {
                      return (
                        <span className="flex gap-1.5">
                          <Button size="sm" variant="ghost" onClick={() => void run(async () => { await createPlaybookRun({ playbook_id: row.playbook_id, trigger_type: "manual" }); }, "Playbook run started.")}>
                            <Play className="mr-1 h-3.5 w-3.5" aria-hidden /> Run
                          </Button>
                          <Button size="sm" variant="danger" onClick={() => void run(async () => { await deleteSchedule(row.id); }, "Schedule deleted.")}>
                            <Trash2 className="h-3.5 w-3.5" aria-hidden />
                          </Button>
                        </span>
                      );
                    }
                    return <span className="text-text-primary">{String(value ?? "—")}</span>;
                  }}
                />
              )}
            </SectionCard>

            <SectionCard
              title="Event triggers"
              description="Playbooks started when platform events fire."
              className="relative"
            >
              <div className="mb-3 flex justify-end">
                <Button variant="secondary" size="sm" onClick={() => setTriggerOpen(true)}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden /> New trigger
                </Button>
              </div>
              {triggers.length === 0 ? (
                <p className="text-xs text-text-muted">No event triggers configured.</p>
              ) : (
                <DataTable<AutomationTrigger>
                  columns={[
                    { key: "event_name", label: "Event" },
                    { key: "playbook_id", label: "Playbook ID" },
                    { key: "enabled", label: "Enabled" },
                    { key: "actions", label: "Actions" },
                  ]}
                  data={triggers}
                  renderCell={(value, row, column) => {
                    if (column.key === "enabled") return <Badge variant={value ? "success" : "secondary"}>{value ? "on" : "off"}</Badge>;
                    if (column.key === "event_name") return <Badge variant="brand">{String(value)}</Badge>;
                    if (column.key === "actions") {
                      return (
                        <Button size="sm" variant="danger" onClick={() => void run(async () => { await deleteTrigger(row.id); }, "Trigger deleted.")}>
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      );
                    }
                    return <span className="text-text-primary">{String(value ?? "—")}</span>;
                  }}
                />
              )}
            </SectionCard>

            <SectionCard title="Playbook runs" description="Manual, scheduled, event and webhook runs.">
              {runs.length === 0 ? (
                <p className="text-xs text-text-muted">No playbook runs yet. Use Run on a schedule or fire an event.</p>
              ) : (
                <DataTable<PlaybookRun>
                  columns={[
                    { key: "playbook_name", label: "Playbook" },
                    { key: "trigger_type", label: "Trigger" },
                    { key: "status", label: "Status" },
                    { key: "created_at", label: "Created" },
                  ]}
                  data={runs}
                  renderCell={(value, _row, column) => {
                    if (column.key === "status") {
                      const ok = value === "completed";
                      return <Badge variant={ok ? "success" : value === "failed" ? "destructive" : "warning"}>{String(value)}</Badge>;
                    }
                    return <span className="text-text-primary">{String(value ?? "—")}</span>;
                  }}
                />
              )}
            </SectionCard>
          </div>
        )}

        <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen} title="New schedule" description="Runs the selected playbook on an interval (minimum 5 minutes).">
          <div className="space-y-3">
            <select className={SELECT_CLASS} value={schedulePlaybookId} onChange={(e) => setSchedulePlaybookId(e.target.value)} aria-label="Playbook">
              <option value="">Select a playbook…</option>
              {playbooks.map((pb) => (
                <option key={pb.id} value={pb.id}>{pb.name}</option>
              ))}
            </select>
            <Input value={scheduleName} onChange={(e) => setScheduleName(e.target.value)} placeholder="Schedule name (optional)" aria-label="Schedule name" />
            <Input value={scheduleInterval} onChange={(e) => setScheduleInterval(e.target.value)} placeholder="Interval in minutes" inputMode="numeric" aria-label="Interval minutes" />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setScheduleOpen(false)}>Cancel</Button>
              <Button
                variant="primary" size="sm" disabled={busy || !schedulePlaybookId}
                onClick={() => void run(async () => {
                  await createSchedule({ playbook_id: Number(schedulePlaybookId), name: scheduleName, interval_minutes: Number(scheduleInterval) || 60 });
                  setScheduleOpen(false);
                }, "Schedule created.")}
              >
                Create schedule
              </Button>
            </div>
          </div>
        </Dialog>

        <Dialog open={triggerOpen} onOpenChange={setTriggerOpen} title="New event trigger" description="Starts the playbook when the chosen platform event fires.">
          <div className="space-y-3">
            <select className={SELECT_CLASS} value={triggerPlaybookId} onChange={(e) => setTriggerPlaybookId(e.target.value)} aria-label="Playbook">
              <option value="">Select a playbook…</option>
              {playbooks.map((pb) => (
                <option key={pb.id} value={pb.id}>{pb.name}</option>
              ))}
            </select>
            <select className={SELECT_CLASS} value={triggerEvent} onChange={(e) => setTriggerEvent(e.target.value)} aria-label="Event">
              {validEvents.map((ev) => (
                <option key={ev} value={ev}>{ev}</option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setTriggerOpen(false)}>Cancel</Button>
              <Button
                variant="primary" size="sm" disabled={busy || !triggerPlaybookId}
                onClick={() => void run(async () => {
                  await createTrigger({ playbook_id: Number(triggerPlaybookId), event_name: triggerEvent });
                  setTriggerOpen(false);
                }, "Trigger created.")}
              >
                Create trigger
              </Button>
            </div>
          </div>
        </Dialog>

        <Dialog open={fireOpen} onOpenChange={setFireOpen} title="Fire automation event" description="Starts every enabled playbook triggered by this event.">
          <div className="space-y-3">
            <select className={SELECT_CLASS} value={fireEventName} onChange={(e) => setFireEventName(e.target.value)} aria-label="Event">
              {validEvents.map((ev) => (
                <option key={ev} value={ev}>{ev}</option>
              ))}
            </select>
            <Textarea value={firePayload} onChange={(e) => setFirePayload(e.target.value)} placeholder="Payload JSON" aria-label="Payload JSON" />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setFireOpen(false)}>Cancel</Button>
              <Button
                variant="primary" size="sm" disabled={busy}
                onClick={() => void run(async () => {
                  let payload: Record<string, unknown> = {};
                  try { payload = JSON.parse(firePayload || "{}") as Record<string, unknown>; } catch { payload = {}; }
                  const result = await fireAutomationEvent({ event_name: fireEventName, payload });
                  setFireOpen(false);
                  setNotice(`Event fired — ${result.triggered_runs.length} run(s) started.`);
                }, "Event fired.")}
              >
                Fire event
              </Button>
            </div>
          </div>
        </Dialog>
      </div>
    </PageShell>
  );
}
