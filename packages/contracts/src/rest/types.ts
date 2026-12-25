export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled" | "timeout" | "interrupted";

export interface Envelope {
  ok: boolean;
  command: string;
  argv: string[];
  exitCode: number | null;
  format: "json" | "text";
  data?: unknown;
  parsed?: unknown;
  stdout?: string;
  stderr?: string;
  error?: { code: string; message: string; details?: unknown };
  durationMs: number;
  truncated?: boolean;
}

export interface JobView {
  id: string;
  command: string;
  project?: string;
  status: JobStatus;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  exitCode?: number | null;
  result?: Envelope;
  log?: string;
  sandboxed?: boolean;
  sandboxName?: string;
}

import type { SandboxMode } from "../sandbox/index.js";
export type { SandboxMode };

export interface ProjectSandboxSettings {
  isDefaultEnabled: boolean;
  defaultMode: SandboxMode;
  denyNetwork: string[];
  isJobsSandboxed: boolean;
}

export interface ProjectSettings {
  sandbox: ProjectSandboxSettings;
}

export interface JobAccepted {
  ok: true;
  job: JobView;
  links: { self: string; events: string };
}

export interface ProjectInfo {
  id: string;
  path: string;
  root: string;
  initialized: boolean;
  source?: "root" | "registered" | "group" | "group-member";
  /** Project Group IDs that currently link to this project's canonical path. */
  groupIds?: string[];
}

export type GroupMemberHealth =
  | "healthy"
  | "broken_target"
  | "missing_link"
  | "inaccessible"
  | "drifted_link"
  | "unexpected_entry";

export interface GroupMemberInfo {
  alias: string;
  path: string;
  projectId: string | null;
  isStandaloneRegistered: boolean;
  hasSpecify: boolean;
  health: GroupMemberHealth;
  healthMessage?: string;
  addedAt: string;
}

export type GroupSkillStatus = "synced" | "missing" | "outdated" | "error";

export interface GroupSkillInfo {
  name: string;
  version: string;
  status: GroupSkillStatus;
  message?: string;
  paths: string[];
  catalogUri: string;
  lastSyncedAt?: string;
}

export interface GroupInfo {
  id: string;
  name: string;
  description?: string;
  path: string;
  initialized: boolean;
  members: GroupMemberInfo[];
  skill?: GroupSkillInfo;
  createdAt: string;
  updatedAt: string;
}

export interface GroupOwnedEntry {
  name: string;
  kind: "directory" | "file";
}

export interface GroupDeletionPreview {
  groupId: string;
  groupPath: string;
  hasSpecify: boolean;
  ownedEntries: GroupOwnedEntry[];
  managedEntries?: GroupOwnedEntry[];
  linkedMembers: Array<{ alias: string; path: string }>;
}

/** What registering a path would do: `POST /v1/projects/validate`. */
export type ProjectPathCheck =
  | { status: "ready"; resolvedPath: string; id: string }
  | { status: "already_added"; resolvedPath: string; id: string; existing: ProjectInfo }
  | { status: "invalid"; resolvedPath: string | null; problem: { code: string; message: string } };

export interface FolderEntry {
  name: string;
  path: string;
  /** Has a `.specify` folder at its root, so it can be added as a project. */
  hasSpecify: boolean;
}

/** `GET /v1/folders`: the visible subfolders of one folder. */
export interface FolderListing {
  path: string;
  parent: string | null;
  home: string;
  entries: FolderEntry[];
  isTruncated: boolean;
  /** The server host's own folder dialog, or null when it has none. */
  nativePicker: { label: string } | null;
}

export interface ServerInfo {
  ok: true;
  version: string;
  specifyVersion: string | null;
  readonly: boolean;
  allowTrust: boolean;
  roots: { index: number; name: string; path: string }[];
  persistentState: boolean;
  telemetryLog: boolean;
  rateLimitPerMin: number;
  auth: { keyId: string; name: string };
}

export interface SessionTurn {
  role: "user" | "assistant";
  text: string;
  at: string;
  jobId?: string;
}

export interface SddSession {
  id: string;
  project: string;
  command: string;
  feature?: string;
  integration: string;
  model?: string;
  createdAt: string;
  updatedAt: string;
  turns: SessionTurn[];
}

export type SddPhase =
  | "constitution"
  | "specify"
  | "clarify"
  | "plan"
  | "checklist"
  | "tasks"
  | "analyze"
  | "implement"
  | "converge";

export type BugStage = "assess" | "fix" | "test";
export type AssessStage = "intake" | "research" | "define" | "shape" | "decide";

export interface SddDispatchOptions {
  args?: string;
  feature?: string;
  integration?: string;
  model?: string;
  reasoning_effort?: string;
  context_size?: string;
  capture?: boolean;
  stream?: boolean;
  timeout?: number;
  sync?: boolean;
}

