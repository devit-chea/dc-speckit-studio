import type {
  DictationCancelResponse,
  DictationCapabilities,
  DictationErrorCode,
  DictationEventHandlers,
  DictationStartResponse,
  DictationStopResponse,
} from "@speckit-studio/client/browser";
import type { DictationTransport } from "../dictation-controller.js";

export const TEST_SESSION_ID = "0123456789abcdef0123456789abcdef";

export class FakeDictationTransport implements DictationTransport {
  capabilities: DictationCapabilities = {
    ok: true,
    available: true,
    maxDurationMs: 300_000,
    stopTimeoutMs: 55_000,
  };
  capabilitiesError: unknown;
  startError: unknown;
  stopError: unknown;
  capabilitiesCalls = 0;
  startCalls = 0;
  stopCalls = 0;
  cancelCalls: Array<{ sessionId: string; options?: { keepalive?: boolean; signal?: AbortSignal } }> = [];
  handlers: DictationEventHandlers | null = null;
  streamSignal: AbortSignal | undefined;
  streamSessionId: string | null = null;
  startedAt = 1000;
  private resolveStream: (() => void) | null = null;
  private rejectStream: ((error: unknown) => void) | null = null;

  async getDictationCapabilities(): Promise<DictationCapabilities> {
    this.capabilitiesCalls += 1;
    if (this.capabilitiesError !== undefined) throw this.capabilitiesError;
    return this.capabilities;
  }

  async startDictation(): Promise<DictationStartResponse> {
    this.startCalls += 1;
    if (this.startError !== undefined) throw this.startError;
    return {
      ok: true,
      session: {
        id: TEST_SESSION_ID,
        state: "recording",
        startedAt: this.startedAt,
        maxDurationMs: 300_000,
        stopTimeoutMs: 55_000,
      },
    };
  }

  async stopDictation(sessionId: string): Promise<DictationStopResponse> {
    this.stopCalls += 1;
    if (this.stopError !== undefined) throw this.stopError;
    return { ok: true, sessionId, state: "transcribing", autoStopped: false };
  }

  async cancelDictation(
    sessionId: string,
    options?: { keepalive?: boolean; signal?: AbortSignal },
  ): Promise<DictationCancelResponse> {
    this.cancelCalls.push({ sessionId, ...(options ? { options } : {}) });
    return { ok: true, sessionId, cancelled: true, state: "cancelled" };
  }

  streamDictationEvents(
    sessionId: string,
    handlers: DictationEventHandlers,
    signal?: AbortSignal,
  ): Promise<void> {
    this.handlers = handlers;
    this.streamSignal = signal;
    this.streamSessionId = sessionId;
    return new Promise<void>((resolve, reject) => {
      this.resolveStream = resolve;
      this.rejectStream = reject;
      signal?.addEventListener(
        "abort",
        () => {
          const error = new Error("Aborted");
          error.name = "AbortError";
          reject(error);
        },
        { once: true },
      );
    });
  }

  emitRecording(startedAt = this.startedAt): void {
    this.handlers?.onState?.({
      type: "state",
      state: "recording",
      startedAt,
      maxDurationMs: 300_000,
      stopTimeoutMs: 55_000,
    });
  }

  emitTranscribing(autoStopped = false): void {
    this.handlers?.onState?.({
      type: "state",
      state: "transcribing",
      startedAt: this.startedAt,
      maxDurationMs: 300_000,
      stopTimeoutMs: 55_000,
      ...(autoStopped ? { autoStopped: true } : {}),
    });
  }

  emitLevel(rmsDb: number, peakDb: number): void {
    this.handlers?.onLevel?.({ type: "level", rmsDb, peakDb });
  }

  emitResult(transcript: string, durationMs = 250, autoStopped = false): void {
    this.handlers?.onResult?.({ type: "result", transcript, durationMs, autoStopped });
    this.finishStream();
  }

  emitError(code: DictationErrorCode, message: string, guidance?: string): void {
    this.handlers?.onError?.({
      type: "error",
      code,
      message,
      ...(guidance ? { guidance } : {}),
    });
    this.finishStream();
  }

  emitCancelled(): void {
    this.handlers?.onCancelled?.();
    this.finishStream();
  }

  failStream(error: unknown): void {
    this.rejectStream?.(error);
  }

  finishStream(): void {
    this.resolveStream?.();
  }
}

export async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}
