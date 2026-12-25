import {
  SpecKitRestError,
  type BrowserIdeClient,
  type ComparisonScopeKind,
  type FileDiffDocument,
  type FileTreeSnapshot,
  type ProjectCodeSnapshot,
  type ReadOnlyFileDocument,
  type WorkingStageFilter,
} from "@speckit-studio/client/browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  IdeDiffScopeKind,
  IdeLineSelection,
  IdeSidebarMode,
  IdeViewMode,
  IdeWorkingStage,
  ProjectCodeRouteOpts,
} from "../../routes";

const LS_DIFF_LAYOUT = "speckit_ide_diff_layout";
const LS_FLATTEN_FOLDERS = "speckit_ide_flatten_folders";

export type DiffLayoutMode = "split" | "unified";

export interface IdeTab {
  path: string;
  mode: IdeViewMode;
  lastLine?: number;
}

export interface UseIdeWorkspaceParams {
  client: BrowserIdeClient;
  projectId: string;
  routeState: ProjectCodeRouteOpts;
  onSyncUrl: (opts: ProjectCodeRouteOpts) => void;
}

function readDiffLayout(): DiffLayoutMode {
  try {
    return localStorage.getItem(LS_DIFF_LAYOUT) === "unified" ? "unified" : "split";
  } catch {
    return "split";
  }
}

function readFlattenFolders(): boolean {
  try {
    return localStorage.getItem(LS_FLATTEN_FOLDERS) !== "false";
  } catch {
    return true;
  }
}

function tabsKey(projectId: string): string {
  return `speckit_ide_tabs:${projectId}`;
}

function viewedKey(projectId: string): string {
  return `speckit_ide_viewed:${projectId}`;
}

