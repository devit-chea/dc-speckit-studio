import type { UseSpeechRecognitionReturn } from "@astryxdesign/core/Chat";
import type {
  DictationCapabilities,
  DictationErrorCode,
  DictationUnavailableReason,
} from "@speckit-studio/client/browser";
import { formatDictationShortcutLabel } from "./dictation-shortcut.js";

export type ComposerDictationPhase =
  | "checking"
  | "unavailable"
  | "idle"
  | "starting"
  | "recording"
  | "transcribing"
  | "error";

export interface DictationNotice {
  kind: "info" | "error";
  text: string;
  guidance?: string;
  canRetry?: boolean;
  dismissible?: boolean;
}

export interface DictationLevel {
  rmsDb: number;
  peakDb: number;
}

export interface DictationSnapshot {
  capabilities: DictationCapabilities | null;
  phase: ComposerDictationPhase;
  sessionId: string | null;
  ownerId: string | null;
  contextKey: string | null;
  startedAt: number | null;
  autoStopped: boolean;
  level: DictationLevel | null;
  canDictate: boolean;
  notice: DictationNotice | null;
}

export const DICTATION_MAX_TRANSCRIPT_BYTES = 256 * 1024;
export const DICTATION_MAX_DURATION_MS = 300_000;

const CAPABILITY_COPY: Record<DictationUnavailableReason, { message: string; guidance: string }> = {
  hex_not_running: {
    message: "Voice dictation needs the Hex desktop app running on this computer.",
    guidance: "Open Hex and keep it running, then check again.",
  },
  hex_incompatible: {
    message: "Hex needs an update to use voice dictation with Studio.",
    guidance: "Update the Hex desktop app, then check again.",
  },
  capture_unavailable: {
    message: "Hex isn't ready to record audio.",
    guidance: "Open Hex, check its microphone access, then check again.",
  },
  unavailable: {
    message: "Voice dictation isn't available right now.",
    guidance: "Check that Hex is running and has microphone access, then check again.",
  },
};

const ERROR_COPY: Record<DictationErrorCode, { message: string; guidance?: string }> = {
  dictation_busy: {
    message: "Another dictation is already in progress.",
    guidance: "Finish or cancel the current dictation, then try again.",
  },
  dictation_unavailable: {
    message: "Voice dictation is unavailable.",
    guidance: "Open Hex and keep it running, then try again.",
  },
  microphone_unavailable: {
    message: "Hex can't access the microphone.",
    guidance: "Allow microphone access for Hex in your system privacy settings, then try again.",
  },
  dictation_timeout: { message: "Hex didn't start recording in time. Try again.", guidance: "Try again." },
  dictation_failed: {
    message: "Voice dictation failed. Your draft was not changed.",
    guidance: "Try again.",
  },
  transcription_timeout: {
    message: "Hex didn't finish transcribing in time. Your draft was not changed.",
    guidance: "Try again.",
  },
  transcript_too_large: {
    message: "The dictation was too long to insert. Your draft was not changed.",
    guidance: "Try a shorter recording.",
  },
  dictation_session_not_found: {
    message: "That dictation session is no longer available.",
    guidance: "Try again.",
  },
  dictation_session_ended: { message: "This dictation has already ended.", guidance: "Try again." },
  invalid_model: {
    message: "That voice dictation model isn't available.",
    guidance: "Choose a model from the list, then try again.",
  },
  model_not_installed: {
    message: "That voice dictation model isn't installed in Hex.",
    guidance: "Install it in the Hex desktop app first, then check again.",
  },
  model_switch_failed: {
    message: "Couldn't switch the voice dictation model.",
    guidance: "Check Hex and try again.",
  },
  invalid_request: { message: "Voice dictation failed. Your draft was not changed.", guidance: "Try again." },
  unauthorized: { message: "Voice dictation failed. Your draft was not changed.", guidance: "Try again." },
  bad_origin: { message: "Voice dictation failed. Your draft was not changed.", guidance: "Try again." },
  read_only_mode: { message: "Voice dictation is unavailable while the composer is read-only." },
  rate_limited: { message: "Voice dictation is busy. Try again shortly.", guidance: "Try again." },
  dictation_unreachable: {
    message: "Studio couldn't reach its local dictation service.",
    guidance: "Check that Studio is running, then try again.",
  },
  dictation_protocol_error: {
    message: "Voice dictation failed. Your draft was not changed.",
    guidance: "Try again.",
  },
};

