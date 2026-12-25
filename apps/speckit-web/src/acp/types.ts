import type {
  AcpAgentSource,
  AcpRegistryDistribution,
  AcpRegistryDistributionPreference,
  AcpRegistrySearchEntry,
  AgentLaunchOptionSpec,
  AllowedImageMimeType,
  CreateLocalAgentInput,
  EndReason,
  ExtraAllowance,
  ExtraAllowanceTone,
  HarnessUsageSnapshot,
  HarnessUsageStatus,
  InstallRegistryAgentInput,
  LocalUsageModelEntry,
  LocalUsageSummary,
  PromptCapabilitiesSummary,
  PromptImageInput,
  Question,
  QuestionField,
  QuestionFieldKind,
  QuestionOutcome,
  QuestionResponse,
  QuestionValue,
  ReopenMode,
  SandboxExportSummary,
  SandboxMode,
  SandboxPolicyPreset,
  SandboxPolicySummary,
  SandboxRuntime,
  SandboxStatus,
  SandboxSummary,
  SessionStatus,
  TitleSource,
  TurnImage,
  UpdateAgentConfigInput,
  UpgradeRegistryAgentInput,
  UsageDisplayMode,
  UsagePool,
  UsageWindow,
  UsageWindowKind,
  WorkspaceKind,
} from "@speckit-studio/contracts/acp";

export type {
  AcpAgentSource,
  AcpRegistryDistribution,
  AcpRegistryDistributionPreference,
  AcpRegistrySearchEntry,
  AgentLaunchOptionSpec,
  AllowedImageMimeType,
  CreateLocalAgentInput,
  EndReason,
  ExtraAllowance,
  ExtraAllowanceTone,
  HarnessUsageSnapshot,
  HarnessUsageStatus,
  InstallRegistryAgentInput,
  LocalUsageModelEntry,
  LocalUsageSummary,
  PromptCapabilitiesSummary,
  PromptImageInput,
  Question,
  QuestionField,
  QuestionFieldKind,
  QuestionOutcome,
  QuestionResponse,
  QuestionValue,
  ReopenMode,
  SandboxExportSummary,
  SandboxMode,
  SandboxPolicyPreset,
  SandboxPolicySummary,
  SandboxRuntime,
  SandboxStatus,
  SandboxSummary,
  SessionStatus,
  TitleSource,
  TurnImage,
  UpdateAgentConfigInput,
  UpgradeRegistryAgentInput,
  UsageDisplayMode,
  UsagePool,
  UsageWindow,
  UsageWindowKind,
  WorkspaceKind,
};

export interface AgentListing {
  id: string;
  label: string;
  description: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  isAvailable: boolean;
  canSandbox?: boolean;
  supportsSteering?: boolean;
  installHint?: string;
  launchOptions?: AgentLaunchOptionSpec[];
  source?: AcpAgentSource;
  enabled?: boolean;
  canUninstall?: boolean;
  registryAgentId?: string | null;
  iconUrl?: string | null;
  distribution?: AcpRegistryDistributionPreference | null;
  installedVersion?: string | null;
  latestVersion?: string | null;
  updateAvailable?: boolean;
}

export interface ProbedHarnessOptions {
  agentId: string;
  modes: SessionModeState | null;
  configOptions: SessionConfigOption[];
  promptCapabilities: PromptCapabilitiesSummary;
}

export interface SessionSummary {
  id: string;
  agentId: string;
  agentLabel: string;
  /** Underlying harness/ACP session identifier (e.g., opencode / claude / agy session ID). */
  agentSessionId?: string | null;
  projectId: string;
  workspaceKind?: WorkspaceKind;
  cwd: string;
  /** From the first prompt, native/generated title, or set by the user; null until the first prompt. */
  title: string | null;
  /** Provenance of `title`; omitted/null until a title exists. */
  titleSource?: TitleSource | null;
  status: SessionStatus;
  endReason: EndReason | null;
  /** True while an agent run is attached. A session that isn't live can be reopened unless `reopen` is "none". */
  isLive: boolean;
  isBusy: boolean;
  pendingPermissions: number;
  /** Agent questions waiting for the user. Missing from gateways that predate questions. */
  pendingQuestions?: number;
  hasSpeckitTools: boolean;
  turnCount: number;
  createdAt: string;
  lastActivityAt: string;
  agentInfo: { name: string; version?: string } | null;
  /** Hidden from the sidebar and listed under "Archived". Missing from gateways that predate archiving. */
  isArchived?: boolean;
  /** The current live run; changes on every reopen, so cached transcripts are kept per run. Null when not live. */
  runId: string | null;
  /** What reopening does, from what the session's agent declared. */
  reopen: ReopenMode;
  /** Present only for sandboxed sessions. */
  sandbox?: SandboxSummary;
  /** Prompt capabilities declared by the live agent on initialize; omitted on non-live history rows. */
  promptCapabilities?: PromptCapabilitiesSummary;
  /** Harness-specific launch options active for this session. */
  launchOptions?: Record<string, boolean>;
  /** Parent Studio session UUID when this session was spawned by cross-harness delegation. */
  parentSessionId?: string | null;
}

