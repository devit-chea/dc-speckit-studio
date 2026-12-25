import { useEffect, useRef } from "react";
import { buildDetailHash, buildGroupHash, parseHashRoute, type AppRoute } from "../../routes";
import {
  announceActiveSession,
  onActiveSessionAnnounced,
  readActiveSessionId,
  writeActiveSessionId,
  type ActiveSessionChange,
} from "../agent/active-session-pointer";

/** Rewrite the hash without a history entry; `replaceState` fires no hashchange, so report the new route. */
function replaceHash(hash: string, onRoute: (route: AppRoute) => void): void {
  if (window.location.hash === hash) return;
  window.history.replaceState(null, "", hash);
  onRoute(parseHashRoute(hash));
}

/**
 * The open chat dictated by a route on the Agent page, or `null` when the route is not on
 * the Agent page (so switching to Specs/Config/Spaces leaves the project's pointer intact).
 * Plain `#/projects/<id>` and `#/` explicitly resolve to `sessionId: null` (Agent landing page).
 */
export function resolveRouteSessionTarget(
  route: AppRoute,
  selectedProjectId: string | null,
): ActiveSessionChange | null {
  if (route.page === "group" && route.section === "agent") {
    return { projectId: route.groupId, sessionId: route.sessionId ?? null };
  }
  if (route.page !== "detail" || route.section !== "agent") return null;
  const projectId = route.projectId ?? selectedProjectId;
  if (!projectId) return null;
  const sessionId = route.projectId ? (route.sessionId ?? null) : null;
  return { projectId, sessionId };
}

/**
 * The replacement hash when the in-app active session changes while on the Agent page,
 * or `null` when the current URL belongs to another page or project and must not be rewritten.
 */
export function resolveAnnouncedSessionHash(
  currentRoute: AppRoute,
  selectedProjectId: string | null,
  change: ActiveSessionChange,
): string | null {
  if (currentRoute.page === "group" && currentRoute.section === "agent") {
    if (currentRoute.groupId !== change.projectId) return null;
    return buildGroupHash(change.projectId, "agent", change.sessionId);
  }
  if (currentRoute.page !== "detail" || currentRoute.section !== "agent") return null;
  const matchesProject =
    currentRoute.projectId === change.projectId ||
    (currentRoute.projectId === null && selectedProjectId === change.projectId && change.sessionId !== null);
  if (!matchesProject) return null;
  return buildDetailHash(change.projectId, "agent", change.sessionId);
}

/**
 * Keeps `#/projects/<id>/sessions/<sessionId>` and the project's open chat in step.
 * URL → chat: a session URL (load, paste, back/forward) becomes the open chat, while a
 * plain project/agent URL (`#/projects/<id>` or `#/`) clears the open chat to the Agent
 * landing page without auto-opening any remembered session.
 * Chat → URL: starting, switching, or losing a chat in the app replaces the URL in place,
 * so automatic changes never pile up back-button history.
 */
export function useSessionUrlSync(
  route: AppRoute,
  selectedProjectId: string | null,
  onRoute: (route: AppRoute) => void,
): void {
  const target = resolveRouteSessionTarget(route, selectedProjectId);
  const projectId = target?.projectId ?? null;
  const sessionId = target?.sessionId ?? null;
  const hasTarget = target !== null;
  const selectedProjectRef = useRef(selectedProjectId);
  selectedProjectRef.current = selectedProjectId;

  useEffect(() => {
    if (!hasTarget || !projectId) return;
    if (readActiveSessionId(localStorage, projectId) === sessionId) return;
    writeActiveSessionId(localStorage, projectId, sessionId);
    announceActiveSession({ projectId, sessionId });
  }, [hasTarget, projectId, sessionId]);

  useEffect(
    () =>
      onActiveSessionAnnounced((change) => {
        // Read the live hash, not `route`, so a stale closure never rewrites another page's URL.
        const nextHash = resolveAnnouncedSessionHash(parseHashRoute(), selectedProjectRef.current, change);
        if (nextHash) replaceHash(nextHash, onRoute);
      }),
    [onRoute],
  );
}