export function capabilityUnavailableFallback(reason: DictationUnavailableReason): DictationCapabilities {
  const copy = CAPABILITY_COPY[reason];
  return {
    ok: true,
    available: false,
    reason,
    message: copy.message,
    guidance: copy.guidance,
    maxDurationMs: DICTATION_MAX_DURATION_MS,
    stopTimeoutMs: 55_000,
  };
}

export function noTransportCapabilities(): DictationCapabilities {
  return {
    ok: true,
    available: false,
    reason: "unavailable",
    message: "Voice dictation isn't available in this view.",
    guidance: "Open this view from a Studio workspace with the local REST connection, then try again.",
    maxDurationMs: DICTATION_MAX_DURATION_MS,
    stopTimeoutMs: 55_000,
  };
}

export function errorNoticeForCode(
  code: string,
  fallbackMessage?: string,
  fallbackGuidance?: string,
): DictationNotice {
  const copy = ERROR_COPY[code as DictationErrorCode];
  const useServerCopy = code === "dictation_unavailable" && typeof fallbackMessage === "string";
  const message =
    (useServerCopy ? fallbackMessage : undefined) ?? copy?.message ?? fallbackMessage ?? ERROR_COPY.dictation_failed.message;
  const guidance = (useServerCopy ? fallbackGuidance : undefined) ?? copy?.guidance ?? fallbackGuidance;
  return {
    kind: "error",
    text: message,
    ...(guidance ? { guidance } : {}),
    canRetry: true,
    dismissible: true,
  };
}

export function errorCodeFromUnknown(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const raw = error as { code?: unknown; name?: unknown };
    if (typeof raw.code === "string" && raw.code.length > 0) return raw.code;
    if (raw.name === "AbortError") return "aborted";
  }
  return "dictation_unreachable";
}

export function capabilityGuidance(capabilities: DictationCapabilities | null): string | null {
  if (!capabilities || capabilities.available) return null;
  return capabilities.guidance ?? CAPABILITY_COPY[capabilities.reason ?? "unavailable"].guidance;
}

export function capabilityMessage(capabilities: DictationCapabilities | null): string | null {
  if (!capabilities || capabilities.available) return null;
  return capabilities.message ?? CAPABILITY_COPY[capabilities.reason ?? "unavailable"].message;
}

export const DICTATION_NOTICE_COPY = {
  noSpeech: "No speech was recognized. Nothing was added to your draft.",
  autoStopped: "Recording stopped at the 5-minute limit.",
  autoStoppedNoSpeech: "Recording stopped at the 5-minute limit. No speech was recognized.",
  recordingStarted: "Recording started.",
  transcribing: "Transcribing voice dictation…",
} as const;

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export function isTranscriptWithinLimit(transcript: string): boolean {
  return utf8ByteLength(transcript) <= DICTATION_MAX_TRANSCRIPT_BYTES;
}

export function hasInsertableTranscript(transcript: string): boolean {
  return transcript.trim().length > 0 && isTranscriptWithinLimit(transcript);
}

export function elapsedMsFrom(startedAt: number | null, now: number, maxDurationMs = DICTATION_MAX_DURATION_MS): number {
  if (startedAt === null || !Number.isFinite(startedAt) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.min(maxDurationMs, Math.round(now - startedAt)));
}