function loadTabs(projectId: string): IdeTab[] {
  try {
    const raw = sessionStorage.getItem(tabsKey(projectId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((t): t is IdeTab => Boolean(t && typeof t.path === "string" && (t.mode === "source" || t.mode === "diff")))
      : [];
  } catch {
    return [];
  }
}

function loadViewedMap(projectId: string): Record<string, string[]> {
  try {
    const raw = sessionStorage.getItem(viewedKey(projectId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

function isServiceOfflineError(err: unknown): boolean {
  if (err instanceof SpecKitRestError) {
    return err.status === 502 || err.status === 503 || err.status === 504;
  }
  return err instanceof TypeError;
}

export function buildScopeKey(scope: IdeDiffScopeKind, stage: IdeWorkingStage, base?: string, commit?: string): string {
  if (scope === "branch") return `branch:${base ?? ""}`;
  if (scope === "commit") return `commit:${commit ?? ""}`;
  return `working:${stage}`;
}

export function describeScopeLabel(scope: IdeDiffScopeKind, stage: IdeWorkingStage, base?: string, commit?: string): string {
  if (scope === "branch") return `Branch vs ${base || "base"}`;
  if (scope === "commit") return `Commit ${commit ? commit.slice(0, 7) : ""}`;
  if (stage === "staged") return "Staged changes";
  if (stage === "unstaged") return "Unstaged changes";
  return "Working changes";
}

export function useIdeWorkspace({ client, projectId, routeState, onSyncUrl }: UseIdeWorkspaceParams) {
  const [sidebarMode, setSidebarModeState] = useState<IdeSidebarMode>(routeState.sidebar ?? "explorer");
  const [scope, setScopeState] = useState<IdeDiffScopeKind>(routeState.scope ?? "working");
  const [stage, setStageState] = useState<IdeWorkingStage>(routeState.stage ?? "all");
  const [baseRef, setBaseRefState] = useState<string | undefined>(routeState.base);
  const [commitSha, setCommitShaState] = useState<string | undefined>(routeState.commit);
  const [includeIgnored, setIncludeIgnored] = useState(false);

  const [diffLayout, setDiffLayoutState] = useState<DiffLayoutMode>(readDiffLayout);
  const [flattenFolders, setFlattenFoldersState] = useState<boolean>(readFlattenFolders);

  const [tabs, setTabs] = useState<IdeTab[]>(() => {
    const saved = loadTabs(projectId);
    if (routeState.file && !saved.some((t) => t.path === routeState.file)) {
      return [...saved, { path: routeState.file, mode: routeState.mode ?? "source" }];
    }
    return saved;
  });
  const [activeFile, setActiveFile] = useState<string | null>(routeState.file ?? null);
  const [activeMode, setActiveMode] = useState<IdeViewMode>(routeState.mode ?? "source");
  const [selectedLines, setSelectedLinesState] = useState<IdeLineSelection | null>(routeState.lines ?? null);
  const [viewedByScope, setViewedByScope] = useState<Record<string, string[]>>(() => loadViewedMap(projectId));

  const [snapshot, setSnapshot] = useState<ProjectCodeSnapshot | null>(null);
  const [explorerTree, setExplorerTree] = useState<FileTreeSnapshot | null>(null);
  const [changesTree, setChangesTree] = useState<FileTreeSnapshot | null>(null);
  const [activeFileDoc, setActiveFileDoc] = useState<ReadOnlyFileDocument | null>(null);
  const [activeDiffDoc, setActiveDiffDoc] = useState<FileDiffDocument | null>(null);

  const [isLoadingMeta, setIsLoadingMeta] = useState(true);
  const [isLoadingContent, setIsLoadingContent] = useState(false);
  const [isServiceOffline, setIsServiceOffline] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [contentError, setContentError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Track ephemeral secret reveal per file path (never persisted to storage)
  const [revealedSecretPaths, setRevealedSecretPaths] = useState<ReadonlySet<string>>(() => new Set());
  const [forcedLargePaths, setForcedLargePaths] = useState<ReadonlySet<string>>(() => new Set());

  // Reset per-project ephemeral state when switching projects
  const prevProjectRef = useRef(projectId);
  useEffect(() => {
    if (prevProjectRef.current === projectId) return;
    prevProjectRef.current = projectId;
    const savedTabs = loadTabs(projectId);
    if (routeState.file && !savedTabs.some((t) => t.path === routeState.file)) {
      savedTabs.push({ path: routeState.file, mode: routeState.mode ?? "source" });
    }
    setTabs(savedTabs);
    setViewedByScope(loadViewedMap(projectId));
    setActiveFile(routeState.file ?? savedTabs[0]?.path ?? null);
    setActiveMode(routeState.mode ?? savedTabs[0]?.mode ?? "source");
    setSidebarModeState(routeState.sidebar ?? "explorer");
    setScopeState(routeState.scope ?? "working");
    setStageState(routeState.stage ?? "all");
    setBaseRefState(routeState.base);
    setCommitShaState(routeState.commit);
    setSelectedLinesState(routeState.lines ?? null);
    setRevealedSecretPaths(new Set());
    setForcedLargePaths(new Set());
    setActiveFileDoc(null);
    setActiveDiffDoc(null);
    setContentError(null);
  }, [projectId, routeState]);

  // Persist tabs & viewed markers to sessionStorage
  useEffect(() => {
    try {
      sessionStorage.setItem(tabsKey(projectId), JSON.stringify(tabs));
    } catch {
      // ignore quota errors
    }
  }, [projectId, tabs]);

  useEffect(() => {
    try {
      sessionStorage.setItem(viewedKey(projectId), JSON.stringify(viewedByScope));
    } catch {
      // ignore quota errors
    }
  }, [projectId, viewedByScope]);

  const syncUrl = useCallback(
    (overrides: Partial<ProjectCodeRouteOpts> = {}) => {
      const next: ProjectCodeRouteOpts = {
        sidebar: overrides.sidebar ?? sidebarMode,
        scope: overrides.scope ?? scope,
        stage: overrides.stage ?? stage,
        base: "base" in overrides ? overrides.base : baseRef,
        commit: "commit" in overrides ? overrides.commit : commitSha,
        file: "file" in overrides ? overrides.file : activeFile ?? undefined,
        mode: "mode" in overrides ? overrides.mode : activeMode,
        lines: "lines" in overrides ? overrides.lines : selectedLines ?? undefined,
      };
      onSyncUrl(next);
    },
    [sidebarMode, scope, stage, baseRef, commitSha, activeFile, activeMode, selectedLines, onSyncUrl],
  );

  // Fetch snapshot + explorer & changes trees
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setIsLoadingMeta(true);
    setWorkspaceError(null);

    const effectiveBase = scope === "branch" ? baseRef ?? snapshot?.defaultBaseRef ?? undefined : undefined;
    const effectiveCommit = scope === "commit" ? commitSha ?? snapshot?.recentCommits[0]?.sha ?? undefined : undefined;

    (async () => {
      try {
        const snap = await client.getSummary(projectId, { signal: controller.signal });
        if (!active) return;
        setSnapshot(snap);
        setIsServiceOffline(false);

        const resolvedBase = scope === "branch" ? (baseRef ?? snap.defaultBaseRef ?? undefined) : undefined;
        const resolvedCommit = scope === "commit" ? (commitSha ?? snap.recentCommits[0]?.sha ?? undefined) : undefined;
        if (scope === "branch" && !baseRef && resolvedBase) setBaseRefState(resolvedBase);
        if (scope === "commit" && !commitSha && resolvedCommit) setCommitShaState(resolvedCommit);

        const scopeQuery = {
          scope: (scope === "branch" && !resolvedBase) || (scope === "commit" && !resolvedCommit)
            ? ("working" as ComparisonScopeKind)
            : (scope as ComparisonScopeKind),
          stage: stage as WorkingStageFilter,
          ...(resolvedBase ? { baseRef: resolvedBase } : {}),
          ...(resolvedCommit ? { commitSha: resolvedCommit } : {}),
        };

        const [exp, chg] = await Promise.all([
          client.getTree(projectId, { mode: "explorer", includeIgnored, ...scopeQuery }, controller.signal),
          snap.isGitRepo
            ? client.getTree(projectId, { mode: "changes", ...scopeQuery }, controller.signal)
            : Promise.resolve<FileTreeSnapshot>({
                projectId,
                mode: "changes",
                includeIgnored: false,
                paths: [],
                totalFileCount: 0,
                isTruncated: false,
                changes: [],
                secretPaths: [],
                summary: { changedFileCount: 0, additions: 0, deletions: 0 },
              }),
        ]);
        if (!active) return;
        setExplorerTree(exp);
        setChangesTree(chg);
      } catch (err) {
        if (!active || (err instanceof Error && err.name === "AbortError")) return;
        if (isServiceOfflineError(err)) {
          setIsServiceOffline(true);
          setWorkspaceError("The Read-Only Online IDE server (speckit-ide) is currently unreachable.");
        } else {
          setWorkspaceError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (active) setIsLoadingMeta(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [client, projectId, scope, stage, baseRef, commitSha, includeIgnored, refreshTick]);

  // Fetch active file source or diff
  useEffect(() => {
    if (!activeFile) {
      setActiveFileDoc(null);
      setActiveDiffDoc(null);
      setContentError(null);
      return;
    }

    const controller = new AbortController();
    let active = true;
    setIsLoadingContent(true);
    setContentError(null);

    const revealSecret = revealedSecretPaths.has(activeFile);
    const force = forcedLargePaths.has(activeFile);

    (async () => {
      try {
        if (activeMode === "diff" && snapshot?.isGitRepo !== false) {
          const effectiveBase = scope === "branch" ? (baseRef ?? snapshot?.defaultBaseRef ?? undefined) : undefined;
          const effectiveCommit = scope === "commit" ? (commitSha ?? snapshot?.recentCommits[0]?.sha ?? undefined) : undefined;
          const diff = await client.getDiff(
            projectId,
            {
              path: activeFile,
              scope,
              stage,
              ...(effectiveBase ? { baseRef: effectiveBase } : {}),
              ...(effectiveCommit ? { commitSha: effectiveCommit } : {}),
              revealSecret,
              force,
            },
            controller.signal,
          );
          if (!active) return;
          setActiveDiffDoc(diff);
          setActiveFileDoc(null);
        } else {
          const doc = await client.getFile(
            projectId,
            { path: activeFile, revealSecret, force },
            controller.signal,
          );
          if (!active) return;
          setActiveFileDoc(doc);
          setActiveDiffDoc(null);
        }
        setIsServiceOffline(false);
      } catch (err) {
        if (!active || (err instanceof Error && err.name === "AbortError")) return;
        if (isServiceOfflineError(err)) {
          setIsServiceOffline(true);
          setContentError("The Read-Only Online IDE server (speckit-ide) is currently unreachable.");
        } else if (err instanceof SpecKitRestError && err.code === "file_not_found") {
          setContentError(`File "${activeFile}" no longer exists in this scope.`);
        } else {
          setContentError(err instanceof Error ? err.message : String(err));
        }
        setActiveFileDoc(null);
        setActiveDiffDoc(null);
      } finally {
        if (active) setIsLoadingContent(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    client,
    projectId,
    activeFile,
    activeMode,
    scope,
    stage,
    baseRef,
    commitSha,
    snapshot?.isGitRepo,
    snapshot?.defaultBaseRef,
    revealedSecretPaths,
    forcedLargePaths,
    refreshTick,
  ]);

  const setDiffLayout = useCallback((next: DiffLayoutMode) => {
    setDiffLayoutState(next);
    try {
      localStorage.setItem(LS_DIFF_LAYOUT, next);
    } catch {
      // ignore
    }
  }, []);

  const setFlattenFolders = useCallback((next: boolean) => {
    setFlattenFoldersState(next);
    try {
      localStorage.setItem(LS_FLATTEN_FOLDERS, next ? "true" : "false");
    } catch {
      // ignore
    }
  }, []);

  const setSidebarMode = useCallback(
    (next: IdeSidebarMode) => {
      setSidebarModeState(next);
      syncUrl({ sidebar: next });
    },
    [syncUrl],
  );

  const openFile = useCallback(
    (filePath: string, mode: IdeViewMode, line?: number) => {
      const nextLines = line && line >= 1 ? { startLine: line, endLine: line } : undefined;
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.path === filePath);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = { path: filePath, mode, ...(line ? { lastLine: line } : {}) };
          return updated;
        }
        return [...prev, { path: filePath, mode, ...(line ? { lastLine: line } : {}) }];
      });
      setActiveFile(filePath);
      setActiveMode(mode);
      setSelectedLinesState(nextLines ?? null);
      syncUrl({ file: filePath, mode, lines: nextLines });
    },
    [syncUrl],
  );

  const selectTab = useCallback(
    (filePath: string) => {
      const tab = tabs.find((t) => t.path === filePath);
      const mode = tab?.mode ?? "source";
      setActiveFile(filePath);
      setActiveMode(mode);
      setSelectedLinesState(null);
      syncUrl({ file: filePath, mode, lines: undefined });
    },
    [tabs, syncUrl],
  );

  const closeTab = useCallback(
    (filePath: string) => {
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.path === filePath);
        if (idx === -1) return prev;
        const nextTabs = prev.filter((t) => t.path !== filePath);
        if (activeFile === filePath) {
          const fallback = nextTabs[Math.min(idx, nextTabs.length - 1)] ?? null;
          setActiveFile(fallback?.path ?? null);
          setActiveMode(fallback?.mode ?? "source");
          setSelectedLinesState(null);
          syncUrl({ file: fallback?.path, mode: fallback?.mode, lines: undefined });
        }
        return nextTabs;
      });
    },
    [activeFile, syncUrl],
  );

  const toggleActiveMode = useCallback(
    (nextMode: IdeViewMode) => {
      if (!activeFile) return;
      setActiveMode(nextMode);
      setTabs((prev) => prev.map((t) => (t.path === activeFile ? { ...t, mode: nextMode } : t)));
      syncUrl({ mode: nextMode });
    },
    [activeFile, syncUrl],
  );

  const setSelectedLines = useCallback(
    (next: IdeLineSelection | null) => {
      setSelectedLinesState(next);
      syncUrl({ lines: next ?? undefined });
    },
    [syncUrl],
  );

  const updateComparisonScope = useCallback(
    (next: { scope: IdeDiffScopeKind; stage?: IdeWorkingStage; base?: string; commit?: string }) => {
      const nextStage = next.stage ?? stage;
      setScopeState(next.scope);
      setStageState(nextStage);
      setBaseRefState(next.base);
      setCommitShaState(next.commit);
      syncUrl({ scope: next.scope, stage: nextStage, base: next.base, commit: next.commit });
    },
    [stage, syncUrl],
  );

  const scopeKey = useMemo(
    () => buildScopeKey(scope, stage, baseRef, commitSha),
    [scope, stage, baseRef, commitSha],
  );
  const scopeLabel = useMemo(
    () => describeScopeLabel(scope, stage, baseRef, commitSha),
    [scope, stage, baseRef, commitSha],
  );

  const viewedSet = useMemo(() => new Set(viewedByScope[scopeKey] ?? []), [viewedByScope, scopeKey]);

  const toggleViewed = useCallback(
    (filePath: string) => {
      setViewedByScope((prev) => {
        const current = new Set(prev[scopeKey] ?? []);
        if (current.has(filePath)) current.delete(filePath);
        else current.add(filePath);
        return { ...prev, [scopeKey]: [...current] };
      });
    },
    [scopeKey],
  );

  const revealSecretFile = useCallback((filePath: string) => {
    setRevealedSecretPaths((prev) => {
      const next = new Set(prev);
      next.add(filePath);
      return next;
    });
  }, []);

  const forceLoadLargeFile = useCallback((filePath: string) => {
    setForcedLargePaths((prev) => {
      const next = new Set(prev);
      next.add(filePath);
      return next;
    });
  }, []);

  const refresh = useCallback(() => {
    setRefreshTick((n) => n + 1);
  }, []);

  const changedFilePaths = useMemo(() => changesTree?.paths ?? [], [changesTree]);
  const changeEntryByPath = useMemo(() => {
    const map = new Map<string, FileTreeSnapshot["changes"][number]>();
    for (const c of changesTree?.changes ?? explorerTree?.changes ?? []) {
      map.set(c.path, c);
    }
    return map;
  }, [changesTree, explorerTree]);

  const stepChangedFile = useCallback(
    (direction: 1 | -1, onlyUnviewed = false) => {
      const pool = onlyUnviewed
        ? changedFilePaths.filter((p) => !viewedSet.has(p) || p === activeFile)
        : changedFilePaths;
      if (pool.length === 0) return;
      const curIdx = activeFile ? pool.indexOf(activeFile) : -1;
      const nextIdx =
        curIdx === -1
          ? direction === 1
            ? 0
            : pool.length - 1
          : (curIdx + direction + pool.length) % pool.length;
      const target = pool[nextIdx];
      if (target) openFile(target, "diff");
    },
    [changedFilePaths, viewedSet, activeFile, openFile],
  );

  return {
    sidebarMode,
    setSidebarMode,
    scope,
    stage,
    baseRef,
    commitSha,
    scopeKey,
    scopeLabel,
    updateComparisonScope,
    includeIgnored,
    setIncludeIgnored,
    diffLayout,
    setDiffLayout,
    flattenFolders,
    setFlattenFolders,
    tabs,
    activeFile,
    activeMode,
    selectedLines,
    setSelectedLines,
    openFile,
    selectTab,
    closeTab,
    toggleActiveMode,
    snapshot,
    explorerTree,
    changesTree,
    changedFilePaths,
    changeEntryByPath,
    activeFileDoc,
    activeDiffDoc,
    isLoadingMeta,
    isLoadingContent,
    isServiceOffline,
    workspaceError,
    contentError,
    viewedSet,
    toggleViewed,
    stepChangedFile,
    revealSecretFile,
    forceLoadLargeFile,
    refresh,
  };
}
