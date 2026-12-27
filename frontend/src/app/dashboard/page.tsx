"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { SystemOverview } from "@/components/dashboard/system-overview";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { RecentConversations } from "@/components/dashboard/recent-conversations";
import { ConnectionIndicator } from "@/components/common/connection-indicator";
import { useSidebar } from "@/hooks/use-sidebar";
import { useEffect, useState } from "react";
import { getRuntimeStatus, getConversations, RuntimeStatus, Conversation } from "@/lib/api";
import { cn } from "@/lib/utils";

export default function DashboardPage() {
  const { isCollapsed, isMobileOpen, toggleSidebar, openMobileSidebar, closeMobileSidebar } = useSidebar();
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [projectsCount, setProjectsCount] = useState(0);

  useEffect(() => {
    const mounted = true;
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
  }, []);

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        activeSection="dashboard"
        setActiveSection={() => {}}
        isMobileOpen={isMobileOpen}
        onMobileClose={closeMobileSidebar}
      />
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0 relative",
          isCollapsed ? "md:ml-16" : "md:ml-64"
        )}
      >
        <Header
          sectionTitle="Dashboard"
          sectionSubtitle="System overview and status"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper>
          <ContentArea className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-9 space-y-6">
              <SystemOverview runtimeStatus={runtimeStatus} />
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <RecentActivity />
                <RecentConversations conversations={conversations} />
              </div>
            </div>
            <div className="lg:col-span-3 space-y-6">
              <QuickActions />
              <div className="p-6 rounded-lg border border-border bg-graphite">
                <h3 className="text-sm font-semibold text-text-primary mb-4">
                  Connection Status
                </h3>
                <ConnectionIndicator
                  ollamaConnected={runtimeStatus?.ollama_connected ?? false}
                  currentModel={runtimeStatus?.current_model ?? null}
                />
              </div>
            </div>
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
