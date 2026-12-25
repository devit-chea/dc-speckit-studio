import {
  DICTATION_MAX_DURATION_MS,
  DICTATION_STOP_TIMEOUT_MS,
  DictationRuntimeError,
  type DictationCapability,
  type DictationErrorCode,
  type DictationFailure,
  type DictationUnavailableReason,
} from "./hex-dictation.runtime.js";

export { DictationRuntimeError } from "./hex-dictation.runtime.js";

interface HexErrorLike {
  code?: string;
  remoteCode?: string;
  status?: number;
  name?: string;
  message?: string;
}

export interface CapabilityCopy {
  message: string;
  guidance: string;
}

export const CAPABILITY_COPY: Record<DictationUnavailableReason, CapabilityCopy> = {
  hex_not_running: {
    message: "Voice dictation needs the Hex desktop app running on this computer.",
    guidance: "Open Hex and keep it running, then try again.",
  },
  hex_incompatible: {
    message: "Hex needs an update to use voice dictation with Studio.",
    guidance: "Update the Hex desktop app, then try again.",
  },
  capture_unavailable: {
    message: "Hex isn't ready to record audio.",
    guidance: "Open Hex, check its microphone access, then try again.",
  },
  unavailable: {
    message: "Voice dictation isn't available right now.",
    guidance: "Check that Hex is running and has microphone access, then try again.",
  },
};

const GUIDANCE: Partial<Record<DictationErrorCode, string>> = {
  dictation_busy: "Finish or cancel the current dictation, then try again.",
  dictation_unavailable: "Open Hex and keep it running, then try again.",
  microphone_unavailable: "Allow microphone access for Hex in your system privacy settings, then try again.",
  dictation_timeout: "Try again.",
  transcription_timeout: "Try again.",
  transcript_too_large: "Try a shorter recording.",
  dictation_failed: "Try again.",
  invalid_model: "Choose a model from the list, then try again.",
  model_not_installed: "Install it in the Hex desktop app first, then check again.",
  model_switch_failed: "Check Hex and try again.",
};

const MESSAGES: Partial<Record<DictationErrorCode, string>> = {
  dictation_busy: "Another dictation is already in progress.",
  dictation_unavailable: "Voice dictation is unavailable.",
  microphone_unavailable: "Hex can't access the microphone.",
  dictation_timeout: "Hex didn't start recording in time. Try again.",
  transcription_timeout: "Hex didn't finish transcribing in time. Your draft was not changed.",
  transcript_too_large: "The dictation was too long to insert. Your draft was not changed.",
  dictation_failed: "Voice dictation failed. Your draft was not changed.",
  dictation_session_not_found: "That dictation session is no longer available.",
  dictation_session_ended: "This dictation has already ended.",
  invalid_model: "That voice dictation model isn't available.",
  model_not_installed: "That voice dictation model isn't installed in Hex.",
  model_switch_failed: "Couldn't switch the voice dictation model.",
  invalid_request: "Invalid request.",
};

export function capabilityUnavailable(reason: DictationUnavailableReason): DictationCapability {
  const copy = CAPABILITY_COPY[reason];
  return {
    available: false,
    reason,
    message: copy.message,
    guidance: copy.guidance,
    maxDurationMs: DICTATION_MAX_DURATION_MS,
    stopTimeoutMs: DICTATION_STOP_TIMEOUT_MS,
  };
}

export function capabilityAvailable(): DictationCapability {
  return {
    available: true,
    maxDurationMs: DICTATION_MAX_DURATION_MS,
    stopTimeoutMs: DICTATION_STOP_TIMEOUT_MS,
  };
}

function readHexError(error: unknown): HexErrorLike | null {
  if (typeof error !== "object" || error === null) return null;
  const raw = error as Record<string, unknown>;
  const code = typeof raw.code === "string" ? raw.code : undefined;
  const remoteCode = typeof raw.remoteCode === "string" ? raw.remoteCode : undefined;
  if (raw.name !== "HexError" && code === undefined && remoteCode === undefined) return null;
  return {
    code,
    remoteCode,
    status: typeof raw.status === "number" ? raw.status : undefined,
    name: typeof raw.name === "string" ? raw.name : undefined,
    message: typeof raw.message === "string" ? raw.message : undefined,
  };
}

