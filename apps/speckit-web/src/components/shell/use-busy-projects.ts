import { useEffect, useMemo, useState } from "react";
import type { SessionSummary } from "../../acp/types";

type ActivityListener = (projectId: string, isBusy: boolean) => void;
const activityListeners = new Set<ActivityListener>();

/** Notify the sidebar immediately when the active chat starts or finishes a turn. */
export function notifyProjectBusy(projectId: string, isBusy: boolean): void {
  for (const listener of activityListeners) listener(projectId, isBusy);
}

/** Pure combiner for project IDs with a busy ACP session or instant local activity. */
export function collectBusyProjectIds(
  sessions: readonly Pick<SessionSummary, "projectId" | "isBusy">[],
  localBusy: ReadonlyMap<string, boolean>,
): Set<string> {
  const busy = new Set<string>();
  for (const session of sessions) {
    if (session.isBusy) busy.add(session.projectId);
  }
  for (const [projectId, isBusy] of localBusy) {
    if (isBusy) busy.add(projectId);
  }
  return busy;
}

/**
 * Tracks which projects currently have a running agent turn (ACP session)
 * so the sidebar can show a subtle spinner per project. Derives remote state
 * from the shared workspace session list instead of running a separate poll.
 */
export function useBusyProjects(
  sessions: readonly Pick<SessionSummary, "projectId" | "isBusy">[],
): ReadonlySet<string> {
  const [localBusy, setLocalBusy] = useState<Map<string, boolean>>(() => new Map());

  // Instant feedback for the active tab's live SSE stream without waiting for the next poll.
  useEffect(() => {
    const onActivity: ActivityListener = (projectId, isBusy) => {
      if (!projectId) return;
      setLocalBusy((prev) => {
        if (prev.get(projectId) === isBusy) return prev;
        const next = new Map(prev);
        if (isBusy) next.set(projectId, true);
        else next.delete(projectId);
        return next;
      });
    };
    activityListeners.add(onActivity);
    return () => {
      activityListeners.delete(onActivity);
    };
  }, []);

  return useMemo(() => collectBusyProjectIds(sessions, localBusy), [sessions, localBusy]);
}
