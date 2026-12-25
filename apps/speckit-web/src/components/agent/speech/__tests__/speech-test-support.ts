import type {
  SpeechCapabilities,
  SpeechPlaybackResponse,
  SpeechReleaseResponse,
} from "@speckit-studio/client/browser";
import type { SpeechAudioSink } from "../speech-audio-sink.js";
import type { SpeechTransport } from "../speech-controller.js";

export const TEST_LEASE_ID = "0123456789abcdef0123456789abcdef";
export const TEST_LEASE_2 = "fedcba9876543210fedcba9876543210";

export class FakeSpeechTransport implements SpeechTransport {
  capabilities: SpeechCapabilities = {
    ok: true,
    available: true,
    engine: "kokoro",
    model: "Kokoro-82M-v1.0-ONNX",
    voice: "af_heart",
    speed: 1,
    sampleRate: 24000,
  };
  capabilitiesError: unknown = null;
  acquireError: unknown = null;
  renewError: unknown = null;
  releaseError: unknown = null;
  leaseCounter = 0;
  capabilitiesCalls = 0;
  acquireCalls = 0;
  renewCalls = 0;
  releaseCalls: Array<{ id: string; keepalive?: boolean }> = [];
  synthCalls: Array<{ id: string; text: string; index: number; voice?: string; speed?: number }> = [];
  synthSignals: Array<AbortSignal | undefined> = [];
  synthOptions: Array<{ voice?: string; speed?: number }> = [];

  synthHandler: (
    id: string,
    text: string,
    index: number,
    signal?: AbortSignal,
    options?: { voice?: string; speed?: number },
  ) => Promise<ArrayBuffer> = async () => new ArrayBuffer(4);

  async getSpeechCapabilities(): Promise<SpeechCapabilities> {
    this.capabilitiesCalls += 1;
    if (this.capabilitiesError) throw this.capabilitiesError;
    return this.capabilities;
  }

  async acquireSpeechPlayback(signal?: AbortSignal): Promise<SpeechPlaybackResponse> {
    this.acquireCalls += 1;
    if (this.acquireError) throw this.acquireError;
    if (signal?.aborted) throw Object.assign(new Error("aborted"), { code: "aborted" });
    const id = this.leaseCounter++ % 2 === 0 ? TEST_LEASE_ID : TEST_LEASE_2;
    return { ok: true, playback: { id, expiresAt: Date.now() + 30_000 } };
  }

  async renewSpeechPlayback(id: string): Promise<SpeechPlaybackResponse> {
    this.renewCalls += 1;
    if (this.renewError) throw this.renewError;
    return { ok: true, playback: { id, expiresAt: Date.now() + 30_000 } };
  }

  async releaseSpeechPlayback(
    id: string,
    options: { keepalive?: boolean } = {},
  ): Promise<SpeechReleaseResponse> {
    this.releaseCalls.push({ id, ...(options.keepalive ? { keepalive: true } : {}) });
    if (this.releaseError) throw this.releaseError;
    return { ok: true, released: true };
  }

  async synthesizeSpeechSegment(
    id: string,
    text: string,
    options: { signal?: AbortSignal; voice?: string; speed?: number } = {},
  ): Promise<ArrayBuffer> {
    const index = this.synthCalls.length;
    this.synthCalls.push({
      id,
      text,
      index,
      ...(options.voice !== undefined ? { voice: options.voice } : {}),
      ...(options.speed !== undefined ? { speed: options.speed } : {}),
    });
    this.synthSignals.push(options.signal);
    this.synthOptions.push({
      ...(options.voice !== undefined ? { voice: options.voice } : {}),
      ...(options.speed !== undefined ? { speed: options.speed } : {}),
    });
    return this.synthHandler(id, text, index, options.signal, options);
  }
}

export interface PendingSinkSegment {
  pcm: Int16Array;
  sampleRate: number;
  signal: AbortSignal;
  resolve: (result: "ended" | "stopped") => void;
}

export class FakeSpeechSink implements SpeechAudioSink {
  unlockCalls = 0;
  unlockError: unknown = null;
  pauseCalls = 0;
  pauseError: unknown = null;
  resumeCalls = 0;
  resumeError: unknown = null;
  stopCalls = 0;
  disposeCalls = 0;
  tryAutoResumeCalls = 0;
  tryAutoResumeResult = false;
  pending: PendingSinkSegment[] = [];
  played: Array<{ pcm: Int16Array; sampleRate: number }> = [];
  playError: unknown = null;
  private nextPlayDeferred: Array<{
    resolve: (result: "ended" | "stopped") => void;
    reject: (error: unknown) => void;
  }> = [];

  unlock(): Promise<void> {
    this.unlockCalls += 1;
    if (this.unlockError) return Promise.reject(this.unlockError);
    return Promise.resolve();
  }

  playSegment(pcm: Int16Array, sampleRate: number, signal: AbortSignal): Promise<"ended" | "stopped"> {
    this.played.push({ pcm, sampleRate });
    if (this.playError) return Promise.reject(this.playError);
    if (signal.aborted) return Promise.resolve("stopped");
    return new Promise<"ended" | "stopped">((resolve) => {
      const entry: PendingSinkSegment = { pcm, sampleRate, signal, resolve };
      this.pending.push(entry);
      signal.addEventListener(
        "abort",
        () => {
          this.removePending(entry);
          resolve("stopped");
        },
        { once: true },
      );
    });
  }

  private removePending(entry: PendingSinkSegment): void {
    const index = this.pending.indexOf(entry);
    if (index >= 0) this.pending.splice(index, 1);
  }

  completeNext(result: "ended" | "stopped" = "ended"): boolean {
    const entry = this.pending.shift();
    if (!entry) return false;
    entry.resolve(result);
    return true;
  }

  async pause(): Promise<void> {
    this.pauseCalls += 1;
    if (this.pauseError) throw this.pauseError;
  }

  async resume(): Promise<void> {
    this.resumeCalls += 1;
    if (this.resumeError) throw this.resumeError;
  }

  async tryAutoResume(): Promise<boolean> {
    this.tryAutoResumeCalls += 1;
    return this.tryAutoResumeResult;
  }

  stop(): void {
    this.stopCalls += 1;
    const entries = this.pending.splice(0);
    for (const entry of entries) entry.resolve("stopped");
  }

  dispose(): void {
    this.disposeCalls += 1;
    this.stop();
  }
}
