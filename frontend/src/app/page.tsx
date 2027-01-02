"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { ConnectionIndicator } from "@/components/common/connection-indicator";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { RecentConversations } from "@/components/dashboard/recent-conversations";
import { CommandHero } from "@/components/dashboard/hero";
import { GlobePanel } from "@/components/dashboard/globe-panel";
import { SystemPulsePanel } from "@/components/dashboard/system-pulse";
import { ActivityPanel } from "@/components/dashboard/activity-panel";
import { AgentNetworkPanel } from "@/components/dashboard/agent-network";
import { ModelProviderPanel } from "@/components/dashboard/model-provider";
import { MetricsDeck } from "@/components/dashboard/metrics-deck";
import { CommandControls, type ControlActionResult } from "@/components/dashboard/command-controls";
import { CommandPalette } from "@/components/dashboard/command-palette";
import { DashboardAcademyHooks } from "@/components/academy/dashboard-academy-hooks";
import { DetailDrawer, type DrawerTarget } from "@/components/dashboard/detail-drawer";
import {
  ApprovalsDrawer,
  NotificationsDrawer,
  type DashboardNotification,
} from "@/components/dashboard/overlays";
import { toErrorMessage } from "@/components/dashboard/cmdk-ui";
import { useSidebar } from "@/hooks/use-sidebar";
import { usePrefersReducedMotion } from "@/components/visualizations/hooks";
import {
  getAgents,
  getConversations,
  getTools,
  getToolExecutions,
  type Agent,
  type Conversation,
  type Tool,
  type ToolExecution,
} from "@/lib/api";
import {
  getSystemPulse,
  setActiveModel,
  startOllama,
  stopOllama,
  type SystemPulse,
  type SystemTelemetry,
} from "@/lib/dashboard";
import {
  getVizOverview as fetchVizOverview,
  type VizActivityEvent,
  type VizOverview,
  type VizWindow,
} from "@/lib/visualizations";
import {
  approveTerminalApproval,
  getTerminalApprovals,
  rejectTerminalApproval,
  type TerminalApproval,
} from "@/lib/terminal";
import { cn } from "@/lib/utils";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import { VpnToggleCard } from "@/components/vpn/VpnToggleCard";
import { TelegramBanner } from "@/components/common/TelegramBanner";
import { EducationalWarningPopup } from "@/components/common/EducationalWarningPopup";
import { StartHereWizard } from "@/components/common/StartHereWizard";
import { BeginnerModeBanner } from "@/components/common/BeginnerModeBanner";
import { FeatureModulesGrid } from "@/components/dashboard/feature-modules";

function messageOf(err: unknown, fallback: string): string {
  return toErrorMessage(err, fallback);
}

