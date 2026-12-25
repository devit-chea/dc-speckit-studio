/**
 * Normalized runtime types/constants for Studio's local Hex dictation bridge.
 * Kept free of NestJS/SDK imports so session/error modules remain pure and testable.
 */

export const DICTATION_MAX_DURATION_MS = 300_000;
export const DICTATION_STOP_TIMEOUT_MS = 55_000;
export const DICTATION_START_TIMEOUT_MS = 10_000;
export const DICTATION_PROBE_TIMEOUT_MS = 2_000;
export const DICTATION_MODEL_LIST_TIMEOUT_MS = 5_000;
export const DICTATION_MODEL_SELECT_TIMEOUT_MS = 20_000;
export const DICTATION_CANCEL_TIMEOUT_MS = 3_000;
export const DICTATION_LEVEL_MIN_INTERVAL_MS = 50;
export const DICTATION_SUBSCRIBER_GRACE_MS = 2_000;
export const DICTATION_TERMINAL_TOMBSTONE_MS = 30_000;
export const DICTATION_MAX_TRANSCRIPT_BYTES = 256 * 1024;
export const DICTATION_SSE_KEEPALIVE_MS = 15_000;
export const DICTATION_SOURCE = "speckit-studio";

export const DICTATION_SESSION_ID_RE = /^[0-9a-f]{32}$/;

export type DictationUnavailableReason =
  | "hex_not_running"
  | "hex_incompatible"
  | "capture_unavailable"
  | "unavailable";

export interface DictationCapability {
  available: boolean;
  reason?: DictationUnavailableReason;
  message?: string;
  guidance?: string;
  maxDurationMs: number;
  stopTimeoutMs: number;
}

export interface HexDictationLevel {
  rmsDb: number;
  peakDb: number;
}

export interface HexDictationFinishResult {
  transcript: string;
  durationMs: number;
}

export interface DictationModelInfo {
  id: string;
  name: string;
  installed: boolean;
  selected: boolean;
  languages: readonly string[];
  size?: string;
  source?: string;
  supportsLanguageDetection?: boolean;
  architecture?: string;
}

export interface DictationModelSelection {
  model: string;
  name?: string;
  language?: string;
}

export interface DictationModelCatalog {
  models: readonly DictationModelInfo[];
  selected: DictationModelSelection | null;
  canSelect: boolean;
  busy: boolean;
  preparing: boolean;
}

export interface HexDictationRecording {
  levels: AsyncIterable<HexDictationLevel>;
  finish(): Promise<HexDictationFinishResult>;
  cancel(): Promise<void>;
}

export interface HexDictationRuntime {
  probe(options?: { signal?: AbortSignal }): Promise<DictationCapability>;
  start(options: { source: string; signal?: AbortSignal }): Promise<HexDictationRecording>;
  listModels(options?: { signal?: AbortSignal }): Promise<DictationModelCatalog>;
  selectModel(options: { model: string; signal?: AbortSignal }): Promise<DictationModelCatalog>;
}

export type DictationSessionState = "recording" | "transcribing" | "completed" | "cancelled" | "failed";

export type DictationErrorCode =
  | "dictation_busy"
  | "dictation_unavailable"
  | "microphone_unavailable"
  | "dictation_timeout"
  | "dictation_failed"
  | "transcription_timeout"
  | "transcript_too_large"
  | "dictation_session_not_found"
  | "dictation_session_ended"
  | "invalid_model"
  | "model_not_installed"
  | "model_switch_failed"
  | "invalid_request";

export type DictationServerEvent =
  | {
      type: "state";
      state: "recording" | "transcribing";
      startedAt: number;
      maxDurationMs: number;
      stopTimeoutMs: number;
      autoStopped?: boolean;
    }
  | { type: "state"; state: "cancelled" }
  | { type: "level"; rmsDb: number; peakDb: number }
  | { type: "result"; transcript: string; durationMs: number; autoStopped: boolean }
  | { type: "error"; code: DictationErrorCode; message: string; guidance?: string };

export interface DictationSessionDTO {
  id: string;
  state: "recording";
  startedAt: number;
  maxDurationMs: number;
  stopTimeoutMs: number;
}

export interface DictationFailure {
  code: DictationErrorCode;
  status: number;
  message: string;
  guidance?: string;
  reason?: DictationUnavailableReason;
}

export class DictationRuntimeError extends Error {
  constructor(readonly failure: DictationFailure) {
    super(failure.message);
    this.name = "DictationRuntimeError";
  }
}
