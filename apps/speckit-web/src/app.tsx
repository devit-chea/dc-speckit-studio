import { AppShell } from "@astryxdesign/core/AppShell";
import { Theme } from "@astryxdesign/core/theme";
import type {
  ErdConversationSummary,
  ErdProjectSummary,
  GroupInfo,
  ProjectInfo,
  SdConversationSummary,
  SdProjectSummary,
  ServerInfo,
} from "@speckit-studio/client/browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  clearSavedToken,
  createClient,
  createErdClient,
  createIdeClient,
  createSystemDesignClient,
  formatError,
  loadAutoTitleEnabled,
  loadChatWidth,
  loadColorMode,
  loadSavedAcpUrl,
  loadSavedErdUrl,
  loadSavedIdeUrl,
  loadSavedSandboxUrl,
  loadSavedSystemDesignUrl,
  loadSavedToken,
  loadSavedUrl,
  saveAcpUrl,
  saveAgentActivityPreviewMode,
  saveAutoTitleEnabled,
  saveChatWidth,
  saveColorMode,
  saveErdUrl,
  saveIdeUrl,
  saveSandboxUrl,
  saveSystemDesignUrl,
  saveToken,
  saveUrl,
  subscribeToTokenChanges,
  type AgentActivityPreviewMode,
  type ChatWidth,
} from "./api";
import { useAgentActivityPreviewMode } from "./components/agent/use-activity-disclosure";
import { AcpGatewayClient } from "./acp/gateway-client";
import { defaultThemeSlug, themes } from "./astryx-themes";
import { LoginPage, type LoginSubmitPayload } from "./components/auth/login-page";
import { isUnauthorizedError, REVOKED_SAVED_KEY_MESSAGE } from "./components/auth/verify-api-key";
import { CommandPalette } from "./components/command-palette";
import { DeleteGroupDialog } from "./components/groups/delete-group-dialog";
import { ErdPage } from "./components/erd/erd-page";
import { SdPage } from "./components/system-design/sd-page";
import { SdSharedCanvasPage } from "./components/system-design/sd-shared-canvas-page";
import { GroupPage } from "./components/groups/group-page";
import { SharedFeatureSpacesPage } from "./components/spaces/shared-feature-spaces-page";
import { ProjectSpacesPage } from "./components/project-spaces-page";
import { ProjectPage } from "./components/project-page";
import { IdePage } from "./components/ide/ide-page";
import { SandboxPage } from "./components/sandbox/sandbox-page";
import { AppSideNav } from "./components/shell/app-side-nav";
import { SettingsDialog, type SettingsSectionId } from "./components/settings";
import { StatusScreen } from "./components/shell/status-screen";
import { useBusyProjects } from "./components/shell/use-busy-projects";
import { useProjectSddStatus } from "./components/shell/use-project-sdd-status";
import { useProjectSessions } from "./components/shell/use-project-sessions";
import { announceActiveSession, readActiveSessionId, writeActiveSessionId } from "./components/agent/active-session-pointer";
import { AgentChatPage } from "./components/agent/agent-chat-page";
import { DictationProvider } from "./components/agent/dictation/dictation-provider";
import { ResponseSpeechProvider } from "./components/agent/speech/response-speech-provider";
import {
  formatWorkspaceTargetKey,
  resolveAgentSurfaceKey,
  resolveLandingCommitHash,
  shouldResetLandingOnRouteChange,
  type StagedWorkspaceTarget,
} from "./components/agent/landing-transition";
import { useSidebarSessionActions } from "./components/shell/use-sidebar-session-actions";
import { useSessionUrlSync } from "./components/shell/use-session-url-sync";
import { StudioPanelShortcutsProvider } from "./panel-shortcuts/panel-registry-context";
import { SandboxServiceClient } from "./sandbox/sandbox-client";
import {
  buildDetailHash,
  buildErdHash,
  buildGroupHash,
  buildGroupSpacesHash,
  buildLoginHash,
  buildProjectCodeHash,
  buildSandboxHash,
  buildSdShareHash,
  buildShareHash,
  buildSpacesHash,
  buildSystemDesignHash,
  extractNextFromHash,
  navigateHash,
  parseHashRoute,
  resolveAuthRedirectHash,
  resolveCanonicalHash,
  PROJECT_SECTIONS,
  type AppRoute,
  type ErdInspectorTab,
  type ErdViewMode,
  type GroupSection,
  type ProjectCodeRouteOpts,
  type ProjectSection,
  type SandboxSection,
  type SdInspectorTab,
  type SdViewMode,
  type WorkspaceDoc,
} from "./routes";

function toSection(tab: string | undefined): ProjectSection {
  return PROJECT_SECTIONS.includes(tab as ProjectSection) ? (tab as ProjectSection) : "agent";
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  const tag = el?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(el?.isContentEditable);
}

/** True when the active route is a public capability-link view that must bypass workspace auth and fetches. */
export function shouldBypassWorkspaceAuth(route: AppRoute): boolean {
  return route.page === "share" || route.page === "share-system-design";
}

export interface SpacesShortcutInput {
  event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "target">;
  route: AppRoute;
  selectedProjectId: string | null;
  groups: readonly Pick<GroupInfo, "id" | "initialized">[];
}

/**
 * Resolves the target Spaces hash when pressing plain `S` on a project detail or initialized
 * group page; returns `null` when modifiers are held, typing in an editable element, on share
 * routes, on uninitialized groups, or for any other key (including the retired `F` shortcut).
 */
export function resolveSpacesShortcutHash({
  event,
  route,
  selectedProjectId,
  groups,
}: SpacesShortcutInput): string | null {
  if (shouldBypassWorkspaceAuth(route) || isTypingTarget(event.target)) return null;
  const isPlainS = !event.metaKey && !event.ctrlKey && !event.altKey && event.key.toLowerCase() === "s";
  if (!isPlainS) return null;
  if (route.page === "detail" && selectedProjectId) {
    return buildSpacesHash(selectedProjectId);
  }
  if (route.page === "group") {
    const group = groups.find((item) => item.id === route.groupId);
    if (group?.initialized) {
      return buildGroupSpacesHash(group.id);
    }
  }
  return null;
}

/**
 * Resolve which project row (if any) should be highlighted in the sidebar.
 * On the initial Agent landing route (`#/` with `route.projectId === null`),
 * no project row is active until the user explicitly selects a project or opens a session.
 */
