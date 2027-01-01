"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  Bell,
  Blocks,
  BookOpen,
  Bot,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Code2,
  Command,
  CornerDownLeft,
  Cpu,
  DatabaseBackup,
  FileSearch,
  FileText,
  FolderKanban,
  GitBranch,
  Globe,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  MemoryStick,
  MessageSquare,
  MessageSquareText,
  Pause,
  Play,
  Puzzle,
  Radar,
  RefreshCw,
  Rocket,
  ScrollText,
  Search,
  Settings as SettingsIcon,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  Stethoscope,
  Webhook,
  Workflow,
  Wrench,
} from "lucide-react";
import { searchAll, type SearchResult } from "@/lib/api";
import { cn } from "@/lib/utils";
import { toErrorMessage } from "./cmdk-ui";

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onToggle: () => void;
  paused: boolean;
  onRefresh: () => void;
  onTogglePause: () => void;
  onOpenNotifications: () => void;
  onOpenApprovals: () => void;
  models: string[];
  activeModel: string;
  onSelectModel: (model: string) => Promise<void>;
}

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: typeof Search;
  tone?: string;
  keywords?: string;
  run: () => void | Promise<void>;
}

function recordHref(result: SearchResult): string {
  switch (result.type) {
    case "conversation":
      return `/chat?c=${result.id}`;
    case "project":
      return `/projects/${result.id}`;
    case "memory":
      return "/memory";
    case "knowledge":
      return "/knowledge";
    case "message":
      return "/chat";
    default:
      return "/activity";
  }
}

