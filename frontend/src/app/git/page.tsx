"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ElementType,
} from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleDot,
  CloudDownload,
  Download,
  ExternalLink,
  FileDiff,
  FolderGit2,
  GitBranch,
  History,
  Info,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Settings2,
  Upload,
  X,
} from "lucide-react";
import { PageWrapper, ContentArea } from "@/components/layout/page-wrapper";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { useSidebar } from "@/hooks/use-sidebar";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  abortGitMerge,
  checkoutGitBranch,
  commitGitChanges,
  createGitBranch,
  deleteGitBranch,
  discardGitFiles,
  fetchGitRepository,
  getGitBranches,
  getGitCommitDetail,
  getGitCommits,
  getGitDiff,
  getGitRepositories,
  getGitRepository,
  getGitWorkspaceStatus,
  pullGitRepository,
  pushGitRepository,
  stageGitFiles,
  unstageGitFiles,
  type GitAuthStatus,
  type GitBranchList,
  type GitCommitDetail,
  type GitCommitList,
  type GitDiff,
  type GitDiffScope,
  type GitRepositoryDetail,
  type GitRepositoryEntry,
  type GitStatus,
  type GitWorkspaceStatus,
} from "@/lib/api";
import { RepoList } from "@/components/git/repo-list";
import { ChangesTab } from "@/components/git/changes-tab";
import { HistoryTab } from "@/components/git/history-tab";
import { BranchesTab } from "@/components/git/branches-tab";
import {
  AddRepositoryDialog,
  GitHubAuthDialog,
  ManageRepoDialog,
} from "@/components/git/git-dialogs";
import { Notice, type NoticeKind } from "@/components/git/notice";
import {
  formatGitDate,
  getErrorMessage,
  providerLabel,
} from "@/components/git/utils";

const PAGE_SIZE = 30;

type TabId = "changes" | "history" | "branches";
type DialogKind = "add" | "auth" | "manage" | null;
type PullStrategy = "ff-only" | "merge";

interface NoticeState {
  id: number;
  kind: NoticeKind;
  message: string;
}

const TABS: Array<{ id: TabId; label: string; icon: ElementType }> = [
  { id: "changes", label: "Changes", icon: FileDiff },
  { id: "history", label: "History", icon: History },
  { id: "branches", label: "Branches", icon: GitBranch },
];

const FALLBACK_AUTH: GitAuthStatus = {
  configured: false,
  host: "github.com",
  username: "x-access-token",
  updated_at: null,
};

function updateRepoQuery(repoId: number | null) {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (repoId === null) {
      url.searchParams.delete("repo");
    } else {
      url.searchParams.set("repo", String(repoId));
    }
    window.history.replaceState(
      null,
      "",
      `${url.pathname}${url.search}${url.hash}`
    );
  } catch {
    // URL syncing is best-effort (e.g., restricted history environments).
  }
}

function isGithubRemote(url: string): boolean {
  return /^https:\/\/github\.com\//i.test(url);
}

