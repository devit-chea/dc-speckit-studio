import type {
  PermissionOption,
  SessionConfigOption,
  SessionModeState,
  SessionUpdate,
  StopReason,
  ToolCallUpdate,
} from "@agentclientprotocol/sdk";
import type {
  AgentLaunchOptionSpec,
  AllowedImageMimeType,
  EndReason,
  ExtraAllowance,
  ExtraAllowanceTone,
  HarnessUsageSnapshot,
  HarnessUsageStatus,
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
  SandboxStatus,
  SandboxSummary,
  SessionStatus,
  TitleSource,
  TurnImage,
  UsageDisplayMode,
  UsagePool,
  UsageWindow,
  UsageWindowKind,
  WorkspaceKind,
} from "@speckit-studio/contracts/acp";

export type {
  AgentLaunchOptionSpec,
  AllowedImageMimeType,
  EndReason,
  ExtraAllowance,
  ExtraAllowanceTone,
  HarnessUsageSnapshot,
  HarnessUsageStatus,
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
  SandboxStatus,
  SandboxSummary,
  SessionStatus,
  TitleSource,
  TurnImage,
  UsageDisplayMode,
  UsagePool,
  UsageWindow,
  UsageWindowKind,
  WorkspaceKind,
};

export type GatewayEventBody =
  | { type: "status"; status: SessionStatus; message?: string; endReason?: EndReason }
  | { type: "update"; update: SessionUpdate }
  | { type: "turn_started"; text: string; images?: TurnImage[] }
  | { type: "turn_steered"; text: string; images?: TurnImage[] }
  | { type: "turn_ended"; stopReason: StopReason | "error" }
  | { type: "permission_request"; requestId: string; toolCall: ToolCallUpdate; options: PermissionOption[] }
  | { type: "permission_resolved"; requestId: string; optionId: string | null }
  /** The agent asked the user something (ACP elicitation); the agent waits until it is resolved. */
  | { type: "question_request"; question: Question }
  /** `content` is set only for accepted form answers. */
  | { type: "question_resolved"; questionId: string; outcome: QuestionOutcome; content?: Record<string, QuestionValue> }
  | { type: "error"; message: string }
  /**
   * The harness's own session settings (modes, model, reasoning level, …).
   * Sent after session/new and whenever they change; always the full current state.
   */
  | {
      type: "session_config";
      modes: SessionModeState | null;
      configOptions: SessionConfigOption[];
      promptCapabilities: PromptCapabilitiesSummary;
    }
  /** First event of a run started by POST /reopen; `resume` means earlier messages can't be shown. */
  | { type: "reopened"; mode: "replay" | "resume" }
  /** Sandbox lifecycle transition for sandboxed runs (gateway contract §D). */
  | { type: "sandbox_status"; status: SandboxStatus; message?: string }
  /** Information or warning for the viewer (e.g. truncated backlog or stricter sandbox policy). */
  | { type: "notice"; message: string; level?: "info" | "warning" }
  /** Live session title update (provisional refinement, native update, background generation, or rename). */
  | { type: "session_title"; title: string; source: TitleSource }
  /** Live harness usage / quota update captured from active session telemetry. */
  | { type: "harness_usage"; usage: HarnessUsageSnapshot };

export type GatewayEvent = GatewayEventBody & { seq: number; at: string };

export interface SessionSummary {
  id: string;
  agentId: string;
  agentLabel: string;
  /** Underlying harness/ACP session identifier persisted by the harness (used to reload exact sessions). */
  agentSessionId?: string | null;
  projectId: string;
  workspaceKind?: WorkspaceKind;
  cwd: string;
  /** From the first prompt, native/generated title, or set by the user; null until the first prompt. */
  title: string | null;
  /** Provenance of `title`; omitted/null until a title exists. */
  titleSource?: TitleSource | null;
  status: SessionStatus;
  /** Set once the session is closed or failed. */
  endReason: EndReason | null;
  /** True while the running gateway holds the agent connection; false for history. */
  isLive: boolean;
  isBusy: boolean;
  /** Permission requests waiting for the user. */
  pendingPermissions: number;
  /** Agent questions waiting for the user (live runs only). */
  pendingQuestions: number;
  hasSpeckitTools: boolean;
  /** Prompts sent so far; 0 means the session is unused and can be reused. */
  turnCount: number;
  createdAt: string;
  /** Last turn, permission, status change, or rename; lists sort by this, newest first. */
  lastActivityAt: string;
  /** Agent name/version reported in the ACP initialize response, when given. */
  agentInfo: { name: string; version?: string } | null;
  /** Hidden from the default lists; only ended sessions can be archived. */
  isArchived: boolean;
  /** The current live run; changes on every reopen. Null when not live. */
  runId: string | null;
  /** What POST /reopen will do when the session isn't live. */
  reopen: ReopenMode;
  /** Present only for sandboxed sessions (`data-model.md §5 SessionSummary.sandbox`). */
  sandbox?: SandboxSummary;
  /** Prompt capabilities declared by the live agent on initialize; omitted on non-live history rows. */
  promptCapabilities?: PromptCapabilitiesSummary;
  /** Harness-specific launch options active for this session. */
  launchOptions?: Record<string, boolean>;
  /** Parent Studio session UUID when this session was spawned by cross-harness delegation. */
  parentSessionId?: string | null;
}
