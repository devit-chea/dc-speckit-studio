import type {
  SpeechCapabilities,
  SpeechErrorCode,
  SpeechUnavailableReason,
} from "@speckit-studio/client/browser";
import type { SpeakableReplyPlan } from "./speech-text.js";

export type SpeechPlaybackPhase = "preparing" | "playing" | "paused";

export type SpeechAvailabilityStatus = "checking" | "available" | "unavailable" | "error";

export interface SpeechEngineInfo {
  model: string;
  voice: string;
  speed: number;
  sampleRate: number;
}

export type SpeechAvailabilityReason =
  | SpeechUnavailableReason
  | "speech_unreachable"
  | "audio_output_unavailable"
  | "speech_protocol_error";

export interface SpeechAvailability {
  status: SpeechAvailabilityStatus;
  reason?: SpeechAvailabilityReason;
  guidance?: string;
  engineInfo?: SpeechEngineInfo;
}

export type SpeechNoticeCode =
  | "speech_busy"
  | "speech_model_missing"
  | "speech_unavailable"
  | "speech_unreachable"
  | "speech_timeout"
  | "speech_failed"
  | "speech_session_not_found"
  | "speech_idle"
  | "invalid_request"
  | "speech_protocol_error"
  | "audio_output_unavailable"
  | "speech_no_prose"
  | "speech_too_long"
  | "speech_completed"
  | "speech_stopped";

export interface PlaybackNotice {
  kind: "error" | "info";
  code: SpeechNoticeCode;
  message: string;
  guidance?: string;
  canRetry: boolean;
  dismissible?: boolean;
  replyKey?: string | null;
}

export interface SpeechPlaybackView {
  replyKey: string;
  contentFingerprint: string;
  phase: SpeechPlaybackPhase;
  segmentIndex: number;
  segmentCount: number;
  startedAt: number;
  pausedAt: number | null;
  /** Approximate duration of the current segment audio in milliseconds. */
  segmentDurationMs: number;
  /** Wall-clock time (ms) when the current segment started playing, adjusted across pauses. */
  segmentStartedAt: number;
}

export interface SpeechSnapshot {
  availability: SpeechAvailability;
  active: SpeechPlaybackView | null;
  notice: PlaybackNotice | null;
}

export const SPEECH_DEFAULT_SAMPLE_RATE = 24_000;
export const SPEECH_CLIENT_FETCH_TIMEOUT_MS = 30_000;
export const SPEECH_LEASE_HEARTBEAT_MS = 10_000;

const NOTICE_COPY: Record<
  SpeechNoticeCode,
  { kind: "error" | "info"; message: string; guidance?: string; canRetry: boolean }
> = {
  speech_model_missing: {
    kind: "error",
    message: "Read aloud is unavailable because the Kokoro voice model isn't installed.",
    guidance: "Install the local Kokoro model, then check again.",
    canRetry: true,
  },
  speech_unavailable: {
    kind: "error",
    message: "Read aloud isn't available right now.",
    guidance: "Check the local Kokoro speech runtime and try again.",
    canRetry: true,
  },
  speech_unreachable: {
    kind: "error",
    message: "Couldn't reach Studio's speech service.",
    guidance: "Check that speckit-rest is running, then check again.",
    canRetry: true,
  },
  speech_busy: {
    kind: "error",
    message: "Another Studio window is currently reading aloud.",
    guidance: "Try again when it finishes.",
    canRetry: true,
  },
  speech_timeout: {
    kind: "error",
    message: "Reading this response timed out.",
    guidance: "Try again.",
    canRetry: true,
  },
  speech_failed: {
    kind: "error",
    message: "Couldn't read this response aloud.",
    guidance: "Try again.",
    canRetry: true,
  },
  speech_session_not_found: {
    kind: "error",
    message: "Read-aloud session expired.",
    guidance: "Try again.",
    canRetry: true,
  },
  speech_idle: {
    kind: "error",
    message: "Couldn't read this response aloud.",
    guidance: "Try again.",
    canRetry: true,
  },
  invalid_request: {
    kind: "error",
    message: "Couldn't read this response aloud.",
    guidance: "Try again.",
    canRetry: true,
  },
  speech_protocol_error: {
    kind: "error",
    message: "Couldn't read this response aloud.",
    guidance: "Try again.",
    canRetry: true,
  },
  audio_output_unavailable: {
    kind: "error",
    message: "Audio playback isn't available in this browser.",
    guidance: "Use a browser that supports Web Audio playback.",
    canRetry: true,
  },
  speech_no_prose: {
    kind: "info",
    message: "This response has no readable text to speak.",
    canRetry: false,
  },
  speech_too_long: {
    kind: "info",
    message: "This response is too long to read aloud (over 20,000 characters).",
    canRetry: false,
  },
  speech_completed: {
    kind: "info",
    message: "Finished reading response.",
    canRetry: false,
  },
  speech_stopped: {
    kind: "info",
    message: "Reading stopped.",
    canRetry: false,
  },
};