export default function GitPage() {
  const {
    isCollapsed,
    isMobileOpen,
    toggleSidebar,
    openMobileSidebar,
    closeMobileSidebar,
  } = useSidebar();

  // Workspace + repository data
  const [workspace, setWorkspace] = useState<GitWorkspaceStatus | null>(null);
  const [repos, setRepos] = useState<GitRepositoryEntry[]>([]);
  const [reposLoading, setReposLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<GitRepositoryDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  // Repository view state
  const [activeTab, setActiveTab] = useState<TabId>("changes");
  const [history, setHistory] = useState<GitCommitList | null>(null);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [branches, setBranches] = useState<GitBranchList | null>(null);
  const [selectedCommit, setSelectedCommit] =
    useState<GitCommitDetail | null>(null);
  const [commitDetailLoading, setCommitDetailLoading] = useState(false);
  const [diffTarget, setDiffTarget] = useState<{
    path: string;
    scope: GitDiffScope;
  } | null>(null);
  const [diff, setDiff] = useState<GitDiff | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);

  // Actions + dialogs
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [pullStrategy, setPullStrategy] = useState<PullStrategy>("ff-only");
  const [dialog, setDialog] = useState<DialogKind>(null);

  // Refs for race-free async handlers
  const selectionRef = useRef<number | null>(null);
  const busyRef = useRef<string | null>(null);
  const diffTargetRef = useRef<{ path: string; scope: GitDiffScope } | null>(
    null
  );
  const diffReqRef = useRef(0);
  const commitReqRef = useRef(0);
  const noticeSeqRef = useRef(0);

  const showNotice = useCallback((kind: NoticeKind, message: string) => {
    noticeSeqRef.current += 1;
    setNotice({ id: noticeSeqRef.current, kind, message });
  }, []);

  // -------------------------------------------------------------------------
  // Diff loading
  // -------------------------------------------------------------------------

  const loadDiff = useCallback(
    async (repoId: number, path: string, scope: GitDiffScope) => {
      const target = { path, scope };
      diffTargetRef.current = target;
      setDiffTarget(target);
      const req = ++diffReqRef.current;
      setDiffLoading(true);
      try {
        const result = await getGitDiff(repoId, path, scope);
        if (diffReqRef.current !== req || selectionRef.current !== repoId) {
          return;
        }
        setDiff(result);
      } catch (err) {
        if (diffReqRef.current !== req || selectionRef.current !== repoId) {
          return;
        }
        setDiff(null);
        showNotice("error", getErrorMessage(err, "Unable to load diff."));
      } finally {
        if (diffReqRef.current === req) setDiffLoading(false);
      }
    },
    [showNotice]
  );

  const reconcileDiff = useCallback(
    async (repoId: number, status: GitStatus) => {
      const target = diffTargetRef.current;
      if (!target) return;
      const hasStaged = status.staged.some((f) => f.path === target.path);
      const hasUnstaged = status.unstaged.some((f) => f.path === target.path);
      const hasUntracked = status.untracked.some((f) => f.path === target.path);
      const hasConflict = status.conflicted.some((f) => f.path === target.path);
      let next: GitDiffScope | null = null;
      if (target.scope === "staged" && hasStaged) next = "staged";
      else if (target.scope === "unstaged" && (hasUnstaged || hasConflict))
        next = "unstaged";
      else if (target.scope === "untracked" && hasUntracked) next = "untracked";
      else if (hasStaged) next = "staged";
      else if (hasUnstaged || hasConflict) next = "unstaged";
      else if (hasUntracked) next = "untracked";

      if (!next) {
        diffReqRef.current += 1;
        diffTargetRef.current = null;
        setDiffTarget(null);
        setDiff(null);
        setDiffLoading(false);
        return;
      }
      await loadDiff(repoId, target.path, next);
    },
    [loadDiff]
  );

  const handleSelectDiff = useCallback(
    (path: string, scope: GitDiffScope) => {
      const repoId = selectionRef.current;
      if (repoId === null) return;
      void loadDiff(repoId, path, scope);
    },
    [loadDiff]
  );

  const handleCloseDiff = useCallback(() => {
    diffReqRef.current += 1;
    diffTargetRef.current = null;
    setDiffTarget(null);
    setDiff(null);
    setDiffLoading(false);
  }, []);

  // -------------------------------------------------------------------------
  // Data loading
  // -------------------------------------------------------------------------

  const refreshReposList = useCallback(async () => {
    const res = await getGitRepositories();
    setRepos(res.repositories);
    return res.repositories;
  }, []);

  const refreshWorkspace = useCallback(async () => {
    try {
      const status = await getGitWorkspaceStatus();
      setWorkspace(status);
    } catch {
      // Keep the previous workspace status if the refresh fails.
    }
  }, []);

  const loadBundle = useCallback(
    async (repoId: number, opts: { keepCommit?: boolean } = {}) => {
      const [repoDetail, commits, branchList] = await Promise.all([
        getGitRepository(repoId),
        getGitCommits(repoId, PAGE_SIZE, 0).catch(() => null),
        getGitBranches(repoId).catch(() => null),
      ]);
      if (selectionRef.current !== repoId) return repoDetail;
      setDetail(repoDetail);
      setHistory(commits);
      setBranches(branchList);
      if (!opts.keepCommit) setSelectedCommit(null);
      return repoDetail;
    },
    []
  );

  const refreshAll = useCallback(
    async (
      repoId: number,
      opts: { keepCommit?: boolean; refreshDiff?: boolean } = {}
    ) => {
      const [fresh] = await Promise.all([
        loadBundle(repoId, { keepCommit: opts.keepCommit }).catch(() => null),
        refreshReposList().catch(() => [] as GitRepositoryEntry[]),
      ]);
      if (
        fresh &&
        opts.refreshDiff !== false &&
        selectionRef.current === repoId
      ) {
        await reconcileDiff(repoId, fresh.status);
      }
      return fresh;
    },
    [loadBundle, reconcileDiff, refreshReposList]
  );

  const selectRepo = useCallback(
    async (repoId: number): Promise<boolean> => {
      selectionRef.current = repoId;
      setSelectedId(repoId);
      updateRepoQuery(repoId);
      diffReqRef.current += 1;
      commitReqRef.current += 1;
      diffTargetRef.current = null;
      setDetail(null);
      setHistory(null);
      setBranches(null);
      setDiff(null);
      setDiffTarget(null);
      setDiffLoading(false);
      setSelectedCommit(null);
      setCommitDetailLoading(false);
      setActiveTab("changes");
      setPageError(null);
      setDetailLoading(true);
      let ok = false;
      try {
        await loadBundle(repoId);
        ok = true;
      } catch (err) {
        if (selectionRef.current === repoId) {
          showNotice("error", getErrorMessage(err, "Failed to load repository."));
          const list = await refreshReposList().catch(
            () => [] as GitRepositoryEntry[]
          );
          if (
            selectionRef.current === repoId &&
            !list.some((entry) => entry.repository.id === repoId)
          ) {
            selectionRef.current = null;
            setSelectedId(null);
            updateRepoQuery(null);
            setDetail(null);
          }
        }
      } finally {
        if (selectionRef.current === repoId || selectionRef.current === null) {
          setDetailLoading(false);
        }
      }
      return ok;
    },
    [loadBundle, refreshReposList, showNotice]
  );

  // Initial load: restore selected repository from ?repo=, otherwise pick the first.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [ws, list] = await Promise.all([
          getGitWorkspaceStatus(),
          getGitRepositories(),
        ]);
        if (cancelled) return;
        setWorkspace(ws);
        setRepos(list.repositories);
        const params = new URLSearchParams(window.location.search);
        const requested = Number(params.get("repo"));
        let next: number | null = null;
        if (
          Number.isInteger(requested) &&
          requested > 0 &&
          list.repositories.some((entry) => entry.repository.id === requested)
        ) {
          next = requested;
        } else if (list.repositories.length > 0) {
          next = list.repositories[0].repository.id;
        }
        if (next !== null) {
          if (requested !== next) updateRepoQuery(next);
          await selectRepo(next);
        } else {
          updateRepoQuery(null);
        }
      } catch (err) {
        if (!cancelled) {
          setPageError(
            getErrorMessage(
              err,
              "Failed to load the Git workspace. Check that the backend is running."
            )
          );
        }
      } finally {
        if (!cancelled) setReposLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectRepo]);

  // Auto-dismiss success notices after a few seconds; errors stay until closed.
  useEffect(() => {
    if (!notice || notice.kind !== "success") return;
    const id = notice.id;
    const timer = window.setTimeout(() => {
      setNotice((current) =>
        current && current.id === id && current.kind === "success"
          ? null
          : current
      );
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // -------------------------------------------------------------------------
  // Generic repository action runner
  // -------------------------------------------------------------------------

  const runRepoAction = useCallback(
    async (
      key: string,
      action: (repoId: number) => Promise<string | void>,
      options: { refreshDiff?: boolean; keepCommit?: boolean } = {}
    ) => {
      const repoId = selectionRef.current;
      if (repoId === null || busyRef.current !== null) return;
      busyRef.current = key;
      setBusy(key);
      try {
        const message = await action(repoId);
        if (message) showNotice("success", message);
        await refreshAll(repoId, options);
      } catch (err) {
        showNotice("error", getErrorMessage(err, "Git operation failed."));
        // Refresh even after failures: e.g. a conflicted merge pull leaves
        // MERGE_HEAD and conflict entries that the UI must show.
        await refreshAll(repoId, options).catch(() => null);
      } finally {
        if (busyRef.current === key) {
          busyRef.current = null;
          setBusy(null);
        }
      }
    },
    [refreshAll, showNotice]
  );

  // -------------------------------------------------------------------------
  // Toolbar actions
  // -------------------------------------------------------------------------

  const handleFetch = () => {
    void runRepoAction("fetch", async (repoId) => {
      const result = await fetchGitRepository(repoId);
      return result.message;
    });
  };

  const handlePull = () => {
    const strategy = pullStrategy;
    void runRepoAction("pull", async (repoId) => {
      const result = await pullGitRepository(repoId, strategy);
      return result.message;
    });
  };

  const handlePush = () => {
    void runRepoAction("push", async (repoId) => {
      const result = await pushGitRepository(repoId, { set_upstream: true });
      return result.message;
    });
  };

  const handleAbortMerge = () => {
    if (
      !window.confirm(
        "Abort the in-progress merge and restore the state before the merge started?"
      )
    ) {
      return;
    }
    void runRepoAction("abort-merge", async (repoId) => {
      const result = await abortGitMerge(repoId);
      return result.message;
    });
  };

  const handleRefresh = () => {
    void refreshWorkspace();
    void runRepoAction("refresh", async () => undefined);
  };

  // -------------------------------------------------------------------------
  // Staging / commit
  // -------------------------------------------------------------------------

  const handleStage = (paths: string[], all = false) => {
    const key = all ? "stage:all" : `stage:${paths[0] ?? ""}`;
    void runRepoAction(key, async (repoId) => {
      const result = await stageGitFiles(
        repoId,
        all ? { all: true } : { paths }
      );
      return result.message;
    });
  };

  const handleUnstage = (paths: string[], all = false) => {
    const key = all ? "unstage:all" : `unstage:${paths[0] ?? ""}`;
    void runRepoAction(key, async (repoId) => {
      const result = await unstageGitFiles(
        repoId,
        all ? { all: true } : { paths }
      );
      return result.message;
    });
  };

  const handleDiscard = (paths: string[]) => {
    void runRepoAction(`discard:${paths[0] ?? ""}`, async (repoId) => {
      const result = await discardGitFiles(repoId, paths);
      return result.message;
    });
  };

  const handleCommit = useCallback(
    async (message: string, stageAll: boolean): Promise<boolean> => {
      const repoId = selectionRef.current;
      if (repoId === null || busyRef.current !== null) return false;
      const key = "commit";
      busyRef.current = key;
      setBusy(key);
      let ok = false;
      try {
        const result = await commitGitChanges(repoId, {
          message,
          stage_all: stageAll,
        });
        ok = true;
        showNotice("success", `Committed ${result.short_sha}: ${result.summary}`);
        await refreshAll(repoId);
      } catch (err) {
        showNotice("error", getErrorMessage(err, "Commit failed."));
        await refreshAll(repoId, { refreshDiff: false }).catch(() => null);
      } finally {
        busyRef.current = null;
        setBusy(null);
      }
      return ok;
    },
    [refreshAll, showNotice]
  );

  // -------------------------------------------------------------------------
  // History
  // -------------------------------------------------------------------------

  const handleSelectCommit = async (sha: string) => {
    const repoId = selectionRef.current;
    if (repoId === null) return;
    if (selectedCommit?.sha === sha && !commitDetailLoading) return;
    const req = ++commitReqRef.current;
    setCommitDetailLoading(true);
    setSelectedCommit(null);
    try {
      const commitDetail = await getGitCommitDetail(repoId, sha);
      if (commitReqRef.current !== req || selectionRef.current !== repoId) {
        return;
      }
      setSelectedCommit(commitDetail);
    } catch (err) {
      if (commitReqRef.current !== req) return;
      showNotice("error", getErrorMessage(err, "Unable to load commit details."));
    } finally {
      if (commitReqRef.current === req) setCommitDetailLoading(false);
    }
  };

  const handleCloseCommit = () => {
    commitReqRef.current += 1;
    setSelectedCommit(null);
    setCommitDetailLoading(false);
  };

  const handleLoadMoreCommits = async () => {
    const repoId = selectionRef.current;
    if (repoId === null || !history || historyLoadingMore) return;
    setHistoryLoadingMore(true);
    try {
      const more = await getGitCommits(repoId, PAGE_SIZE, history.commits.length);
      if (selectionRef.current !== repoId) return;
      setHistory((prev) =>
        prev
          ? { ...more, commits: [...prev.commits, ...more.commits] }
          : more
      );
    } catch (err) {
      showNotice("error", getErrorMessage(err, "Unable to load more commits."));
    } finally {
      setHistoryLoadingMore(false);
    }
  };

  const handleReloadRepositoryData = () => {
    void runRepoAction("reload", async () => undefined, {
      refreshDiff: false,
      keepCommit: true,
    });
  };

  // -------------------------------------------------------------------------
  // Branches
  // -------------------------------------------------------------------------

  const handleCreateBranch = async (
    name: string,
    checkout: boolean
  ): Promise<boolean> => {
    const repoId = selectionRef.current;
    if (repoId === null || busyRef.current !== null) return false;
    const key = "branch:create";
    busyRef.current = key;
    setBusy(key);
    let ok = false;
    try {
      const result = await createGitBranch(repoId, name, checkout);
      ok = true;
      showNotice("success", result.message || `Created branch '${name}'.`);
      await refreshAll(repoId, { refreshDiff: false });
    } catch (err) {
      showNotice("error", getErrorMessage(err, "Unable to create branch."));
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
    return ok;
  };

  const handleCheckoutBranch = (name: string) => {
    void runRepoAction(`branch:switch:${name}`, async (repoId) => {
      const result = await checkoutGitBranch(repoId, name);
      return result.message || `Switched to branch '${name}'.`;
    });
  };

  const handleDeleteBranch = (name: string) => {
    const repoId = selectionRef.current;
    if (repoId === null || busyRef.current !== null) return;
    void (async () => {
      const key = `branch:delete:${name}`;
      busyRef.current = key;
      setBusy(key);
      try {
        const result = await deleteGitBranch(repoId, name, false);
        showNotice("success", result.message || `Deleted branch '${name}'.`);
        await refreshAll(repoId, { refreshDiff: false });
      } catch (err) {
        const message = getErrorMessage(err, "Unable to delete branch.");
        if (message.toLowerCase().includes("not fully merged")) {
          const force = window.confirm(
            `Branch '${name}' has unmerged commits.\n\nForce delete it? Unmerged commits on this branch will be lost.`
          );
          if (!force) {
            showNotice("info", `Branch '${name}' was not deleted.`);
          } else {
            try {
              const forced = await deleteGitBranch(repoId, name, true);
              showNotice(
                "success",
                forced.message || `Force-deleted branch '${name}'.`
              );
              await refreshAll(repoId, { refreshDiff: false });
            } catch (forceErr) {
              showNotice(
                "error",
                getErrorMessage(forceErr, "Unable to force delete branch.")
              );
            }
          }
        } else {
          showNotice("error", message);
        }
      } finally {
        busyRef.current = null;
        setBusy(null);
      }
    })();
  };

  // -------------------------------------------------------------------------
  // Dialogs
  // -------------------------------------------------------------------------

  const handleRepoCreated = async (
    created: GitRepositoryDetail,
    kind: "clone" | "import"
  ) => {
    setDialog(null);
    await refreshWorkspace();
    await refreshReposList().catch(() => [] as GitRepositoryEntry[]);
    const ok = await selectRepo(created.repository.id);
    if (ok) {
      showNotice(
        "success",
        kind === "clone"
          ? `Cloned '${created.repository.name}' from GitHub into the managed workspace.`
          : `Imported '${created.repository.name}' in place. Files were not moved or copied.`
      );
    }
  };

  const handleAuthChanged = (auth: GitAuthStatus) => {
    setWorkspace((prev) => (prev ? { ...prev, auth } : prev));
  };

  const handleRepoChanged = async (message: string) => {
    const repoId = selectionRef.current;
    if (repoId === null) return;
    showNotice("success", message);
    await refreshAll(repoId, { keepCommit: true, refreshDiff: false });
    void refreshWorkspace();
  };

  const handleRepoRemoved = async (name: string, deletedFiles: boolean) => {
    setDialog(null);
    selectionRef.current = null;
    diffReqRef.current += 1;
    commitReqRef.current += 1;
    diffTargetRef.current = null;
    const [, list] = await Promise.all([
      refreshWorkspace(),
      refreshReposList().catch(() => [] as GitRepositoryEntry[]),
    ]);
    setDetail(null);
    setHistory(null);
    setBranches(null);
    setDiff(null);
    setDiffTarget(null);
    setDiffLoading(false);
    setSelectedCommit(null);
    setCommitDetailLoading(false);
    const next = list[0]?.repository.id ?? null;
    let ok = true;
    if (next !== null) {
      ok = await selectRepo(next);
    } else {
      setSelectedId(null);
      updateRepoQuery(null);
      setDetailLoading(false);
    }
    if (ok) {
      showNotice(
        "success",
        deletedFiles
          ? `Deleted the managed clone '${name}' and removed it from elevyn.log.`
          : `Removed '${name}' from elevyn.log. No files were deleted.`
      );
    }
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  const repo = detail?.repository ?? null;
  const status = detail?.status ?? null;
  const auth = workspace?.auth ?? FALLBACK_AUTH;
  const isBusy = busy !== null;

  const renderTabCount = (tabId: TabId): number | null => {
    if (tabId === "changes") return status ? status.counts.changed : null;
    if (tabId === "history") return history ? history.total : null;
    return branches ? branches.branches.length : null;
  };

  const workspaceTab = selectedId === null && !reposLoading;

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
          sectionTitle="Git"
          sectionSubtitle="GitHub repositories, branches and commits"
          showConnection
          onMenuToggle={openMobileSidebar}
        />
        <PageWrapper className="min-h-0 flex-1">
          <ContentArea className="space-y-4">
            {pageError && (
              <Notice kind="error" onDismiss={() => setPageError(null)}>
                {pageError}
              </Notice>
            )}
            {workspace && !workspace.git_available && (
              <Notice kind="error">
                Git is not installed or is not available on PATH. Install Git and
                restart the backend to use the Git workspace.
              </Notice>
            )}
            {notice && (
              <Notice
                kind={notice.kind}
                onDismiss={() => setNotice(null)}
                className="shadow-lg"
              >
                {notice.message}
              </Notice>
            )}

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="min-w-0 lg:col-span-4 xl:col-span-3">
                <RepoList
                  repos={repos}
                  loading={reposLoading}
                  selectedId={selectedId}
                  authConfigured={auth.configured}
                  onSelect={(repoId) => {
                    if (repoId !== selectionRef.current) void selectRepo(repoId);
                  }}
                  onAdd={() => setDialog("add")}
                  onOpenAuth={() => setDialog("auth")}
                />
              </div>

              <div className="min-w-0 lg:col-span-8 xl:col-span-9">
                {workspaceTab ? (
                  <div
                    className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-surface/60 px-4 py-14 text-center"
                    data-testid="git-workspace-empty"
                  >
                    <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-xl border border-neon-green/30 bg-neon-green/10">
                      <FolderGit2
                        className="h-7 w-7 text-neon-green"
                        aria-hidden="true"
                      />
                    </div>
                    <h2 className="text-base font-semibold text-text-primary">
                      Git workspace
                    </h2>
                    <p className="mt-1 max-w-md text-xs leading-relaxed text-text-muted">
                      Clone a GitHub repository or import an existing local one,
                      then stage, commit, browse history, manage branches and
                      sync with GitHub without leaving elevyn.log.
                    </p>
                    <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                      <Button
                        type="button"
                        variant="primary"
                        onClick={() => setDialog("add")}
                        data-testid="git-empty-add-workspace"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Add repository
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setDialog("auth")}
                        data-testid="git-empty-auth"
                      >
                        <KeyRound className="h-4 w-4" aria-hidden="true" />
                        GitHub connection
                      </Button>
                    </div>
                    <p className="mt-4 flex items-center gap-1.5 text-[11px] text-text-muted">
                      <KeyRound className="h-3 w-3" aria-hidden="true" />
                      {auth.configured
                        ? "GitHub token saved for private repositories and pushes."
                        : "Public repositories work without a token. Add one for private repos and pushes."}
                    </p>
                  </div>
                ) : detailLoading || !detail || !status || !repo ? (
                  <div
                    className="flex flex-col items-center justify-center rounded-lg border border-border bg-surface px-4 py-16 text-center"
                    data-testid="git-workspace-loading"
                  >
                    <Loader2
                      className="mb-3 h-6 w-6 animate-spin text-neon-green"
                      aria-hidden="true"
                    />
                    <p className="text-xs text-text-secondary">
                      Loading repository...
                    </p>
                  </div>
                ) : (
                  <div
                    className="min-w-0 overflow-hidden rounded-lg border border-border bg-surface"
                    data-testid="git-workspace"
                  >
                    {/* Repository header */}
                    <div className="border-b border-border p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2
                              className="min-w-0 truncate text-base font-semibold text-text-primary"
                              title={repo.name}
                            >
                              {repo.name}
                            </h2>
                            <Badge
                              variant="secondary"
                              className="text-[9px]"
                            >
                              {repo.managed
                                ? `${providerLabel(repo.provider)} clone`
                                : providerLabel(repo.provider)}
                            </Badge>
                            {!detail.available && (
                              <Badge variant="destructive" className="text-[9px]">
                                Folder missing
                              </Badge>
                            )}
                          </div>
                          <p
                            className="mt-1 break-all font-mono text-[11px] text-text-muted"
                            title={repo.path}
                          >
                            {repo.path}
                          </p>
                        </div>
                      </div>

                      {detail.available && (
                        <div className="mt-3 space-y-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span
                              className={cn(
                                "inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 font-mono",
                                status.detached
                                  ? "border-amber-400/40 bg-amber-400/10 text-amber-300"
                                  : "border-border bg-black-deep text-text-secondary"
                              )}
                              data-testid="git-branch-pill"
                            >
                              <GitBranch
                                className="h-3 w-3 shrink-0"
                                aria-hidden="true"
                              />
                              <span className="truncate">
                                {status.detached ? "Detached HEAD" : status.branch}
                              </span>
                            </span>
                            {status.upstream && !status.detached && (
                              <span className="text-text-muted">
                                tracking{" "}
                                <span className="font-mono text-text-secondary">
                                  {status.upstream}
                                </span>
                              </span>
                            )}
                            {status.ahead > 0 && (
                              <span
                                className="inline-flex items-center gap-0.5 rounded-full border border-sky-400/30 bg-sky-400/10 px-2 py-0.5 text-sky-300"
                                data-testid="git-ahead"
                              >
                                <ArrowUp
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                {status.ahead} ahead
                              </span>
                            )}
                            {status.behind > 0 && (
                              <span
                                className="inline-flex items-center gap-0.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-amber-300"
                                data-testid="git-behind"
                              >
                                <ArrowDown
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                {status.behind} behind
                              </span>
                            )}
                            {status.clean ? (
                              <span
                                className="inline-flex items-center gap-1 text-neon-green"
                                data-testid="git-clean-badge"
                              >
                                <CircleCheck
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                Clean
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 text-amber-300"
                                data-testid="git-dirty-badge"
                              >
                                <CircleDot
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                {status.counts.changed}{" "}
                                {status.counts.changed === 1
                                  ? "changed file"
                                  : "changed files"}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                            {repo.remote_url ? (
                              isGithubRemote(repo.remote_url) ? (
                                <a
                                  href={repo.remote_url}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  className="inline-flex max-w-full items-center gap-1 font-mono text-sky-300 hover:underline"
                                  data-testid="git-remote-link"
                                >
                                  <span className="truncate">
                                    {repo.remote_url.replace(/^https:\/\//, "")}
                                  </span>
                                  <ExternalLink
                                    className="h-3 w-3 shrink-0"
                                    aria-hidden="true"
                                  />
                                </a>
                              ) : (
                                <span
                                  className="inline-flex max-w-full items-center gap-1 font-mono text-text-muted"
                                  title={repo.remote_url}
                                >
                                  <span className="truncate">
                                    origin: {repo.remote_url}
                                  </span>
                                </span>
                              )
                            ) : (
                              <span className="text-text-muted">
                                No origin remote configured
                              </span>
                            )}
                            {repo.last_synced_at && (
                              <span className="text-text-muted">
                                Last synced {formatGitDate(repo.last_synced_at)}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Toolbar */}
                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={handleFetch}
                          disabled={isBusy || !detail.available}
                          title="Fetch from origin"
                          data-testid="git-fetch"
                        >
                          <CloudDownload
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          {busy === "fetch" ? "Fetching..." : "Fetch"}
                        </Button>
                        <select
                          aria-label="Pull strategy"
                          data-testid="git-pull-strategy"
                          value={pullStrategy}
                          onChange={(event) =>
                            setPullStrategy(event.target.value as PullStrategy)
                          }
                          disabled={isBusy || !detail.available}
                          className="h-8 rounded-md border border-border bg-black-deep px-2 text-xs text-text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-green disabled:opacity-50"
                        >
                          <option value="ff-only">Pull: fast-forward only</option>
                          <option value="merge">Pull: merge</option>
                        </select>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={handlePull}
                          disabled={isBusy || !detail.available}
                          title="Pull from origin using the selected strategy"
                          data-testid="git-pull"
                        >
                          <Download
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          {busy === "pull" ? "Pulling..." : "Pull"}
                        </Button>
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={handlePush}
                          disabled={isBusy || !detail.available}
                          title="Push the current branch to origin"
                          data-testid="git-push"
                        >
                          <Upload
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          {busy === "push" ? "Pushing..." : "Push"}
                        </Button>
                        {detail.available && status.state.merging && (
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            onClick={handleAbortMerge}
                            disabled={isBusy}
                            data-testid="git-abort-merge"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            Abort merge
                          </Button>
                        )}
                        <div className="ml-auto flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={handleRefresh}
                            disabled={isBusy}
                            aria-label="Refresh repository"
                            title="Refresh repository status"
                            data-testid="git-refresh"
                            className="px-2"
                          >
                            <RefreshCw
                              className={cn(
                                "h-3.5 w-3.5",
                                busy === "refresh" && "animate-spin"
                              )}
                              aria-hidden="true"
                            />
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => setDialog("manage")}
                            data-testid="git-manage"
                          >
                            <Settings2
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Manage
                          </Button>
                        </div>
                      </div>
                    </div>

                    {!detail.available ? (
                      <div
                        className="flex flex-col items-center px-4 py-10 text-center"
                        data-testid="git-unavailable-panel"
                      >
                        <AlertCircle
                          className="mb-3 h-9 w-9 text-red-300"
                          aria-hidden="true"
                        />
                        <h3 className="text-sm font-semibold text-text-primary">
                          Repository folder unavailable
                        </h3>
                        <p className="mt-1 max-w-md text-xs leading-relaxed text-text-muted">
                          elevyn.log could not find a Git repository at the saved
                          path. The folder may have been moved, renamed or
                          deleted outside the app. Use Manage to update the
                          registration or remove the repository.
                        </p>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="mt-4"
                          onClick={() => setDialog("manage")}
                        >
                          <Settings2
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          Manage repository
                        </Button>
                      </div>
                    ) : (
                      <>
                        {/* Tabs */}
                        <div
                          role="tablist"
                          aria-label="Repository views"
                          className="flex gap-1 overflow-x-auto border-b border-border px-2 sm:px-4"
                        >
                          {TABS.map((tab) => {
                            const Icon = tab.icon;
                            const active = activeTab === tab.id;
                            const count = renderTabCount(tab.id);
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                data-testid={`git-tab-${tab.id}`}
                                onClick={() => setActiveTab(tab.id)}
                                className={cn(
                                  "-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-3 text-xs font-medium transition-colors sm:px-3",
                                  active
                                    ? "border-neon-green text-neon-green"
                                    : "border-transparent text-text-secondary hover:text-text-primary"
                                )}
                              >
                                <Icon
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                {tab.label}
                                {count !== null && (
                                  <span
                                    className={cn(
                                      "rounded-full px-1.5 py-0.5 text-[10px] leading-none",
                                      active
                                        ? "bg-neon-green/15 text-neon-green"
                                        : "bg-surface-hover text-text-muted"
                                    )}
                                  >
                                    {count}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {/* Tab content */}
                        <div className="p-4 sm:p-5">
                          {activeTab === "changes" && (
                            <ChangesTab
                              status={status}
                              busy={busy}
                              diffTarget={diffTarget}
                              diff={diff}
                              diffLoading={diffLoading}
                              onSelectDiff={handleSelectDiff}
                              onCloseDiff={handleCloseDiff}
                              onStage={handleStage}
                              onUnstage={handleUnstage}
                              onDiscard={handleDiscard}
                              onCommit={handleCommit}
                              onAbortMerge={handleAbortMerge}
                            />
                          )}
                          {activeTab === "history" && (
                            <HistoryTab
                              history={history}
                              loadingMore={historyLoadingMore}
                              selected={selectedCommit}
                              detailLoading={commitDetailLoading}
                              onSelectCommit={(sha) => {
                                void handleSelectCommit(sha);
                              }}
                              onCloseDetail={handleCloseCommit}
                              onLoadMore={() => {
                                void handleLoadMoreCommits();
                              }}
                              onReload={handleReloadRepositoryData}
                            />
                          )}
                          {activeTab === "branches" && (
                            <BranchesTab
                              branches={branches}
                              busy={busy}
                              onCreate={handleCreateBranch}
                              onCheckout={handleCheckoutBranch}
                              onDelete={handleDeleteBranch}
                              onReload={handleReloadRepositoryData}
                            />
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            <p className="flex items-start gap-2 text-[11px] leading-relaxed text-text-muted">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Git commands run locally against your registered repositories.
                Network access only happens for actions you trigger here (clone,
                fetch, pull, push, connection test) against GitHub over HTTPS.
                Tokens stay in local gitignored storage and are never returned by
                the API.
              </span>
            </p>
          </ContentArea>
        </PageWrapper>
      </div>

      {dialog === "add" && (
        <AddRepositoryDialog
          authConfigured={auth.configured}
          onClose={() => setDialog(null)}
          onCreated={handleRepoCreated}
        />
      )}
      {dialog === "auth" && (
        <GitHubAuthDialog
          auth={auth}
          onClose={() => setDialog(null)}
          onChanged={handleAuthChanged}
        />
      )}
      {dialog === "manage" && detail && (
        <ManageRepoDialog
          detail={detail}
          onClose={() => setDialog(null)}
          onChanged={handleRepoChanged}
          onRemoved={handleRepoRemoved}
        />
      )}
    </div>
  );
}
