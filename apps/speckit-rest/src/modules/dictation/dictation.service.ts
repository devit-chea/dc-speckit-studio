import crypto from "node:crypto";
import {
  Inject,
  Injectable,
  Logger,
  type MessageEvent,
  type OnApplicationShutdown,
  type OnModuleDestroy,
} from "@nestjs/common";
import { Observable } from "rxjs";
import { ApiError } from "../../common/errors.js";
import { httpResponse, type HttpResponse } from "../../common/http-response.js";
import { HEX_DICTATION_RUNTIME } from "../../common/tokens.js";
import {
  capabilityFromError,
  capabilityUnavailable,
  classifyFailure,
  createFailure,
  dictationTimeoutFailure,
  failureToErrorEvent,
  sessionNotFoundFailure,
} from "./dictation-errors.js";
import { DictationSession, type DictationTimerHandle } from "./dictation-session.js";
import {
  DICTATION_CANCEL_TIMEOUT_MS,
  DICTATION_LEVEL_MIN_INTERVAL_MS,
  DICTATION_MAX_DURATION_MS,
  DICTATION_MAX_TRANSCRIPT_BYTES,
  DICTATION_MODEL_LIST_TIMEOUT_MS,
  DICTATION_MODEL_SELECT_TIMEOUT_MS,
  DICTATION_PROBE_TIMEOUT_MS,
  DICTATION_SESSION_ID_RE,
  DICTATION_SOURCE,
  DICTATION_SSE_KEEPALIVE_MS,
  DICTATION_START_TIMEOUT_MS,
  DICTATION_STOP_TIMEOUT_MS,
  DICTATION_TERMINAL_TOMBSTONE_MS,
  DictationRuntimeError,
  type DictationCapability,
  type DictationFailure,
  type DictationModelCatalog,
  type DictationServerEvent,
  type DictationSessionDTO,
  type DictationSessionState,
  type HexDictationFinishResult,
  type HexDictationLevel,
  type HexDictationRecording,
  type HexDictationRuntime,
} from "./hex-dictation.runtime.js";

const TOMBSTONE_STATES = new Set<DictationSessionState>(["completed", "cancelled", "failed"]);

interface Tombstone {
  state: DictationSessionState;
  timer: DictationTimerHandle;
}

export interface DictationCapabilitiesResponse extends DictationCapability {
  ok: true;
}

export interface DictationStartResponse {
  ok: true;
  session: DictationSessionDTO;
}

export type DictationStopResponse =
  | { ok: true; sessionId: string; state: "transcribing"; autoStopped: boolean }
  | { ok: true; sessionId: string; state: "completed" | "failed" | "cancelled"; cancelled: boolean };

export interface DictationCancelResponse {
  ok: true;
  sessionId: string;
  cancelled: boolean;
  state: "cancelled" | "completed" | "failed";
}

export interface DictationModelsResponse extends DictationModelCatalog {
  ok: true;
  available: boolean;
  reason?: DictationCapability["reason"];
  message?: string;
  guidance?: string;
}

@Injectable()
export class DictationService implements OnModuleDestroy, OnApplicationShutdown {
  private readonly logger = new Logger("DictationService");
  private active: DictationSession | null = null;
  private starting = false;
  private readonly tombstones = new Map<string, Tombstone>();
  private levelPending: { session: DictationSession; sample: HexDictationLevel } | null = null;
  private levelTimer: DictationTimerHandle | null = null;
  private levelLastEmitAt = 0;
  private shuttingDown = false;

  constructor(@Inject(HEX_DICTATION_RUNTIME) private readonly runtime: HexDictationRuntime) {}