export function formatElapsed(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export interface NormalizedDictationLevel {
  volume: number;
  bands: readonly number[];
}

export function normalizeDictationLevel(level: DictationLevel | null | undefined): NormalizedDictationLevel {
  if (!level || !Number.isFinite(level.rmsDb) || !Number.isFinite(level.peakDb)) {
    return { volume: 0, bands: [0, 0, 0, 0, 0] };
  }
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  const fromDb = (db: number) => clamp((db + 60) / 60);
  const volume = clamp(Math.max(fromDb(level.rmsDb), fromDb(level.peakDb) * 0.75));
  return {
    volume,
    bands: [volume * 0.55, volume * 0.8, volume, volume * 0.78, volume * 0.5],
  };
}

export interface DictationButtonInput {
  snapshot: DictationSnapshot;
  /** Whether this composer currently accepts text edits. */
  localEnabled: boolean;
  /** True when another mounted composer owns the active session. */
  hasOtherActive: boolean;
  reducedMotion: boolean;
  onToggle: () => void;
}

export interface DictationButtonModel {
  dictation: UseSpeechRecognitionReturn;
  label: string;
  tooltip: string;
  interactive: boolean;
  showCancel: boolean;
  isOwnActive: boolean;
}

const noop = () => {};

export function buildDictationButtonModel(input: DictationButtonInput): DictationButtonModel {
  const { snapshot, localEnabled, hasOtherActive, reducedMotion, onToggle } = input;
  const capabilities = snapshot.capabilities;
  const available = capabilities !== null && capabilities.available;
  const isOwner = snapshot.ownerId !== null && snapshot.phase !== "idle" && snapshot.phase !== "checking" && snapshot.phase !== "unavailable";
  const ownsActive = !hasOtherActive && (snapshot.phase === "starting" || snapshot.phase === "recording" || snapshot.phase === "transcribing");
  const normalized = ownsActive && snapshot.phase === "recording"
    ? normalizeDictationLevel(snapshot.level)
    : { volume: 0, bands: [0, 0, 0, 0, 0] };
  const level = reducedMotion
    ? { volume: 0, bands: [0, 0, 0, 0, 0] }
    : { volume: normalized.volume, bands: [...normalized.bands] };

  let label: string;
  let tooltip: string;
  let interactive = false;

  if (!capabilities || snapshot.phase === "checking") {
    label = "Checking voice dictation…";
    tooltip = "Checking whether local voice dictation is available.";
  } else if (!available || snapshot.phase === "unavailable") {
    label = "Voice dictation unavailable";
    tooltip = [capabilityMessage(capabilities), capabilityGuidance(capabilities)].filter(Boolean).join(" ") ||
      "Voice dictation isn't available right now.";
  } else if (!localEnabled) {
    label = "Voice dictation unavailable while the composer is disabled";
    tooltip = "Voice dictation is unavailable while the composer is read-only or disabled.";
  } else if (hasOtherActive) {
    label = "Voice dictation is active in another composer";
    tooltip = "Dictation is already in progress in another composer.";
  } else if (snapshot.phase === "starting") {
    label = "Starting voice dictation…";
    tooltip = "Starting voice dictation.";
  } else if (snapshot.phase === "recording") {
    label = "Stop voice dictation";
    tooltip = `Stop recording and transcribe (${formatDictationShortcutLabel()}).`;
    interactive = true;
  } else if (snapshot.phase === "transcribing") {
    label = "Transcribing voice dictation…";
    tooltip = "Transcribing voice dictation…";
  } else {
    label = "Start voice dictation";
    tooltip = `Dictate into your draft (${formatDictationShortcutLabel()})`;
    interactive = true;
  }

  const dictation: UseSpeechRecognitionReturn = {
    isSupported: interactive,
    isListening: ownsActive && snapshot.phase === "recording",
    isSpeaking: level.volume > 0.05,
    volume: level.volume,
    bands: [...level.bands],
    rawBands: [...level.bands],
    interimTranscript: "",
    start: interactive ? onToggle : noop,
    stop: interactive ? onToggle : noop,
    abort: noop,
    toggle: interactive ? onToggle : noop,
  };

  return {
    dictation,
    label,
    tooltip,
    interactive,
    showCancel: ownsActive && (snapshot.phase === "recording" || snapshot.phase === "transcribing"),
    isOwnActive: isOwner && !hasOtherActive,
  };
}

export function shouldShowNotice(snapshot: DictationSnapshot): boolean {
  return snapshot.notice !== null;
}
