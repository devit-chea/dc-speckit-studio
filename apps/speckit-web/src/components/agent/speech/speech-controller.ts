import type {
  SpeechCapabilities,
  SpeechPlaybackResponse,
  SpeechReleaseResponse,
} from "@speckit-studio/client/browser";
import { isWebAudioSupported, WebAudioSink, type SpeechAudioSink } from "./speech-audio-sink.js";
import {
  browserSpeechSessionStorage,
  clearPersistedSpeechSession,
  readPersistedSpeechSession,
  writePersistedSpeechSession,
  type PersistedSpeechSession,
  type SpeechSessionStorage,
} from "./speech-session-persistence.js";
import { buildSpeechPlan, SPEECH_MAX_REPLY_CHARS, type SpeakableReplyPlan } from "./speech-text.js";
import {
  audioUnsupportedSpeechAvailability,
  checkingSpeechAvailability,
  errorCodeFromSpeechError,
  noTransportSpeechAvailability,
  noticeCodeForAvailability,
  noticeForError,
  SPEECH_CLIENT_FETCH_TIMEOUT_MS,
  SPEECH_DEFAULT_SAMPLE_RATE,
  SPEECH_LEASE_HEARTBEAT_MS,
  speechAvailabilityFromCapabilities,
  speechNoticeForCode,
  type PlaybackNotice,
  type SpeechAvailability,
  type SpeechNoticeCode,
  type SpeechPlaybackPhase,
  type SpeechPlaybackView,
  type SpeechSnapshot,
} from "./speech-view-model.js";

export interface SpeechTransport {
  getSpeechCapabilities(signal?: AbortSignal): Promise<SpeechCapabilities>;
  acquireSpeechPlayback(signal?: AbortSignal): Promise<SpeechPlaybackResponse>;
  renewSpeechPlayback(playbackId: string, signal?: AbortSignal): Promise<SpeechPlaybackResponse>;
  releaseSpeechPlayback(
    playbackId: string,
    options?: { keepalive?: boolean; signal?: AbortSignal },
  ): Promise<SpeechReleaseResponse>;
  synthesizeSpeechSegment(
    playbackId: string,
    text: string,
    options?: { signal?: AbortSignal; voice?: string; speed?: number },
  ): Promise<ArrayBuffer>;
}

export interface SpeechControllerOptions {
  transport?: SpeechTransport | null;
  sink?: SpeechAudioSink | null;
  isAudioSupported?: () => boolean;
  now?: () => number;
  probeTimeoutMs?: number;
  heartbeatMs?: number;
  fetchTimeoutMs?: number;
  /** Optional storage override for persisted playback state (defaults to sessionStorage). */
  storage?: SpeechSessionStorage | null;
}

export interface RestoreSpeechSessionInput {
  replyKey: string;
  plan: SpeakableReplyPlan;
  voice?: string;
  speed?: number;
}

interface ActiveSession {
  replyKey: string;
  contentFingerprint: string;
  attempt: number;
  segments: string[];
  segmentIndex: number;
  voice?: string;
  speed?: number;
  phase: SpeechPlaybackPhase;
  leaseId: string | null;
  fetchController: AbortController | null;
  stopController: AbortController;
  prefetched: { segmentIndex: number; pcm: Int16Array; sampleRate: number } | null;
  /** Audio staged by a restored paused session; played when the user resumes. */
  pendingPcm: { pcm: Int16Array; sampleRate: number } | null;
  heartbeatTimer: ReturnType<typeof setInterval> | null;
  startedAt: number;
  pausedAt: number | null;
  segmentDurationMs: number;
  segmentStartedAt: number;
  stopped: boolean;
  /** Whether this session is restored after a page reload via sessionStorage. */
  persist: boolean;
}

type SegmentResult = { pcm: Int16Array; sampleRate: number } | { error: unknown };

function codeError(code: string): Error & { code: string } {
  return Object.assign(new Error(code), { code });
}