export default function HomePage() {
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();
  const reducedMotion = usePrefersReducedMotion();

  // ---- UI state -----------------------------------------------------------
  const [paused, setPaused] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [approvalsOpen, setApprovalsOpen] = useState(false);
  const [drawer, setDrawer] = useState<DrawerTarget>(null);
  const [overviewWindow, setOverviewWindow] = useState<VizWindow>("all");
  const [refreshing, setRefreshing] = useState(false);
  const [uiNowIso, setUiNowIso] = useState<string | null>(null);

  // ---- Data state ---------------------------------------------------------
  const [pulse, setPulse] = useState<SystemPulse | null>(null);
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const [telemetryLoading, setTelemetryLoading] = useState(true);

  const [overview, setOverview] = useState<VizOverview | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);

  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentsError, setAgentsError] = useState<string | null>(null);
  const [agentsLoading, setAgentsLoading] = useState(true);
  const [tools, setTools] = useState<Tool[]>([]);
  const [toolExecutions, setToolExecutions] = useState<ToolExecution[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);

  const [approvals, setApprovals] = useState<TerminalApproval[]>([]);
  const [approvalsError, setApprovalsError] = useState<string | null>(null);
  const [approvalsLoading, setApprovalsLoading] = useState(true);

  const controllersRef = useRef<Set<AbortController>>(new Set());
  const workspaceAbortRef = useRef<AbortController | null>(null);
  const lastWorkspaceAtRef = useRef(0);

  const makeController = useCallback(() => {
    const controller = new AbortController();
    controllersRef.current.add(controller);
    return controller;
  }, []);

  const fetchPulse = useCallback(async () => {
    const controller = makeController();
    try {
      const data = await getSystemPulse(720, controller.signal);
      if (controller.signal.aborted) return;
      setPulse(data);
      setTelemetry(data.snapshot);
      setTelemetryError(null);
    } catch (err) {
      if (controller.signal.aborted) return;
      setTelemetryError(messageOf(err, "Host telemetry request failed."));
    } finally {
      controllersRef.current.delete(controller);
      if (!controller.signal.aborted) setTelemetryLoading(false);
    }
  }, [makeController]);

  const fetchWorkspace = useCallback(async (win: VizWindow) => {
    workspaceAbortRef.current?.abort();
    const controller = new AbortController();
    workspaceAbortRef.current = controller;
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const results = await Promise.allSettled([
        fetchVizOverview(win, controller.signal),
        getAgents(),
        getTools(),
        getToolExecutions(50),
        getConversations(undefined, false, 50, 0),
      ]);
      if (controller.signal.aborted) return;

      const [ovRes, agentsRes, toolsRes, execRes, convRes] = results;

      if (ovRes.status === "fulfilled") {
        setOverview(ovRes.value);
        setOverviewError(null);
      } else {
        setOverviewError(messageOf(ovRes.reason, "Workspace overview request failed."));
      }

      let agentErr: string | null = null;
      if (agentsRes.status === "fulfilled") {
        setAgents(agentsRes.value.agents);
      } else {
        agentErr = messageOf(agentsRes.reason, "Agent registry request failed.");
      }
      if (toolsRes.status === "fulfilled") {
        setTools(toolsRes.value.tools);
      } else {
        const toolErr = messageOf(toolsRes.reason, "Tool registry request failed.");
        agentErr = agentErr ? `${agentErr} ${toolErr}` : toolErr;
      }
      setAgentsError(agentErr);
      if (execRes.status === "fulfilled") {
        setToolExecutions(execRes.value);
      }
      if (convRes.status === "fulfilled") {
        setConversations(convRes.value.conversations);
      }
      lastWorkspaceAtRef.current = Date.now();
    } finally {
      if (workspaceAbortRef.current === controller) {
        workspaceAbortRef.current = null;
      }
      if (!controller.signal.aborted) {
        setOverviewLoading(false);
        setAgentsLoading(false);
      }
    }
  }, []);

  const fetchApprovals = useCallback(async () => {
    const controller = makeController();
    try {
      const data = await getTerminalApprovals("pending", 50, controller.signal);
      if (controller.signal.aborted) return;
      setApprovals(data.approvals);
      setApprovalsError(null);
    } catch (err) {
      if (controller.signal.aborted) return;
      setApprovalsError(messageOf(err, "Approval queue request failed."));
    } finally {
      controllersRef.current.delete(controller);
      if (!controller.signal.aborted) setApprovalsLoading(false);
    }
  }, [makeController]);

  // Client clock used only to timestamp conditions detected in the browser.
  useEffect(() => {
    const tick = () => setUiNowIso(new Date().toISOString());
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 30000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, []);

  // Initial load + abort everything on unmount.
  useEffect(() => {
    void (async () => {
      await fetchPulse();
      await fetchApprovals();
    })();
    const controllers = controllersRef.current;
    return () => {
      controllers.forEach((c) => c.abort());
      controllers.clear();
      workspaceAbortRef.current?.abort();
    };
  }, [fetchPulse, fetchApprovals]);

  // Workspace data follows the selected overview window.
  useEffect(() => {
    void (async () => {
      await fetchWorkspace(overviewWindow);
    })();
  }, [overviewWindow, fetchWorkspace]);

  // Bounded polling — stopped entirely while paused or when the tab is hidden.
  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => {
      if (!document.hidden) void fetchPulse();
    }, 5000);
    return () => window.clearInterval(id);
  }, [paused, fetchPulse]);

  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => {
      if (!document.hidden) void fetchWorkspace(overviewWindow);
    }, 30000);
    return () => window.clearInterval(id);
  }, [paused, fetchWorkspace, overviewWindow]);

  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => {
      if (!document.hidden) void fetchApprovals();
    }, 10000);
    return () => window.clearInterval(id);
  }, [paused, fetchApprovals]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden || paused) return;
      void fetchPulse();
      void fetchApprovals();
      if (Date.now() - lastWorkspaceAtRef.current > 20000) {
        void fetchWorkspace(overviewWindow);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [paused, fetchPulse, fetchApprovals, fetchWorkspace, overviewWindow]);

  const refreshAll = useCallback(() => {
    setRefreshing(true);
    setApprovalsLoading(true);
    void Promise.allSettled([
      fetchPulse(),
      fetchWorkspace(overviewWindow),
      fetchApprovals(),
    ]).finally(() => setRefreshing(false));
  }, [fetchPulse, fetchWorkspace, fetchApprovals, overviewWindow]);

  // ---- Actions ------------------------------------------------------------
  const handleStartOllama = useCallback(async (): Promise<ControlActionResult> => {
    try {
      const res = await startOllama();
      await fetchPulse();
      return {
        ok: true,
        message: `${res.message}${res.pid ? ` (PID ${res.pid})` : ""}${res.connected ? " Backend probe now reports Ollama reachable." : " It may take a few more seconds before the probe succeeds."}`,
      };
    } catch (err) {
      await fetchPulse();
      return { ok: false, message: messageOf(err, "Could not start Ollama.") };
    }
  }, [fetchPulse]);

  const handleStopOllama = useCallback(async (): Promise<ControlActionResult> => {
    try {
      const res = await stopOllama();
      await fetchPulse();
      return { ok: true, message: res.message };
    } catch (err) {
      await fetchPulse();
      return { ok: false, message: messageOf(err, "Could not stop managed Ollama.") };
    }
  }, [fetchPulse]);

  const handlePaletteSelectModel = useCallback(
    async (model: string) => {
      await setActiveModel(model);
      await Promise.allSettled([fetchPulse(), fetchWorkspace(overviewWindow), fetchApprovals()]);
    },
    [fetchPulse, fetchWorkspace, fetchApprovals, overviewWindow]
  );

  const handleApprovalDecision = useCallback(
    async (id: number, action: "approve" | "reject") => {
      if (action === "approve") {
        await approveTerminalApproval(id);
      } else {
        await rejectTerminalApproval(id);
      }
      await Promise.allSettled([
        fetchApprovals(),
        fetchPulse(),
        fetchWorkspace(overviewWindow),
      ]);
    },
    [fetchApprovals, fetchPulse, fetchWorkspace, overviewWindow]
  );

  const closeDrawer = useCallback(() => setDrawer(null), []);
  const closeNotifications = useCallback(() => setNotificationsOpen(false), []);
  const closeApprovals = useCallback(() => setApprovalsOpen(false), []);
  const togglePalette = useCallback(() => setPaletteOpen((v) => !v), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const togglePaused = useCallback(() => setPaused((v) => !v), []);

  const selectEvent = useCallback((event: VizActivityEvent) => {
    setDrawer({ kind: "event", event });
  }, []);
  const selectAgent = useCallback((agent: Agent) => {
    setDrawer({ kind: "agent", agent });
  }, []);

  // ---- Derived view data --------------------------------------------------
  const savedOverviewError = telemetryError || overviewError
    ? telemetryError || overviewError
    : null;
  const runtimeModels = useMemo(() => overview?.runtime.models ?? [], [overview]);
  const activeModel = overview?.runtime.current_model ?? telemetry?.ollama.active_model ?? "";
  const allModels = useMemo(() => runtimeModels.map((m) => m.name), [runtimeModels]);

  const notifications = useMemo<DashboardNotification[]>(() => {
    const list: DashboardNotification[] = [];
    const observedAt = uiNowIso;
    if (telemetryError) {
      list.push({
        id: "telemetry-unreachable",
        severity: "critical",
        title: "Host telemetry unreachable",
        detail: `${telemetryError} CPU, memory, disk, GPU and service health cannot be refreshed.`,
        timestamp: observedAt,
        source: "api/system/pulse",
      });
    }
    if (overviewError) {
      list.push({
        id: "overview-unreachable",
        severity: "critical",
        title: "Workspace overview unreachable",
        detail: `${overviewError} Activity stream and intelligence metrics may be stale.`,
        timestamp: observedAt,
        source: "api/visualizations/overview",
      });
    }
    if (agentsError) {
      list.push({
        id: "agents-registry-error",
        severity: "warning",
        title: "Agent / tool registry partially unavailable",
        detail: agentsError,
        timestamp: observedAt,
        source: "api/agents + api/tools",
      });
    }
    if (approvalsError) {
      list.push({
        id: "approvals-unavailable",
        severity: "warning",
        title: "Approval queue unreachable",
        detail: `${approvalsError} Pending AI terminal commands cannot be listed.`,
        timestamp: observedAt,
        source: "api/terminal/approvals",
      });
    }
    if (telemetry && !telemetry.backend.db_exists) {
      list.push({
        id: "database-missing",
        severity: "critical",
        title: "SQLite database file not found",
        detail: `The backend expects the database at ${telemetry.backend.db_path}.`,
        timestamp: telemetry.generated_at,
        source: "api/system/telemetry",
      });
    }
    if (telemetry && !telemetry.ollama.connected) {
      list.push({
        id: "ollama-offline",
        severity: "warning",
        title: "Ollama runtime offline",
        detail: `${telemetry.ollama.error ?? "Ollama is not reachable."} Use Command Controls → Start Ollama if the executable is installed.`,
        timestamp: telemetry.ollama.checked_at ?? telemetry.generated_at,
        source: "api/system/telemetry",
      });
    }
    if (
      telemetry?.ollama.connected &&
      overview &&
      runtimeModels.length > 0 &&
      !runtimeModels.some((m) => m.name === overview.runtime.current_model)
    ) {
      list.push({
        id: "active-model-missing",
        severity: "warning",
        title: "Active model is not installed in Ollama",
        detail: `The persisted active model "${overview.runtime.current_model}" was not found in the installed model list. Switch to an installed model in Model & Provider Control.`,
        timestamp: overview.generated_at,
        source: "api/visualizations/overview.runtime",
      });
    }
    if (telemetry && !telemetry.gpu.supported) {
      list.push({
        id: "gpu-unsupported",
        severity: "info",
        title: "GPU utilization is unavailable on this host",
        detail: telemetry.gpu.reason ?? "No GPU utilization counter is available.",
        timestamp: telemetry.generated_at,
        source: "api/system/telemetry",
      });
    }
    if (approvals.length > 0) {
      list.push({
        id: "pending-approvals",
        severity: "warning",
        title: `${approvals.length} terminal command approval${approvals.length === 1 ? "" : "s"} pending`,
        detail: "AI-proposed terminal commands are waiting for a human decision in the Approval Centre.",
        timestamp: approvals[0]?.created_at ?? null,
        source: "api/terminal/approvals",
      });
    }
    if (overview && overview.not_available.length > 0) {
      list.push({
        id: "unconnected-sources",
        severity: "info",
        title: `${overview.not_available.length} optional intelligence sources are not connected`,
        detail: overview.not_available.map((n) => n.label).slice(0, 4).join(" · ") + (overview.not_available.length > 4 ? " · …" : ""),
        timestamp: overview.generated_at,
        source: "api/visualizations/overview.not_available",
      });
    }
    return list;
  }, [telemetryError, overviewError, agentsError, approvalsError, telemetry, overview, runtimeModels, approvals, uiNowIso]);

  const attentionCount = notifications.filter((n) => n.severity !== "info").length;
  const recentEvents = overview?.activity.events.slice(0, 5) ?? [];
  const ollamaConnected = telemetry?.ollama.connected ?? overview?.runtime.ollama_connected ?? false;
  const heroLoading = telemetryLoading && !telemetry;

  return (
    <div className="flex h-screen overflow-hidden bg-[#04070c]">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        isMobileOpen={isMobileOpen}
        onMobileClose={closeMobileSidebar}
      />
      <div
        className={cn(
          "relative flex min-w-0 flex-1 flex-col overflow-y-auto",
          isCollapsed ? "md:ml-16" : "md:ml-64"
        )}
      >
        <Header
          sectionTitle="Dashboard"
          sectionSubtitle="AI Command Centre · real local operations"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper className="min-h-0 flex-1">
          <ContentArea className="space-y-5">
            <DashboardAcademyHooks />

            <CommandHero
              telemetry={telemetry}
              pulse={pulse}
              overview={overview}
              telemetryError={telemetryError}
              overviewError={overviewError}
              loading={heroLoading}
              paused={paused}
              refreshing={refreshing}
              reducedMotion={reducedMotion}
              attentionCount={attentionCount}
              approvalsCount={approvals.length}
              onPauseToggle={togglePaused}
              onRefresh={refreshAll}
              onOpenPalette={() => setPaletteOpen(true)}
              onOpenNotifications={() => setNotificationsOpen(true)}
              onOpenApprovals={() => setApprovalsOpen(true)}
            />

            <GlobePanel overview={overview} telemetry={telemetry} paused={paused} />

            <SystemPulsePanel
              telemetry={telemetry}
              pulse={pulse}
              error={telemetryError}
              loading={telemetryLoading}
              onRefresh={refreshAll}
            />

            <div className="grid gap-5 xl:grid-cols-2">
              <ActivityPanel
                overview={overview}
                window={overviewWindow}
                overviewError={overviewError}
                loading={overviewLoading}
                conversations={conversations}
                toolExecutions={toolExecutions}
                onSelectEvent={selectEvent}
                onRefresh={refreshAll}
              />
              <AgentNetworkPanel
                agents={agents}
                agentsError={agentsError}
                agentsLoading={agentsLoading}
                tools={tools}
                toolExecutions={toolExecutions}
                overview={overview}
                onSelectAgent={selectAgent}
                onRefresh={refreshAll}
              />
            </div>

            <ModelProviderPanel
              overview={overview}
              telemetry={telemetry}
              overviewError={savedOverviewError}
              telemetryError={telemetryError}
              loading={overviewLoading || telemetryLoading}
              onRefresh={refreshAll}
              onModelChanged={refreshAll}
            />

            <MetricsDeck
              overview={overview}
              overviewError={overviewError}
              loading={overviewLoading}
              window={overviewWindow}
              onWindowChange={setOverviewWindow}
              toolExecutions={toolExecutions}
              onRefresh={refreshAll}
            />

            <CommandControls
              telemetry={telemetry}
              overview={overview}
              paused={paused}
              refreshing={refreshing}
              approvalsCount={approvals.length}
              onStartOllama={handleStartOllama}
              onStopOllama={handleStopOllama}
              onRefresh={refreshAll}
              onPauseToggle={togglePaused}
              onOpenPalette={() => setPaletteOpen(true)}
              onOpenNotifications={() => setNotificationsOpen(true)}
              onOpenApprovals={() => setApprovalsOpen(true)}
            />

            <VpnToggleCard />

            <TerminalPanel title="Terminal" height="h-64" collapsible />

            <FeatureModulesGrid />

            {/* Workspace snapshot — preserved existing dashboard surfaces */}
            <section aria-label="Workspace snapshot" className="space-y-4 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-text-muted">
                    Workspace snapshot
                  </p>
                  <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-text-primary">
                    Recent local records
                  </h2>
                </div>
                <p className="font-mono text-[10px] text-text-muted">
                  source: api/conversations · api/activity · api/runtime/status
                </p>
              </div>
              <QuickActions />
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="lg:col-span-6">
                  <RecentActivity
                    events={recentEvents}
                    loading={overviewLoading && !overview}
                  />
                </div>
                <div className="lg:col-span-3">
                  <RecentConversations conversations={conversations.slice(0, 5)} />
                </div>
                <div className="lg:col-span-3">
                  <div className="h-full rounded-lg border border-border bg-graphite p-6">
                    <h3 className="mb-4 text-sm font-semibold text-text-primary">
                      Connection Status
                    </h3>
                    <ConnectionIndicator
                      ollamaConnected={ollamaConnected}
                      currentModel={activeModel || null}
                    />
                    <p className="mt-4 border-t border-border/60 pt-3 font-mono text-[10px] leading-relaxed text-text-muted">
                      {telemetry
                        ? `backend pid ${telemetry.process.pid} · checked ${new Date(telemetry.generated_at).toLocaleTimeString()}`
                        : "waiting for backend telemetry"}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.05] pb-2 pt-3 font-mono text-[10px] text-text-muted">
              <span>
                elevyn.log Command Centre · real local data only · loopback backend{" "}
                {(process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000").replace(/^https?:\/\//, "")}
              </span>
              <span>
                Ctrl+K palette · Esc closes overlays · pause halts polling &amp; motion
              </span>
            </footer>
          </ContentArea>
        </PageWrapper>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={closePalette}
        onToggle={togglePalette}
        paused={paused}
        onRefresh={refreshAll}
        onTogglePause={togglePaused}
        onOpenNotifications={() => setNotificationsOpen(true)}
        onOpenApprovals={() => setApprovalsOpen(true)}
        models={allModels}
        activeModel={activeModel}
        onSelectModel={handlePaletteSelectModel}
      />

      <DetailDrawer
        target={drawer}
        onClose={closeDrawer}
        conversations={conversations}
        toolExecutions={toolExecutions}
      />

      <NotificationsDrawer
        open={notificationsOpen}
        onClose={closeNotifications}
        notifications={notifications}
        onOpenApprovals={() => setApprovalsOpen(true)}
        onRefresh={refreshAll}
      />

      <ApprovalsDrawer
        open={approvalsOpen}
        onClose={closeApprovals}
        approvals={approvals}
        error={approvalsError}
        loading={approvalsLoading}
        onDecision={handleApprovalDecision}
        onRefresh={refreshAll}
      />

      <TelegramBanner />
      <EducationalWarningPopup />
      <StartHereWizard />
      <BeginnerModeBanner onHelp={() => { /* TODO: open help panel */ }} />
    </div>
  );
}
