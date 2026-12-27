"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { PlaceholderScreen } from "@/components/common/placeholder-screen";
import { BarChart3 } from "lucide-react";
import { useSidebar } from "@/hooks/use-sidebar";
import { cn } from "@/lib/utils";

export default function SkillsPage() {
  const { isCollapsed, isMobileOpen, toggleSidebar, openMobileSidebar, closeMobileSidebar } = useSidebar();

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        activeSection="skills"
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
          sectionTitle="Skills"
          sectionSubtitle="Skills manager and capability registry"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper>
          <ContentArea>
            <PlaceholderScreen
              title="Skills"
              description="Skills manager for defining and registering AI capabilities. Skills are opt-in and approval-gated."
              phase={3}
              icon={BarChart3}
              actionLabel="Coming in Phase 3+"
              onAction={() => {}}
            />
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