function isMicrophoneCode(value: string | undefined): boolean {
  if (!value) return false;
  const lower = value.toLowerCase();
  return (
    lower.includes("microphone") ||
    lower.startsWith("mic-") ||
    lower.includes("permission") ||
    lower.includes("audio-input") ||
    lower.includes("not-authorized")
  );
}

export function createFailure(
  code: DictationErrorCode,
  status: number,
  options: { reason?: DictationUnavailableReason; message?: string; guidance?: string } = {},
): DictationFailure {
  const reason = options.reason;
  const message = options.message ?? MESSAGES[code] ?? "Voice dictation failed. Your draft was not changed.";
  const guidance =
    options.guidance ?? (reason ? CAPABILITY_COPY[reason].guidance : GUIDANCE[code]);
  return { code, status, message, ...(guidance ? { guidance } : {}), ...(reason ? { reason } : {}) };
}

export function dictationTimeoutFailure(): DictationFailure {
  return createFailure("dictation_timeout", 504);
}

export function sessionNotFoundFailure(): DictationFailure {
  return createFailure("dictation_session_not_found", 404);
}

export function capabilityFromError(error: unknown): DictationCapability {
  if (error instanceof DictationRuntimeError) {
    if (error.failure.code === "dictation_unavailable" && error.failure.reason) {
      return { ...capabilityUnavailable(error.failure.reason) };
    }
    return capabilityUnavailable("unavailable");
  }
  const hex = readHexError(error);
  if (!hex) return capabilityUnavailable("unavailable");
  if (hex.code === "incompatible-api" || hex.code === "invalid-handshake") {
    return capabilityUnavailable("hex_incompatible");
  }
  if (
    hex.code === "startup-failed" ||
    hex.code === "startup-timeout" ||
    hex.code === "service-exited"
  ) {
    return capabilityUnavailable("hex_not_running");
  }
  if (hex.remoteCode === "service-capture-unavailable") {
    return capabilityUnavailable("capture_unavailable");
  }
  return capabilityUnavailable("unavailable");
}

export function classifyFailure(error: unknown, phase: "start" | "finish"): DictationFailure {
  if (error instanceof DictationRuntimeError) return error.failure;
  const hex = readHexError(error);
  if (!hex) return createFailure("dictation_failed", phase === "start" ? 502 : 502);

  const remote = hex.remoteCode?.toLowerCase();
  const code = hex.code;

  if (remote === "dictation-busy" || remote === "service-capture-busy" || code === "dictation-busy") {
    return createFailure("dictation_busy", 409);
  }
  if (isMicrophoneCode(hex.remoteCode) || isMicrophoneCode(code)) {
    return createFailure("microphone_unavailable", 503);
  }
  if (remote === "service-capture-unavailable") {
    return createFailure("dictation_unavailable", 503, {
      reason: "capture_unavailable",
      message: CAPABILITY_COPY.capture_unavailable.message,
      guidance: CAPABILITY_COPY.capture_unavailable.guidance,
    });
  }
  if (code === "incompatible-api" || code === "invalid-handshake") {
    return createFailure("dictation_unavailable", 503, {
      reason: "hex_incompatible",
      message: CAPABILITY_COPY.hex_incompatible.message,
      guidance: CAPABILITY_COPY.hex_incompatible.guidance,
    });
  }
  if (code === "startup-failed" || code === "startup-timeout" || code === "service-exited") {
    return createFailure("dictation_unavailable", 503, {
      reason: "hex_not_running",
      message: CAPABILITY_COPY.hex_not_running.message,
      guidance: CAPABILITY_COPY.hex_not_running.guidance,
    });
  }
  if (phase === "finish" && (remote === "dictation-timeout" || code === "dictation-timeout")) {
    return createFailure("transcription_timeout", 504);
  }
  return createFailure("dictation_failed", 502);
}

export function failureToErrorEvent(failure: DictationFailure): {
  type: "error";
  code: DictationErrorCode;
  message: string;
  guidance?: string;
} {
  return {
    type: "error",
    code: failure.code,
    message: failure.message,
    ...(failure.guidance ? { guidance: failure.guidance } : {}),
  };
}
