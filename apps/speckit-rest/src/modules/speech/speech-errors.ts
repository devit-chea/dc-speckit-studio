import type { SpeechCapabilities, SpeechErrorCode, SpeechFailure, SpeechUnavailableReason } from "./speech.runtime.js";
import {
  REQUIRED_KOKORO_MODEL_FILES,
  SPEECH_DEFAULT_SPEED,
  SPEECH_DEFAULT_VOICE,
  SPEECH_DTYPE,
  SPEECH_ENGINE,
  SPEECH_MODEL_ID,
  SPEECH_SAMPLE_RATE,
  SpeechRuntimeError,
} from "./speech.runtime.js";

export { SpeechRuntimeError } from "./speech.runtime.js";

export const SPEECH_UNAVAILABLE_COPY: Record<SpeechUnavailableReason, { message: string; guidance: string }> = {
  speech_model_missing: {
    message: "Read aloud is unavailable because the Kokoro voice model isn't installed.",
    guidance: "Install the local Kokoro-82M v1.0 ONNX model files, then check again.",
  },
  speech_unavailable: {
    message: "Read aloud isn't available right now.",
    guidance: "Check the local Kokoro speech runtime and try again.",
  },
};

const MESSAGES: Record<SpeechErrorCode, string> = {
  speech_busy: "Speech synthesis is busy.",
  speech_unavailable: "Read aloud isn't available right now.",
  speech_model_missing: "Read aloud is unavailable because the Kokoro voice model isn't installed.",
  speech_timeout: "Reading this response timed out.",
  speech_failed: "Couldn't read this response aloud.",
  speech_text_too_long: "The speech segment is too long.",
  speech_session_not_found: "Read-aloud session expired.",
  invalid_request: "Invalid request.",
};

const GUIDANCE: Partial<Record<SpeechErrorCode, string>> = {
  speech_busy: "Try again in a moment.",
  speech_unavailable: "Check the local Kokoro speech runtime and try again.",
  speech_timeout: "Try again.",
  speech_failed: "Try again.",
  speech_session_not_found: "Start read-aloud from the response control again.",
  speech_text_too_long: "Split the text into shorter segments.",
};

export function modelGuidance(modelDir: string): string {
  return [
    `Download the Kokoro-82M v1.0 ONNX model files (${REQUIRED_KOKORO_MODEL_FILES.join(", ")}) into ${modelDir} with:`,
    `hf download onnx-community/Kokoro-82M-v1.0-ONNX --include ${REQUIRED_KOKORO_MODEL_FILES.join(" ")} --local-dir "${modelDir}"`,
  ].join(" ");
}

export function capabilityAvailable(): SpeechCapabilities {
  return {
    available: true,
    engine: SPEECH_ENGINE,
    model: SPEECH_MODEL_ID,
    voice: SPEECH_DEFAULT_VOICE,
    speed: SPEECH_DEFAULT_SPEED,
    sampleRate: SPEECH_SAMPLE_RATE,
    dtype: SPEECH_DTYPE,
  };
}

export function capabilityUnavailable(reason: SpeechUnavailableReason, guidance?: string): SpeechCapabilities {
  return {
    available: false,
    reason,
    guidance: guidance ?? SPEECH_UNAVAILABLE_COPY[reason].guidance,
  };
}

export function createSpeechFailure(
  code: SpeechErrorCode,
  status: number,
  options: { message?: string; guidance?: string; details?: unknown } = {},
): SpeechFailure {
  const message = options.message ?? MESSAGES[code];
  const guidance = options.guidance ?? GUIDANCE[code];
  return {
    code,
    status,
    message,
    ...(guidance ? { guidance } : {}),
    ...(options.details !== undefined ? { details: options.details } : {}),
  };
}

export function failureFromRuntimeError(error: unknown): SpeechFailure {
  if (error instanceof SpeechRuntimeError) {
    switch (error.code) {
      case "speech_busy":
        return createSpeechFailure("speech_busy", 409);
      case "speech_timeout":
        return createSpeechFailure("speech_timeout", 504);
      case "speech_unavailable":
        return createSpeechFailure("speech_unavailable", 503);
      case "speech_cancelled":
        return createSpeechFailure("speech_session_not_found", 409, {
          message: "Read-aloud was cancelled.",
          guidance: "Start read-aloud from the response control again.",
        });
      default:
        return createSpeechFailure("speech_failed", 500);
    }
  }
  return createSpeechFailure("speech_failed", 500);
}

export function capabilityFromProbeError(error: unknown, modelDir: string): SpeechCapabilities {
  if (error instanceof SpeechRuntimeError && error.code === "speech_unavailable") {
    return capabilityUnavailable("speech_unavailable");
  }
  return capabilityUnavailable("speech_unavailable", modelGuidance(modelDir));
}
