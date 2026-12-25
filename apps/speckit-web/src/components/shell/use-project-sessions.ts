import { useCallback, useEffect, useRef, useState } from "react";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import type { SessionSummary } from "../../acp/types";
import {
  announceSessionsSnapshot,
  onActiveSessionAnnounced,
  onSessionTitleAnnounced,
  registerWorkspaceSessionPoller,
} from "../agent/active-session-pointer";

/** Same cadence as the Agent page's session list. */
export const SESSION_POLL_MS = 5_000;

/**
 * Live and ended sessions of every visible workspace (projects, groups, ERD, System Design)
 * fetched in a single request for the sidebar and broadcast to open Agent views.
 */
export function useProjectSessions(
  gateway: AcpGatewayClient | null,
): { sessions: SessionSummary[]; refresh: () => void } {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const pollRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    if (!gateway) {
      setSessions([]);
      return;
    }
    let isCancelled = false;
    let latestAppliedAt = 0;
    const unregisterPoller = registerWorkspaceSessionPoller();

    const poll = async () => {
      if (document.visibilityState !== "visible") return;
      const startedAt = Date.now();
      try {
        const res = await gateway.listSessions(undefined, { includeHistory: true });
        if (isCancelled || startedAt < latestAppliedAt) return;
        latestAppliedAt = startedAt;
        setSessions(res.sessions);
        announceSessionsSnapshot({ sessions: res.sessions, startedAt });
      } catch {
        // Keep the last known list on transient errors; the next poll retries.
      }
    };

    pollRef.current = poll;
    void poll();
    const timer = window.setInterval(() => void poll(), SESSION_POLL_MS);
    const onVisibility = () => void poll();
    document.addEventListener("visibilitychange", onVisibility);
    const stopAnnounced = onActiveSessionAnnounced((change) => {
      if (!change.sessionId) return;
      if (sessionsRef.current.some((s) => s.id === change.sessionId)) return;
      void poll();
    });
    const stopTitleAnnounced = onSessionTitleAnnounced((update) => {
      setSessions((prev) => {
        const idx = prev.findIndex((s) => s.id === update.sessionId);
        if (idx === -1) return prev;
        const current = prev[idx]!;
        if (current.title === update.title && current.titleSource === update.titleSource) return prev;
        const next = [...prev];
        next[idx] = { ...current, title: update.title, titleSource: update.titleSource };
        return next;
      });
    });

    return () => {
      isCancelled = true;
      pollRef.current = null;
      unregisterPoller();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      stopAnnounced();
      stopTitleAnnounced();
    };
  }, [gateway]);

  /** Re-fetch now, e.g. right after a session action, instead of waiting for the next poll. */
  const refresh = useCallback(() => void pollRef.current?.(), []);
  return { sessions, refresh };
}