export type ShareStatus = "active" | "expired" | "revoked";

export interface FeatureShareInfo {
  id: string;
  projectId: string;
  feature: string;
  label: string | null;
  status: ShareStatus;
  token: string | null;
  createdBy: { keyId: string; name: string };
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface CreateFeatureShareInput {
  label?: string;
  expiresInHours?: number | null;
}

export interface ListFeatureSharesResponse {
  ok: true;
  project: string;
  feature: string;
  shares: FeatureShareInfo[];
}

export interface CreateFeatureShareResponse {
  ok: true;
  share: FeatureShareInfo;
}

export interface RevokeFeatureShareResponse {
  ok: true;
  share: FeatureShareInfo;
}

export interface SharedFeatureTaskItem {
  line: number;
  id?: string;
  done: boolean;
  text: string;
}

export interface SharedFeatureTasksSummary {
  total: number;
  completed: number;
  remaining: number;
  items: SharedFeatureTaskItem[];
}

export interface SharedFeatureContext {
  projectName: string;
  feature: string;
  label: string | null;
  expiresAt: string | null;
  files: string[];
  defaultFile: string | null;
  tasks: SharedFeatureTasksSummary | null;
}

export interface SharedFeatureDocument {
  feature: string;
  path: string;
  content: string;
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
  | "invalid_request"
  | "unauthorized"
  | "bad_origin"
  | "read_only_mode"
  | "rate_limited"
  | "speech_unreachable"
  | "speech_protocol_error";

export interface SpeechCapabilities {
  ok?: true;
  available: boolean;
  engine?: "kokoro";
  model?: string;
  voice?: string;
  speed?: number;
  sampleRate?: number;
  dtype?: "q8";
  reason?: SpeechUnavailableReason;
  guidance?: string;
}

export interface SpeechPlaybackLease {
  id: string;
  expiresAt: number;
  expiresAtIso?: string;
}

export interface SpeechPlaybackResponse {
  ok: true;
  playback: SpeechPlaybackLease;
}

export interface SpeechReleaseResponse {
  ok: true;
  released: boolean;
}

export type DictationUnavailableReason =
  | "hex_not_running"
  | "hex_incompatible"
  | "capture_unavailable"
  | "unavailable";

export interface DictationCapabilities {
  ok: true;
  available: boolean;
  reason?: DictationUnavailableReason;
  message?: string;
  guidance?: string;
  maxDurationMs: number;
  stopTimeoutMs: number;
}

export interface DictationSession {
  id: string;
  state: "recording";
  startedAt: number;
  maxDurationMs: number;
  stopTimeoutMs: number;
}

export interface DictationStartResponse {
  ok: true;
  session: DictationSession;
}

export interface DictationStopResponse {
  ok: true;
  sessionId: string;
  state: "recording" | "transcribing" | "completed" | "failed" | "cancelled";
  autoStopped?: boolean;
  cancelled?: boolean;
}

export interface DictationCancelResponse {
  ok: true;
  sessionId: string;
  cancelled: boolean;
  state: "cancelled" | "completed" | "failed";
}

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
  | "invalid_request"
  | "unauthorized"
  | "bad_origin"
  | "read_only_mode"
  | "rate_limited"
  | "dictation_unreachable"
  | "dictation_protocol_error";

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

export interface DictationModelsResponse {
  ok: true;
  available: boolean;
  reason?: DictationUnavailableReason;
  message?: string;
  guidance?: string;
  models: readonly DictationModelInfo[];
  selected: DictationModelSelection | null;
  canSelect: boolean;
  busy: boolean;
  preparing: boolean;
}

export type DictationStateEvent =
  | {
      type: "state";
      state: "recording" | "transcribing";
      startedAt: number;
      maxDurationMs: number;
      stopTimeoutMs: number;
      autoStopped?: boolean;
    }
  | { type: "state"; state: "cancelled" };

export interface DictationLevelEvent {
  type: "level";
  rmsDb: number;
  peakDb: number;
}

export interface DictationResultEvent {
  type: "result";
  transcript: string;
  durationMs: number;
  autoStopped: boolean;
}

export interface DictationErrorEvent {
  type: "error";
  code: DictationErrorCode;
  message: string;
  guidance?: string;
}

export type DictationEvent =
  | DictationStateEvent
  | DictationLevelEvent
  | DictationResultEvent
  | DictationErrorEvent;

export interface DictationEventHandlers {
  onState?: (event: Extract<DictationStateEvent, { state: "recording" | "transcribing" }>) => void;
  onLevel?: (event: DictationLevelEvent) => void;
  onResult?: (event: DictationResultEvent) => void;
  onError?: (event: DictationErrorEvent) => void;
  onCancelled?: () => void;
}
