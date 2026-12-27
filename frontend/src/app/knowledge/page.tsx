"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { PlaceholderScreen } from "@/components/common/placeholder-screen";
import { BookOpen } from "lucide-react";
import { useSidebar } from "@/hooks/use-sidebar";

export default function KnowledgePage() {
  const { isCollapsed, toggleSidebar } = useSidebar();

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        activeSection="knowledge"
        setActiveSection={() => {}}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <Header
          sectionTitle="Knowledge Base"
          sectionSubtitle="Document and knowledge management"
          showConnection
        />
        <PageWrapper>
          <ContentArea>
            <PlaceholderScreen
              title="Knowledge Base"
              description="Store and manage documents and knowledge for RAG-enabled workflows. RAG integration planned for future phases."
              phase={3}
              icon={BookOpen}
              actionLabel="Coming in Phase 3+"
              onAction={() => {}}
            />
          </ContentArea>
        </PageWrapper>
      </div>
    </div>
  );
}