export function resolveActiveSidebarProjectId(route: AppRoute, selectedProjectId: string | null): string | null {
  if (route.page === "detail" && route.projectId && route.projectId === selectedProjectId) {
    return route.projectId;
  }
  if (route.page === "spaces" || route.page === "project-code") {
    return route.projectId;
  }
  return null;
}

export interface CrossTabTokenSyncInput {
  prevToken: string;
  nextToken: string;
  isShareRoute: boolean;
  isSettingsOpen: boolean;
  settingsSection: SettingsSectionId;
}

export interface CrossTabTokenSyncDecision {
  shouldApply: boolean;
  token: string;
  closeSettings: boolean;
  clearConnectionError: boolean;
}

/** Pure transition rule for cross-tab token updates and clears. */
export function resolveCrossTabTokenSync({
  prevToken,
  nextToken,
  isShareRoute,
  isSettingsOpen,
  settingsSection,
}: CrossTabTokenSyncInput): CrossTabTokenSyncDecision {
  if (isShareRoute || prevToken === nextToken) {
    return { shouldApply: false, token: prevToken, closeSettings: false, clearConnectionError: false };
  }
  const closeSettings = !prevToken && Boolean(nextToken) && isSettingsOpen && settingsSection === "connection";
  return {
    shouldApply: true,
    token: nextToken,
    closeSettings,
    clearConnectionError: true,
  };
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(() => parseHashRoute());
  const isShareRoute = shouldBypassWorkspaceAuth(route);
  const [sharedFeatureTitle, setSharedFeatureTitle] = useState<string | null>(null);
  const [sharedSdTitle, setSharedSdTitle] = useState<string | null>(null);
  const [baseUrl, setBaseUrl] = useState(loadSavedUrl);
  const [token, setToken] = useState(loadSavedToken);
  const [tokenStorageWarning, setTokenStorageWarning] = useState<string | null>(null);
  const [acpUrl, setAcpUrl] = useState(loadSavedAcpUrl);
  const [sandboxUrl, setSandboxUrl] = useState(loadSavedSandboxUrl);
  const [erdUrl, setErdUrl] = useState(loadSavedErdUrl);
  const [systemDesignUrl, setSystemDesignUrl] = useState(loadSavedSystemDesignUrl);
  const [ideUrl, setIdeUrl] = useState(loadSavedIdeUrl);
  const [colorMode, setColorMode] = useState<"light" | "dark">(loadColorMode);
  const [chatWidth, setChatWidth] = useState<ChatWidth>(loadChatWidth);
  const agentActivityPreviewMode = useAgentActivityPreviewMode();
  const [isAutoTitleEnabled, setIsAutoTitleEnabled] = useState<boolean>(loadAutoTitleEnabled);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>("appearance");
  const [loginNotice, setLoginNotice] = useState<string | null>(null);

  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [erdProjects, setErdProjects] = useState<ErdProjectSummary[]>([]);
  const [erdConversations, setErdConversations] = useState<ErdConversationSummary[]>([]);
  const [sdProjects, setSdProjects] = useState<SdProjectSummary[]>([]);
  const [sdConversations, setSdConversations] = useState<SdConversationSummary[]>([]);
  const [deletingGroup, setDeletingGroup] = useState<GroupInfo | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(() => {
    const initial = parseHashRoute();
    return initial.page === "detail" || initial.page === "spaces" || initial.page === "project-code"
      ? initial.projectId
      : null;
  });
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [stagedWorkspace, setStagedWorkspace] = useState<StagedWorkspaceTarget | null>(null);
  const [landingEpoch, setLandingEpoch] = useState(0);
  const [transitionedTargetKey, setTransitionedTargetKey] = useState<string | null>(null);
  const transitionedTargetKeyRef = useRef<string | null>(null);
  transitionedTargetKeyRef.current = transitionedTargetKey;

  const tokenSyncRef = useRef({ token, isSettingsOpen, settingsSection });
  tokenSyncRef.current = { token, isSettingsOpen, settingsSection };

  useEffect(() => {
    if (isShareRoute) return;
    return subscribeToTokenChanges((nextToken) => {
      const current = tokenSyncRef.current;
      const decision = resolveCrossTabTokenSync({
        prevToken: current.token,
        nextToken,
        isShareRoute,
        isSettingsOpen: current.isSettingsOpen,
        settingsSection: current.settingsSection,
      });
      if (!decision.shouldApply) return;
      setToken(decision.token);
      setTokenStorageWarning(null);
      setLoginNotice(null);
      if (!decision.token) {
        setServerInfo(null);
        setIsSettingsOpen(false);
      }
      if (decision.clearConnectionError) setConnectionError(null);
      if (decision.closeSettings) setIsSettingsOpen(false);
    });
  }, [isShareRoute]);

  const client = useMemo(() => (!isShareRoute && token ? createClient(baseUrl, token) : null), [isShareRoute, baseUrl, token]);
  const gateway = useMemo(() => (!isShareRoute && token ? new AcpGatewayClient(acpUrl, token) : null), [isShareRoute, acpUrl, token]);
  const sandboxClient = useMemo(
    () => (!isShareRoute && token ? new SandboxServiceClient(sandboxUrl, token) : null),
    [isShareRoute, sandboxUrl, token],
  );
  const erdClient = useMemo(() => (!isShareRoute && token ? createErdClient(erdUrl, token) : null), [isShareRoute, erdUrl, token]);
  const sdClient = useMemo(
    () => (!isShareRoute && token ? createSystemDesignClient(systemDesignUrl, token) : null),
    [isShareRoute, systemDesignUrl, token],
  );
  const ideClient = useMemo(
    () => (!isShareRoute && token ? createIdeClient(ideUrl, token) : null),
    [isShareRoute, ideUrl, token],
  );
  const activeSidebarProjectId = resolveActiveSidebarProjectId(route, selectedProjectId);
  const section: ProjectSection = route.page === "detail" ? route.section : "agent";
  const groupSection: GroupSection | null = route.page === "group" ? route.section : null;
  const selectedGroupId: string | null =
    route.page === "group" || route.page === "group-spaces" ? route.groupId : null;
  const sandboxSection: SandboxSection | null = route.page === "sandbox" ? route.section : null;
  const routeSessionId: string | null =
    route.page === "detail" && route.section === "agent" && route.projectId === selectedProjectId
      ? (route.sessionId ?? null)
      : route.page === "group" && route.section === "agent"
        ? (route.sessionId ?? null)
        : null;
  useSessionUrlSync(route, selectedProjectId, setRoute);

  useEffect(() => {
    const redirect = resolveAuthRedirectHash(route, window.location.hash, Boolean(token));
    if (!redirect) return;
    if (window.location.hash !== redirect) {
      window.history.replaceState(null, "", redirect);
    }
    const parsed = parseHashRoute(redirect);
    setRoute(parsed);
    if ((parsed.page === "detail" || parsed.page === "spaces" || parsed.page === "project-code") && parsed.projectId) {
      setSelectedProjectId(parsed.projectId);
    }
  }, [route, token]);

  useEffect(() => {
    const normalizeLegacyHash = () => {
      const canonical = resolveCanonicalHash(window.location.hash);
      if (canonical && window.location.hash !== canonical) {
        window.history.replaceState(null, "", canonical);
      }
    };
    normalizeLegacyHash();
    const onHash = () => {
      normalizeLegacyHash();
      const parsed = parseHashRoute();
      const reset = shouldResetLandingOnRouteChange({
        nextRoute: parsed,
        transitionedTargetKey: transitionedTargetKeyRef.current,
      });
      if (reset.clearStaged) setStagedWorkspace(null);
      if (reset.clearTransitionedKey) setTransitionedTargetKey(null);
      if (reset.bumpLandingEpoch) setLandingEpoch((n) => n + 1);
      setRoute(parsed);
      if ((parsed.page === "detail" || parsed.page === "spaces" || parsed.page === "project-code") && parsed.projectId) {
        setSelectedProjectId(parsed.projectId);
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const isLoginView = !isShareRoute && !token;

  useEffect(() => {
    if (isShareRoute || isLoginView) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsPaletteOpen((v) => !v);
        return;
      }
      const spacesHash = resolveSpacesShortcutHash({ event: e, route, selectedProjectId, groups });
      if (spacesHash) {
        e.preventDefault();
        navigateHash(spacesHash);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isShareRoute, isLoginView, route, selectedProjectId, groups]);

  const refreshGlobal = useCallback(
    async (preferProjectId?: string) => {
      if (!client) {
        setServerInfo(null);
        setProjects([]);
        setGroups([]);
        setErdProjects([]);
        setErdConversations([]);
        setSdProjects([]);
        setSdConversations([]);
        return;
      }
      setConnectionError(null);
      try {
        const [info, projectRes, groupRes, erdRes, erdConvRes, sdRes, sdConvRes] = await Promise.all([
          client.serverInfo(),
          client.listProjects(),
          client.listGroups().catch(() => ({ ok: true as const, groupsDir: null, groups: [] as GroupInfo[] })),
          erdClient
            ? erdClient.listErdProjects().catch(() => ({ ok: true as const, projects: [] as ErdProjectSummary[] }))
            : Promise.resolve({ ok: true as const, projects: [] as ErdProjectSummary[] }),
          erdClient
            ? erdClient
                .listAllErdConversations()
                .catch(() => ({ ok: true as const, conversations: [] as ErdConversationSummary[] }))
            : Promise.resolve({ ok: true as const, conversations: [] as ErdConversationSummary[] }),
          sdClient
            ? sdClient.listSystemDesignProjects().catch(() => ({ ok: true as const, projects: [] as SdProjectSummary[] }))
            : Promise.resolve({ ok: true as const, projects: [] as SdProjectSummary[] }),
          sdClient
            ? sdClient
                .listAllSystemDesignConversations()
                .catch(() => ({ ok: true as const, conversations: [] as SdConversationSummary[] }))
            : Promise.resolve({ ok: true as const, conversations: [] as SdConversationSummary[] }),
        ]);
        setServerInfo(info);
        setProjects(projectRes.projects);
        setGroups(groupRes.groups);
        setErdProjects(erdRes.projects);
        setErdConversations(erdConvRes.conversations);
        setSdProjects(sdRes.projects);
        setSdConversations(sdConvRes.conversations);
        const memberProjectIds = new Set(
          groupRes.groups.flatMap((g) => g.members.map((m) => m.projectId).filter((id): id is string => Boolean(id))),
        );
        setSelectedProjectId((current) => {
          const exists = (id?: string | null) =>
            Boolean(id && (projectRes.projects.some((p) => p.id === id) || memberProjectIds.has(id)));
          if (exists(preferProjectId)) return preferProjectId!;
          if (exists(current)) return current;
          return projectRes.projects[0]?.id ?? null;
        });
      } catch (e) {
        setServerInfo(null);
        if (isUnauthorizedError(e)) {
          clearSavedToken();
          setToken("");
          setTokenStorageWarning(null);
          setConnectionError(null);
          setIsSettingsOpen(false);
          setLoginNotice(REVOKED_SAVED_KEY_MESSAGE);
          const loginHash = buildLoginHash(extractNextFromHash(window.location.hash));
          if (window.location.hash !== loginHash) {
            window.history.replaceState(null, "", loginHash);
          }
          setRoute(parseHashRoute(loginHash));
          return;
        }
        setConnectionError(formatError(e));
      }
    },
    [client, erdClient, sdClient],
  );

  const activeGroup = selectedGroupId ? (groups.find((g) => g.id === selectedGroupId) ?? null) : null;
  const isLandingRoute = route.page === "detail" && route.projectId === null && route.section === "agent";
  const stagedGroup =
    isLandingRoute && stagedWorkspace?.kind === "group"
      ? (groups.find((g) => g.id === stagedWorkspace.id) ?? null)
      : null;
  const activeErdProject =
    route.page === "erd" && route.projectId ? (erdProjects.find((p) => p.id === route.projectId) ?? null) : null;
  const effectiveProjectId =
    route.page === "spaces" || route.page === "project-code"
      ? route.projectId
      : route.page === "group" || route.page === "group-spaces"
        ? activeGroup?.initialized
          ? route.groupId
          : null
        : route.page === "erd" || route.page === "system-design" || route.page === "sandbox" || route.page === "login"
          ? null
          : isLandingRoute
            ? stagedWorkspace
              ? stagedWorkspace.kind === "group"
                ? stagedGroup?.initialized
                  ? stagedWorkspace.id
                  : null
                : stagedWorkspace.id
              : null
            : selectedProjectId;

  const {
    status: sddStatus,
    isLoading: isSddStatusLoading,
    refresh: refreshSddStatus,
  } = useProjectSddStatus(client, effectiveProjectId);

  useEffect(() => {
    void refreshGlobal();
  }, [refreshGlobal]);

  useEffect(() => {
    if (route.page === "share") {
      document.title = sharedFeatureTitle
        ? `${sharedFeatureTitle} · Shared View — Spec Kit Studio`
        : "Shared View — Spec Kit Studio";
    } else if (route.page === "share-system-design") {
      document.title = sharedSdTitle
        ? `${sharedSdTitle} · Shared Canvas — Spec Kit Studio`
        : "Shared System Design Canvas — Spec Kit Studio";
    } else if (isLoginView) {
      document.title = "Sign in — Spec Kit Studio";
    } else if (route.page === "spaces") {
      document.title = `${route.projectId} · Spaces — Spec Kit Studio`;
    } else if (route.page === "group-spaces") {
      document.title = `${activeGroup?.name ?? route.groupId} · Spaces — Spec Kit Studio`;
    } else if (route.page === "group") {
      document.title = `${activeGroup?.name ?? route.groupId} — Spec Kit Studio`;
    } else if (route.page === "sandbox") {
      document.title = `Sandbox — Spec Kit Studio`;
    } else if (route.page === "erd") {
      document.title = activeErdProject
        ? `${activeErdProject.name} · ERD — Spec Kit Studio`
        : route.projectId
          ? `${route.projectId} · ERD — Spec Kit Studio`
          : "ERD Designer — Spec Kit Studio";
    } else if (route.page === "project-code") {
      document.title = `${route.projectId} · Read-Only IDE — Spec Kit Studio`;
    } else if (activeSidebarProjectId) {
      document.title = `${activeSidebarProjectId} — Spec Kit Studio`;
    } else {
      document.title = "Spec Kit Studio";
    }
  }, [route, isLoginView, activeSidebarProjectId, activeGroup, activeErdProject, sharedFeatureTitle, sharedSdTitle]);

  const handleLoginAuthenticated = (payload: LoginSubmitPayload) => {
    const targetHash = route.page === "login" && route.next ? `#${route.next}` : "#/";
    saveConnection(
      payload.baseUrl,
      payload.apiKey,
      payload.acpUrl,
      payload.sandboxUrl,
      payload.erdUrl,
      payload.systemDesignUrl ?? systemDesignUrl,
      payload.ideUrl ?? ideUrl,
    );
    setServerInfo(payload.serverInfo);
    setLoginNotice(null);
    setConnectionError(null);
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, "", targetHash);
    }
    const nextRoute = parseHashRoute(targetHash);
    setRoute(nextRoute);
    if (
      (nextRoute.page === "detail" || nextRoute.page === "spaces" || nextRoute.page === "project-code") &&
      nextRoute.projectId
    ) {
      setSelectedProjectId(nextRoute.projectId);
    }
  };

  const saveConnection = (
    url: string,
    nextToken: string,
    nextAcpUrl: string,
    nextSandboxUrl: string,
    nextErdUrl: string,
    nextSystemDesignUrl?: string,
    nextIdeUrl?: string,
  ) => {
    const tokenResult = saveToken(nextToken);
    if (!tokenResult.ok) return;
    try {
      saveUrl(url);
      saveAcpUrl(nextAcpUrl);
      saveSandboxUrl(nextSandboxUrl);
      saveErdUrl(nextErdUrl);
      if (nextSystemDesignUrl !== undefined) saveSystemDesignUrl(nextSystemDesignUrl);
      if (nextIdeUrl !== undefined) saveIdeUrl(nextIdeUrl);
    } catch {
      // Service URLs still update in memory if browser storage is restricted.
    }
    setBaseUrl(url);
    setToken(tokenResult.token);
    setTokenStorageWarning(tokenResult.warning);
    setAcpUrl(nextAcpUrl);
    setSandboxUrl(nextSandboxUrl);
    setErdUrl(nextErdUrl);
    if (nextSystemDesignUrl !== undefined) setSystemDesignUrl(nextSystemDesignUrl);
    if (nextIdeUrl !== undefined) setIdeUrl(nextIdeUrl);
  };

  const clearConnectionToken = () => {
    clearSavedToken();
    setToken("");
    setServerInfo(null);
    setTokenStorageWarning(null);
    setConnectionError(null);
    setLoginNotice(null);
    setIsSettingsOpen(false);
    const loginHash = buildLoginHash();
    if (window.location.hash !== loginHash) {
      window.history.replaceState(null, "", loginHash);
    }
    setRoute(parseHashRoute(loginHash));
  };

  const applyColorMode = (next: "light" | "dark") => {
    saveColorMode(next);
    setColorMode(next);
  };
  const toggleColorMode = () => applyColorMode(colorMode === "dark" ? "light" : "dark");

  const applyChatWidth = (next: ChatWidth) => {
    saveChatWidth(next);
    setChatWidth(next);
  };

  const applyAgentActivityPreviewMode = (next: AgentActivityPreviewMode) => {
    saveAgentActivityPreviewMode(next);
  };

  const applyAutoTitleEnabled = (next: boolean) => {
    saveAutoTitleEnabled(next);
    setIsAutoTitleEnabled(next);
  };

  const clearLandingNavigationState = () => {
    setStagedWorkspace(null);
    setTransitionedTargetKey(null);
  };

  const goToProject = (id: string, nextSection: ProjectSection = "agent", sessionId: string | null = null) => {
    const hash = buildDetailHash(id, nextSection, sessionId);
    clearLandingNavigationState();
    setSelectedProjectId(id);
    if (window.location.hash !== hash) {
      navigateHash(hash);
      setRoute(parseHashRoute(hash));
    }
  };

  /** Activates a project without opening or initializing any session (shows Agent landing page on Agent). */
  const selectProject = (id: string, nextSection: ProjectSection = "agent") => {
    const hash = buildDetailHash(id, nextSection, null);
    const isSwitchingProject = id !== selectedProjectId;
    clearLandingNavigationState();
    setSelectedProjectId(id);
    if (window.location.hash !== hash) {
      navigateHash(hash);
      setRoute(parseHashRoute(hash));
    }
    if (nextSection === "agent" || isSwitchingProject) {
      writeActiveSessionId(localStorage, id, null);
      announceActiveSession({ projectId: id, sessionId: null });
    }
  };

  const stageWorkspaceFromLanding = (target: StagedWorkspaceTarget) => {
    setStagedWorkspace(target);
  };

  const handleLandingSessionReady = (target: StagedWorkspaceTarget, sessionId: string) => {
    const hash = resolveLandingCommitHash(target, sessionId);
    setTransitionedTargetKey(formatWorkspaceTargetKey(target));
    setStagedWorkspace(null);
    if (target.kind === "project") {
      setSelectedProjectId(target.id);
    }
    if (window.location.hash !== hash) {
      navigateHash(hash);
      setRoute(parseHashRoute(hash));
    }
    void refreshAgentSessions();
  };

  const selectSection = (nextSection: ProjectSection) => {
    if (!selectedProjectId) return;
    const sessionId = nextSection === "agent" ? readActiveSessionId(localStorage, selectedProjectId) : null;
    goToProject(selectedProjectId, nextSection, sessionId);
  };

  const goToSandbox = (nextSection: SandboxSection = "sandboxes") => {
    const hash = buildSandboxHash(nextSection);
    navigateHash(hash);
    setRoute(parseHashRoute(hash));
  };

  const goToErd = (
    projectId: string | null,
    opts?: {
      view?: ErdViewMode;
      diagramId?: string;
      tableId?: string;
      inspector?: ErdInspectorTab;
      sessionId?: string;
    },
  ) => {
    const hash = buildErdHash(projectId, opts);
    if (window.location.hash !== hash) {
      navigateHash(hash);
    }
    setRoute(parseHashRoute(hash));
  };

  const goToSystemDesign = (
    projectId: string | null,
    opts?: {
      view?: SdViewMode;
      diagramId?: string;
      elementId?: string;
      inspector?: SdInspectorTab;
      sessionId?: string;
    },
  ) => {
    const hash = buildSystemDesignHash(projectId, opts);
    if (window.location.hash !== hash) {
      navigateHash(hash);
    }
    setRoute(parseHashRoute(hash));
  };

  const openCode = (projectId: string, opts?: ProjectCodeRouteOpts) => {
    setSelectedProjectId(projectId);
    const hash = buildProjectCodeHash(projectId, opts);
    navigateHash(hash);
    setRoute(parseHashRoute(hash));
  };

  /** Opens a sidebar session via its URL; useSessionUrlSync makes it the project's open chat. */
  const openSession = (projectId: string, sessionId: string) => {
    goToProject(projectId, "agent", sessionId);
  };

  /** Opens the project's Agent landing page on an unstarted chat, without initializing a session yet. */
  const startNewChat = (projectId: string) => {
    selectProject(projectId, "agent");
  };

  const openSpaces = (id: string, doc?: WorkspaceDoc) => {
    const hash = buildSpacesHash(id, doc);
    setSelectedProjectId(id);
    navigateHash(hash);
    setRoute(parseHashRoute(hash));
  };

  const goToGroup = (groupId: string, nextSection: GroupSection = "agent", sessionId: string | null = null) => {
    const hash = buildGroupHash(groupId, nextSection, sessionId);
    clearLandingNavigationState();
    if (window.location.hash !== hash) {
      navigateHash(hash);
      setRoute(parseHashRoute(hash));
    }
  };

  const selectGroup = (groupId: string, nextSection: GroupSection = "agent") => {
    const hash = buildGroupHash(groupId, nextSection, null);
    clearLandingNavigationState();
    navigateHash(hash);
    setRoute(parseHashRoute(hash));
    if (nextSection === "agent") {
      writeActiveSessionId(localStorage, groupId, null);
      announceActiveSession({ projectId: groupId, sessionId: null });
    }
  };

  const selectGroupSection = (nextSection: GroupSection) => {
    if (!selectedGroupId) return;
    const sessionId = nextSection === "agent" ? readActiveSessionId(localStorage, selectedGroupId) : null;
    goToGroup(selectedGroupId, nextSection, sessionId);
  };

  const openGroupSpaces = (groupId: string, doc?: WorkspaceDoc) => {
    const hash = buildGroupSpacesHash(groupId, doc);
    navigateHash(hash);
    setRoute(parseHashRoute(hash));
  };

  const handleGroupDeleted = (deletedGroupId: string) => {
    const remainingGroups = groups.filter((g) => g.id !== deletedGroupId);
    if (selectedGroupId === deletedGroupId) {
      if (remainingGroups[0]) {
        selectGroup(remainingGroups[0].id, "agent");
      } else if (projects[0]) {
        selectProject(projects[0].id, "agent");
      } else {
        navigateHash("#/");
        setRoute({ page: "detail", projectId: null, section: "agent" });
      }
    }
    void refreshGlobal();
  };

  const handleInitGroupSpecify = async (groupId: string) => {
    if (!client) return;
    try {
      await client.initGroupSpecify(groupId);
      await refreshGlobal();
      void refreshSddStatus();
    } catch {
      selectGroup(groupId, "members");
    }
  };

  const refreshAll = () => {
    void refreshGlobal();
    void refreshSddStatus();
  };

  const isReadonly = Boolean(serverInfo?.readonly);
  const isAdmin = Boolean(serverInfo && !serverInfo.readonly);
  const { sessions: agentSessions, refresh: refreshAgentSessions } = useProjectSessions(gateway);
  const busyProjectIds = useBusyProjects(agentSessions);
  const sidebarSessionActions = useSidebarSessionActions(gateway, agentSessions, refreshAgentSessions);
  const activeProject = projects.find((p) => p.id === effectiveProjectId) ?? null;
  const isSpacesPage = (route.page === "spaces" || route.page === "group-spaces") && Boolean(client);

  const openSettings = (targetSection: SettingsSectionId = "appearance") => {
    setSettingsSection(targetSection);
    setIsSettingsOpen(true);
  };

  const renderMain = () => {
    if (connectionError) {
      return (
        <StatusScreen
          kind="error"
          detail={connectionError}
          onAction={refreshAll}
          secondaryActionLabel="Sign out"
          onSecondaryAction={clearConnectionToken}
        />
      );
    }
    if (!serverInfo) {
      return <StatusScreen kind="loading" />;
    }
    if (route.page === "erd" && erdClient) {
      return (
        <ErdPage
          client={erdClient}
          gateway={gateway}
          erdProjects={erdProjects}
          selectedProjectId={route.projectId}
          initialView={route.view}
          initialDiagramId={route.diagramId}
          initialTableId={route.tableId}
          initialInspector={route.inspector}
          initialSessionId={route.sessionId}
          chatWidth={chatWidth}
          isReadonly={isReadonly}
          isAutoTitleEnabled={isAutoTitleEnabled}
          colorMode={colorMode}
          onSelectProject={goToErd}
          onProjectsChanged={(selectId) => {
            void refreshGlobal();
            if (selectId !== undefined) goToErd(selectId);
          }}
          onConversationsChanged={() => void refreshGlobal()}
        />
      );
    }
    if (route.page === "system-design" && sdClient) {
      return (
        <SdPage
          client={sdClient}
          gateway={gateway}
          projects={sdProjects}
          projectId={route.projectId}
          viewMode={route.view}
          diagramId={route.diagramId}
          elementId={route.elementId}
          inspectorTab={route.inspector}
          sessionId={route.sessionId}
          chatWidth={chatWidth}
          isReadonly={isReadonly}
          isAutoTitleEnabled={isAutoTitleEnabled}
          onProjectsChanged={(selectId) => {
            void refreshGlobal();
            if (selectId !== undefined) goToSystemDesign(selectId);
          }}
          onConversationsChanged={() => void refreshGlobal()}
        />
      );
    }
    if (route.page === "sandbox" && sandboxClient) {
      return (
        <SandboxPage
          section={route.section}
          client={sandboxClient}
          projects={projects}
          isReadonly={isReadonly}
          isAdmin={isAdmin}
        />
      );
    }
    const isGroupAgentSurface =
      route.page === "group" && (route.section === "agent" || route.section === "members");
    const isProjectAgentSurface = route.page === "detail" && section === "agent";

    if ((isGroupAgentSurface || isProjectAgentSurface) && client) {
      const activeTargetKey = isGroupAgentSurface
        ? `group:${route.groupId}`
        : route.page === "detail" && route.projectId
          ? `project:${route.projectId}`
          : null;
      const agentSurfaceKey = resolveAgentSurfaceKey({
        isLandingRoute,
        activeTargetKey,
        landingEpoch,
        transitionedTargetKey,
      });

      if (isGroupAgentSurface) {
        if (!activeGroup) {
          return <StatusScreen kind="no-project" />;
        }
        const initialCanvasTab = route.section === "members" || !activeGroup.initialized ? "members" : "spec";
        return (
          <AgentChatPage
            key={agentSurfaceKey}
            client={client}
            gateway={gateway}
            chatWidth={chatWidth}
            isAutoTitleEnabled={isAutoTitleEnabled}
            projectId={activeGroup.id}
            isGroup
            groupWorkspace={{
              group: activeGroup,
              availableProjects: projects,
              onRefreshGroup: () => {
                void refreshGlobal();
                void refreshSddStatus();
              },
              onOpenMemberProject: (memberId) => selectProject(memberId, "agent"),
              onDeleteRequest: () => setDeletingGroup(activeGroup),
            }}
            initialCanvasTab={initialCanvasTab}
            sessionId={route.section === "agent" ? routeSessionId : null}
            status={activeGroup.initialized ? sddStatus : null}
            isStatusLoading={activeGroup.initialized ? isSddStatusLoading : false}
            isReadonly={isReadonly}
            onRefreshStatus={() => {
              void refreshGlobal();
              if (activeGroup.initialized) void refreshSddStatus();
            }}
          />
        );
      }

      const landingWorkspaceId = isLandingRoute
        ? (stagedWorkspace?.id ?? selectedProjectId ?? groups[0]?.id ?? null)
        : selectedProjectId;
      if (!landingWorkspaceId) {
        return <StatusScreen kind="no-project" />;
      }
      return (
        <AgentChatPage
          key={agentSurfaceKey}
          client={client}
          gateway={gateway}
          chatWidth={chatWidth}
          isAutoTitleEnabled={isAutoTitleEnabled}
          projectId={landingWorkspaceId}
          isLandingMode={isLandingRoute}
          stagedWorkspace={isLandingRoute ? stagedWorkspace : null}
          isGroup={isLandingRoute && stagedWorkspace?.kind === "group"}
          availableProjects={projects}
          availableGroups={groups}
          onStageWorkspace={stageWorkspaceFromLanding}
          onLandingSessionReady={handleLandingSessionReady}
          sessionId={routeSessionId}
          status={sddStatus}
          isStatusLoading={isSddStatusLoading}
          isReadonly={isReadonly}
          onRefreshStatus={() => void refreshSddStatus()}
        />
      );
    }

    if (route.page === "group" && client) {
      if (!activeGroup) {
        return <StatusScreen kind="no-project" />;
      }
      return (
        <GroupPage
          key={activeGroup.id}
          section={route.section}
          client={client}
          gateway={gateway}
          chatWidth={chatWidth}
          isAutoTitleEnabled={isAutoTitleEnabled}
          group={activeGroup}
          availableProjects={projects}
          sessionId={routeSessionId}
          status={sddStatus}
          isStatusLoading={isSddStatusLoading}
          isReadonly={isReadonly}
          onNavigateSection={(next) => selectGroupSection(next)}
          onOpenMemberProject={(memberId) => selectProject(memberId, "agent")}
          onOpenSpaces={(doc) => openGroupSpaces(activeGroup.id, doc)}
          onRefreshGroup={() => void refreshGlobal()}
          onRefreshStatus={() => void refreshSddStatus()}
          onDeleteRequest={() => setDeletingGroup(activeGroup)}
        />
      );
    }
    if (!selectedProjectId || !client) {
      return <StatusScreen kind="no-project" />;
    }
    return (
      <ProjectPage
        key={selectedProjectId}
        section={section}
        client={client}
        gateway={gateway}
        chatWidth={chatWidth}
        isAutoTitleEnabled={isAutoTitleEnabled}
        project={activeProject}
        projectId={selectedProjectId}
        sessionId={routeSessionId}
        status={sddStatus}
        isStatusLoading={isSddStatusLoading}
        isReadonly={isReadonly}
        onNavigate={(next) => selectSection(next)}
        onOpenSpaces={(doc) => openSpaces(selectedProjectId, doc)}
        onRefreshStatus={() => void refreshSddStatus()}
      />
    );
  };

  const sdShareToken = route.page === "share-system-design" ? route.token : "";
  const handleSyncSdShareView = useCallback(
    (viewId: string) => {
      if (!sdShareToken) return;
      const next = buildSdShareHash(sdShareToken, viewId);
      if (window.location.hash !== next) window.history.replaceState(null, "", next);
    },
    [sdShareToken],
  );

  if (route.page === "share") {
    return (
      <Theme theme={themes[defaultThemeSlug]} mode={colorMode}>
        <StudioPanelShortcutsProvider>
          <SharedFeatureSpacesPage
            shareToken={route.token}
            initialFile={route.file}
            baseUrl={baseUrl}
            colorMode={colorMode}
            onToggleColorMode={toggleColorMode}
            onLoadedFeature={setSharedFeatureTitle}
            onSyncFile={(file) => {
              const next = buildShareHash(route.token, file);
              if (window.location.hash !== next) window.history.replaceState(null, "", next);
            }}
          />
        </StudioPanelShortcutsProvider>
      </Theme>
    );
  }

  if (route.page === "share-system-design") {
    return (
      <Theme theme={themes[defaultThemeSlug]} mode={colorMode}>
        <StudioPanelShortcutsProvider>
          <SdSharedCanvasPage
            shareToken={route.token}
            initialViewId={route.diagramId}
            systemDesignUrl={systemDesignUrl}
            colorMode={colorMode}
            onToggleColorMode={toggleColorMode}
            onLoadedTitle={setSharedSdTitle}
            onSyncView={handleSyncSdShareView}
          />
        </StudioPanelShortcutsProvider>
      </Theme>
    );
  }

  if (isLoginView) {
    return (
      <Theme theme={themes[defaultThemeSlug]} mode={colorMode}>
        <LoginPage
          initialBaseUrl={baseUrl}
          initialAcpUrl={acpUrl}
          initialSandboxUrl={sandboxUrl}
          initialErdUrl={erdUrl}
          initialSystemDesignUrl={systemDesignUrl}
          initialIdeUrl={ideUrl}
          colorMode={colorMode}
          notice={loginNotice}
          storageWarning={tokenStorageWarning}
          onToggleColorMode={toggleColorMode}
          onAuthenticated={handleLoginAuthenticated}
        />
      </Theme>
    );
  }

  return (
    <Theme theme={themes[defaultThemeSlug]} mode={colorMode}>
      <StudioPanelShortcutsProvider isDisabled={isLoginView}>
      <DictationProvider client={client}>
      <ResponseSpeechProvider client={client}>
      {route.page === "project-code" && ideClient ? (
        <IdePage
          client={ideClient}
          restClient={client}
          gateway={gateway}
          sddStatus={sddStatus}
          isReadonly={isReadonly}
          isAutoTitleEnabled={isAutoTitleEnabled}
          projectId={route.projectId}
          routeState={{
            sidebar: route.sidebar,
            scope: route.scope,
            stage: route.stage,
            base: route.base,
            commit: route.commit,
            file: route.file,
            mode: route.mode,
            lines: route.lines,
          }}
          colorMode={colorMode}
          onToggleColorMode={toggleColorMode}
          onSyncUrl={(opts) => {
            const next = buildProjectCodeHash(route.projectId, opts);
            if (window.location.hash !== next) window.history.replaceState(null, "", next);
          }}
          onBackToProject={() =>
            goToProject(route.projectId, "agent", readActiveSessionId(localStorage, route.projectId))
          }
          onOpenConnectionSettings={() => openSettings("connection")}
          onRefreshStatus={() => void refreshSddStatus()}
        />
      ) : isSpacesPage && client && (route.page === "spaces" || route.page === "group-spaces") ? (
        <ProjectSpacesPage
          client={client}
          gateway={gateway}
          isAutoTitleEnabled={isAutoTitleEnabled}
          project={
            route.page === "group-spaces" && activeGroup
              ? { id: activeGroup.id, path: activeGroup.path, root: activeGroup.path, initialized: activeGroup.initialized, source: "group" }
              : activeProject
          }
          projectId={route.page === "group-spaces" ? route.groupId : route.projectId}
          initialDoc={route.doc}
          sddStatus={sddStatus}
          readonly={isReadonly}
          canShare={route.page === "spaces"}
          colorMode={colorMode}
          onToggleColorMode={toggleColorMode}
          onBackToDetail={() =>
            route.page === "group-spaces"
              ? goToGroup(route.groupId, "agent", readActiveSessionId(localStorage, route.groupId))
              : goToProject(route.projectId, "agent", readActiveSessionId(localStorage, route.projectId))
          }
          onSyncUrl={(doc) => {
            const next =
              route.page === "group-spaces"
                ? buildGroupSpacesHash(route.groupId, doc)
                : buildSpacesHash(route.projectId, doc);
            if (window.location.hash !== next) window.history.replaceState(null, "", next);
          }}
          onOpenPalette={() => setIsPaletteOpen(true)}
          onRefreshStatus={() => void refreshSddStatus()}
        />
      ) : (
        <AppShell
          variant="elevated"
          height="fill"
          contentPadding={0}
          sideNav={
            <AppSideNav
              client={client}
              erdClient={erdClient}
              sdClient={sdClient}
              serverInfo={serverInfo}
              baseUrl={baseUrl}
              projects={projects}
              groups={groups}
              erdProjects={erdProjects}
              erdConversations={erdConversations}
              sdProjects={sdProjects}
              sdConversations={sdConversations}
              selectedProjectId={selectedProjectId}
              activeProjectId={activeSidebarProjectId}
              selectedGroupId={selectedGroupId}
              selectedErdProjectId={route.page === "erd" ? route.projectId : null}
              activeErdConversationId={route.page === "erd" ? (route.sessionId ?? null) : null}
              isErdPage={route.page === "erd"}
              selectedSdProjectId={route.page === "system-design" ? route.projectId : null}
              activeSdConversationId={route.page === "system-design" ? (route.sessionId ?? null) : null}
              isSdPage={route.page === "system-design"}
              activeSessionId={routeSessionId}
              section={section}
              groupSection={groupSection}
              sandboxSection={sandboxSection}
              isReadonly={isReadonly}
              busyProjectIds={busyProjectIds}
              sessions={agentSessions}
              sessionActions={sidebarSessionActions}
              colorMode={colorMode}
              onSelectProject={(id) => selectProject(id, section)}
              onSelectGroup={selectGroup}
              onSelectErdProject={(id) => goToErd(id)}
              onSelectErdConversation={(projectId, conversationId) =>
                goToErd(projectId, { view: "agent", sessionId: conversationId })
              }
              onNewErdChat={(projectId) => goToErd(projectId, { view: "agent", sessionId: "new" })}
              onRenameErdConversation={async (conv) => {
                if (!erdClient || isReadonly) return;
                const next = window.prompt("Rename conversation", conv.title);
                if (!next?.trim()) return;
                await erdClient.updateErdConversation(conv.projectId, conv.id, { title: next.trim() });
                void refreshGlobal();
              }}
              onArchiveErdConversation={async (conv) => {
                if (!erdClient || isReadonly) return;
                await erdClient.updateErdConversation(conv.projectId, conv.id, { isArchived: true });
                void refreshGlobal();
              }}
              onDeleteErdConversation={async (conv) => {
                if (!erdClient || isReadonly) return;
                if (!window.confirm(`Delete conversation "${conv.title}"?`)) return;
                await erdClient.deleteErdConversation(conv.projectId, conv.id, true);
                if (conv.gatewaySessionId && gateway) {
                  void gateway.deleteSession(conv.gatewaySessionId).catch(() => {});
                }
                void refreshGlobal();
              }}
              onErdProjectsChanged={(id) => {
                void refreshGlobal();
                if (id !== undefined) goToErd(id);
              }}
              onSelectSdProject={(id) => goToSystemDesign(id)}
              onSelectSdConversation={(projectId, conversationId) =>
                goToSystemDesign(projectId, { view: "agent", sessionId: conversationId })
              }
              onNewSdChat={(projectId) => goToSystemDesign(projectId, { view: "agent", sessionId: "new" })}
              onRenameSdConversation={async (conv) => {
                if (!sdClient || isReadonly) return;
                const next = window.prompt("Rename conversation", conv.title);
                if (!next?.trim()) return;
                await sdClient.updateSystemDesignConversation(conv.projectId, conv.id, { title: next.trim() });
                void refreshGlobal();
              }}
              onArchiveSdConversation={async (conv) => {
                if (!sdClient || isReadonly) return;
                await sdClient.updateSystemDesignConversation(conv.projectId, conv.id, { isArchived: true });
                void refreshGlobal();
              }}
              onDeleteSdConversation={async (conv) => {
                if (!sdClient || isReadonly) return;
                if (!window.confirm(`Delete conversation "${conv.title}"?`)) return;
                await sdClient.deleteSystemDesignConversation(conv.projectId, conv.id, true);
                if (conv.gatewaySessionId && gateway) {
                  void gateway.deleteSession(conv.gatewaySessionId).catch(() => {});
                }
                void refreshGlobal();
              }}
              onSdProjectsChanged={(id) => {
                void refreshGlobal();
                if (id !== undefined) goToSystemDesign(id);
              }}
              onSelectSection={selectSection}
              onSelectGroupSection={selectGroupSection}
              onSelectSandboxSection={goToSandbox}
              onOpenSpaces={(id) => openSpaces(id)}
              onOpenCode={(id) => openCode(id)}
              onOpenGroupSpaces={(groupId) => openGroupSpaces(groupId)}
              onOpenSession={openSession}
              onOpenGroupSession={(groupId, sid) => goToGroup(groupId, "agent", sid)}
              onNewChat={startNewChat}
              onNewGroupChat={(groupId) => selectGroup(groupId, "agent")}
              onProjectsChanged={(id) => void refreshGlobal(id)}
              onGroupsChanged={(groupId) => {
                void refreshGlobal();
                if (groupId) selectGroup(groupId, "members");
              }}
              onGroupDeleted={handleGroupDeleted}
              onInitGroupSpecify={(groupId) => void handleInitGroupSpecify(groupId)}
              onOpenPalette={() => setIsPaletteOpen(true)}
              onRefresh={refreshAll}
              onToggleColorMode={toggleColorMode}
              onOpenSettings={() => openSettings("appearance")}
            />
          }
        >
          {renderMain()}
        </AppShell>
      )}

      {deletingGroup && client && (
        <DeleteGroupDialog
          group={deletingGroup}
          client={client}
          onClose={() => setDeletingGroup(null)}
          onDeleted={handleGroupDeleted}
        />
      )}

      <SettingsDialog
        isOpen={isSettingsOpen}
        onOpenChange={setIsSettingsOpen}
        initialSection={settingsSection}
        colorMode={colorMode}
        onColorModeChange={applyColorMode}
        chatWidth={chatWidth}
        onChatWidthChange={applyChatWidth}
        agentActivityPreviewMode={agentActivityPreviewMode}
        onAgentActivityPreviewModeChange={applyAgentActivityPreviewMode}
        isAutoTitleEnabled={isAutoTitleEnabled}
        onAutoTitleEnabledChange={applyAutoTitleEnabled}
        serverUrl={baseUrl}
        gatewayUrl={acpUrl}
        sandboxUrl={sandboxUrl}
        erdUrl={erdUrl}
        systemDesignUrl={systemDesignUrl}
        ideUrl={ideUrl}
        token={token}
        tokenStorageWarning={tokenStorageWarning}
        serverInfo={serverInfo}
        gateway={gateway}
        activeSession={routeSessionId ? (agentSessions.find((s) => s.id === routeSessionId) ?? null) : null}
        dictationClient={client}
        onSaveConnection={saveConnection}
        onClearToken={clearConnectionToken}
      />

      <CommandPalette
        isOpen={isPaletteOpen}
        onOpenChange={setIsPaletteOpen}
        projects={projects}
        groups={groups}
        selectedProjectId={effectiveProjectId}
        sddStatus={sddStatus}
        page={
          route.page === "project-code"
            ? "project-code"
            : isSpacesPage
              ? "spaces"
              : route.page === "sandbox"
                ? "sandbox"
                : "detail"
        }
        colorMode={colorMode}
        onSelectProject={(id) => selectProject(id)}
        onSelectGroup={(id) => selectGroup(id, "agent")}
        onOpenSpaces={openSpaces}
        onOpenCode={(id) => openCode(id)}
        onOpenDetail={(id, tab) => {
          const target = toSection(tab);
          if (id === selectedProjectId) selectSection(target);
          else selectProject(id, target);
        }}
        onOpenSandbox={goToSandbox}
        onToggleColorMode={toggleColorMode}
      />

      </ResponseSpeechProvider>
      </DictationProvider>

      </StudioPanelShortcutsProvider>
    </Theme>
  );
}