export const SPEECH_NOTICE_COPY = NOTICE_COPY;

export function checkingSpeechAvailability(): SpeechAvailability {
  return { status: "checking" };
}

export function noTransportSpeechAvailability(): SpeechAvailability {
  return {
    status: "unavailable",
    reason: "speech_unavailable",
    guidance: "Read aloud isn't available in this view.",
  };
}

export function audioUnsupportedSpeechAvailability(): SpeechAvailability {
  return {
    status: "unavailable",
    reason: "audio_output_unavailable",
    guidance: NOTICE_COPY.audio_output_unavailable.guidance,
  };
}

export function speechAvailabilityFromCapabilities(capabilities: SpeechCapabilities): SpeechAvailability {
  if (!capabilities.available) {
    return {
      status: "unavailable",
      reason: capabilities.reason ?? "speech_unavailable",
      guidance: capabilities.guidance,
    };
  }
  return {
    status: "available",
    engineInfo: {
      model: capabilities.model ?? "Kokoro-82M-v1.0-ONNX",
      voice: capabilities.voice ?? "af_heart",
      speed: capabilities.speed ?? 1,
      sampleRate: capabilities.sampleRate ?? SPEECH_DEFAULT_SAMPLE_RATE,
    },
  };
}

export function errorCodeFromSpeechError(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const raw = error as { code?: unknown; name?: unknown };
    if (typeof raw.code === "string" && raw.code.length > 0) return raw.code;
    if (raw.name === "AbortError") return "aborted";
  }
  return "speech_unreachable";
}

export function speechNoticeForCode(
  code: string,
  overrides: { guidance?: string; replyKey?: string | null; message?: string } = {},
): PlaybackNotice {
  const known = NOTICE_COPY[code as SpeechNoticeCode] ?? NOTICE_COPY.speech_failed;
  const canonicalCode = (code in NOTICE_COPY ? code : "speech_failed") as SpeechNoticeCode;
  return {
    kind: known.kind,
    code: canonicalCode,
    message: overrides.message ?? known.message,
    ...(overrides.guidance ?? known.guidance ? { guidance: overrides.guidance ?? known.guidance } : {}),
    canRetry: known.canRetry,
    dismissible: true,
    ...(overrides.replyKey !== undefined ? { replyKey: overrides.replyKey } : {}),
  };
}

const AVAILABILITY_NOTICE_CODES = new Set([
  "speech_model_missing",
  "speech_unavailable",
  "speech_unreachable",
  "audio_output_unavailable",
  "speech_protocol_error",
]);

export function speechNoticeActionKind(notice: PlaybackNotice): "check-again" | "try-again" | null {
  if (
    notice.code === "speech_no_prose" ||
    notice.code === "speech_too_long" ||
    notice.code === "speech_completed" ||
    notice.code === "speech_stopped"
  ) {
    return null;
  }
  if (AVAILABILITY_NOTICE_CODES.has(notice.code)) return "check-again";
  return notice.canRetry ? "try-again" : null;
}

export function noticeForError(error: unknown, replyKey?: string | null): PlaybackNotice {
  const code = errorCodeFromSpeechError(error);
  const raw = typeof error === "object" && error !== null ? (error as { details?: { guidance?: unknown }; body?: { error?: { details?: { guidance?: unknown } } } }) : null;
  const guidanceCandidate = raw?.details?.guidance ?? raw?.body?.error?.details?.guidance;
  const guidance = typeof guidanceCandidate === "string" ? guidanceCandidate : undefined;
  return speechNoticeForCode(code, { guidance, replyKey });
}

