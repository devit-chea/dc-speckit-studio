import { useCallback, useEffect, useRef, useState } from "react";
import { subscribeAgentCatalogChanged } from "../../acp/agent-catalog-events";
import { GatewayError, type AcpGatewayClient } from "../../acp/gateway-client";
import { transcriptCache } from "../../acp/transcript-cache";
import { useToast } from "@astryxdesign/core/Toast";
import { agentKeptHistoryMessage, REGENERATE_TITLE_FAILED_MESSAGE } from "./session-list";
import type { AgentListing, SandboxMode, SandboxRuntime, SessionSummary } from "../../acp/types";
import {
  announceActiveSession,
  announceSessionTitle,
  forgetSession,
  isWorkspaceSessionPollerActive,
  onActiveSessionAnnounced,
  onSessionsSnapshotAnnounced,
  onSessionTitleAnnounced,
  markSeen,
  readActiveSessionId,
  readSeenAt,
  resolveActiveSessionId,
  writeActiveSessionId,
} from "./active-session-pointer";

const PREFERRED_AGENT_KEY = "speckit_studio_agent";
/** Same cadence as the sidebar busy indicators; background sessions show attention within ~5 s. */
const SESSION_POLL_MS = 5_000;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Shallow structural equality for polled `SessionSummary[]` so unchanged 5s polls skip React re-renders. */
export function areSessionListsEqual(prev: readonly SessionSummary[], next: readonly SessionSummary[]): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i]!;
    const b = next[i]!;
    if (
      a.id !== b.id ||
      a.projectId !== b.projectId ||
      a.agentId !== b.agentId ||
      a.agentLabel !== b.agentLabel ||
      a.title !== b.title ||
      a.titleSource !== b.titleSource ||
      a.status !== b.status ||
      a.isBusy !== b.isBusy ||
      a.pendingPermissions !== b.pendingPermissions ||
      a.isLive !== b.isLive ||
      a.runId !== b.runId ||
      a.turnCount !== b.turnCount ||
      a.lastActivityAt !== b.lastActivityAt ||
      a.isArchived !== b.isArchived ||
      a.cwd !== b.cwd ||
      a.reopen !== b.reopen ||
      a.hasSpeckitTools !== b.hasSpeckitTools ||
      a.endReason !== b.endReason ||
      a.agentSessionId !== b.agentSessionId ||
      a.sandbox?.status !== b.sandbox?.status ||
      a.sandbox?.mode !== b.sandbox?.mode
    ) {
      return false;
    }
  }
  return true;
}

