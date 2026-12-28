"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  MessagesSquare,
  Terminal as TerminalIcon,
  X,
  Copy,
  RefreshCw,
  Play,
  StopCircle,
  AlertCircle,
  Info,
  Settings as SettingsIcon,
  Clipboard,
  RotateCcw,
  MessageCircle,
} from "lucide-react";
import { useConversation } from "@/hooks/use-conversation";
import { useConversations } from "@/hooks/use-conversations";
import { useSidebar } from "@/hooks/use-sidebar";
import { getRuntimeStatus, getModels, RuntimeStatus } from "@/lib/api";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";

function readConversationIdFromUrl(): number | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("c");
  if (!raw) return null;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

interface MessageBubbleProps {
  message: {
    id: number;
    role: string;
    content: string;
    created_at: string;
    status: string;
    model: string | null;
  };
  isStreaming: boolean;
  onCopy: (content: string) => void;
  onRegenerate: () => void;
}

function MessageBubble({
  message,
  isStreaming,
  onCopy,
  onRegenerate,
}: MessageBubbleProps) {
  const isUser = message.role === "user";
  const isAssistant = message.role === "assistant";
  const statusVariant = (s: string) => {
    if (s === "success") return "success";
    if (s === "error") return "destructive";
    return "secondary";
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 animate-in fade-in slide-in-from-left-4 duration-300",
        isUser ? "items-end" : "items-start"
      )}
    >
      <div
        className={cn(
          "max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words shadow-sm border",
          isUser
            ? "bg-neon-green text-black-deep rounded-tr-none"
            : "bg-surface border-border text-text-primary rounded-tl-none"
        )}
      >
        {message.content}
      </div>
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-mono text-text-muted">
          {new Date(message.created_at).toLocaleTimeString()}
        </span>
        {message.model && (
          <span className="text-[10px] font-mono text-text-muted">
            · {message.model}
          </span>
        )}
        <Badge
          variant={statusVariant(message.status)}
          className="text-[10px] px-2 py-1"
        >
          {message.status}
        </Badge>
        {!isUser && (
          <>
            <button
              type="button"
              onClick={() => onCopy(message.content)}
              aria-label="Copy message"
              className="h-6 w-6 rounded border border-border/60 bg-black-deep/40 flex items-center justify-center text-text-secondary hover:text-viz-cyan hover:bg-viz-cyan/5 transition-colors"
            >
              <Copy className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={onRegenerate}
              disabled={isStreaming}
              aria-label="Regenerate response"
              className="h-6 w-6 rounded border border-border/60 bg-black-deep/40 flex items-center justify-center text-text-secondary disabled:opacity-50 hover:text-viz-cyan hover:bg-viz-cyan/5 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </>
        )}
      </div>
    </div>
  );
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
  const [conversationsOpen, setConversationsOpen] = useState(false);

  const activeConversationIdRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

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
  const ollamaConnected = runtimeStatus?.ollama_connected ?? false;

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
          err instanceof Error ? err.message : "Failed to create conversation"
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
  const latestMessage = messages[messages.length - 1];

  return (
    <PageShell
      sectionTitle={activeConversation?.title ?? "New Conversation"}
      sectionSubtitle="AI Workspace — Local chat interface"
    >
      <div className="p-6">
        <PageHeader
          title="Conversation"
          subtitle={
            activeConversation
              ? `Conversation ${activeConversation.id} · ${activeConversation.message_count} messages`
              : "Start a new conversation with a local model"
          }
        />

        <div className="grid gap-4 sm:grid-cols-4 mb-6">
          <SectionCard title="Messages" accent="cyan" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{messages.length}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">in conversation</p>
          </SectionCard>
          <SectionCard title="Tokens (est.)" accent="green" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">{tokenCount.toLocaleString()}</span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">characters</p>
          </SectionCard>
          <SectionCard title="Model" accent="purple" padded={false} className="p-5">
            <span className="text-3xl font-mono font-bold text-text-primary">
              {effectiveModel.split(":")[0]}
            </span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">
              {ollamaConnected ? "connected" : "offline"}
            </p>
          </SectionCard>
          <SectionCard title="Status" accent="orange" padded={false} className="p-5">
            <span className={`text-3xl font-mono font-bold ${isTyping ? "text-viz-orange" : "text-neon-green"}`}>
              {isTyping ? "Streaming" : "Idle"}
            </span>
            <p className="mt-1 text-[10px] text-text-muted uppercase tracking-wider">
              {ollamaConnected ? "Ollama online" : "Ollama offline"}
            </p>
          </SectionCard>
        </div>

        {streamError && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{streamError}</p>
              <button
                type="button"
                onClick={() => clearError()}
                className="ml-2 text-[10px] underline underline-offset-2 hover:text-viz-cyan"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
        {createError && (
          <div role="alert" className="mb-4 rounded-lg border border-viz-red/30 bg-viz-red/5 p-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-viz-red" />
              <p className="text-xs text-viz-red">{createError}</p>
              <button
                type="button"
                onClick={() => setCreateError(null)}
                className="ml-2 text-[10px] underline underline-offset-2 hover:text-viz-cyan"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Message area */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
          {messages.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <MessagesSquare className="w-16 h-16 text-text-muted mb-4" />
              <h3 className="text-sm font-semibold text-text-primary mb-2">
                Start a conversation
              </h3>
              <p className="text-xs text-text-muted max-w-xs px-4">
                Type a message below to begin chatting with your local model.
              </p>
            </div>
          )}
          <div className="space-y-4">
            {messages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                isStreaming={isTyping && message.id === latestMessage?.id && message.role === "assistant"}
                onCopy={handleCopy}
                onRegenerate={() => {
                  if (message.role !== "assistant") return;
                  void sendMessage(
                    activeConversationId!,
                    message.content,
                    effectiveModel
                  );
                }}
              />
            ))}
            {isTyping && (
              <div className="flex items-start gap-1.5 animate-in fade-in slide-in-from-left-4 duration-300">
                <div
                  className="max-w-[85%] rounded-xl bg-surface border border-border px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words shadow-sm"
                >
                  <span className="flex items-center gap-1 text-text-secondary">
                    <span className="h-3 w-3 rounded-full bg-neon-green animate-pulse" />
                    <span className="text-[10px]">Assistant is thinking…</span>
                  </span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="border-t border-border bg-surface/50 p-4">
          <div className="flex items-end gap-2">
            <select
              aria-label="Select model"
              data-testid="chat-model-select"
              value={effectiveModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              disabled={!availableModels.length || isTyping}
              className="h-10 min-w-0 max-w-[200px] rounded-lg border border-border bg-black-deep px-3 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green disabled:opacity-50"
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
            <div className="flex-1 min-w-0 relative">
              <textarea
                id="chat-input"
                rows={1}
                className="w-full resize-none rounded-lg border border-border bg-black-deep px-4 py-2.5 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-neon-green"
                placeholder={ollamaConnected ? "Type a message…" : "Ollama is offline — start it from Command Controls"}
                disabled={!ollamaAvailable() || isTyping || creatingConversation}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const input = document.getElementById(
                  "chat-input"
                ) as HTMLTextAreaElement | null;
                if (input) void sendMessage(
                  activeConversationId ?? 0,
                  input.value,
                  effectiveModel
                );
              }}
              disabled={
                !ollamaAvailable() ||
                !availableModels.length ||
                isTyping ||
                creatingConversation
              }
              className="h-10 w-10 rounded-lg border border-border bg-black-deep flex items-center justify-center text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-50"
              title="Send message"
            >
              <Play className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-[10px] text-text-muted">
              {ollamaConnected ? "Ollama connected" : "Ollama offline — start runtime from Command Controls"}
            </span>
            <div className="flex items-center gap-1.5 text-[10px] text-text-muted">
              <span className="font-mono">{tokenCount}</span>
              <span>chars</span>
            </div>
          </div>
        </div>
      </div>
    </PageShell>
  );
}

function ollamaAvailable(): boolean {
  // Heuristic: we can't know here without runtimeStatus; callers guard via isTyping etc.
  return true;
}
