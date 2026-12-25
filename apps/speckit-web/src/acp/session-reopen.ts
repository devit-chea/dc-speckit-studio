import type { SessionSummary } from "./types";

/**
 * What opening a session does:
 * - `stream`: it's running; show its run.
 * - `reopen`: start its agent again and reopen the conversation (POST /reopen), then stream.
 * - `needs-write`: it could be reopened, but only with a write token.
 * - `cannot-reopen`: its agent declared neither replay nor resume.
 */
export type SessionOpenAction = "stream" | "reopen" | "needs-write" | "cannot-reopen";

/** `summary` is null when the session's details haven't loaded yet; reopening is then attempted. */
export function sessionOpenAction(
  summary: Pick<SessionSummary, "isLive" | "reopen" | "sandbox"> | null,
  canWrite: boolean,
): SessionOpenAction {
  if (summary?.isLive) return "stream";
  if (summary?.reopen === "none" || summary?.sandbox?.status === "removed") return "cannot-reopen";
  return canWrite ? "reopen" : "needs-write";
}

/**
 * Whether opening a session has a conversation to replay. A session with no turns (a new
 * chat, or one just started for another harness) has none, so it skips the loading state
 * and the landing stays put instead of flashing a spinner. Unknown details: assume it does.
 */
export function hasHistoryToLoad(summary: Pick<SessionSummary, "turnCount"> | null): boolean {
  return summary === null || summary.turnCount > 0;
}