  async getCapabilities(): Promise<DictationCapabilitiesResponse> {
    const controller = new AbortController();
    let timedOut = false;
    let timer: DictationTimerHandle | null = null;
    try {
      const result = await Promise.race<DictationCapability>([
        this.runtime.probe({ signal: controller.signal }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            controller.abort(new Error("capability probe timeout"));
            reject(new Error("capability probe timeout"));
          }, DICTATION_PROBE_TIMEOUT_MS);
          unrefTimer(timer);
        }),
      ]).catch((error: unknown) => {
        if (timedOut) return capabilityUnavailable("unavailable");
        return capabilityFromError(error);
      });
      return { ok: true, ...result };
    } finally {
      if (timer !== null) clearTimeout(timer);
      controller.abort();
    }
  }

  async startSession(): Promise<HttpResponse<DictationStartResponse>> {
    if (this.shuttingDown) {
      throw this.toApiError(
        createFailure("dictation_unavailable", 503, {
          reason: "unavailable",
        }),
      );
    }
    if (this.active !== null || this.starting) {
      throw this.toApiError(createFailure("dictation_busy", 409));
    }
    this.starting = true;
    const cleanupAbort = new AbortController();
    let startSettled = false;
    const startPromise = this.runtime
      .start({ source: DICTATION_SOURCE, signal: cleanupAbort.signal })
      .then((handle) => {
        if (startSettled) {
          void handle.cancel().catch(() => {});
          return null;
        }
        return handle;
      });
    let watchdog: DictationTimerHandle | null = null;
    try {
      const handle = await Promise.race<HexDictationRecording | null>([
        startPromise,
        new Promise<never>((_, reject) => {
          watchdog = setTimeout(() => {
            cleanupAbort.abort(new Error("dictation start timeout"));
            reject(new DictationRuntimeError(dictationTimeoutFailure()));
          }, DICTATION_START_TIMEOUT_MS);
          unrefTimer(watchdog);
        }),
      ]);
      startSettled = true;
      if (handle === null) {
        throw new DictationRuntimeError(createFailure("dictation_failed", 502));
      }
      const startedAt = Date.now();
      const session = new DictationSession({
        id: crypto.randomBytes(16).toString("hex"),
        startedAt,
        runtimeHandle: handle,
        cleanupAbort,
        onAutoStop: (s) => {
          void this.autoStop(s);
        },
        onFinishTimeout: (s) => {
          this.finishTimedOut(s);
        },
        onDisconnectGrace: (s) => {
          void this.cancelSessionRuntime(s);
        },
      });
      this.active = session;
      this.startLevelPump(session);
      return httpResponse<DictationStartResponse>(
        {
          ok: true,
          session: {
            id: session.id,
            state: "recording",
            startedAt: session.startedAt,
            maxDurationMs: DICTATION_MAX_DURATION_MS,
            stopTimeoutMs: DICTATION_STOP_TIMEOUT_MS,
          },
        },
        201,
      );
    } catch (error) {
      startSettled = true;
      cleanupAbort.abort();
      throw this.toApiError(error instanceof DictationRuntimeError ? error.failure : classifyFailure(error, "start"));
    } finally {
      if (watchdog !== null) clearTimeout(watchdog);
      this.starting = false;
    }
  }

  stopSession(id: string): HttpResponse<DictationStopResponse> {
    const session = this.requireActiveSession(id);
    if (session === null) {
      const tombstone = this.requireTombstone(id);
      return httpResponse<DictationStopResponse>(
        { ok: true, sessionId: id, state: tombstone.state as "completed" | "failed" | "cancelled", cancelled: false },
        200,
      );
    }
    if (session.requestStop(false) === "started") {
      void this.beginFinish(session);
    }
    return httpResponse<DictationStopResponse>(
      { ok: true, sessionId: id, state: "transcribing", autoStopped: session.autoStopped },
      202,
    );
  }

  async cancelSession(id: string): Promise<DictationCancelResponse> {
    const session = this.requireActiveSession(id);
    if (session === null) {
      const tombstone = this.requireTombstone(id);
      return {
        ok: true,
        sessionId: id,
        cancelled: false,
        state: tombstone.state as "cancelled" | "completed" | "failed",
      };
    }
    await this.cancelSessionRuntime(session);
    return { ok: true, sessionId: id, cancelled: true, state: "cancelled" };
  }

  async getModels(): Promise<DictationModelsResponse> {
    const controller = new AbortController();
    let timer: DictationTimerHandle | null = null;
    let timedOut = false;
    try {
      const catalog = await Promise.race<DictationModelCatalog>([
        this.runtime.listModels({ signal: controller.signal }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            controller.abort(new Error("model list timeout"));
            reject(new Error("model list timeout"));
          }, DICTATION_MODEL_LIST_TIMEOUT_MS);
          unrefTimer(timer);
        }),
      ]);
      const busy = this.active !== null || catalog.busy;
      return {
        ok: true,
        available: true,
        models: catalog.models,
        selected: catalog.selected,
        canSelect: catalog.canSelect && !busy,
        busy,
        preparing: catalog.preparing,
      };
    } catch (error) {
      const capability = timedOut
        ? capabilityUnavailable("unavailable")
        : capabilityFromError(error);
      return {
        ok: true,
        available: false,
        ...(capability.reason ? { reason: capability.reason } : {}),
        ...(capability.message ? { message: capability.message } : {}),
        ...(capability.guidance ? { guidance: capability.guidance } : {}),
        models: [],
        selected: null,
        canSelect: false,
        busy: false,
        preparing: false,
      };
    } finally {
      if (timer !== null) clearTimeout(timer);
      controller.abort();
    }
  }

  async selectModel(model: string): Promise<DictationModelsResponse> {
    if (this.active !== null) {
      throw this.toApiError(createFailure("dictation_busy", 409));
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(model)) {
      throw this.toApiError(createFailure("invalid_model", 400));
    }
    const controller = new AbortController();
    let timer: DictationTimerHandle | null = null;
    let timedOut = false;
    try {
      const catalog = await Promise.race<DictationModelCatalog>([
        this.runtime.selectModel({ model, signal: controller.signal }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            controller.abort(new Error("model switch timeout"));
            reject(new Error("model switch timeout"));
          }, DICTATION_MODEL_SELECT_TIMEOUT_MS);
          unrefTimer(timer);
        }),
      ]);
      const busy = this.active !== null || catalog.busy;
      return {
        ok: true,
        available: true,
        models: catalog.models,
        selected: catalog.selected,
        canSelect: catalog.canSelect && !busy,
        busy,
        preparing: catalog.preparing,
      };
    } catch (error) {
      if (error instanceof DictationRuntimeError) {
        throw this.toApiError(error.failure);
      }
      if (timedOut) {
        throw this.toApiError(
          createFailure("model_switch_failed", 502, {
            guidance: "Hex took too long to switch models. Check Hex and try again.",
          }),
        );
      }
      throw this.toApiError(createFailure("model_switch_failed", 502));
    } finally {
      if (timer !== null) clearTimeout(timer);
      controller.abort();
    }
  }

  openEvents(id: string): Observable<MessageEvent> {
    const session = this.requireActiveSession(id);
    if (session === null) {
      throw this.toApiError(sessionNotFoundFailure());
    }
    return new Observable<MessageEvent>((subscriber) => {
      if (this.active !== session || session.isTerminal) {
        subscriber.error(this.toApiError(sessionNotFoundFailure()));
        return;
      }
      let closed = false;
      const send = (event: DictationServerEvent, terminal: boolean) => {
        if (closed) return;
        subscriber.next({ data: event } as MessageEvent);
        if (terminal) {
          closed = true;
          subscriber.complete();
        }
      };
      const unsubscribe = session.subscribe(send);
      send(session.currentStateEvent(), false);
      const keepalive = setInterval(() => {
        if (!closed) subscriber.next({ comment: "keep-alive" } as MessageEvent);
      }, DICTATION_SSE_KEEPALIVE_MS);
      unrefTimer(keepalive);
      return () => {
        closed = true;
        clearInterval(keepalive);
        unsubscribe();
      };
    });
  }

  onModuleDestroy(): void {
    this.shutdown();
  }

  onApplicationShutdown(): void {
    this.shutdown();
  }

  private shutdown(): void {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    const session = this.active;
    this.clearLevelThrottle();
    if (session !== null) {
      session.markTerminal("cancelled", { type: "state", state: "cancelled" });
      this.releaseSession(session, "cancelled");
      void this.boundedCancel(session.runtimeHandle);
      session.cleanupAbort.abort();
    }
  }

  private async autoStop(session: DictationSession): Promise<void> {
    if (this.active !== session || session.isTerminal) return;
    if (session.requestStop(true) === "started") {
      await this.beginFinish(session);
    }
  }

  private async beginFinish(session: DictationSession): Promise<void> {
    const generation = session.generation;
    try {
      const result = await session.runtimeHandle.finish();
      if (!this.isCurrent(session, generation) || session.state !== "transcribing") return;
      const invalid = this.validateResult(result);
      if (invalid !== null) {
        this.failCurrentSession(session, invalid, false);
        return;
      }
      session.markTerminal("completed", {
        type: "result",
        transcript: result.transcript,
        durationMs: result.durationMs,
        autoStopped: session.autoStopped,
      });
      this.releaseSession(session, "completed");
      session.cleanupAbort.abort();
    } catch (error) {
      if (!this.isCurrent(session, generation) || session.state !== "transcribing") return;
      this.failCurrentSession(session, classifyFailure(error, "finish"), true);
    }
  }

  private validateResult(result: HexDictationFinishResult): DictationFailure | null {
    if (typeof result.transcript !== "string") return createFailure("dictation_failed", 502);
    if (!Number.isFinite(result.durationMs) || result.durationMs < 0) {
      return createFailure("dictation_failed", 502);
    }
    if (Buffer.byteLength(result.transcript, "utf8") > DICTATION_MAX_TRANSCRIPT_BYTES) {
      return createFailure("transcript_too_large", 502);
    }
    return null;
  }

  private failCurrentSession(session: DictationSession, failure: DictationFailure, shouldCancel: boolean): void {
    if (this.active !== session || session.isTerminal) return;
    session.markTerminal("failed", failureToErrorEvent(failure));
    this.releaseSession(session, "failed");
    if (shouldCancel) void this.boundedCancel(session.runtimeHandle);
    session.cleanupAbort.abort();
  }

  private finishTimedOut(session: DictationSession): void {
    this.failCurrentSession(session, createFailure("transcription_timeout", 504), true);
  }

  private async cancelSessionRuntime(session: DictationSession): Promise<void> {
    if (this.active !== session || session.isTerminal) return;
    session.markTerminal("cancelled", { type: "state", state: "cancelled" });
    this.releaseSession(session, "cancelled");
    await this.boundedCancel(session.runtimeHandle);
    session.cleanupAbort.abort();
  }

  private releaseSession(session: DictationSession, terminalState: DictationSessionState): void {
    if (this.active !== session) return;
    this.active = null;
    this.clearLevelThrottle();
    this.addTombstone(session.id, terminalState);
    session.dispose();
  }

  private async boundedCancel(handle: HexDictationRecording): Promise<void> {
    let timer: DictationTimerHandle | null = null;
    try {
      await Promise.race([
        handle.cancel().catch((error: unknown) => {
          this.logger.debug(`dictation cancel failed: ${errorCodeForLog(error)}`);
        }),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, DICTATION_CANCEL_TIMEOUT_MS);
          unrefTimer(timer);
        }),
      ]);
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }

  private addTombstone(id: string, state: DictationSessionState): void {
    if (!TOMBSTONE_STATES.has(state)) return;
    const old = this.tombstones.get(id);
    if (old) clearTimeout(old.timer);
    const timer = setTimeout(() => {
      this.tombstones.delete(id);
    }, DICTATION_TERMINAL_TOMBSTONE_MS);
    unrefTimer(timer);
    this.tombstones.set(id, { state, timer });
  }

  private requireActiveSession(id: string): DictationSession | null {
    if (!DICTATION_SESSION_ID_RE.test(id)) throw this.toApiError(sessionNotFoundFailure());
    if (this.active !== null && this.active.id === id) return this.active;
    return null;
  }

  private requireTombstone(id: string): Tombstone {
    if (!DICTATION_SESSION_ID_RE.test(id)) throw this.toApiError(sessionNotFoundFailure());
    const tombstone = this.tombstones.get(id);
    if (!tombstone) throw this.toApiError(sessionNotFoundFailure());
    return tombstone;
  }

  private isCurrent(session: DictationSession, generation: number): boolean {
    return this.active === session && session.generation === generation && !session.isTerminal;
  }

  private toApiError(failure: DictationFailure): ApiError {
    const details: Record<string, unknown> = {};
    if (failure.reason) details.reason = failure.reason;
    if (failure.guidance) details.guidance = failure.guidance;
    return new ApiError(
      failure.status,
      failure.code,
      failure.message,
      Object.keys(details).length > 0 ? details : undefined,
    );
  }

  private startLevelPump(session: DictationSession): void {
    void (async () => {
      try {
        for await (const sample of session.runtimeHandle.levels) {
          if (this.active !== session || session.state !== "recording") break;
          if (!sample || !Number.isFinite(sample.rmsDb) || !Number.isFinite(sample.peakDb)) continue;
          this.queueLevel(session, { rmsDb: sample.rmsDb, peakDb: sample.peakDb });
        }
      } catch {
        // Levels are best-effort; finish()/error is authoritative. Never log level values.
      }
    })();
  }

  private queueLevel(session: DictationSession, sample: HexDictationLevel): void {
    const now = Date.now();
    const elapsed = now - this.levelLastEmitAt;
    if (elapsed >= DICTATION_LEVEL_MIN_INTERVAL_MS) {
      this.levelLastEmitAt = now;
      this.levelPending = null;
      if (this.levelTimer !== null) {
        clearTimeout(this.levelTimer);
        this.levelTimer = null;
      }
      session.recordLevel(sample);
      return;
    }
    this.levelPending = { session, sample };
    if (this.levelTimer !== null) return;
    this.levelTimer = setTimeout(() => {
      this.levelTimer = null;
      const pending = this.levelPending;
      this.levelPending = null;
      if (!pending || this.active !== pending.session || pending.session.state !== "recording") return;
      this.levelLastEmitAt = Date.now();
      pending.session.recordLevel(pending.sample);
    }, Math.max(0, DICTATION_LEVEL_MIN_INTERVAL_MS - elapsed));
    unrefTimer(this.levelTimer);
  }

  private clearLevelThrottle(): void {
    if (this.levelTimer !== null) {
      clearTimeout(this.levelTimer);
      this.levelTimer = null;
    }
    this.levelPending = null;
    this.levelLastEmitAt = 0;
  }
}

function errorCodeForLog(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const raw = error as { code?: unknown; name?: unknown };
    if (typeof raw.code === "string") return raw.code;
    if (typeof raw.name === "string") return raw.name;
  }
  return "error";
}

function unrefTimer(handle: ReturnType<typeof setTimeout>): void {
  const raw = handle as unknown as { unref?: () => void };
  if (typeof raw.unref === "function") raw.unref();
}
