import { Inject, Injectable, type OnApplicationShutdown, type OnModuleDestroy } from "@nestjs/common";
import { ApiError } from "../../common/errors.js";
import { KOKORO_SPEECH_RUNTIME } from "../../common/tokens.js";
import {
  capabilityAvailable,
  capabilityFromProbeError,
  capabilityUnavailable,
  createSpeechFailure,
  failureFromRuntimeError,
  modelGuidance,
} from "./speech-errors.js";
import { SpeechLeaseStore, type PlaybackLease } from "./speech-lease.js";
import {
  isKokoroVoice,
  isValidSpeechSpeed,
  SPEECH_MAX_REQUEST_CHARS,
  SPEECH_PLAYBACK_ID_RE,
  SPEECH_PROBE_TIMEOUT_MS,
  type KokoroSpeechAudio,
  type KokoroSpeechRuntime,
  type SpeechCapabilities,
  type SpeechFailure,
} from "./speech.runtime.js";

export interface SpeechCapabilitiesResponse extends SpeechCapabilities {
  ok: true;
}

export interface PlaybackLeaseResponse {
  ok: true;
  playback: PlaybackLease & { expiresAtIso: string };
}

export interface PlaybackReleaseResponse {
  ok: true;
  released: boolean;
}

@Injectable()
export class SpeechService implements OnModuleDestroy, OnApplicationShutdown {
  private readonly leases = new SpeechLeaseStore();
  private shuttingDown = false;

  constructor(@Inject(KOKORO_SPEECH_RUNTIME) private readonly runtime: KokoroSpeechRuntime) {}

  private modelDir(): string {
    const configured = (this.runtime as { modelDir?: unknown }).modelDir;
    return typeof configured === "string" ? configured : "";
  }

  private toApiError(failure: SpeechFailure): ApiError {
    return new ApiError(
      failure.status,
      failure.code,
      failure.message,
      failure.details ?? (failure.guidance ? { guidance: failure.guidance } : undefined),
    );
  }

  async getCapabilities(): Promise<SpeechCapabilitiesResponse> {
    const controller = new AbortController();
    let timedOut = false;
    let timer: NodeJS.Timeout | null = null;
    try {
      const probePromise = this.runtime.probe({ signal: controller.signal });
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
          reject(new Error("speech probe timeout"));
        }, SPEECH_PROBE_TIMEOUT_MS);
        timer.unref?.();
      });
      const probe = await Promise.race([probePromise, timeoutPromise]);
      if (!probe.available) {
        return {
          ok: true,
          ...capabilityUnavailable(
            probe.reason ?? "speech_unavailable",
            probe.guidance ?? (probe.reason === "speech_model_missing" ? modelGuidance(this.modelDir()) : undefined),
          ),
        };
      }
      return {
        ok: true,
        ...capabilityAvailable(),
        ...(probe.voice ? { voice: probe.voice } : {}),
        ...(probe.speed !== undefined ? { speed: probe.speed } : {}),
        ...(probe.sampleRate !== undefined ? { sampleRate: probe.sampleRate } : {}),
      };
    } catch (error) {
      if (timedOut) return { ok: true, ...capabilityUnavailable("speech_unavailable") };
      return { ok: true, ...capabilityFromProbeError(error, this.modelDir()) };
    } finally {
      if (timer !== null) clearTimeout(timer);
      controller.abort();
    }
  }

  private formatLease(lease: PlaybackLease): PlaybackLease & { expiresAtIso: string } {
    return { ...lease, expiresAtIso: new Date(lease.expiresAt).toISOString() };
  }

  acquirePlayback(): PlaybackLeaseResponse {
    if (this.shuttingDown) {
      throw this.toApiError(createSpeechFailure("speech_unavailable", 503));
    }
    const result = this.leases.acquire();
    if (!result.ok) {
      throw this.toApiError(
        createSpeechFailure("speech_busy", 409, {
          details: { retryAfterMs: result.retryAfterMs },
        }),
      );
    }
    return { ok: true, playback: this.formatLease(result.lease) };
  }

  renewPlayback(id: string): PlaybackLeaseResponse {
    if (!SPEECH_PLAYBACK_ID_RE.test(id)) {
      throw this.toApiError(createSpeechFailure("invalid_request", 400));
    }
    const lease = this.leases.renew(id);
    if (!lease) {
      throw this.toApiError(createSpeechFailure("speech_session_not_found", 404));
    }
    return { ok: true, playback: this.formatLease(lease) };
  }

  releasePlayback(id: string): PlaybackReleaseResponse {
    return { ok: true, released: this.leases.release(id) };
  }

  private assertPlaybackLease(id: string): void {
    if (!SPEECH_PLAYBACK_ID_RE.test(id)) {
      throw this.toApiError(createSpeechFailure("invalid_request", 400));
    }
    if (!this.leases.assertActive(id)) {
      throw this.toApiError(createSpeechFailure("speech_session_not_found", 409));
    }
  }

  async synthesize(
    playbackId: string,
    rawText: string,
    options: { signal?: AbortSignal; voice?: string; speed?: number } = {},
  ): Promise<KokoroSpeechAudio> {
    this.assertPlaybackLease(playbackId);
    if (this.shuttingDown) {
      throw this.toApiError(createSpeechFailure("speech_unavailable", 503));
    }
    const text = rawText.trim();
    if (text.length === 0) {
      throw this.toApiError(createSpeechFailure("invalid_request", 400));
    }
    if (text.length > SPEECH_MAX_REQUEST_CHARS) {
      throw this.toApiError(createSpeechFailure("speech_text_too_long", 400));
    }
    if (options.voice !== undefined && !isKokoroVoice(options.voice)) {
      throw this.toApiError(createSpeechFailure("invalid_request", 400, { message: "Unknown Kokoro voice." }));
    }
    if (options.speed !== undefined && !isValidSpeechSpeed(options.speed)) {
      throw this.toApiError(createSpeechFailure("invalid_request", 400, { message: "Speech speed must be between 0.5 and 2." }));
    }
    if (options.signal?.aborted) {
      throw this.toApiError(createSpeechFailure("speech_session_not_found", 409));
    }
    const capabilities = await this.getCapabilities();
    if (!capabilities.available) {
      const code = capabilities.reason ?? "speech_unavailable";
      throw this.toApiError(
        createSpeechFailure(code, 503, {
          guidance: capabilities.guidance,
        }),
      );
    }
    try {
      return await this.runtime.synthesize({
        text,
        signal: options.signal,
        ...(options.voice !== undefined ? { voice: options.voice } : {}),
        ...(options.speed !== undefined ? { speed: options.speed } : {}),
      });
    } catch (error) {
      throw this.toApiError(failureFromRuntimeError(error));
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.dispose();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.dispose();
  }

  private async dispose(): Promise<void> {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    this.leases.clearAll();
    if (this.runtime.dispose) {
      try {
        await Promise.race([
          this.runtime.dispose(),
          new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 3_000);
            timer.unref?.();
          }),
        ]);
      } catch {
        // Shutdown must never hang on a failed runtime dispose.
      }
    }
  }
}