export class SpeechController {
  private readonly transport: SpeechTransport | null;
  private readonly sink: SpeechAudioSink;
  private readonly isAudioSupported: () => boolean;
  private readonly now: () => number;
  private readonly probeTimeoutMs: number;
  private readonly heartbeatMs: number;
  private readonly fetchTimeoutMs: number;
  private readonly storage: SpeechSessionStorage | null;
  private readonly listeners = new Set<() => void>();
  private availability: SpeechAvailability;
  private session: ActiveSession | null = null;
  private pendingRestore: PersistedSpeechSession | null;
  private hiddenStopPreserved = false;
  private notice: PlaybackNotice | null = null;
  private snapshot: SpeechSnapshot;
  private attemptCounter = 0;
  private refreshAttempt = 0;
  private refreshPromise: Promise<void> | null = null;
  private disposed = false;

  constructor(options: SpeechControllerOptions = {}) {
    this.transport = options.transport ?? null;
    this.sink = options.sink ?? new WebAudioSink();
    this.isAudioSupported = options.isAudioSupported ?? isWebAudioSupported;
    this.now = options.now ?? Date.now;
    this.probeTimeoutMs = options.probeTimeoutMs ?? 2_000;
    this.heartbeatMs = options.heartbeatMs ?? SPEECH_LEASE_HEARTBEAT_MS;
    this.fetchTimeoutMs = options.fetchTimeoutMs ?? SPEECH_CLIENT_FETCH_TIMEOUT_MS;
    this.storage = options.storage === undefined ? browserSpeechSessionStorage() : options.storage;
    this.pendingRestore = readPersistedSpeechSession(this.storage);
    this.availability = this.transport ? checkingSpeechAvailability() : noTransportSpeechAvailability();
    this.snapshot = this.computeSnapshot();
  }

  getSnapshot = (): SpeechSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private computeSnapshot(): SpeechSnapshot {
    const session = this.session;
    const active: SpeechPlaybackView | null = session
      ? {
          replyKey: session.replyKey,
          contentFingerprint: session.contentFingerprint,
          phase: session.phase,
          segmentIndex: session.segmentIndex,
          segmentCount: session.segments.length,
          startedAt: session.startedAt,
          pausedAt: session.pausedAt,
          segmentDurationMs: session.segmentDurationMs,
          segmentStartedAt: session.segmentStartedAt,
        }
      : null;
    return { availability: this.availability, active, notice: this.notice };
  }

  private publish(): void {
    this.snapshot = this.computeSnapshot();
    for (const listener of [...this.listeners]) listener();
  }

  private isCurrent(session: ActiveSession): boolean {
    return !session.stopped && this.session === session;
  }

