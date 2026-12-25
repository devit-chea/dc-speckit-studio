import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { announceHarnessUsage, announceSessionTitle } from "../components/agent/active-session-pointer";
import { GatewayError, type AcpGatewayClient, type ReplayedMarker } from "./gateway-client";
import type { QuestionSubmitError } from "./question-form";
import { hasHistoryToLoad, sessionOpenAction } from "./session-reopen";
import { EMPTY_TRANSCRIPT, reduceTranscriptBatch, type Transcript } from "./transcript";
import { transcriptCache } from "./transcript-cache";
import type { GatewayEvent, PromptImageInput, QuestionResponse, SessionSummary } from "./types";

function isTerminalStatus(event: GatewayEvent): boolean {
  return event.type === "status" && (event.status === "closed" || event.status === "failed");
}

const RECONNECT_DELAY_MS = 1_500;
/**
 * Gateways from before the "replayed" marker never send it. After this long with no events
 * at all, treat the replay as done. Measured from the last event, so a slow replay that is
 * still arriving never trips it.
 */
const REPLAY_IDLE_FALLBACK_MS = 2_000;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A failed question answer, with the gateway's per-field messages when it sent them. */
function toQuestionSubmitError(error: unknown): QuestionSubmitError {
  if (!(error instanceof GatewayError)) return { code: "network_error", message: messageOf(error), fieldErrors: {} };
  const fields = error.details?.fields;
  const fieldErrors =
    fields !== null && typeof fields === "object"
      ? Object.fromEntries(Object.entries(fields).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
      : {};
  const message = error.code === "question_closed" ? "This question was already answered or closed." : error.message;
  return { code: error.code, message, fieldErrors };
}

export interface AgentSessionOptions {
  /** The session's latest known summary (read when it is opened; later polls don't restart the stream). */
  summary: SessionSummary | null;
  /** Reopening starts an agent process, which needs a write token. */
  canWrite: boolean;
}

/** Why an opened session shows no live run. */
export type OpenBlock = "needs-write" | "cannot-reopen";

export interface SessionViewState {
  gateway: AcpGatewayClient | null;
  sessionId: string | null;
  transcript: Transcript;
  actionError: string | null;
  isGone: boolean;
  isEnded: boolean;
  isLoadingHistory: boolean;
  openBlock: OpenBlock | null;
  /** Ref-counted in-flight mode/config updates keyed by control key (`"mode"` or `configId`). */
  pendingControlCounts: Readonly<Record<string, number>>;
}

const EMPTY_CONTROL_COUNTS: Readonly<Record<string, number>> = {};
const EMPTY_CONTROL_KEYS: ReadonlySet<string> = new Set();

/** Ref-counts concurrent updates for a control key so back-to-back changes keep the skeleton until the last settles. */
export function adjustPendingControl(
  counts: Readonly<Record<string, number>>,
  controlKey: string,
  delta: 1 | -1,
): Readonly<Record<string, number>> {
  const nextCount = (counts[controlKey] ?? 0) + delta;
  if (nextCount <= 0) {
    if (!(controlKey in counts)) return counts;
    const next = { ...counts };
    delete next[controlKey];
    return Object.keys(next).length === 0 ? EMPTY_CONTROL_COUNTS : next;
  }
  return { ...counts, [controlKey]: nextCount };
}

/**
 * Synchronous initial view for `(gateway, sessionId, summary)` before any effect runs.
 * Opening, switching, or refreshing a chat immediately shows either its cached transcript
 * or the loading state instead of flashing `AgentLanding` for one frame before effects run.
 */
export function resolveInitialSessionView(
  gateway: AcpGatewayClient | null,
  sessionId: string | null,
  summary: SessionSummary | null,
): SessionViewState {
  const matchedSummary = summary?.id === sessionId ? summary : null;
  const runId = matchedSummary?.isLive ? matchedSummary.runId : null;
  const cached = sessionId && runId ? transcriptCache.get(sessionId, runId) : undefined;
  return {
    gateway,
    sessionId,
    transcript: cached?.transcript ?? EMPTY_TRANSCRIPT,
    actionError: null,
    isGone: false,
    isEnded: Boolean(cached?.isEnded),
    isLoadingHistory: Boolean(gateway && sessionId && !cached && hasHistoryToLoad(matchedSummary)),
    openBlock: null,
    pendingControlCounts: EMPTY_CONTROL_COUNTS,
  };
}

/**
 * True while a session expected to have history is still in `"starting"` with no items yet.
 * Keeps the loading spinner up if the gateway's replay marker arrives before a reopened run
 * finishes `session/load`, preventing an `AgentLanding` flash between loading and messages.
 */
export function isAwaitingInitialHistory(
  shouldWaitForHistory: boolean,
  transcript: Pick<Transcript, "status" | "items">,
): boolean {
  return shouldWaitForHistory && transcript.status === "starting" && transcript.items.length === 0;
}

/**
 * Transcript for one gateway session. Opening a session that isn't running reopens it
 * through its agent (POST /reopen), so the agent replays the conversation; only the first
 * connection after the user opens a session does that, never a reconnect or a run ending
 * while watched (`reopen()` does it on request). Replayed history is rendered in one pass
 * (until the gateway's "replayed" marker); live events stream per frame. Transcripts are
 * cached per agent run, so revisiting a session resumes from where it was.
 */
export function useAgentSession(gateway: AcpGatewayClient | null, sessionId: string | null, options: AgentSessionOptions) {
  const [state, setState] = useState<SessionViewState>(() =>
    resolveInitialSessionView(gateway, sessionId, options.summary),
  );
  // Keyed by `(gateway, sessionId)` so switching sessions immediately derives the next view
  // before the effect below connects, never flashing AgentLanding or the previous transcript.
  const view =
    state.gateway === gateway && state.sessionId === sessionId
      ? state
      : resolveInitialSessionView(gateway, sessionId, options.summary);
  /** Bumped by `reopen()` to reconnect and allow one reopen. */
  const [reopenRequest, setReopenRequest] = useState(0);
  const lastSeqRef = useRef(view.transcript.lastSeq);
  const summaryRef = useRef(options.summary);
  summaryRef.current = options.summary;
  const canWriteRef = useRef(options.canWrite);
  canWriteRef.current = options.canWrite;

  useEffect(() => {
    const summary = summaryRef.current?.id === sessionId ? summaryRef.current : null;
    let runId = summary?.isLive ? summary.runId : null;
    const cached = sessionId && runId ? transcriptCache.get(sessionId, runId) : undefined;
    // This effect owns the transcript for `sessionId`; `current` is its latest value.
    let current = cached?.transcript ?? EMPTY_TRANSCRIPT;
    const shouldLoadHistory = Boolean(gateway && sessionId && !cached && hasHistoryToLoad(summary));
    let isLoading = shouldLoadHistory;
    let hasEnded = Boolean(cached?.isEnded);
    lastSeqRef.current = current.lastSeq;
    // A cached transcript is shown at once, so only a first visit to a chat with turns shows the loading state.
    setState({
      gateway,
      sessionId,
      transcript: current,
      actionError: null,
      isGone: false,
      isEnded: hasEnded,
      isLoadingHistory: isLoading,
      openBlock: null,
      pendingControlCounts: EMPTY_CONTROL_COUNTS,
    });
    // An ended run's cached transcript is complete: nothing more can arrive.
    if (!gateway || !sessionId || cached?.isEnded) return;

    const abort = new AbortController();
    const patchState = (patch: Partial<Omit<SessionViewState, "gateway" | "sessionId">>) => {
      if (abort.signal.aborted) return;
      setState((prev) => (prev.gateway === gateway && prev.sessionId === sessionId ? { ...prev, ...patch } : prev));
    };

    const commit = (events: GatewayEvent[], commitOptions?: { keepLoading?: boolean; forceStopLoading?: boolean }) => {
      if (events.length > 0) {
        current = reduceTranscriptBatch(current, events);
        transcriptCache.set(sessionId, { transcript: current, isEnded: hasEnded, runId });
      }
      const nextLoading = commitOptions?.forceStopLoading
        ? false
        : isLoading && (Boolean(commitOptions?.keepLoading) || isAwaitingInitialHistory(shouldLoadHistory, current));
      const loadingChanged = nextLoading !== isLoading;
      if (events.length === 0 && !loadingChanged) return;
      isLoading = nextLoading;
      patchState({
        ...(events.length > 0 ? { transcript: current } : {}),
        ...(loadingChanged ? { isLoadingHistory: isLoading } : {}),
      });
    };

    // Live events stream in many tiny chunks; apply them at most once per frame so the
    // reply grows smoothly instead of re-rendering for every chunk.
    let pending: GatewayEvent[] = [];
    let frame: number | null = null;
    const flush = (flushOptions?: { keepLoading?: boolean }) => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      const batch = pending;
      pending = [];
      commit(batch, flushOptions);
    };

    // Replayed history is held back and applied in one render, so an old conversation
    // appears whole instead of re-typing itself as the backlog trickles in.
    let isReplaying = true;
    let replayBacklog: GatewayEvent[] = [];
    let replayFallback: number | null = null;
    /** The last marker said the session has no live run. */
    let isNotRunning = false;
    const finishReplay = (replayOptions?: { keepLoading?: boolean; forceStopLoading?: boolean }) => {
      if (replayFallback !== null) window.clearTimeout(replayFallback);
      replayFallback = null;
      if (!isReplaying) return;
      isReplaying = false;
      // Live events from before a reconnect have lower seqs than the backlog: apply them first,
      // or the reducer would drop them as already seen.
      flush({ keepLoading: true });
      const backlog = replayBacklog;
      replayBacklog = [];
      commit(backlog, replayOptions);
      let latestUsageEvent: Extract<GatewayEvent, { type: "harness_usage" }> | null = null;
      let sentTitle = false;
      for (let i = backlog.length - 1; i >= 0; i -= 1) {
        const evt = backlog[i];
        if (!sentTitle && evt?.type === "session_title") {
          announceSessionTitle({
            projectId: summaryRef.current?.projectId ?? "",
            sessionId,
            title: evt.title,
            titleSource: evt.source,
          });
          sentTitle = true;
        }
        if (!latestUsageEvent && evt?.type === "harness_usage") {
          latestUsageEvent = evt;
        }
        if (sentTitle && latestUsageEvent) break;
      }
      if (latestUsageEvent) announceHarnessUsage(latestUsageEvent.usage);
    };
    const onReplayed = (marker: ReplayedMarker) => {
      isNotRunning = marker.runId === null;
      if (marker.runId !== null && marker.runId !== runId) runId = marker.runId;
      finishReplay({ keepLoading: isNotRunning });
    };
    const armReplayFallback = () => {
      if (replayFallback !== null) window.clearTimeout(replayFallback);
      replayFallback = window.setTimeout(() => {
        finishReplay({ forceStopLoading: true });
        if (isLoading) {
          isLoading = false;
          patchState({ isLoadingHistory: false });
        }
      }, REPLAY_IDLE_FALLBACK_MS);
    };

    const onEvent = (event: GatewayEvent) => {
      lastSeqRef.current = Math.max(lastSeqRef.current, event.seq);
      if (isTerminalStatus(event)) hasEnded = true;
      if (isReplaying) {
        replayBacklog.push(event);
        armReplayFallback();
        return;
      }
      if (event.type === "session_title") {
        announceSessionTitle({
          projectId: summaryRef.current?.projectId ?? "",
          sessionId,
          title: event.title,
          titleSource: event.source,
        });
      }
      if (event.type === "harness_usage") {
        announceHarnessUsage(event.usage);
      }
      pending.push(event);
      if (frame === null) frame = requestAnimationFrame(() => flush());
    };

    let wasDeleted = false;
    const markGone = () => {
      wasDeleted = true;
      isLoading = false;
      transcriptCache.delete(sessionId);
      current = { ...current, status: "closed", statusMessage: "Session was deleted" };
      patchState({ transcript: current, isGone: true, isLoadingHistory: false });
    };

    /** Not running when opened: reopen through the agent if allowed. Returns false to stop. */
    const reopenRun = async (): Promise<boolean> => {
      const action = sessionOpenAction(summary ? { ...summary, isLive: false } : null, canWriteRef.current);
      if (action === "needs-write" || action === "cannot-reopen") {
        isLoading = false;
        patchState({ openBlock: action, isLoadingHistory: false });
        return false;
      }
      try {
        const { session } = await gateway.reopenSession(sessionId);
        // A new run replays from seq 1: start a fresh transcript for it.
        runId = session.runId;
        current = EMPTY_TRANSCRIPT;
        lastSeqRef.current = 0;
        patchState({ transcript: current, isEnded: false });
        return true;
      } catch (error) {
        if (abort.signal.aborted) return false;
        if ((error as { status?: number }).status === 404) {
          markGone();
          return false;
        }
        // Agent missing, conversation gone, limit reached…: say why once; the user can retry.
        isLoading = false;
        patchState({ actionError: messageOf(error), isLoadingHistory: false });
        return false;
      }
    };

    const connect = async () => {
      let mayReopen = true;
      while (!abort.signal.aborted && !hasEnded) {
        // Every (re)connection replays what was missed; hold it until the marker. The idle
        // fallback is armed by the first event, not here, so a slow first byte can't trip it.
        isReplaying = true;
        isNotRunning = false;
        try {
          await gateway.streamEvents(sessionId, lastSeqRef.current, { onEvent, onReplayed }, abort.signal);
          finishReplay({ keepLoading: isNotRunning });
          if (isNotRunning) {
            // Only the first connection after an open may start the agent again.
            if (mayReopen && (await reopenRun())) {
              mayReopen = false;
              continue;
            }
            if (wasDeleted) return;
            hasEnded = true;
          }
          if (hasEnded) {
            flush({ keepLoading: true });
            isLoading = false;
            transcriptCache.set(sessionId, { transcript: current, isEnded: true, runId });
            patchState({ isEnded: true, isLoadingHistory: false });
            return;
          }
        } catch (error) {
          if (abort.signal.aborted) return;
          finishReplay({ forceStopLoading: true });
          if (isLoading) {
            isLoading = false;
            patchState({ isLoadingHistory: false });
          }
          // 404 means the session was deleted: stop retrying.
          if ((error as { status?: number }).status === 404) {
            markGone();
            return;
          }
        }
        mayReopen = false;
        await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAY_MS));
      }
    };
    void connect();
    return () => {
      abort.abort();
      if (frame !== null) cancelAnimationFrame(frame);
      if (replayFallback !== null) window.clearTimeout(replayFallback);
    };
  }, [gateway, sessionId, reopenRequest]);

  const setActionError = useCallback((actionError: string | null) => {
    setState((prev) => (prev.actionError === actionError ? prev : { ...prev, actionError }));
  }, []);

  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      setActionError(null);
      try {
        await action();
        return true;
      } catch (error) {
        setActionError(messageOf(error));
        return false;
      }
    },
    [setActionError],
  );

  const send = useCallback(
    (text: string, images?: PromptImageInput[], options?: { autoTitle?: boolean; intent?: "prompt" | "steer" }) =>
      gateway && sessionId ? run(() => gateway.prompt(sessionId, text, images, options)) : Promise.resolve(false),
    [gateway, sessionId, run],
  );
  const cancel = useCallback(
    () => (gateway && sessionId ? run(() => gateway.cancel(sessionId)) : Promise.resolve(false)),
    [gateway, sessionId, run],
  );
  const respond = useCallback(
    (requestId: string, optionId: string | null) =>
      gateway && sessionId ? run(() => gateway.respondPermission(sessionId, requestId, optionId)) : Promise.resolve(false),
    [gateway, sessionId, run],
  );

  /** Answer an agent question; returns why it failed (field errors, already answered) instead of a banner. */
  const respondQuestion = useCallback(
    async (questionId: string, response: QuestionResponse): Promise<QuestionSubmitError | null> => {
      if (!gateway || !sessionId) return { code: "not_connected", message: "Not connected to the agent gateway", fieldErrors: {} };
      try {
        await gateway.respondQuestion(sessionId, questionId, response);
        return null;
      } catch (error) {
        return toQuestionSubmitError(error);
      }
    },
    [gateway, sessionId],
  );

  const runControlUpdate = useCallback(
    async (controlKey: string, action: () => Promise<unknown>) => {
      if (!gateway || !sessionId) return false;
      const targetGateway = gateway;
      const targetSessionId = sessionId;
      setState((prev) =>
        prev.gateway === targetGateway && prev.sessionId === targetSessionId
          ? { ...prev, pendingControlCounts: adjustPendingControl(prev.pendingControlCounts, controlKey, 1) }
          : prev,
      );
      try {
        return await run(action);
      } finally {
        setState((prev) =>
          prev.gateway === targetGateway && prev.sessionId === targetSessionId
            ? { ...prev, pendingControlCounts: adjustPendingControl(prev.pendingControlCounts, controlKey, -1) }
            : prev,
        );
      }
    },
    [gateway, sessionId, run],
  );

  const setMode = useCallback(
    (modeId: string) =>
      gateway && sessionId ? runControlUpdate("mode", () => gateway.setMode(sessionId, modeId)) : Promise.resolve(false),
    [gateway, sessionId, runControlUpdate],
  );
  const setConfigOption = useCallback(
    (configId: string, value: string | boolean) =>
      gateway && sessionId
        ? runControlUpdate(configId, () => gateway.setConfigOption(sessionId, configId, value))
        : Promise.resolve(false),
    [gateway, sessionId, runControlUpdate],
  );

  const updatingControlKeys = useMemo<ReadonlySet<string>>(() => {
    const keys = Object.keys(view.pendingControlCounts);
    return keys.length === 0 ? EMPTY_CONTROL_KEYS : new Set(keys);
  }, [view.pendingControlCounts]);

  return {
    transcript: view.transcript,
    /** The session was deleted; the chat should switch to another one. */
    isGone: view.isGone,
    isEnded: view.isEnded,
    isLoadingHistory: view.isLoadingHistory,
    /** Control keys (`"mode"` or `configId`) with an in-flight update on this session. */
    updatingControlKeys,
    /** Set when an opened session isn't running and can't be reopened here. */
    openBlock: view.openBlock,
    /** Reopen the session after its run ended while it was open. */
    reopen: () => setReopenRequest((n) => n + 1),
    actionError: view.actionError,
    clearActionError: () => setActionError(null),
    send,
    cancel,
    respond,
    respondQuestion,
    setMode,
    setConfigOption,
  };
}
