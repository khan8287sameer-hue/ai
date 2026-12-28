"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MessagesSquare, Terminal as TerminalIcon, X } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import {
  ConversationSidebar,
  MessageArea,
  MessageComposer,
  ModelSelector,
} from "@/components/chat";
import { useConversation } from "@/hooks/use-conversation";
import { useConversations } from "@/hooks/use-conversations";
import { useSidebar } from "@/hooks/use-sidebar";
import { getRuntimeStatus, getModels, RuntimeStatus } from "@/lib/api";
import { cn } from "@/lib/utils";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";

function readConversationIdFromUrl(): number | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("c");
  if (!raw) return null;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export default function ChatPage() {
  const router = useRouter();
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();

  const {
    conversations,
    loading: conversationsLoading,
    loadConversations,
    create: createConversation,
  } = useConversations();

  const {
    messages,
    isTyping,
    streamError,
    isLoadingMessages,
    selectConversation,
    newConversation,
    sendMessage,
    stop,
    clearError,
  } = useConversation();

  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(
    null
  );
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>("qwen3.5:4b");
  const [activeConversationId, setActiveConversationId] = useState<
    number | null
  >(null);
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [terminalOpen, setTerminalOpen] = useState(false);
  // Below the `lg` breakpoint the conversation list lives in a slide-over
  // drawer toggled from a compact toolbar.
  const [conversationsOpen, setConversationsOpen] = useState(false);

  const activeConversationIdRef = useRef<number | null>(null);

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    if (!conversationsOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConversationsOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [conversationsOpen]);

  const syncUrl = useCallback(
    (conversationId: number | null) => {
      const target =
        conversationId === null ? "/chat" : `/chat?c=${conversationId}`;
      router.replace(target, { scroll: false });
    },
    [router]
  );

  useEffect(() => {
    let mounted = true;

    getRuntimeStatus()
      .then((status) => {
        if (mounted) setRuntimeStatus(status);
      })
      .catch(() => {
        if (mounted) setRuntimeStatus(null);
      });

    getModels()
      .then((res) => {
        if (!mounted) return;
        const names = res.models.map((m) => m.name);
        setAvailableModels(names);
        setSelectedModel((prev) => {
          if (names.includes(prev)) return prev;
          if (res.default_model && names.includes(res.default_model)) {
            return res.default_model;
          }
          return names[0] || prev;
        });
      })
      .catch(() => {
        if (mounted) setAvailableModels([]);
      });

    const restoreFromUrl = async () => {
      const id = readConversationIdFromUrl();
      if (id === null || !mounted) return;
      setActiveConversationId(id);
      await selectConversation(id);
    };
    void restoreFromUrl();

    const handlePopState = () => {
      const id = readConversationIdFromUrl();
      if (id === activeConversationIdRef.current) return;
      if (id === null) {
        setActiveConversationId(null);
        newConversation();
      } else {
        setActiveConversationId(id);
        void selectConversation(id);
      }
      void loadConversations();
    };
    window.addEventListener("popstate", handlePopState);

    return () => {
      mounted = false;
      window.removeEventListener("popstate", handlePopState);
    };
  }, [loadConversations, newConversation, selectConversation]);

  const modelIsAvailable = availableModels.includes(selectedModel);
  const effectiveModel = modelIsAvailable && selectedModel
    ? selectedModel
    : availableModels[0] || "qwen3.5:4b";

  const handleSend = async (content: string) => {
    const trimmed = content.trim();
    if (!trimmed || isTyping || creatingConversation) return;

    let conversationId = activeConversationId;
    setCreateError(null);
    if (conversationId === null) {
      setCreatingConversation(true);
      try {
        const title =
          trimmed.length > 60 ? `${trimmed.slice(0, 57)}...` : trimmed;
        const conversation = await createConversation(title, effectiveModel);
        conversationId = conversation.id;
        setActiveConversationId(conversation.id);
        syncUrl(conversation.id);
      } catch (err) {
        setCreateError(
          err instanceof Error
            ? err.message
            : "Failed to create conversation"
        );
        setCreatingConversation(false);
        return;
      } finally {
        setCreatingConversation(false);
      }
    }

    await sendMessage(conversationId, trimmed, effectiveModel);
    void loadConversations();
  };

  const handleSelectConversation = (id: string) => {
    const conversationId = Number(id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) return;
    setActiveConversationId(conversationId);
    setConversationsOpen(false);
    syncUrl(conversationId);
    void selectConversation(conversationId);
  };

  const handleNewConversation = () => {
    setActiveConversationId(null);
    setConversationsOpen(false);
    syncUrl(null);
    newConversation();
  };

  const handleCopy = (content: string) => {
    navigator.clipboard?.writeText(content).catch(() => {
      // Clipboard may be unavailable in non-secure contexts.
    });
  };

  const activeConversation = conversations.find(
    (c) => c.id === activeConversationId
  );
  const tokenCount = messages.reduce(
    (acc, m) => acc + (m.content?.length || 0),
    0
  );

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
          "relative flex h-screen min-w-0 flex-1 flex-col overflow-hidden",
          isCollapsed ? "md:ml-16" : "md:ml-64"
        )}
      >
        <Header
          sectionTitle={
            activeConversation
              ? activeConversation.title
              : activeConversationId !== null
                ? "Conversation"
                : "New Conversation"
          }
          sectionSubtitle="AI Workspace — Local chat interface"
          showConnection
          onMenuToggle={openMobileSidebar}
        />

        <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {/* Conversation sidebar (desktop, lg and up) */}
          <div className="hidden w-80 shrink-0 flex-col border-r border-border bg-graphite/50 lg:flex">
            <ConversationSidebar
              conversations={conversations}
              activeId={
                activeConversationId !== null
                  ? String(activeConversationId)
                  : null
              }
              loading={conversationsLoading}
              runtimeConnected={runtimeStatus?.ollama_connected ?? false}
              onSelect={handleSelectConversation}
              onNew={handleNewConversation}
            />
          </div>

          {/* Main chat area */}
          <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {/* Compact toolbar below xl: conversation drawer toggle (< lg)
                and model picker (< xl where the side panel is hidden). */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-graphite/60 px-3 py-2 xl:hidden">
              <button
                type="button"
                onClick={() => setConversationsOpen((open) => !open)}
                aria-expanded={conversationsOpen}
                aria-controls="chat-conversations-drawer"
                data-testid="chat-conversations-toggle"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary lg:hidden"
              >
                {conversationsOpen ? (
                  <X className="h-3.5 w-3.5" />
                ) : (
                  <MessagesSquare className="h-3.5 w-3.5" />
                )}
                Conversations
                <span className="font-mono text-[10px] text-text-muted">
                  {conversations.length}
                </span>
              </button>
              <label className="ml-auto flex min-w-0 items-center gap-2 text-[10px] text-text-muted">
                <span className="shrink-0 uppercase tracking-wider">Model</span>
                <select
                  aria-label="Select model"
                  data-testid="chat-model-select"
                  value={effectiveModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  disabled={!availableModels.length || isTyping}
                  className="h-8 min-w-0 max-w-[200px] rounded-lg border border-border bg-black-deep px-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green disabled:opacity-50"
                >
                  {availableModels.length === 0 ? (
                    <option value={effectiveModel}>{effectiveModel}</option>
                  ) : (
                    availableModels.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))
                  )}
                </select>
              </label>
            </div>

            <div className="flex-1 min-h-0 overflow-hidden">
              <MessageArea
                messages={messages}
                isTyping={isTyping || creatingConversation}
                isLoading={isLoadingMessages}
                streamError={streamError ?? createError}
                onStop={stop}
                onCopy={handleCopy}
                onDismissError={() => {
                  clearError();
                  setCreateError(null);
                }}
              />
            </div>
            <MessageComposer
              onSend={handleSend}
              isDisabled={
                !modelIsAvailable ||
                !availableModels.length ||
                isTyping ||
                creatingConversation
              }
            />
            {/* Integrated terminal panel (collapsible) */}
            <div className="shrink-0 border-t border-border bg-graphite/60">
              <button
                type="button"
                onClick={() => setTerminalOpen((o) => !o)}
                aria-label={terminalOpen ? "Hide terminal" : "Show terminal"}
                className="flex w-full items-center gap-2 border-t border-border/50 bg-graphite/40 px-3 py-2 text-[10px] font-medium text-text-secondary hover:bg-graphite/60"
              >
                <span className={cn("h-3 w-3 shrink-0", terminalOpen ? "rotate-180" : "")}>
                  <TerminalIcon className="h-3 w-3" />
                </span>
                {terminalOpen ? "Hide terminal" : "Show terminal"}
              </button>
              {terminalOpen && (
                <div className="border-t border-border/50 bg-black-deep p-2">
                  <TerminalPanel title="Terminal" height="h-56" collapsible={false} />
                </div>
              )}
            </div>
          </main>

          {/* Conversation drawer (below lg) */}
          {conversationsOpen && (
            <>
              <div
                className="absolute inset-0 z-20 bg-black/60 backdrop-blur-sm lg:hidden"
                onClick={() => setConversationsOpen(false)}
                aria-hidden="true"
              />
              <div
                id="chat-conversations-drawer"
                data-testid="chat-conversations-drawer"
                className="absolute inset-y-0 left-0 z-30 flex w-80 max-w-[85%] flex-col border-r border-border bg-graphite shadow-xl lg:hidden"
              >
                <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                    Conversations
                  </span>
                  <button
                    type="button"
                    onClick={() => setConversationsOpen(false)}
                    aria-label="Close conversations"
                    className="rounded-md p-1.5 text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="min-h-0 flex-1">
                  <ConversationSidebar
                    conversations={conversations}
                    activeId={
                      activeConversationId !== null
                        ? String(activeConversationId)
                        : null
                    }
                    loading={conversationsLoading}
                    runtimeConnected={runtimeStatus?.ollama_connected ?? false}
                    onSelect={handleSelectConversation}
                    onNew={handleNewConversation}
                  />
                </div>
              </div>
            </>
          )}

          {/* Model selector panel */}
          <div className="hidden w-72 shrink-0 flex-col overflow-y-auto border-l border-border bg-black-deep xl:flex">
            <ModelSelector
              availableModels={availableModels}
              selectedModel={effectiveModel}
              runtimeConnected={runtimeStatus?.ollama_connected ?? false}
              onModelChange={setSelectedModel}
            />
            <div className="mt-4 border-t border-border bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-text-muted">
                <span>Context tokens</span>
                <span className="font-mono">{tokenCount}</span>
              </div>
              <div className="mt-1 h-1.5 w-full rounded-full bg-surface-hover">
                <div
                  className="h-1.5 rounded-full bg-neon-green"
                  style={{ width: Math.min(tokenCount / 4096, 1) * 100 }}
                ></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
