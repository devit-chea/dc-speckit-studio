import {
  DICTATION_MAX_DURATION_MS,
  DICTATION_STOP_TIMEOUT_MS,
  DICTATION_SUBSCRIBER_GRACE_MS,
  type DictationServerEvent,
  type DictationSessionState,
  type HexDictationLevel,
  type HexDictationRecording,
} from "./hex-dictation.runtime.js";

export type DictationSubscriber = (event: DictationServerEvent, terminal: boolean) => void;

export type DictationTimerHandle = ReturnType<typeof setTimeout>;

export interface DictationSessionTimers {
  now(): number;
  setTimeout(callback: () => void, ms: number): DictationTimerHandle;
  clearTimeout(handle: DictationTimerHandle): void;
}

function unrefTimer(handle: DictationTimerHandle): DictationTimerHandle {
  const maybe = handle as unknown as { unref?: () => void };
  if (typeof maybe.unref === "function") maybe.unref();
  return handle;
}

export const defaultDictationTimers: DictationSessionTimers = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => unrefTimer(setTimeout(callback, ms)),
  clearTimeout: (handle) => clearTimeout(handle),
};

export interface DictationSessionOptions {
  id: string;
  startedAt: number;
  runtimeHandle: HexDictationRecording;
  cleanupAbort: AbortController;
  onAutoStop?: (session: DictationSession) => void;
  onFinishTimeout?: (session: DictationSession) => void;
  onDisconnectGrace?: (session: DictationSession) => void;
  timers?: DictationSessionTimers;
}

/**
 * Pure-ish transient state machine for one dictation session.
 * Owns timing bounds, subscriber tracking, latest level, and idempotent transitions.
 * Runtime finish/cancel side effects are delegated through injected callbacks/service.
 */
export class DictationSession {
  readonly id: string;
  state: DictationSessionState = "recording";
  readonly startedAt: number;
  readonly autoStopAt: number;
  autoStopped = false;
  stopRequestedAt: number | null = null;
  finishDeadlineAt: number | null = null;
  readonly runtimeHandle: HexDictationRecording;
  lastLevel: HexDictationLevel | null = null;
  readonly subscribers = new Map<number, DictationSubscriber>();
  disconnectTimer: DictationTimerHandle | null = null;
  readonly cleanupAbort: AbortController;
  generation = 0;

  private readonly timers: DictationSessionTimers;
  private readonly onAutoStop: ((session: DictationSession) => void) | undefined;
  private readonly onFinishTimeout: ((session: DictationSession) => void) | undefined;
  private readonly onDisconnectGrace: ((session: DictationSession) => void) | undefined;
  private autoStopTimer: DictationTimerHandle | null = null;
  private finishTimer: DictationTimerHandle | null = null;
  private nextSubscriberId = 1;
  private closed = false;

  constructor(options: DictationSessionOptions) {
    this.id = options.id;
    this.startedAt = options.startedAt;
    this.autoStopAt = options.startedAt + DICTATION_MAX_DURATION_MS;
    this.runtimeHandle = options.runtimeHandle;
    this.cleanupAbort = options.cleanupAbort;
    this.timers = options.timers ?? defaultDictationTimers;
    this.onAutoStop = options.onAutoStop;
    this.onFinishTimeout = options.onFinishTimeout;
    this.onDisconnectGrace = options.onDisconnectGrace;
    this.autoStopTimer = this.timers.setTimeout(() => {
      this.autoStopTimer = null;
      if (this.closed || this.state !== "recording") return;
      if (this.onAutoStop) this.onAutoStop(this);
      else this.requestStop(true);
    }, DICTATION_MAX_DURATION_MS);
  }

  get isTerminal(): boolean {
    return this.state === "completed" || this.state === "cancelled" || this.state === "failed";
  }