export interface ImageContentBlock {
  type: "image";
  data: string;
  mimeType: string;
  uri?: string | null;
}

export type ContentBlock =
  | { type: "text"; text: string }
  | ImageContentBlock
  | { type: string; [key: string]: unknown };

export type ToolCallStatus = "pending" | "in_progress" | "completed" | "failed";

export interface ToolCallDiffContent {
  type: "diff";
  path: string;
  oldText?: string | null;
  newText: string;
  _meta?: Record<string, unknown> | null;
}

export interface ToolCallStandardContent {
  type: "content";
  content: ContentBlock;
  _meta?: Record<string, unknown> | null;
}

export interface ToolCallTerminalContent {
  type: "terminal";
  terminalId: string;
  _meta?: Record<string, unknown> | null;
}

export type ToolCallContentBlock =
  | ToolCallDiffContent
  | ToolCallStandardContent
  | ToolCallTerminalContent
  | { type: string; [key: string]: unknown };

export interface ToolCallFields {
  toolCallId: string;
  name?: string | null;
  title?: string | null;
  kind?: string | null;
  status?: ToolCallStatus | null;
  locations?: { path: string; line?: number | null }[] | null;
  content?: ToolCallContentBlock[] | null;
  rawInput?: Record<string, unknown> | null;
  rawOutput?: unknown;
  _meta?: Record<string, unknown> | null;
  /** ISO timestamp captured on the first live event for this tool call. */
  startedAt?: string;
  /** ISO timestamp captured on the first live terminal status (`completed` | `failed`). */
  completedAt?: string;
  /** Positive elapsed duration in milliseconds (from explicit `_meta` timing or live timestamps). */
  durationMs?: number;
}

export interface PlanEntry {
  content: string;
  priority: "high" | "medium" | "low";
  status: "pending" | "in_progress" | "completed";
}

export interface AvailableCommand {
  name: string;
  description: string;
}

export interface SessionMode {
  id: string;
  name: string;
  description?: string | null;
}

export interface SessionModeState {
  currentModeId: string;
  availableModes: SessionMode[];
}

export interface ConfigChoice {
  value: string;
  name: string;
  description?: string | null;
  _meta?: Record<string, unknown> | null;
}

export interface ConfigChoiceGroup {
  group: string;
  name: string;
  options: ConfigChoice[];
}

/** ACP session config option. Categories are hints: "mode" | "model" | "model_config" | "thought_level" | custom. */
export type SessionConfigOption = {
  id: string;
  name: string;
  description?: string | null;
  category?: string | null;
} & (
  | { type: "select"; currentValue: string; options: ConfigChoice[] | ConfigChoiceGroup[] }
  | { type: "boolean"; currentValue: boolean }
);

/** Context-window usage reported by the agent (tokens) and optional running cost. */
export interface UsageInfo {
  used: number;
  size: number;
  cost?: { amount: number; currency: string } | null;
}

export type SessionUpdate =
  | {
      sessionUpdate: "user_message_chunk" | "agent_message_chunk" | "agent_thought_chunk";
      content: ContentBlock;
      messageId?: string | null;
      _meta?: Record<string, unknown> | null;
    }
  | ({ sessionUpdate: "tool_call" | "tool_call_update" } & ToolCallFields)
  | { sessionUpdate: "plan"; entries: PlanEntry[] }
  | { sessionUpdate: "available_commands_update"; availableCommands: AvailableCommand[] }
  | ({ sessionUpdate: "usage_update" } & UsageInfo)
  | { sessionUpdate: string; [key: string]: unknown };

export interface PermissionOption {
  optionId: string;
  name: string;
  kind: "allow_once" | "allow_always" | "reject_once" | "reject_always";
}

export type StopReason = "end_turn" | "max_tokens" | "max_turn_requests" | "refusal" | "cancelled" | "error";

export type GatewayEventBody =
  | { type: "status"; status: SessionStatus; message?: string; endReason?: EndReason }
  | { type: "update"; update: SessionUpdate }
  | { type: "turn_started"; text: string; images?: TurnImage[] }
  | { type: "turn_steered"; text: string; images?: TurnImage[] }
  | { type: "turn_ended"; stopReason: StopReason }
  | { type: "permission_request"; requestId: string; toolCall: ToolCallFields; options: PermissionOption[] }
  | { type: "permission_resolved"; requestId: string; optionId: string | null }
  | { type: "question_request"; question: Question }
  | { type: "question_resolved"; questionId: string; outcome: QuestionOutcome; content?: Record<string, QuestionValue> }
  | { type: "error"; message: string }
  | {
      type: "session_config";
      modes: SessionModeState | null;
      configOptions: SessionConfigOption[];
      promptCapabilities?: PromptCapabilitiesSummary;
    }
  /** First event of a reopened run; `resume` means the agent can't show earlier messages. */
  | { type: "reopened"; mode: "replay" | "resume" }
  | { type: "sandbox_status"; status: SandboxStatus; message?: string }
  | { type: "notice"; message: string; level?: "info" | "warning" }
  | { type: "session_title"; title: string; source: TitleSource }
  | { type: "harness_usage"; usage: HarnessUsageSnapshot };

export type GatewayEvent = GatewayEventBody & { seq: number; at: string };
