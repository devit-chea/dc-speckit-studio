import type {
  DictationCancelResponse,
  DictationCapabilities,
  DictationErrorEvent,
  DictationEventHandlers,
  DictationResultEvent,
  DictationStartResponse,
  DictationStopResponse,
} from "@speckit-studio/client/browser";
import {
  capabilityUnavailableFallback,
  errorCodeFromUnknown,
  errorNoticeForCode,
  hasInsertableTranscript,
  isTranscriptWithinLimit,
  noTransportCapabilities,
  type ComposerDictationPhase,
  type DictationLevel,
  type DictationNotice,
  type DictationSnapshot,
} from "./dictation-view-model.js";

function noticeFromError(error: unknown): DictationNotice {
  const code = errorCodeFromUnknown(error);
  let fallbackMessage: string | undefined;
  let fallbackGuidance: string | undefined;
  if (typeof error === "object" && error !== null) {
    const raw = error as {
      message?: unknown;
      body?: { error?: { details?: { guidance?: unknown } } };
    };
    if (typeof raw.message === "string") fallbackMessage = raw.message;
    const guidance = raw.body?.error?.details?.guidance;
    if (typeof guidance === "string") fallbackGuidance = guidance;
  }
  return errorNoticeForCode(code, fallbackMessage, fallbackGuidance);
}

export interface DictationTransport {
  getDictationCapabilities(): Promise<DictationCapabilities>;
  startDictation(): Promise<DictationStartResponse>;
  stopDictation(sessionId: string): Promise<DictationStopResponse>;
  cancelDictation(
    sessionId: string,
    options?: { keepalive?: boolean; signal?: AbortSignal },
  ): Promise<DictationCancelResponse>;
  streamDictationEvents(
    sessionId: string,
    handlers: DictationEventHandlers,
    signal?: AbortSignal,
  ): Promise<void>;
}

export interface ComposerDictationBinding {
  contextKey: string;
  canDictate: boolean;
  onInsertTranscript: (transcript: string) => boolean;
}

interface ActiveSession {
  ownerId: string;
  contextKey: string;
  phase: "starting" | "recording" | "transcribing";
  sessionId: string | null;
  startedAt: number | null;
  autoStopped: boolean;
  level: DictationLevel | null;
  attempt: number;
  streamAbort: AbortController | null;
}

export interface DictationControllerOptions {
  transport?: DictationTransport | null;
}

const NOTICE_COPY = {
  noSpeech: "No speech was recognized. Nothing was added to your draft.",
  autoStopped: "Recording stopped at the 5-minute limit.",
  autoStoppedNoSpeech: "Recording stopped at the 5-minute limit. No speech was recognized.",
  insertFailed: "Couldn't insert the dictation. Your draft was not changed.",
} as const;

export class DictationController {
  private readonly transport: DictationTransport | null;
  private readonly composers = new Map<string, ComposerDictationBinding>();
  private readonly listeners = new Set<() => void>();
  private capabilities: DictationCapabilities | null;
  private notice: DictationNotice | null = null;
  private active: ActiveSession | null = null;
  private errorPhase = false;
  private lastCanDictate = true;
  private attemptCounter = 0;
  private capabilitiesInFlight: Promise<void> | null = null;
  private inFlightStream: Promise<void> | null = null;
  private snapshot: DictationSnapshot;

  constructor(options: DictationControllerOptions = {}) {
    this.transport = options.transport ?? null;
    this.capabilities = this.transport ? null : noTransportCapabilities();
    this.snapshot = this.computeSnapshot();
  }

  getSnapshot = (): DictationSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  registerComposer(ownerId: string, binding: ComposerDictationBinding): void {
    this.composers.set(ownerId, binding);
    this.lastCanDictate = binding.canDictate;
    this.publish();
  }

  updateComposer(ownerId: string, patch: Partial<ComposerDictationBinding>): void {
    const prev = this.composers.get(ownerId);
    if (!prev) return;
    const next = { ...prev, ...patch };
    this.composers.set(ownerId, next);
    this.lastCanDictate = next.canDictate;
    const contextChanged = prev.contextKey !== next.contextKey;
    if (contextChanged && !this.active) {
      this.notice = null;
      this.errorPhase = false;
    }
    if (
      this.active !== null &&
      this.active.ownerId === ownerId &&
      (this.active.contextKey !== next.contextKey || !next.canDictate)
    ) {
      void this.cancel(ownerId, { silent: true });
      return;
    }
    if (contextChanged) {
      this.publish();
      return;
    }
    this.publish();
  }

  unregisterComposer(ownerId: string): void {
    this.composers.delete(ownerId);
    if (this.active !== null && this.active.ownerId === ownerId) {
      void this.cancel(ownerId, { silent: true });
      return;
    }
    this.publish();
  }

