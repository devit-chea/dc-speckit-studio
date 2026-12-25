import type { SessionSummary } from "../../acp/types";

/** Rows shown under a project before "Show more"; keeps the sidebar scannable. */
export const SIDEBAR_SESSION_LIMIT = 5;

/** A project's sessions for the sidebar: archived ones left out, running first, then most recently active. */
export function sessionsForProject(sessions: readonly SessionSummary[], projectId: string): SessionSummary[] {
  return sessions
    .filter((s) => s.projectId === projectId && !s.isArchived)
    .sort((a, b) => {
      if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
      return activityTime(b).localeCompare(activityTime(a));
    });
}

/**
 * The rows under a project: capped at the limit unless the user asked for all, or the
 * selected session (e.g. opened from the URL) would otherwise be hidden behind "Show more".
 */
export function visibleSidebarSessions(
  sessions: readonly SessionSummary[],
  selectedSessionId: string | null,
  isShowingAll: boolean,
): readonly SessionSummary[] {
  const selectedIndex = sessions.findIndex((s) => s.id === selectedSessionId);
  const isSelectedHidden = selectedIndex >= SIDEBAR_SESSION_LIMIT;
  return isShowingAll || isSelectedHidden ? sessions : sessions.slice(0, SIDEBAR_SESSION_LIMIT);
}

/** Gateways older than persistent sessions send no `lastActivityAt`; fall back so sorting never throws. */
function activityTime(session: SessionSummary): string {
  return session.lastActivityAt ?? session.createdAt ?? "";
}