  currentStateEvent(): DictationServerEvent {
    if (this.state === "transcribing") {
      return {
        type: "state",
        state: "transcribing",
        startedAt: this.startedAt,
        maxDurationMs: DICTATION_MAX_DURATION_MS,
        stopTimeoutMs: DICTATION_STOP_TIMEOUT_MS,
        autoStopped: this.autoStopped,
      };
    }
    if (this.state === "recording") {
      return {
        type: "state",
        state: "recording",
        startedAt: this.startedAt,
        maxDurationMs: DICTATION_MAX_DURATION_MS,
        stopTimeoutMs: DICTATION_STOP_TIMEOUT_MS,
      };
    }
    return { type: "state", state: "cancelled" };
  }

  subscribe(listener: DictationSubscriber): () => void {
    const subscriberId = this.nextSubscriberId++;
    this.subscribers.set(subscriberId, listener);
    if (this.disconnectTimer !== null) {
      this.timers.clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }
    return () => {
      if (!this.subscribers.delete(subscriberId)) return;
      if (this.closed || this.isTerminal) return;
      if (this.subscribers.size > 0 || this.disconnectTimer !== null) return;
      this.disconnectTimer = this.timers.setTimeout(() => {
        this.disconnectTimer = null;
        if (this.closed || this.isTerminal || this.subscribers.size > 0) return;
        this.onDisconnectGrace?.(this);
      }, DICTATION_SUBSCRIBER_GRACE_MS);
    };
  }

  emit(event: DictationServerEvent, terminal = false): void {
    for (const listener of Array.from(this.subscribers.values())) {
      try {
        listener(event, terminal);
      } catch {
        // A single broken SSE observer must not break session lifecycle/broadcast.
      }
    }
  }

  recordLevel(sample: HexDictationLevel): boolean {
    if (this.closed || this.state !== "recording") return false;
    if (!Number.isFinite(sample.rmsDb) || !Number.isFinite(sample.peakDb)) return false;
    const level = { rmsDb: sample.rmsDb, peakDb: sample.peakDb };
    this.lastLevel = level;
    this.emit({ type: "level", rmsDb: level.rmsDb, peakDb: level.peakDb }, false);
    return true;
  }

  requestStop(autoStopped: boolean): "started" | "already-transcribing" | "terminal" {
    if (this.state === "transcribing") return "already-transcribing";
    if (this.state !== "recording" || this.closed) return "terminal";

    this.state = "transcribing";
    this.autoStopped = autoStopped;
    const now = this.timers.now();
    this.stopRequestedAt = now;
    this.finishDeadlineAt = now + DICTATION_STOP_TIMEOUT_MS;
    this.clearAutoStopTimer();
    this.emit(
      {
        type: "state",
        state: "transcribing",
        startedAt: this.startedAt,
        maxDurationMs: DICTATION_MAX_DURATION_MS,
        stopTimeoutMs: DICTATION_STOP_TIMEOUT_MS,
        autoStopped,
      },
      false,
    );
    this.finishTimer = this.timers.setTimeout(() => {
      this.finishTimer = null;
      if (this.closed || this.state !== "transcribing") return;
      this.onFinishTimeout?.(this);
    }, DICTATION_STOP_TIMEOUT_MS);
    return "started";
  }

  markTerminal(state: "completed" | "cancelled" | "failed", event: DictationServerEvent): boolean {
    if (this.closed || this.isTerminal) return false;
    this.state = state;
    this.generation += 1;
    this.closed = true;
    this.clearTimers();
    this.lastLevel = null;
    this.emit(event, true);
    this.subscribers.clear();
    return true;
  }

  dispose(): void {
    this.closed = true;
    this.clearTimers();
    this.subscribers.clear();
  }

  private clearAutoStopTimer(): void {
    if (this.autoStopTimer !== null) {
      this.timers.clearTimeout(this.autoStopTimer);
      this.autoStopTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearAutoStopTimer();
    if (this.finishTimer !== null) {
      this.timers.clearTimeout(this.finishTimer);
      this.finishTimer = null;
    }
    if (this.disconnectTimer !== null) {
      this.timers.clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }
  }
}
