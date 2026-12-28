"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useSidebar } from "@/hooks/use-sidebar";
import { IntelligenceCenter } from "@/components/visualizations/intelligence-center";
import { cn } from "@/lib/utils";

export default function IntelligencePage() {
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();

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
          sectionTitle="Intelligence Center"
          sectionSubtitle="Holographic command center for live workspace intelligence"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper className="min-h-0 flex-1">
          <ContentArea className="space-y-5">
            <IntelligenceCenter />
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