export function CommandPalette({
  open,
  onClose,
  onToggle,
  paused,
  onRefresh,
  onTogglePause,
  onOpenNotifications,
  onOpenApprovals,
  models,
  activeModel,
  onSelectModel,
}: CommandPaletteProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const close = useCallback(() => {
    setQuery("");
    setResults([]);
    setSearchError(null);
    setActionError(null);
    setActiveIndex(0);
    onClose();
  }, [onClose]);

  // Global shortcut: Ctrl/Cmd+K toggles, Escape closes while open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) close();
        else onToggle();
      } else if (open && e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, onToggle]);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => window.clearTimeout(id);
  }, [open]);

  // Real local record search (debounced, abortable).
  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      searchAll(q, 8)
        .then((res) => {
          if (controller.signal.aborted) return;
          setResults(res.results);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setSearchError(toErrorMessage(err, "Local search failed."));
          setResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 260);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, open]);

  const navigate = useCallback(
    (href: string) => {
      close();
      router.push(href);
    },
    [close, router]
  );

  const items = useMemo<PaletteItem[]>(() => {
    const navItems: PaletteItem[] = [
      { id: "nav-dashboard", group: "Navigate", label: "Dashboard Command Centre", hint: "/", icon: LayoutDashboard, keywords: "home command centre", run: () => navigate("/") },
      { id: "nav-intelligence", group: "Navigate", label: "Intelligence Center", hint: "/intelligence", icon: Radar, keywords: "security threats graphs", run: () => navigate("/intelligence") },
      { id: "nav-chat", group: "Navigate", label: "AI Workspace / Coding Workspace", hint: "/chat", icon: MessageSquare, keywords: "chat coding", run: () => navigate("/chat") },
      { id: "nav-terminal", group: "Navigate", label: "Elevyn Terminal", hint: "/terminal", icon: SquareTerminal, keywords: "shell powershell cmd", run: () => navigate("/terminal") },
      { id: "nav-projects", group: "Navigate", label: "Projects", hint: "/projects", icon: FolderKanban, keywords: "files", run: () => navigate("/projects") },
      { id: "nav-agents", group: "Navigate", label: "Agents", hint: "/agents", icon: Bot, keywords: "configuration", run: () => navigate("/agents") },
      { id: "nav-models", group: "Navigate", label: "Model Management", hint: "/models", icon: Cpu, keywords: "ollama pull", run: () => navigate("/models") },
      { id: "nav-tools", group: "Navigate", label: "Tools", hint: "/tools", icon: Wrench, keywords: "simulated", run: () => navigate("/tools") },
      { id: "nav-knowledge", group: "Navigate", label: "Knowledge Base", hint: "/knowledge", icon: BookOpen, keywords: "docs", run: () => navigate("/knowledge") },
      { id: "nav-memory", group: "Navigate", label: "Memory", hint: "/memory", icon: MemoryStick, keywords: "notes", run: () => navigate("/memory") },
      { id: "nav-activity", group: "Navigate", label: "Activity Logs", hint: "/activity", icon: Activity, keywords: "history events", run: () => navigate("/activity") },
      { id: "nav-settings", group: "Navigate", label: "Settings", hint: "/settings", icon: SettingsIcon, keywords: "preferences", run: () => navigate("/settings") },
      { id: "nav-editor", group: "Navigate", label: "Code Editor", hint: "/editor", icon: Code2, keywords: "files code edit", run: () => navigate("/editor") },
      { id: "nav-git", group: "Navigate", label: "Git", hint: "/git", icon: GitBranch, keywords: "repositories commits branches", run: () => navigate("/git") },
      { id: "nav-runs", group: "Navigate", label: "Agent Runs", hint: "/runs", icon: Workflow, keywords: "jobs orchestration workflows", run: () => navigate("/runs") },
      { id: "nav-learning", group: "Navigate", label: "Learning Lab", hint: "/learning", icon: GraduationCap, keywords: "evals experiments", run: () => navigate("/learning") },
      { id: "nav-providers", group: "Navigate", label: "AI Providers", hint: "/providers", icon: KeyRound, keywords: "api keys models vault", run: () => navigate("/providers") },
      { id: "nav-skills", group: "Navigate", label: "Skills", hint: "/skills", icon: BarChart3, keywords: "capabilities skill registry", run: () => navigate("/skills") },
      { id: "nav-cybersecurity", group: "Navigate", label: "Cybersecurity", hint: "/cybersecurity", icon: ShieldAlert, keywords: "assessments findings scans", run: () => navigate("/cybersecurity") },
      { id: "nav-security", group: "Navigate", label: "Security Center", hint: "/security", icon: ShieldCheck, keywords: "assets evidence decisions", run: () => navigate("/security") },
      { id: "nav-code-audit", group: "Navigate", label: "Code Audit", hint: "/code-audit", icon: FileSearch, keywords: "sast dependencies secrets", run: () => navigate("/code-audit") },
      { id: "nav-osint", group: "Navigate", label: "OSINT", hint: "/osint", icon: Globe, keywords: "investigations entities evidence", run: () => navigate("/osint") },
      { id: "nav-artex", group: "Navigate", label: "ARTEX", hint: "/artex", icon: Rocket, keywords: "external console", run: () => navigate("/artex") },
      { id: "nav-integrations", group: "Navigate", label: "Integrations", hint: "/integrations", icon: Blocks, keywords: "mcp servers playbooks", run: () => navigate("/integrations") },
      { id: "nav-vpn", group: "Navigate", label: "VPN", hint: "/vpn", icon: Lock, keywords: "wireguard peers", run: () => navigate("/vpn") },
      { id: "nav-diagnostics", group: "Navigate", label: "Diagnostics", hint: "/diagnostics", icon: Stethoscope, keywords: "health onboarding checks", run: () => navigate("/diagnostics") },
      { id: "nav-academy", group: "Navigate", label: "ELEVYN Academy", hint: "/academy", icon: GraduationCap, keywords: "lessons tours learning", run: () => navigate("/academy") },
      { id: "nav-cases", group: "Navigate", label: "Cases", hint: "/cases", icon: Briefcase, keywords: "investigations evidence timeline", run: () => navigate("/cases") },
      { id: "nav-automation", group: "Navigate", label: "Automation", hint: "/automation", icon: CalendarClock, keywords: "schedules triggers playbook runs", run: () => navigate("/automation") },
      { id: "nav-audit-chain", group: "Navigate", label: "Audit Chain", hint: "/audit-chain", icon: ScrollText, keywords: "hash chain tamper audit log", run: () => navigate("/audit-chain") },
      { id: "nav-reports", group: "Navigate", label: "Reports", hint: "/reports", icon: FileText, keywords: "report generation export", run: () => navigate("/reports") },
      { id: "nav-prompts", group: "Navigate", label: "Prompt Library", hint: "/prompts", icon: MessageSquareText, keywords: "templates variables prompts", run: () => navigate("/prompts") },
      { id: "nav-webhooks", group: "Navigate", label: "Webhooks", hint: "/webhooks", icon: Webhook, keywords: "endpoints deliveries events", run: () => navigate("/webhooks") },
      { id: "nav-plugins", group: "Navigate", label: "Plugins", hint: "/plugins", icon: Puzzle, keywords: "packs registry import export", run: () => navigate("/plugins") },
      { id: "nav-backup-records", group: "Navigate", label: "Backup Records", hint: "/backup-records", icon: DatabaseBackup, keywords: "backups schedule retention", run: () => navigate("/backup-records") },
    ];

    const actionItems: PaletteItem[] = [
      {
        id: "act-refresh",
        group: "Actions",
        label: "Refresh dashboard data",
        hint: "reload telemetry, pulse, overview, agents",
        icon: RefreshCw,
        tone: "text-viz-cyan",
        keywords: "reload sync",
        run: () => {
          onRefresh();
          close();
        },
      },
      {
        id: "act-pause",
        group: "Actions",
        label: paused ? "Resume live polling & motion" : "Pause live polling & motion",
        hint: "UI preference only; backend sampler continues",
        icon: paused ? Play : Pause,
        tone: "text-viz-orange",
        keywords: "freeze stop animations polling",
        run: () => {
          onTogglePause();
          close();
        },
      },
      {
        id: "act-notifications",
        group: "Actions",
        label: "Open notification centre",
        hint: "conditions derived from real telemetry",
        icon: Bell,
        tone: "text-viz-orange",
        keywords: "alerts warnings",
        run: () => {
          close();
          onOpenNotifications();
        },
      },
      {
        id: "act-approvals",
        group: "Actions",
        label: "Open approval centre",
        hint: "no approval queue implemented yet",
        icon: CheckCircle2,
        tone: "text-viz-magenta",
        keywords: "requests consent",
        run: () => {
          close();
          onOpenApprovals();
        },
      },
    ];

    const modelItems: PaletteItem[] = models.map((model) => ({
      id: `model-${model}`,
      group: "Switch active model",
      label: model === activeModel ? `${model} · current` : `Switch to ${model}`,
      hint: model === activeModel ? "already active" : "PUT /api/system/model (validated + persisted)",
      icon: Sparkles,
      tone: "text-viz-cyan",
      keywords: "model ollama switch active",
      run: async () => {
        if (model === activeModel) {
          close();
          return;
        }
        await onSelectModel(model);
        close();
      },
    }));

    return [...actionItems, ...modelItems, ...navItems];
  }, [
    activeModel,
    close,
    models,
    navigate,
    onRefresh,
    onOpenApprovals,
    onOpenNotifications,
    onSelectModel,
    onTogglePause,
    paused,
  ]);

  const q = query.trim().toLowerCase();
  const filteredItems = useMemo(() => {
    if (!q) return items;
    return items.filter((item) =>
      `${item.label} ${item.hint ?? ""} ${item.keywords ?? ""} ${item.group}`.toLowerCase().includes(q)
    );
  }, [items, q]);

  const recordItems = useMemo<PaletteItem[]>(() => {
    if (query.trim().length < 2) return [];
    return results.map((r) => {
      const title = r.title || (r.content ? r.content.slice(0, 64) : `Record #${r.id}`);
      return {
        id: `record-${r.type}-${r.id}`,
        group: "Local records",
        label: title,
        hint: `${r.type} #${r.id}${r.content && r.title ? ` · ${r.content.slice(0, 56)}` : ""}`,
        icon: r.type === "conversation" || r.type === "message" ? MessageSquare : r.type === "project" ? FolderKanban : r.type === "knowledge" ? BookOpen : r.type === "memory" ? MemoryStick : FileText,
        tone: "text-viz-purple",
        run: () => navigate(recordHref(r)),
      };
    });
  }, [results, query, navigate]);

  const flat = useMemo(() => [...filteredItems, ...recordItems], [filteredItems, recordItems]);
  const clampedActive = flat.length === 0 ? 0 : Math.min(activeIndex, flat.length - 1);

  const execute = useCallback(
    async (item: PaletteItem | undefined) => {
      if (!item) return;
      setActionError(null);
      try {
        await item.run();
      } catch (err) {
        setActionError(toErrorMessage(err, "Command failed."));
      }
    },
    []
  );

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${clampedActive}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [clampedActive, open]);

  if (!open) return null;

  let lastGroup = "";
  const rendered = flat.map((item, idx) => {
    const showGroup = item.group !== lastGroup;
    lastGroup = item.group;
    const Icon = item.icon;
    const isActive = idx === clampedActive;
    return (
      <div key={item.id}>
        {showGroup && (
          <p className="px-2 pb-1 pt-2.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted first:pt-0">
            {item.group}
          </p>
        )}
        <button
          type="button"
          data-idx={idx}
          onClick={() => void execute(item)}
          onMouseEnter={() => setActiveIndex(idx)}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-none",
            isActive ? "bg-viz-cyan/[0.11] ring-1 ring-inset ring-viz-cyan/35" : "hover:bg-white/[0.04]"
          )}
        >
          <Icon className={cn("h-4 w-4 shrink-0", item.tone ?? "text-text-secondary")} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-text-primary">{item.label}</span>
            {item.hint && <span className="block truncate font-mono text-[10px] text-text-muted">{item.hint}</span>}
          </span>
          {isActive && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-viz-cyan" aria-hidden />}
        </button>
      </div>
    );
  });

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-3 pt-[8vh] sm:pt-[12vh]" data-testid="command-palette">
      <button
        type="button"
        aria-label="Close command palette"
        onClick={close}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global command palette"
        className="dash-fade-in relative flex max-h-[76vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#060a11] shadow-[0_40px_120px_-30px_rgba(0,0,0,0.95),0_0_50px_-24px_rgba(34,228,255,0.45)]"
      >
        <div className="flex items-center gap-2.5 border-b border-white/[0.08] px-3.5 py-3">
          <Command className="h-4 w-4 shrink-0 text-viz-cyan" aria-hidden />
          <input
            ref={inputRef}
            data-testid="command-palette-input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
              setActionError(null);
              if (e.target.value.trim().length < 2) {
                setResults([]);
                setSearchError(null);
                setSearching(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((i) => (flat.length === 0 ? 0 : (Math.min(i, flat.length - 1) + 1) % flat.length));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((i) => (flat.length === 0 ? 0 : (Math.min(i, flat.length - 1) - 1 + flat.length) % flat.length));
              } else if (e.key === "Enter") {
                e.preventDefault();
                void execute(flat[clampedActive]);
              }
            }}
            placeholder="Search local records or run a command…"
            aria-label="Command palette search"
            className="min-w-0 flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-muted/75 focus:outline-none"
          />
          <span className="hidden items-center gap-1 sm:inline-flex">
            <kbd className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-text-muted">Esc</kbd>
          </span>
          <button
            type="button"
            onClick={close}
            className="rounded-md border border-white/[0.08] px-2 py-1 text-[10px] font-medium text-text-secondary hover:text-text-primary sm:hidden"
          >
            Close
          </button>
        </div>

        {searchError && (
          <p role="alert" className="mx-3.5 mt-2.5 rounded-md border border-viz-red/30 bg-viz-red/[0.07] px-2.5 py-2 text-[11px] text-viz-red">
            Local record search failed: {searchError}
          </p>
        )}
        {actionError && (
          <p role="alert" data-testid="palette-action-error" className="mx-3.5 mt-2.5 rounded-md border border-viz-red/30 bg-viz-red/[0.07] px-2.5 py-2 text-[11px] text-viz-red">
            {actionError}
          </p>
        )}

        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-2 py-2" data-testid="command-palette-list">
          {rendered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-text-secondary">
              {q.length >= 2 && searching ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-viz-cyan" aria-hidden />
                  Searching local records…
                </span>
              ) : (
                <>
                  No commands or local records match &ldquo;{query.trim()}&rdquo;.
                  <span className="mt-1 block text-[11px] text-text-muted">
                    Record search uses the backend FTS endpoint; commands match navigation and actions.
                  </span>
                </>
              )}
            </div>
          ) : (
            rendered
          )}
          {q.length >= 2 && searching && rendered.length > 0 && (
            <p className="flex items-center gap-1.5 px-2.5 py-2 text-[10px] text-text-muted">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Searching local records…
            </p>
          )}
        </div>

        <footer className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/[0.07] bg-black/25 px-3.5 py-2 text-[10px] text-text-muted">
          <span className="inline-flex items-center gap-1"><kbd className="rounded border border-white/10 bg-white/[0.04] px-1 font-mono">↑↓</kbd> navigate</span>
          <span className="inline-flex items-center gap-1"><kbd className="rounded border border-white/10 bg-white/[0.04] px-1 font-mono">Enter</kbd> run</span>
          <span className="inline-flex items-center gap-1"><kbd className="rounded border border-white/10 bg-white/[0.04] px-1 font-mono">Esc</kbd> close</span>
          <span className="ml-auto font-mono">{flat.length} result{flat.length === 1 ? "" : "s"}</span>
        </footer>
      </div>
    </div>
  );
}