/** Shallow structural equality for polled `AgentListing[]` so unchanged refreshes skip React re-renders. */
export function areAgentListsEqual(prev: readonly AgentListing[], next: readonly AgentListing[]): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i]!;
    const b = next[i]!;
    if (
      a.id !== b.id ||
      a.label !== b.label ||
      a.description !== b.description ||
      a.command !== b.command ||
      a.isAvailable !== b.isAvailable ||
      a.installHint !== b.installHint ||
      a.source !== b.source ||
      a.enabled !== b.enabled ||
      a.iconUrl !== b.iconUrl ||
      a.installedVersion !== b.installedVersion ||
      a.latestVersion !== b.latestVersion ||
      a.updateAvailable !== b.updateAvailable
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Agent harnesses and chat sessions (live and history) for one project. Keeps the
 * active chat pointer per project and the preferred harness across projects.
 * When `initialSessionId` is provided (including `null`), it is authoritative on mount
 * so visiting a plain project URL shows the Agent landing page without touching any session.
 */
export function useGatewaySessions(
  gateway: AcpGatewayClient | null,
  projectId: string,
  initialSessionId?: string | null,
) {
  const resolveInitialSession = () =>
    initialSessionId !== undefined ? initialSessionId : readActiveSessionId(localStorage, projectId);
  const [agents, setAgents] = useState<AgentListing[]>([]);
  const [hasLoadedAgents, setHasLoadedAgents] = useState(false);
  const [hasSpeckitTools, setHasSpeckitTools] = useState(false);
  const [sandboxRuntime, setSandboxRuntime] = useState<SandboxRuntime | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeSessionId, setActiveSessionIdState] = useState<string | null>(resolveInitialSession);
  const activeSessionIdRef = useRef(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  /** The first list after opening a project verifies whether an open chat still exists. */
  const needsPointerCheck = useRef(true);
  const [agentId, setAgentIdState] = useState<string>(() => localStorage.getItem(PREFERRED_AGENT_KEY) ?? "");
  const [gatewayError, setGatewayError] = useState<string | null>(null);
  /** Read by the poll, which must not restart whenever the error changes. */
  const hasGatewayErrorRef = useRef(false);
  hasGatewayErrorRef.current = gatewayError !== null;
  /** Guards against an in-flight workspace snapshot overwriting a newer local mutation. */
  const lastMutationAtRef = useRef(0);
  const [isCreating, setIsCreating] = useState(false);
  const [regeneratingSessionIds, setRegeneratingSessionIds] = useState<ReadonlySet<string>>(() => new Set());
  const showToast = useToast();

  const activateSession = useCallback(
    (id: string | null, opts?: { announce?: boolean }) => {
      needsPointerCheck.current = false;
      activeSessionIdRef.current = id;
      writeActiveSessionId(localStorage, projectId, id);
      if (id) markSeen(localStorage, id);
      setActiveSessionIdState(id);
      if (opts?.announce !== false) {
        announceActiveSession({ projectId, sessionId: id });
      }
    },
    [projectId],
  );

  const setActiveSessionId = useCallback(
    (id: string | null) => {
      activateSession(id, { announce: true });
    },
    [activateSession],
  );

  // The sidebar or URL sync can open or close one of this project's sessions while mounted.
  useEffect(
    () =>
      onActiveSessionAnnounced((change) => {
        if (change.projectId !== projectId) return;
        needsPointerCheck.current = false;
        activeSessionIdRef.current = change.sessionId;
        if (change.sessionId) markSeen(localStorage, change.sessionId);
        setActiveSessionIdState(change.sessionId);
      }),
    [projectId],
  );

  // Patch live title updates (SSE session_title, rename, regenerate) in place immediately.
  useEffect(
    () =>
      onSessionTitleAnnounced((update) => {
        if (update.projectId && update.projectId !== projectId) return;
        setSessions((prev) => {
          const idx = prev.findIndex((s) => s.id === update.sessionId);
          if (idx === -1) return prev;
          const current = prev[idx]!;
          if (current.title === update.title && current.titleSource === update.titleSource) return prev;
          const next = [...prev];
          next[idx] = { ...current, title: update.title, titleSource: update.titleSource };
          return next;
        });
      }),
    [projectId],
  );

  const setAgentId = (id: string) => {
    localStorage.setItem(PREFERRED_AGENT_KEY, id);
    setAgentIdState(id);
  };

  const refresh = useCallback(async () => {
    if (!gateway) return;
    try {
      // Settled apart: agents listing is what proves the gateway is up (no agents = offline
      // screen), so a sessions error (e.g. an unknown project) must not discard it.
      const [agentResult, sessionResult, sandboxResult] = await Promise.allSettled([
        gateway.listAgents(),
        gateway.listSessions(projectId),
        gateway.getSandboxRuntime(),
      ]);
      if (agentResult.status === "rejected") throw agentResult.reason;
      const agentRes = agentResult.value;
      setHasLoadedAgents(true);
      setAgents((prev) => (areAgentListsEqual(prev, agentRes.agents) ? prev : agentRes.agents));
      setHasSpeckitTools(agentRes.hasSpeckitTools);
      if (sandboxResult.status === "fulfilled") setSandboxRuntime(sandboxResult.value.sandbox);
      if (sessionResult.status === "rejected") throw sessionResult.reason;
      const sessionRes = sessionResult.value;
      setGatewayError(null);
      setSessions((prev) => (areSessionListsEqual(prev, sessionRes.sessions) ? prev : sessionRes.sessions));
      if (needsPointerCheck.current) {
        needsPointerCheck.current = false;
        const resolved = resolveActiveSessionId(activeSessionIdRef.current, sessionRes.sessions);
        if (resolved !== activeSessionIdRef.current) {
          activeSessionIdRef.current = resolved;
          writeActiveSessionId(localStorage, projectId, resolved);
          setActiveSessionIdState(resolved);
          announceActiveSession({ projectId, sessionId: resolved });
        } else if (readActiveSessionId(localStorage, projectId) !== resolved) {
          writeActiveSessionId(localStorage, projectId, resolved);
          announceActiveSession({ projectId, sessionId: resolved });
        }
      }
      setAgentIdState((current) => {
        if (agentRes.agents.some((a) => a.id === current && a.isAvailable)) return current;
        return agentRes.agents.find((a) => a.isAvailable)?.id ?? "";
      });
      // Later lists never drop the active chat: one may predate a session created moments
      // ago. A chat that is really gone is reported by its event stream (404) → recoverFromGone.
    } catch (error) {
      setGatewayError(messageOf(error));
    }
  }, [gateway, projectId]);

  const initialSessionRef = useRef(initialSessionId);
  initialSessionRef.current = initialSessionId;
  useEffect(() => {
    needsPointerCheck.current = true;
    const next = initialSessionRef.current !== undefined ? initialSessionRef.current : readActiveSessionId(localStorage, projectId);
    activeSessionIdRef.current = next;
    setActiveSessionIdState(next);
    void refresh();
  }, [refresh, projectId]);

  useEffect(
    () =>
      subscribeAgentCatalogChanged(() => {
        void refresh();
      }),
    [refresh],
  );

  // Consume workspace-level session snapshots from the sidebar poller so the active Agent view
  // stays fresh without issuing a duplicate per-project poll.
  useEffect(
    () =>
      onSessionsSnapshotAnnounced((snapshot) => {
        if (hasGatewayErrorRef.current) return;
        if (snapshot.startedAt < lastMutationAtRef.current) return;
        const nextForProject = snapshot.sessions.filter((s) => s.projectId === projectId);
        setSessions((prev) => (areSessionListsEqual(prev, nextForProject) ? prev : nextForProject));
        const open = readActiveSessionId(localStorage, projectId);
        if (open) markSeen(localStorage, open);
      }),
    [projectId],
  );

  // Poll the project's sessions while the page is visible, so background chats show their state.
  // When the workspace-level poller is mounted and healthy, skip the redundant request.
  useEffect(() => {
    if (!gateway) return;
    let isCancelled = false;
    const poll = () => {
      if (document.visibilityState !== "visible") return;
      // While an error shows, retry everything, so the page recovers without a click on Retry.
      if (hasGatewayErrorRef.current) {
        void refresh();
        return;
      }
      if (isWorkspaceSessionPollerActive()) return;
      gateway
        .listSessions(projectId)
        .then((res) => {
          if (isCancelled) return;
          setSessions((prev) => (areSessionListsEqual(prev, res.sessions) ? prev : res.sessions));
          // The open chat is being watched, so its activity counts as seen.
          const open = readActiveSessionId(localStorage, projectId);
          if (open) markSeen(localStorage, open);
        })
        .catch((error: unknown) => {
          if (!isCancelled) setGatewayError(messageOf(error));
        });
    };
    const timer = window.setInterval(poll, SESSION_POLL_MS);
    document.addEventListener("visibilitychange", poll);
    return () => {
      isCancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [gateway, projectId, refresh]);

  /** The open chat was deleted elsewhere: return to the Agent landing page instead of an error. */
  const recoverFromGone = useCallback(
    (goneId: string) => {
      lastMutationAtRef.current = Date.now();
      setActiveSessionId(null);
      setSessions((prev) => prev.filter((s) => s.id !== goneId));
    },
    [setActiveSessionId],
  );

  /** Starts a new agent session for this project and optionally defers activating/announcing it. */
  const startSession = async (options: {
    withSpeckitTools: boolean;
    sandbox?: { mode: SandboxMode };
    launchOptions?: Record<string, boolean>;
    initialModeId?: string;
    initialConfigOptions?: Record<string, string | boolean>;
    deferActivation?: boolean;
  }): Promise<SessionSummary | null> => {
    if (!gateway || !agentId) return null;
    setIsCreating(true);
    try {
      const { session } = await gateway.createSession({
        agentId,
        projectId,
        withSpeckitTools: options.withSpeckitTools,
        ...(options.sandbox ? { sandbox: options.sandbox } : {}),
        ...(options.launchOptions ? { launchOptions: options.launchOptions } : {}),
        ...(options.initialModeId ? { initialModeId: options.initialModeId } : {}),
        ...(options.initialConfigOptions ? { initialConfigOptions: options.initialConfigOptions } : {}),
      });
      lastMutationAtRef.current = Date.now();
      setSessions((prev) => [session, ...prev.filter((s) => s.id !== session.id)]);
      if (!options.deferActivation) {
        setActiveSessionId(session.id);
      }
      setGatewayError(null);
      return session;
    } catch (error) {
      setGatewayError(messageOf(error));
      return null;
    } finally {
      setIsCreating(false);
    }
  };

  /** Stop a running session's agent; it stays listed as ended history. */
  const endSession = async (id: string) => {
    if (!gateway) return;
    try {
      const { session } = await gateway.endSession(id);
      lastMutationAtRef.current = Date.now();
      setSessions((prev) => prev.map((s) => (s.id === id ? session : s)));
    } catch (error) {
      setGatewayError(messageOf(error));
    }
  };

  const renameSession = async (id: string, title: string) => {
    if (!gateway) return;
    try {
      const { session } = await gateway.renameSession(id, title);
      lastMutationAtRef.current = Date.now();
      setSessions((prev) => prev.map((s) => (s.id === id ? session : s)));
      if (session.title) {
        announceSessionTitle({
          projectId: session.projectId,
          sessionId: session.id,
          title: session.title,
          titleSource: session.titleSource ?? "custom",
        });
      }
    } catch (error) {
      setGatewayError(messageOf(error));
    }
  };

  /** Request a fresh short title on demand; shows a non-blocking toast on failure and keeps the current title. */
  const regenerateSessionTitle = async (id: string) => {
    if (!gateway) return;
    setRegeneratingSessionIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    try {
      const { session } = await gateway.regenerateSessionTitle(id);
      lastMutationAtRef.current = Date.now();
      setSessions((prev) => prev.map((s) => (s.id === id ? session : s)));
      if (session.title) {
        announceSessionTitle({
          projectId: session.projectId,
          sessionId: session.id,
          title: session.title,
          titleSource: session.titleSource ?? "generated",
        });
      }
    } catch {
      showToast({ body: REGENERATE_TITLE_FAILED_MESSAGE });
    } finally {
      setRegeneratingSessionIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  /** Archive (ends it if running) or unarchive; an open chat stays open, now read-only. */
  const setSessionArchived = async (id: string, isArchived: boolean) => {
    if (!gateway) return;
    try {
      const { session } = await gateway.setSessionArchived(id, isArchived);
      lastMutationAtRef.current = Date.now();
      setSessions((prev) => prev.map((s) => (s.id === id ? session : s)));
    } catch (error) {
      setGatewayError(messageOf(error));
    }
  };

  /** Permanently delete a session; returns `"unexported_changes"` if clone work needs explicit discard confirmation. */
  const deleteSession = async (
    id: string,
    nextActiveId: string | null = null,
    opts: { discard?: boolean } = {},
  ): Promise<"deleted" | "unexported_changes" | "error"> => {
    if (!gateway) return "error";
    let agentHistoryDeleted: boolean | undefined;
    try {
      ({ agentHistoryDeleted } = await gateway.deleteSession(id, opts));
    } catch (error) {
      if (error instanceof GatewayError && error.code === "unexported_changes") {
        return "unexported_changes";
      }
      setGatewayError(messageOf(error));
      return "error";
    }
    const deleted = sessions.find((s) => s.id === id);
    const removedIds = new Set<string>([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const s of sessions) {
        if (s.parentSessionId && removedIds.has(s.parentSessionId) && !removedIds.has(s.id)) {
          removedIds.add(s.id);
          grew = true;
        }
      }
    }
    // An unused session (replaced before its first message) has no conversation worth mentioning.
    if (agentHistoryDeleted === false && deleted && deleted.turnCount > 0) {
      showToast({ body: agentKeptHistoryMessage(deleted.agentLabel) });
    }
    for (const removedId of removedIds) {
      forgetSession(localStorage, projectId, removedId);
      transcriptCache.delete(removedId);
    }
    lastMutationAtRef.current = Date.now();
    setSessions((prev) => prev.filter((s) => !removedIds.has(s.id)));
    if (activeSessionId && removedIds.has(activeSessionId)) setActiveSessionId(nextActiveId);
    return "deleted";
  };

  return {
    agents,
    hasLoadedAgents,
    hasSpeckitTools,
    sandboxRuntime,
    sessions,
    activeSession: sessions.find((s) => s.id === activeSessionId) ?? null,
    activeSessionId,
    setActiveSessionId,
    activateSession,
    agentId,
    setAgentId,
    gatewayError,
    clearGatewayError: () => setGatewayError(null),
    isCreating,
    refresh,
    recoverFromGone,
    startSession,
    endSession,
    renameSession,
    regenerateSessionTitle,
    regeneratingSessionIds,
    setSessionArchived,
    deleteSession,
    seenAt: (id: string) => readSeenAt(localStorage, id),
  };
}
