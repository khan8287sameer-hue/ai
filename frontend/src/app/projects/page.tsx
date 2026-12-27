"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { PlaceholderScreen } from "@/components/common/placeholder-screen";
import { ShieldAlert } from "lucide-react";
import { useSidebar } from "@/hooks/use-sidebar";
import { cn } from "@/lib/utils";

export default function ProjectsPage() {
  const { isCollapsed, toggleSidebar } = useSidebar();

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        activeSection="projects"
        setActiveSection={() => {}}
      />
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0 relative",
          isCollapsed ? "md:ml-16" : "md:ml-64"
        )}
      >
        <Header
          sectionTitle="Projects"
          sectionSubtitle="Project management and workspace organization"
          showConnection
        />
        <PageWrapper>
          <ContentArea>
            <PlaceholderScreen
              title="Projects"
              description="Organize your work into projects. Each project can have its own conversations, files, and context."
              phase={3}
              icon={ShieldAlert}
              actionLabel="Coming in Phase 3+"
              onAction={() => {}}
            />
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
