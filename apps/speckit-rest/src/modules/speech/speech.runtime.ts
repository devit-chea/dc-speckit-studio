/**
 * Normalized runtime types/constants for Studio's local Kokoro speech engine.
 * Kept free of NestJS/SDK imports so services/error mapping stay pure and testable.
 */

export const SPEECH_MAX_REPLY_CHARS = 20_000;
export const SPEECH_SEGMENT_MAX_CHARS = 450;
export const SPEECH_MAX_REQUEST_CHARS = 2_000;
export const SPEECH_MAX_AUDIO_BYTES = 16 * 1024 * 1024;
export const SPEECH_PROBE_TIMEOUT_MS = 2_000;
export const SPEECH_SYNTHESIS_TIMEOUT_MS = 30_000;
export const SPEECH_LEASE_TTL_MS = 30_000;
export const SPEECH_LEASE_HEARTBEAT_MS = 10_000;
export const SPEECH_MAX_PENDING_JOBS = 4;
export const SPEECH_SAMPLE_RATE = 24_000;
export const SPEECH_DEFAULT_VOICE = "af_heart";
export const SPEECH_DEFAULT_SPEED = 1;
export const SPEECH_MIN_SPEED = 0.5;
export const SPEECH_MAX_SPEED = 2;
export const SPEECH_DTYPE = "q8";

export const KOKORO_VOICES = [
  "af_heart",
  "af_alloy",
  "af_aoede",
  "af_bella",
  "af_jessica",
  "af_kore",
  "af_nicole",
  "af_nova",
  "af_river",
  "af_sarah",
  "af_sky",
  "am_adam",
  "am_echo",
  "am_eric",
  "am_fenrir",
  "am_liam",
  "am_michael",
  "am_onyx",
  "am_puck",
  "am_santa",
  "bf_alice",
  "bf_emma",
  "bf_isabella",
  "bf_lily",
  "bm_daniel",
  "bm_fable",
  "bm_george",
  "bm_lewis",
] as const;

export type KokoroVoice = (typeof KOKORO_VOICES)[number];

const KOKORO_VOICE_SET: ReadonlySet<string> = new Set(KOKORO_VOICES);

export function isKokoroVoice(value: unknown): value is KokoroVoice {
  return typeof value === "string" && KOKORO_VOICE_SET.has(value);
}

export function isValidSpeechSpeed(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= SPEECH_MIN_SPEED &&
    value <= SPEECH_MAX_SPEED
  );
}
export const SPEECH_MODEL_ID = "Kokoro-82M-v1.0-ONNX";
export const SPEECH_ENGINE = "kokoro";

export const SPEECH_PLAYBACK_ID_RE = /^[0-9a-f]{32}$/;

export const REQUIRED_KOKORO_MODEL_FILES = [
  "config.json",
  "tokenizer.json",
  "tokenizer_config.json",
  "onnx/model_quantized.onnx",
] as const;

export interface KokoroTransformersEnvironment {
  allowRemoteModels: boolean;
  allowLocalModels: boolean;
  useFSCache: boolean;
  localModelPath: string;
}

/** Force Transformers.js to load only user-provisioned local model files (no network fallback). */
export function configureKokoroEnvironment(
  target: KokoroTransformersEnvironment,
  localModelPath: string,
): KokoroTransformersEnvironment {
  target.allowRemoteModels = false;
  target.allowLocalModels = true;
  target.useFSCache = false;
  target.localModelPath = localModelPath;
  return target;
}

export type SpeechUnavailableReason = "speech_model_missing" | "speech_unavailable";

export type SpeechErrorCode =
  | "speech_busy"
  | "speech_unavailable"
  | "speech_model_missing"
  | "speech_timeout"
  | "speech_failed"
  | "speech_text_too_long"
  | "speech_session_not_found"
  | "invalid_request";

export type SpeechRuntimeErrorCode =
  | "speech_busy"
  | "speech_unavailable"
  | "speech_timeout"
  | "speech_cancelled"
  | "speech_failed";

export interface SpeechCapabilities {
  available: boolean;
  engine?: typeof SPEECH_ENGINE;
  model?: typeof SPEECH_MODEL_ID;
  voice?: string;
  speed?: number;
  sampleRate?: number;
  dtype?: typeof SPEECH_DTYPE;
  reason?: SpeechUnavailableReason;
  guidance?: string;
}

export interface KokoroSpeechProbe {
  available: boolean;
  reason?: SpeechUnavailableReason;
  guidance?: string;
  voice?: string;
  speed?: number;
  sampleRate?: number;
}

export interface KokoroSpeechAudio {
  pcm: Int16Array;
  sampleRate: number;
  durationMs: number;
}

export interface KokoroSynthesizeOptions {
  text: string;
  signal?: AbortSignal;
  voice?: string;
  speed?: number;
}

export interface KokoroSpeechRuntime {
  probe(options?: { signal?: AbortSignal }): Promise<KokoroSpeechProbe>;
  synthesize(options: KokoroSynthesizeOptions): Promise<KokoroSpeechAudio>;
  dispose?(): Promise<void>;
}

export type SynthesisJobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled" | "timed_out";

export interface SynthesisJob {
  id: string;
  text: string;
  status: SynthesisJobStatus;
  deadlineAt: number;
  result?: KokoroSpeechAudio;
}

export type SpeechFailure = {
  code: SpeechErrorCode;
  status: number;
  message: string;
  guidance?: string;
  details?: unknown;
};

export class SpeechRuntimeError extends Error {
  constructor(
    readonly code: SpeechRuntimeErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "SpeechRuntimeError";
  }
}