export function formatSpeechProgress(
  phase: SpeechPlaybackPhase,
  segmentIndex: number,
  segmentCount: number,
): string | null {
  if (phase === "preparing") return "Preparing to read aloud…";
  if (segmentCount <= 1) return phase === "paused" ? "Paused" : "Reading response aloud";
  const current = Math.min(segmentCount, Math.max(1, segmentIndex + 1));
  return phase === "paused" ? `Paused · ${current} of ${segmentCount}` : `Reading · ${current} of ${segmentCount}`;
}

export type SpeechControlState =
  | "checking"
  | "unavailable"
  | "idle"
  | "preparing"
  | "playing"
  | "paused"
  | "no_prose"
  | "too_long";

export interface SpeechControlModel {
  state: SpeechControlState;
  primaryLabel: "Read response aloud";
  description?: string;
  isUnavailable: boolean;
  canActivate: boolean;
  showPause: boolean;
  showResume: boolean;
  showStop: boolean;
  statusText: string | null;
  progressText: string | null;
}

export interface SpeechControlModelInput {
  plan: SpeakableReplyPlan;
  availability: SpeechAvailability;
  active: SpeechPlaybackView | null;
  replyKey: string;
}

export function buildSpeechControlModel(input: SpeechControlModelInput): SpeechControlModel {
  const { plan, availability, active, replyKey } = input;
  const ownedActive = active && active.replyKey === replyKey ? active : null;
  const base = {
    primaryLabel: "Read response aloud" as const,
    showPause: false,
    showResume: false,
    showStop: false,
    statusText: null,
    progressText: null,
  };
  if (plan.eligibility === "no_prose") {
    return {
      ...base,
      state: "no_prose",
      description: NOTICE_COPY.speech_no_prose.message,
      isUnavailable: true,
      canActivate: true,
    };
  }
  if (plan.eligibility === "too_long") {
    return {
      ...base,
      state: "too_long",
      description: NOTICE_COPY.speech_too_long.message,
      isUnavailable: true,
      canActivate: true,
    };
  }
  if (ownedActive) {
    const progressText = formatSpeechProgress(ownedActive.phase, ownedActive.segmentIndex, ownedActive.segmentCount);
    if (ownedActive.phase === "preparing") {
      return {
        ...base,
        state: "preparing",
        isUnavailable: false,
        canActivate: false,
        showStop: true,
        statusText: "Preparing to read aloud",
        progressText,
      };
    }
    if (ownedActive.phase === "paused") {
      return {
        ...base,
        state: "paused",
        isUnavailable: false,
        canActivate: false,
        showResume: true,
        showStop: true,
        statusText: "Paused",
        progressText,
      };
    }
    return {
      ...base,
      state: "playing",
      isUnavailable: false,
      canActivate: false,
      showPause: true,
      showStop: true,
      statusText: "Reading response aloud",
      progressText,
    };
  }
  if (availability.status === "checking") {
    return {
      ...base,
      state: "checking",
      description: "Checking read-aloud availability",
      isUnavailable: true,
      canActivate: false,
    };
  }
  if (availability.status !== "available") {
    const reason = availability.reason ?? "speech_unavailable";
    const copy = NOTICE_COPY[reason as SpeechNoticeCode] ?? NOTICE_COPY.speech_unavailable;
    return {
      ...base,
      state: "unavailable",
      description: availability.guidance ?? copy.message,
      isUnavailable: true,
      canActivate: true,
    };
  }
  return {
    ...base,
    state: "idle",
    isUnavailable: false,
    canActivate: true,
  };
}

export function noticeCodeForAvailability(availability: SpeechAvailability): SpeechNoticeCode {
  const reason = availability.reason;
  if (reason === "speech_model_missing") return "speech_model_missing";
  if (reason === "audio_output_unavailable") return "audio_output_unavailable";
  if (reason === "speech_unreachable") return "speech_unreachable";
  if (reason === "speech_protocol_error") return "speech_protocol_error";
  return "speech_unavailable";
}

export type { SpeechErrorCode };
