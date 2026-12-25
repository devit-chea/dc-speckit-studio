import type { HarnessUsageSnapshot, SessionSummary, TitleSource } from "../../acp/types";

const ACTIVE_SESSION_KEY = "speckit_studio_agent_session";

/** The subset of Web Storage used here, so tests can pass an in-memory fake. */
export type PointerStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function pointerKey(projectId: string): string {
  return `${ACTIVE_SESSION_KEY}:${projectId}`;
}

/**
 * The project's last-open chat. Kept in localStorage (not sessionStorage) so a reload,
 * a new tab, or a new window all reopen the same conversation.
 */
export function readActiveSessionId(storage: PointerStorage, projectId: string): string | null {
  return storage.getItem(pointerKey(projectId));
}

export function writeActiveSessionId(storage: PointerStorage, projectId: string, sessionId: string | null): void {
  if (sessionId) storage.setItem(pointerKey(projectId), sessionId);
  else storage.removeItem(pointerKey(projectId));
}

/**
 * Which chat to show: the requested/remembered one if it still exists, else none
 * (the Agent landing page). Never auto-opens another session when none was asked for.
 */
export function resolveActiveSessionId(pointerId: string | null, sessions: SessionSummary[]): string | null {
  if (pointerId && sessions.some((s) => s.id === pointerId)) return pointerId;
  return null;
}

const ACTIVE_SESSION_EVENT = "speckit:active-session";

export interface ActiveSessionChange {
  projectId: string;
  sessionId: string | null;
}

/**
 * Tell this tab the project's open chat changed. The `storage` event only reaches other
 * tabs, so the sidebar and an already-mounted chat page listen for this instead.
 */
export function announceActiveSession(change: ActiveSessionChange): void {
  window.dispatchEvent(new CustomEvent<ActiveSessionChange>(ACTIVE_SESSION_EVENT, { detail: change }));
}

/** Subscribe to `announceActiveSession`; returns the unsubscribe function. */
export function onActiveSessionAnnounced(listener: (change: ActiveSessionChange) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<ActiveSessionChange>).detail);
  window.addEventListener(ACTIVE_SESSION_EVENT, handler);
  return () => window.removeEventListener(ACTIVE_SESSION_EVENT, handler);
}

const SESSION_TITLE_EVENT = "speckit:session-title";

export interface SessionTitleUpdate {
  projectId: string;
  sessionId: string;
  title: string;
  titleSource: TitleSource;
}

/** Broadcast an in-place session title update so the sidebar and Agent header sync immediately. */
export function announceSessionTitle(update: SessionTitleUpdate): void {
  window.dispatchEvent(new CustomEvent<SessionTitleUpdate>(SESSION_TITLE_EVENT, { detail: update }));
}

/** Subscribe to `announceSessionTitle`; returns the unsubscribe function. */
export function onSessionTitleAnnounced(listener: (update: SessionTitleUpdate) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<SessionTitleUpdate>).detail);
  window.addEventListener(SESSION_TITLE_EVENT, handler);
  return () => window.removeEventListener(SESSION_TITLE_EVENT, handler);
}

const HARNESS_USAGE_EVENT = "speckit:harness-usage";

/** Broadcast a passive harness usage snapshot update received from a live ACP turn. */
export function announceHarnessUsage(usage: HarnessUsageSnapshot): void {
  window.dispatchEvent(new CustomEvent<HarnessUsageSnapshot>(HARNESS_USAGE_EVENT, { detail: usage }));
}

/** Subscribe to `announceHarnessUsage`; returns the unsubscribe function. */
export function onHarnessUsageAnnounced(listener: (usage: HarnessUsageSnapshot) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<HarnessUsageSnapshot>).detail);
  window.addEventListener(HARNESS_USAGE_EVENT, handler);
  return () => window.removeEventListener(HARNESS_USAGE_EVENT, handler);
}

const SESSIONS_SNAPSHOT_EVENT = "speckit:sessions-snapshot";

export interface SessionsSnapshot {
  sessions: readonly SessionSummary[];
  startedAt: number;
}

let workspaceSessionPollerCount = 0;

/** Mark a workspace-level session poller as active; returns an unregister callback. */
export function registerWorkspaceSessionPoller(): () => void {
  workspaceSessionPollerCount += 1;
  return () => {
    workspaceSessionPollerCount = Math.max(0, workspaceSessionPollerCount - 1);
  };
}

/** True while a workspace-level poller is broadcasting fresh snapshots for all visible projects. */
export function isWorkspaceSessionPollerActive(): boolean {
  return workspaceSessionPollerCount > 0;
}

/** Broadcast a full visible-sessions snapshot so open Agent pages stay in sync without polling separately. */
export function announceSessionsSnapshot(snapshot: SessionsSnapshot): void {
  window.dispatchEvent(new CustomEvent<SessionsSnapshot>(SESSIONS_SNAPSHOT_EVENT, { detail: snapshot }));
}

/** Subscribe to `announceSessionsSnapshot`; returns the unsubscribe function. */
export function onSessionsSnapshotAnnounced(listener: (snapshot: SessionsSnapshot) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<SessionsSnapshot>).detail);
  window.addEventListener(SESSIONS_SNAPSHOT_EVENT, handler);
  return () => window.removeEventListener(SESSIONS_SNAPSHOT_EVENT, handler);
}

const SEEN_KEY = "speckit_studio_session_seen";

/** When the user last looked at a session in this browser; the baseline for "new activity". */
export function readSeenAt(storage: PointerStorage, sessionId: string): string | null {
  return storage.getItem(`${SEEN_KEY}:${sessionId}`);
}

export function markSeen(storage: PointerStorage, sessionId: string, at: string = new Date().toISOString()): void {
  storage.setItem(`${SEEN_KEY}:${sessionId}`, at);
}

/** Drop everything this browser remembers about a deleted session. */
export function forgetSession(storage: PointerStorage, projectId: string, sessionId: string): void {
  storage.removeItem(`${SEEN_KEY}:${sessionId}`);
  if (readActiveSessionId(storage, projectId) === sessionId) writeActiveSessionId(storage, projectId, null);
}
