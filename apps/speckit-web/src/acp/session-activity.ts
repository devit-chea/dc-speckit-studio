import type { SessionSummary } from "./types";

/** What a session list shows for each session; see data-model.md §4. */
export type SessionActivity = "failed" | "ended" | "needs-you" | "working" | "idle";

/** Display state, first match wins: failed > ended > needs-you > working > idle. */
export function sessionActivity(session: SessionSummary): SessionActivity {
  if (session.status === "failed") return "failed";
  if (session.status === "closed") return "ended";
  if (session.pendingPermissions + (session.pendingQuestions ?? 0) > 0) return "needs-you";
  if (session.isBusy) return "working";
  return "idle";
}

/**
 * True when something happened in a session after the user last looked at it here.
 * Sessions never opened in this browser have no baseline, so they are not flagged.
 */
export function hasUnseenActivity(session: SessionSummary, seenAt: string | null): boolean {
  return seenAt !== null && session.lastActivityAt > seenAt;
}
