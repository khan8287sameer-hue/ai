"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { CommandDeck } from "@/components/dashboard/command-deck";
import { SystemOverview } from "@/components/dashboard/system-overview";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { RecentConversations } from "@/components/dashboard/recent-conversations";
import { ConnectionIndicator } from "@/components/common/connection-indicator";
import { useSidebar } from "@/hooks/use-sidebar";
import { useEffect, useState } from "react";
import {
  getRuntimeStatus,
  getConversations,
  getActivity,
  RuntimeStatus,
  Conversation,
  ActivityEvent,
} from "@/lib/api";
import { cn } from "@/lib/utils";

export default function HomePage() {
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [activityLoading, setActivityLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    getRuntimeStatus()
      .then((status) => {
        if (mounted) setRuntimeStatus(status);
      })
      .catch(() => {
        if (mounted) setRuntimeStatus(null);
      });

    getConversations(undefined, false, 5, 0)
      .then((res) => {
        if (mounted) setConversations(res.conversations);
      })
      .catch(() => {
        if (mounted) setConversations([]);
      });

    getActivity(undefined, 5)
      .then((res) => {
        if (mounted) setActivity(res.events);
      })
      .catch(() => {
        if (mounted) setActivity([]);
      })
      .finally(() => {
        if (mounted) setActivityLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className="flex h-screen overflow-hidden">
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
          sectionSubtitle="System overview and status"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper className="min-h-0 flex-1">
          <ContentArea className="space-y-6">
            <CommandDeck />
            <SystemOverview runtimeStatus={runtimeStatus} />
            <QuickActions />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="grid grid-cols-1 gap-6 lg:col-span-9 xl:grid-cols-2">
                <RecentActivity events={activity} loading={activityLoading} />
                <RecentConversations conversations={conversations} />
              </div>
              <div className="space-y-6 lg:col-span-3">
                <div className="rounded-lg border border-border bg-graphite p-6">
                  <h3 className="mb-4 text-sm font-semibold text-text-primary">
                    Connection Status
                  </h3>
                  <ConnectionIndicator
                    ollamaConnected={runtimeStatus?.ollama_connected ?? false}
                    currentModel={runtimeStatus?.current_model ?? null}
                  />
                </div>
              </div>
            </div>
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
