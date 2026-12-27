"use client";

import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import {
  ConversationSidebar,
  MessageArea,
  MessageComposer,
  ModelSelector,
} from "@/components/chat";
import { useConversation } from "@/hooks/use-conversation";
import { useSidebar } from "@/hooks/use-sidebar";
import { cn } from "@/lib/utils";

export default function ChatPage() {
  const { isCollapsed, isMobileOpen, toggleSidebar, openMobileSidebar, closeMobileSidebar } = useSidebar();
  const {
    conversations,
    activeConversation,
    activeConversationId,
    messages,
    isTyping,
    selectConversation,
    newConversation,
    sendMessage,
  } = useConversation();

  return (
    <div className="flex h-screen">
      <Sidebar
        isCollapsed={isCollapsed}
        toggleSidebar={toggleSidebar}
        activeSection="chat"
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
          sectionTitle={
            activeConversation?.title || "New Conversation"
          }
          sectionSubtitle="AI Workspace — Local chat interface"
          showConnection
          onMenuToggle={openMobileSidebar}
        />

        <div className="flex-1 flex min-w-0">
          {/* Conversation sidebar (always visible in chat view) */}
          <div className="hidden lg:flex flex-col border-r border-border bg-graphite/50 w-80">
            <ConversationSidebar
              conversations={conversations}
              activeId={activeConversationId || null}
              onSelect={selectConversation}
              onNew={newConversation}
            />
          </div>

          {/* Main chat area */}
          <PageWrapper className="flex-1 flex flex-col min-w-0">
            <ContentArea className="flex-1 flex flex-col min-w-0">
              <div className="flex-1 overflow-hidden flex flex-col">
                <MessageArea
                  messages={messages}
                  isTyping={isTyping}
                  error={
                    !activeConversationId
                      ? null
                      : "AI runtime not connected. Messages are stored locally. Phase 2 will enable Ollama integration."
                  }
                />
                <MessageComposer
                  onSend={sendMessage}
                  isDisabled={false}
                />
              </div>
            </ContentArea>

            {/* Model selector panel (right side, collapsible) */}
            <div className="hidden lg:flex flex-col w-72 border-l border-border bg-black-deep">
              <ModelSelector />
            </div>
          </PageWrapper>
        </div>
      </div>
    </div>
  );
}
