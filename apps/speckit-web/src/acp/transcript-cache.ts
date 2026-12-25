import type { Transcript } from "./transcript";

/** How many viewed sessions stay in memory; older ones are replayed from the gateway again. */
export const TRANSCRIPT_CACHE_LIMIT = 20;

export interface CachedTranscript {
  transcript: Transcript;
  /** The run had ended: its transcript is complete and needs no stream. */
  isEnded: boolean;
  /**
   * The agent run the transcript came from. Every reopen starts a new run whose events
   * start again at seq 1, so a transcript is only reused for the same run.
   */
  runId: string | null;
}

/** Least-recently-used map of session id → its latest run's transcript, so revisiting a session is instant. */
export class TranscriptCache {
  private readonly entries = new Map<string, CachedTranscript>();

  constructor(private readonly limit: number = TRANSCRIPT_CACHE_LIMIT) {}

  /** The cached transcript, only when it belongs to `runId` (null: the session isn't running). */
  get(sessionId: string, runId: string | null): CachedTranscript | undefined {
    const entry = this.entries.get(sessionId);
    if (!entry || entry.runId !== runId) return undefined;
    // Re-insert so this session becomes the most recently used.
    this.entries.delete(sessionId);
    this.entries.set(sessionId, entry);
    return entry;
  }

  set(sessionId: string, entry: CachedTranscript): void {
    this.entries.delete(sessionId);
    this.entries.set(sessionId, entry);
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) return;
      this.entries.delete(oldest);
    }
  }

  delete(sessionId: string): void {
    this.entries.delete(sessionId);
  }
}

/** Shared by every chat view in this tab (Agent page and Focus assistant). */
export const transcriptCache = new TranscriptCache();