  async refreshCapabilities(): Promise<void> {
    if (this.capabilitiesInFlight !== null) return this.capabilitiesInFlight;
    if (this.transport === null) {
      this.capabilities = noTransportCapabilities();
      this.errorPhase = false;
      this.publish();
      return;
    }
    const transport = this.transport;
    const request = (async () => {
      try {
        const capabilities = await transport.getDictationCapabilities();
        this.capabilities = capabilities;
        if (capabilities.available) this.errorPhase = false;
      } catch (error) {
        if (errorCodeFromUnknown(error) !== "aborted") {
          this.capabilities = capabilityUnavailableFallback("unavailable");
        }
      } finally {
        this.capabilitiesInFlight = null;
        this.publish();
      }
    })();
    this.capabilitiesInFlight = request;
    return request;
  }

  async start(ownerId: string): Promise<void> {
    const binding = this.composers.get(ownerId);
    if (!binding || !binding.canDictate || this.transport === null) return;
    if (this.active !== null) return;
    if (this.capabilities === null) await this.refreshCapabilities();
    if (this.capabilities === null || !this.capabilities.available) return;
    if (this.active !== null) return;

    const attempt = ++this.attemptCounter;
    this.notice = null;
    this.errorPhase = false;
    this.active = {
      ownerId,
      contextKey: binding.contextKey,
      phase: "starting",
      sessionId: null,
      startedAt: null,
      autoStopped: false,
      level: null,
      attempt,
      streamAbort: null,
    };
    this.publish();

    const transport = this.transport;
    let started: DictationStartResponse;
    try {
      started = await transport.startDictation();
    } catch (error) {
      if (!this.isCurrentAttempt(attempt)) return;
      this.failActive(noticeFromError(error));
      return;
    }
    const active = this.active;
    if (!active || active.attempt !== attempt) {
      void transport.cancelDictation(started.session.id).catch(() => {});
      return;
    }
    active.sessionId = started.session.id;
    const abort = new AbortController();
    active.streamAbort = abort;
    this.publish();
    const streamPromise = this.consumeStream(started.session.id, attempt, abort, transport);
    this.inFlightStream = streamPromise;
    void streamPromise.finally(() => {
      if (this.inFlightStream === streamPromise) this.inFlightStream = null;
    });
  }

  async stop(ownerId: string): Promise<void> {
    const active = this.active;
    if (
      active === null ||
      active.ownerId !== ownerId ||
      active.phase !== "recording" ||
      active.sessionId === null ||
      this.transport === null
    ) {
      return;
    }
    const attempt = active.attempt;
    const sessionId = active.sessionId;
    active.phase = "transcribing";
    active.autoStopped = false;
    this.publish();
    try {
      await this.transport.stopDictation(sessionId);
    } catch (error) {
      if (!this.isCurrentAttempt(attempt)) return;
      void this.transport.cancelDictation(sessionId).catch(() => {});
      this.failActive(noticeFromError(error), active.streamAbort ?? undefined);
    }
  }

  toggle(ownerId: string): void {
    const active = this.active;
    if (active !== null && active.ownerId === ownerId) {
      if (active.phase === "recording") void this.stop(ownerId);
      return;
    }
    if (active !== null) return;
    void this.start(ownerId);
  }

  /**
   * Keyboard shortcut toggle: stops the active recording from anywhere in Studio,
   * or starts dictation for the focused composer when no session is active.
   */
  toggleFromShortcut(focusedOwnerId?: string): boolean {
    const active = this.active;
    if (active !== null) {
      if (active.phase === "recording") {
        void this.stop(active.ownerId);
        return true;
      }
      return false;
    }
    if (!focusedOwnerId) return false;
    const binding = this.composers.get(focusedOwnerId);
    if (!binding || !binding.canDictate) return false;
    void this.start(focusedOwnerId);
    return true;
  }

  async cancel(
    ownerId: string,
    options: { silent?: boolean; keepalive?: boolean } = {},
  ): Promise<void> {
    const active = this.active;
    if (active === null || active.ownerId !== ownerId) return;
    const sessionId = active.sessionId;
    const abort = active.streamAbort;
    this.active = null;
    this.errorPhase = false;
    this.notice = null;
    if (abort) abort.abort();
    this.publish();
    if (sessionId !== null && this.transport !== null) {
      void this.transport
        .cancelDictation(sessionId, options.keepalive ? { keepalive: true } : {})
        .catch(() => {});
    }
  }

  cancelForSubmit(ownerId: string): void {
    void this.cancel(ownerId, { silent: true });
  }

  cancelActive(options: { silent?: boolean; keepalive?: boolean } = {}): void {
    const active = this.active;
    if (active === null) return;
    void this.cancel(active.ownerId, options);
  }

  handlePageHide(ownerId: string): void {
    void this.cancel(ownerId, { silent: true, keepalive: true });
  }

  retry(ownerId: string): void {
    if (this.capabilities?.available) {
      void this.start(ownerId);
    } else {
      void this.refreshCapabilities();
    }
  }

  dismissNotice(): void {
    if (this.notice === null) return;
    this.notice = null;
    this.errorPhase = false;
    this.publish();
  }