  async refreshAvailability(): Promise<void> {
    if (this.refreshPromise) return this.refreshPromise;
    if (this.disposed) return;
    if (!this.transport) {
      this.availability = noTransportSpeechAvailability();
      this.publish();
      return;
    }
    if (!this.isAudioSupported()) {
      this.availability = audioUnsupportedSpeechAvailability();
      this.publish();
      return;
    }
    const transport = this.transport;
    const attempt = ++this.refreshAttempt;
    if (this.availability.status !== "available") {
      this.availability = checkingSpeechAvailability();
      this.publish();
    }
    const request = (async () => {
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, this.probeTimeoutMs);
      timer.unref?.();
      try {
        const capabilities = await transport.getSpeechCapabilities(controller.signal);
        if (attempt !== this.refreshAttempt || this.disposed) return;
        const next = speechAvailabilityFromCapabilities(capabilities);
        this.availability = next;
        if (next.status === "available" && this.notice && this.isAvailabilityNotice(this.notice.code)) {
          this.notice = null;
        }
      } catch (error) {
        if (attempt !== this.refreshAttempt || this.disposed) return;
        const code = errorCodeFromSpeechError(error);
        if (code === "aborted" && !timedOut) return;
        const notice = speechNoticeForCode(
          timedOut ? "speech_unreachable" : code === "speech_unreachable" ? "speech_unreachable" : "speech_unavailable",
        );
        this.availability = {
          status: "error",
          reason: timedOut ? "speech_unreachable" : code === "speech_unreachable" ? "speech_unreachable" : "speech_unavailable",
          guidance: notice.guidance,
        };
      } finally {
        clearTimeout(timer);
        if (attempt === this.refreshAttempt) {
          this.refreshPromise = null;
          this.publish();
        }
      }
    })();
    this.refreshPromise = request;
    return request;
  }

  private isAvailabilityNotice(code: SpeechNoticeCode): boolean {
    return (
      code === "speech_model_missing" ||
      code === "speech_unavailable" ||
      code === "speech_unreachable" ||
      code === "speech_protocol_error" ||
      code === "audio_output_unavailable"
    );
  }

  showAvailabilityNotice(replyKey: string): void {
    if (this.availability.status === "available") return;
    const code = noticeCodeForAvailability(this.availability);
    this.notice = speechNoticeForCode(code, { guidance: this.availability.guidance, replyKey });
    this.publish();
  }

  dismissNotice(): void {
    if (!this.notice) return;
    this.notice = null;
    this.publish();
  }

  /**
   * Restores a read-aloud session persisted before a page reload when the reopened
   * document matches the saved reply key and content fingerprint. The restored session
   * starts paused at the saved segment/position; audio resumes on the next click when
   * the browser blocks autoplay.
   */
  maybeRestorePersistedSession(input: RestoreSpeechSessionInput): boolean {
    if (this.disposed || this.session) return false;
    const record = this.pendingRestore;
    if (!record) return false;
    if (record.replyKey !== input.replyKey) return false;
    if (record.contentFingerprint !== input.plan.fingerprint || input.plan.eligibility !== "eligible") {
      this.pendingRestore = null;
      clearPersistedSpeechSession(this.storage);
      return false;
    }
    this.pendingRestore = null;
    void this.restoreSession(record, input.plan, input.voice, input.speed);
    return true;
  }

  private async restoreSession(
    record: PersistedSpeechSession,
    plan: SpeakableReplyPlan,
    fallbackVoice?: string,
    fallbackSpeed?: number,
  ): Promise<void> {
    if (this.availability.status === "checking") await this.refreshAvailability();
    if (this.disposed || this.session) return;
    if (this.availability.status !== "available") {
      const code = noticeCodeForAvailability(this.availability);
      this.notice = speechNoticeForCode(code, {
        guidance: this.availability.guidance,
        replyKey: record.replyKey,
      });
      clearPersistedSpeechSession(this.storage);
      this.publish();
      return;
    }
    const transport = this.transport;
    if (!transport) {
      clearPersistedSpeechSession(this.storage);
      return;
    }
    const voice = record.voice ?? fallbackVoice;
    const speed = record.speed ?? fallbackSpeed;
    const session: ActiveSession = {
      replyKey: record.replyKey,
      contentFingerprint: plan.fingerprint,
      attempt: ++this.attemptCounter,
      segments: plan.segments,
      segmentIndex: Math.min(record.segmentIndex, Math.max(0, plan.segments.length - 1)),
      ...(voice !== undefined ? { voice } : {}),
      ...(speed !== undefined ? { speed } : {}),
      phase: "preparing",
      leaseId: null,
      fetchController: null,
      stopController: new AbortController(),
      prefetched: null,
      pendingPcm: null,
      heartbeatTimer: null,
      startedAt: this.now(),
      pausedAt: null,
      segmentDurationMs: 0,
      segmentStartedAt: 0,
      stopped: false,
      persist: true,
    };
    this.session = session;
    this.notice = null;
    this.publish();
    try {
      const lease = await transport.acquireSpeechPlayback(session.stopController.signal);
      if (!this.isCurrent(session)) return;
      session.leaseId = lease.playback.id;
      this.startHeartbeat(session);
    } catch (error) {
      if (!this.isCurrent(session)) return;
      if (errorCodeFromSpeechError(error) === "aborted") {
        await this.stopInternal({ silent: true });
        return;
      }
      this.failSession(session, error);
      return;
    }

    let index = session.segmentIndex;
    let startPositionMs = record.positionMs;
    while (this.isCurrent(session)) {
      const fetched = await this.fetchSegment(session, index);
      if (!this.isCurrent(session)) return;
      if ("error" in fetched) {
        if (errorCodeFromSpeechError(fetched.error) === "aborted") return;
        this.failSession(session, fetched.error);
        return;
      }
      const requestedOffset = Math.max(0, Math.floor((startPositionMs / 1000) * fetched.sampleRate));
      const offsetSamples = Math.min(requestedOffset, Math.max(0, fetched.pcm.length - 1));
      const remaining = fetched.pcm.subarray(offsetSamples);
      if (remaining.length > 0) {
        const now = this.now();
        session.segmentIndex = index;
        session.phase = "paused";
        session.segmentDurationMs =
          fetched.sampleRate > 0 ? (remaining.length / fetched.sampleRate) * 1000 : 0;
        session.segmentStartedAt = now;
        session.pausedAt = now;
        session.pendingPcm = { pcm: remaining, sampleRate: fetched.sampleRate };
        this.persistSession(session);
        this.publish();
        if (record.phase === "playing") {
          const resumed = (await this.sink.tryAutoResume?.().catch(() => false)) ?? false;
          if (resumed && this.isCurrent(session)) await this.resume();
        }
        return;
      }
      if (index + 1 < plan.segments.length) {
        index += 1;
        startPositionMs = 0;
        continue;
      }
      this.completeSession(session);
      return;
    }
  }

  private persistSession(session: ActiveSession): void {
    if (!session.persist || !this.storage) return;
    const now = this.now();
    let positionMs = 0;
    if (session.phase === "paused") {
      const wall = session.pausedAt ?? session.segmentStartedAt;
      positionMs = Math.max(0, wall - session.segmentStartedAt);
    } else if (session.phase === "playing") {
      positionMs = Math.max(0, now - session.segmentStartedAt);
    }
    if (session.segmentDurationMs > 0) positionMs = Math.min(positionMs, session.segmentDurationMs);
    writePersistedSpeechSession(this.storage, {
      version: 1,
      replyKey: session.replyKey,
      contentFingerprint: session.contentFingerprint,
      segmentIndex: session.segmentIndex,
      positionMs,
      phase: session.phase === "paused" ? "paused" : "playing",
      ...(session.voice !== undefined ? { voice: session.voice } : {}),
      ...(session.speed !== undefined ? { speed: session.speed } : {}),
      savedAt: now,
    });
  }

  private persistActiveSession(): void {
    if (this.session) this.persistSession(this.session);
  }

  private clearPersistedSession(session?: ActiveSession): void {
    if (session && !session.persist) return;
    clearPersistedSpeechSession(this.storage);
  }

  private discardPendingRestore(): void {
    this.pendingRestore = null;
    clearPersistedSpeechSession(this.storage);
  }

  async play(
    replyKey: string,
    rawMarkdown: string,
    options: { maxChars?: number; voice?: string; speed?: number; persist?: boolean } = {},
  ): Promise<void> {
    if (this.disposed) return;
    // Unlock Web Audio synchronously in the user gesture before any network await.
    const unlockResult = this.sink.unlock().then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error }),
    );

    if (this.session) {
      await this.stopInternal({ silent: true, waitForRelease: true });
    }
    if (this.disposed) return;
    this.discardPendingRestore();

    if (this.availability.status === "checking") {
      await this.refreshAvailability();
    }
    if (this.availability.status !== "available") {
      const code = noticeCodeForAvailability(this.availability);
      this.notice = speechNoticeForCode(code, { guidance: this.availability.guidance, replyKey });
      this.publish();
      return;
    }
    const plan = buildSpeechPlan(rawMarkdown, options);
    if (plan.eligibility === "no_prose") {
      this.notice = speechNoticeForCode("speech_no_prose", { replyKey });
      this.publish();
      return;
    }
    if (plan.eligibility === "too_long") {
      const isDocument = (options.maxChars ?? SPEECH_MAX_REPLY_CHARS) > SPEECH_MAX_REPLY_CHARS;
      this.notice = speechNoticeForCode("speech_too_long", {
        replyKey,
        ...(isDocument ? { message: "This document is too long to read aloud." } : {}),
      });
      this.publish();
      return;
    }
    const unlock = await unlockResult;
    if (!unlock.ok) {
      this.notice = noticeForError(unlock.error, replyKey);
      this.publish();
      return;
    }
    const transport = this.transport;
    if (!transport) {
      this.notice = speechNoticeForCode("speech_unavailable", { replyKey });
      this.publish();
      return;
    }

    const session: ActiveSession = {
      replyKey,
      contentFingerprint: plan.fingerprint,
      attempt: ++this.attemptCounter,
      segments: plan.segments,
      segmentIndex: 0,
      ...(options.voice !== undefined ? { voice: options.voice } : {}),
      ...(options.speed !== undefined ? { speed: options.speed } : {}),
      phase: "preparing",
      leaseId: null,
      fetchController: null,
      stopController: new AbortController(),
      prefetched: null,
      pendingPcm: null,
      heartbeatTimer: null,
      startedAt: this.now(),
      pausedAt: null,
      segmentDurationMs: 0,
      segmentStartedAt: 0,
      stopped: false,
      persist: options.persist === true,
    };
    this.session = session;
    this.notice = null;
    this.publish();
    this.persistSession(session);

    try {
      const lease = await transport.acquireSpeechPlayback(session.stopController.signal);
      if (!this.isCurrent(session)) return;
      session.leaseId = lease.playback.id;
      this.startHeartbeat(session);
    } catch (error) {
      if (!this.isCurrent(session)) return;
      if (errorCodeFromSpeechError(error) === "aborted") {
        await this.stopInternal({ silent: true });
        return;
      }
      this.failSession(session, error);
      return;
    }

    const first = await this.fetchSegment(session, 0);
    if (!this.isCurrent(session)) return;
    if ("error" in first) {
      if (errorCodeFromSpeechError(first.error) === "aborted") return;
      this.failSession(session, first.error);
      return;
    }
    await this.runPlayback(session, first.pcm, first.sampleRate, 0);
  }

  private startHeartbeat(session: ActiveSession): void {
    if (session.heartbeatTimer) clearInterval(session.heartbeatTimer);
    session.heartbeatTimer = setInterval(() => {
      if (!this.isCurrent(session) || !session.leaseId || !this.transport) return;
      const leaseId = session.leaseId;
      void this.transport
        .renewSpeechPlayback(leaseId, session.stopController.signal)
        .catch((error: unknown) => {
          if (!this.isCurrent(session)) return;
          if (errorCodeFromSpeechError(error) === "aborted") return;
          this.failSession(session, error);
        });
    }, this.heartbeatMs);
    session.heartbeatTimer.unref?.();
  }

  private async fetchSegment(session: ActiveSession, index: number): Promise<SegmentResult> {
    const transport = this.transport;
    if (!transport || !session.leaseId) return { error: codeError("speech_session_not_found") };
    const text = session.segments[index];
    if (text === undefined) return { error: codeError("speech_protocol_error") };
    const controller = new AbortController();
    session.fetchController = controller;
    let timedOut = false;
    const timeoutError = codeError("speech_timeout");
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
          reject(timeoutError);
        }, this.fetchTimeoutMs);
        timer.unref?.();
      });
      const buffer = await Promise.race([
        transport.synthesizeSpeechSegment(session.leaseId, text, {
          signal: controller.signal,
          ...(session.voice !== undefined ? { voice: session.voice } : {}),
          ...(session.speed !== undefined ? { speed: session.speed } : {}),
        }),
        timeoutPromise,
      ]);
      if (timedOut) return { error: timeoutError };
      const pcm = new Int16Array(buffer);
      const sampleRate = this.availability.engineInfo?.sampleRate ?? SPEECH_DEFAULT_SAMPLE_RATE;
      return { pcm, sampleRate };
    } catch (error) {
      if (timedOut) return { error: timeoutError };
      if (controller.signal.aborted) return { error: codeError("aborted") };
      return { error };
    } finally {
      if (timer !== null) clearTimeout(timer);
      if (session.fetchController === controller) session.fetchController = null;
    }
  }

  private async prefetchNext(session: ActiveSession, index: number): Promise<SegmentResult> {
    const result = await this.fetchSegment(session, index);
    if (!this.isCurrent(session)) return { error: codeError("aborted") };
    if (!("error" in result)) {
      session.prefetched = { segmentIndex: index, pcm: result.pcm, sampleRate: result.sampleRate };
    }
    return result;
  }

  private async runPlayback(
    session: ActiveSession,
    firstPcm: Int16Array,
    firstSampleRate: number,
    firstIndex: number,
  ): Promise<void> {
    let pcm = firstPcm;
    let sampleRate = firstSampleRate;
    let index = firstIndex;
    while (this.isCurrent(session)) {
      session.segmentIndex = index;
      session.phase = "playing";
      session.pausedAt = null;
      session.pendingPcm = null;
      session.segmentDurationMs = sampleRate > 0 ? (pcm.length / sampleRate) * 1000 : 0;
      session.segmentStartedAt = this.now();
      this.persistSession(session);
      this.publish();
      const nextPromise = index + 1 < session.segments.length ? this.prefetchNext(session, index + 1) : null;
      let playResult: "ended" | "stopped";
      try {
        playResult = await this.sink.playSegment(pcm, sampleRate, session.stopController.signal);
      } catch (error) {
        if (!this.isCurrent(session)) return;
        this.failSession(session, error);
        return;
      }
      if (!this.isCurrent(session) || playResult === "stopped") return;
      if (!nextPromise) {
        this.completeSession(session);
        return;
      }
      const next = await nextPromise;
      if (!this.isCurrent(session)) return;
      if ("error" in next) {
        if (errorCodeFromSpeechError(next.error) === "aborted") return;
        this.failSession(session, next.error);
        return;
      }
      session.prefetched = null;
      pcm = next.pcm;
      sampleRate = next.sampleRate;
      index += 1;
    }
  }

  async pause(): Promise<void> {
    const session = this.session;
    if (!session || session.phase !== "playing") return;
    try {
      await this.sink.pause();
    } catch (error) {
      if (this.isCurrent(session)) this.failSession(session, error);
      return;
    }
    if (!this.isCurrent(session) || session.phase !== "playing") return;
    session.phase = "paused";
    session.pausedAt = this.now();
    this.persistSession(session);
    this.publish();
  }

  async resume(): Promise<void> {
    const session = this.session;
    if (!session || session.phase !== "paused") return;
    try {
      await this.sink.resume();
    } catch (error) {
      if (this.isCurrent(session)) this.failSession(session, error);
      return;
    }
    if (!this.isCurrent(session) || session.phase !== "paused") return;
    if (session.pendingPcm) {
      const pending = session.pendingPcm;
      session.pendingPcm = null;
      session.phase = "playing";
      session.pausedAt = null;
      session.segmentStartedAt = this.now();
      this.persistSession(session);
      this.publish();
      void this.runPlayback(session, pending.pcm, pending.sampleRate, session.segmentIndex);
      return;
    }
    if (session.pausedAt !== null) {
      session.segmentStartedAt += this.now() - session.pausedAt;
    }
    session.phase = "playing";
    session.pausedAt = null;
    this.persistSession(session);
    this.publish();
  }

  stop(): void {
    void this.stopInternal({ silent: false, noticeCode: "speech_stopped", keepalive: false });
  }

  handlePageHide(): void {
    this.persistActiveSession();
    void this.stopInternal({ silent: true, keepalive: true, keepPersisted: true });
  }

  handleVisibilityHidden(): void {
    const hadPersistentSession = this.session?.persist === true;
    this.persistActiveSession();
    this.hiddenStopPreserved = hadPersistentSession;
    void this.stopInternal({ silent: true, keepalive: true, keepPersisted: true });
  }

  handleVisibilityVisible(): void {
    if (!this.hiddenStopPreserved) return;
    this.hiddenStopPreserved = false;
    if (!this.session) clearPersistedSpeechSession(this.storage);
  }

  releaseReply(replyKey: string, contentFingerprint?: string): void {
    const session = this.session;
    if (
      session &&
      session.replyKey === replyKey &&
      (contentFingerprint === undefined || contentFingerprint !== session.contentFingerprint)
    ) {
      void this.stopInternal({ silent: true });
    }
    if (this.notice?.replyKey === replyKey) {
      this.notice = null;
      this.publish();
    }
  }

  private clearSessionTimers(session: ActiveSession): void {
    if (session.heartbeatTimer) {
      clearInterval(session.heartbeatTimer);
      session.heartbeatTimer = null;
    }
    session.fetchController?.abort();
    session.fetchController = null;
    session.pendingPcm = null;
  }

  private async releaseLease(leaseId: string | null, keepalive = false): Promise<void> {
    if (!leaseId || !this.transport) return;
    try {
      await this.transport.releaseSpeechPlayback(leaseId, { keepalive });
    } catch {
      // Best-effort lease release; the server lease expires by TTL if this fails.
    }
  }

  private completeSession(session: ActiveSession): void {
    if (!this.isCurrent(session)) return;
    const leaseId = session.leaseId;
    session.stopped = true;
    this.session = null;
    this.clearSessionTimers(session);
    this.clearPersistedSession(session);
    session.prefetched = null;
    session.stopController.abort();
    void this.releaseLease(leaseId);
    this.notice = speechNoticeForCode("speech_completed", { replyKey: session.replyKey });
    this.publish();
  }

  private failSession(session: ActiveSession, error: unknown): void {
    if (!this.isCurrent(session)) return;
    const code = errorCodeFromSpeechError(error);
    if (code === "aborted") {
      void this.stopInternal({ silent: true });
      return;
    }
    const leaseId = session.leaseId;
    session.stopped = true;
    this.session = null;
    this.clearSessionTimers(session);
    this.clearPersistedSession(session);
    session.prefetched = null;
    session.stopController.abort();
    try {
      this.sink.stop();
    } catch {
      // Ignore sink cleanup failures while already reporting an error.
    }
    void this.releaseLease(leaseId);
    this.notice = noticeForError(error, session.replyKey);
    this.publish();
  }

  private async stopInternal(options: {
    silent?: boolean;
    noticeCode?: SpeechNoticeCode;
    keepalive?: boolean;
    waitForRelease?: boolean;
    keepPersisted?: boolean;
  }): Promise<void> {
    const session = this.session;
    if (!session) return;
    const leaseId = session.leaseId;
    session.stopped = true;
    this.session = null;
    this.clearSessionTimers(session);
    if (!options.keepPersisted) this.clearPersistedSession(session);
    session.prefetched = null;
    session.stopController.abort();
    try {
      this.sink.stop();
    } catch {
      // Sink may already be disposed.
    }
    if (!options.silent) {
      this.notice = speechNoticeForCode(options.noticeCode ?? "speech_stopped", { replyKey: session.replyKey });
    }
    this.publish();
    if (options.waitForRelease) {
      await this.releaseLease(leaseId, options.keepalive);
    } else {
      void this.releaseLease(leaseId, options.keepalive);
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    await this.stopInternal({ silent: true, keepalive: true, waitForRelease: true });
    try {
      this.sink.dispose();
    } catch {
      // Ignore sink dispose failures during teardown.
    }
    this.listeners.clear();
  }
}