  private async consumeStream(
    sessionId: string,
    attempt: number,
    abort: AbortController,
    transport: DictationTransport,
  ): Promise<void> {
    const handlers: DictationEventHandlers = {
      onState: (event) => {
        const active = this.active;
        if (!active || active.attempt !== attempt || active.sessionId !== sessionId) return;
        if (event.state === "recording") {
          active.phase = "recording";
          active.startedAt = event.startedAt;
        } else if (event.state === "transcribing") {
          active.phase = "transcribing";
          if (event.autoStopped === true) active.autoStopped = true;
        }
        this.publish();
      },
      onLevel: (event) => {
        const active = this.active;
        if (!active || active.attempt !== attempt || active.sessionId !== sessionId) return;
        if (active.phase !== "recording") return;
        if (!Number.isFinite(event.rmsDb) || !Number.isFinite(event.peakDb)) return;
        active.level = { rmsDb: event.rmsDb, peakDb: event.peakDb };
        this.publish();
      },
      onResult: (event) => {
        this.handleResult(attempt, sessionId, event);
      },
      onError: (event) => {
        const active = this.active;
        if (!active || active.attempt !== attempt || active.sessionId !== sessionId) return;
        this.failActive(errorNoticeForCode(event.code, event.message, event.guidance));
      },
      onCancelled: () => {
        const active = this.active;
        if (!active || active.attempt !== attempt || active.sessionId !== sessionId) return;
        this.active = null;
        this.errorPhase = false;
        this.notice = null;
        this.publish();
      },
    };
    try {
      await transport.streamDictationEvents(sessionId, handlers, abort.signal);
    } catch (error) {
      if (abort.signal.aborted) return;
      const active = this.active;
      if (!active || active.attempt !== attempt || active.sessionId !== sessionId) return;
      const code = errorCodeFromUnknown(error);
      if (code === "aborted") return;
      this.failActive(noticeFromError(error));
    }
  }

  private handleResult(attempt: number, sessionId: string, event: DictationResultEvent): void {
    const active = this.active;
    if (!active || active.attempt !== attempt || active.sessionId !== sessionId) return;
    if (!isTranscriptWithinLimit(event.transcript)) {
      this.failActive(errorNoticeForCode("transcript_too_large"));
      return;
    }
    const binding = this.composers.get(active.ownerId);
    if (!binding || binding.contextKey !== active.contextKey || !binding.canDictate) {
      this.active = null;
      this.publish();
      return;
    }
    const autoStopped = event.autoStopped || active.autoStopped;
    this.active = null;
    this.errorPhase = false;
    const insertable = hasInsertableTranscript(event.transcript);
    if (!insertable) {
      this.notice = {
        kind: "info",
        text: autoStopped ? NOTICE_COPY.autoStoppedNoSpeech : NOTICE_COPY.noSpeech,
        dismissible: true,
      };
      this.publish();
      return;
    }
    const inserted = binding.onInsertTranscript(event.transcript);
    if (!inserted) {
      this.notice = {
        kind: "error",
        text: NOTICE_COPY.insertFailed,
        canRetry: true,
        dismissible: true,
      };
      this.errorPhase = this.capabilities?.available === true;
    } else if (autoStopped) {
      this.notice = { kind: "info", text: NOTICE_COPY.autoStopped, dismissible: true };
    } else {
      this.notice = null;
    }
    this.publish();
  }

  private failActive(notice: DictationNotice, abort?: AbortController): void {
    if (abort) abort.abort();
    const active = this.active;
    if (active?.streamAbort && active.streamAbort !== abort) active.streamAbort.abort();
    this.active = null;
    this.notice = notice;
    this.errorPhase = this.capabilities?.available === true;
    this.publish();
  }

  private isCurrentAttempt(attempt: number): boolean {
    return this.active !== null && this.active.attempt === attempt;
  }

  private deriveIdlePhase(): ComposerDictationPhase {
    if (this.capabilities === null) return "checking";
    if (!this.capabilities.available) return "unavailable";
    if (this.errorPhase) return "error";
    return "idle";
  }

  private computeSnapshot(): DictationSnapshot {
    const active = this.active;
    const ownerBinding = active ? this.composers.get(active.ownerId) : undefined;
    return {
      capabilities: this.capabilities,
      phase: active ? active.phase : this.deriveIdlePhase(),
      sessionId: active?.sessionId ?? null,
      ownerId: active?.ownerId ?? null,
      contextKey: active?.contextKey ?? null,
      startedAt: active?.startedAt ?? null,
      autoStopped: active?.autoStopped ?? false,
      level: active?.level ?? null,
      canDictate: active ? (ownerBinding?.canDictate ?? false) : this.lastCanDictate,
      notice: this.notice,
    };
  }

  private publish(): void {
    this.snapshot = this.computeSnapshot();
    for (const listener of Array.from(this.listeners)) {
      try {
        listener();
      } catch {
        // Listener errors must not break controller transitions.
      }
    }
  }
}

export type { DictationErrorEvent };
