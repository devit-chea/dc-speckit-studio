import {
  client,
  methods,
  PROTOCOL_VERSION,
  type AgentApp,
  type ClientConnection,
  type ContentBlock,
  type McpServer,
  type PermissionOption,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionConfigOption,
  type SessionModeState,
  type SessionUpdate,
  type StopReason,
  type Stream,
  type ToolCallUpdate,
} from "@agentclientprotocol/sdk";
import crypto from "node:crypto";
import type { AgentSpec } from "./agents.js";
import { resolveHarnessOptionKey } from "./harness-options.js";
import { MAX_SESSION_IMAGE_BYTES, type ValidatedPromptImage } from "./images.js";
import { resolveOpencodePromptText, type OpencodePromptRewriteResult } from "./opencode-commands.js";
import type {
  EndReason,
  GatewayEvent,
  GatewayEventBody,
  HarnessUsageSnapshot,
  PromptCapabilitiesSummary,
  QuestionResponse,
  ReopenMode,
  SandboxMode,
  SandboxPolicySummary,
  SandboxStatus,
  SandboxSummary,
  SessionStatus,
  SessionSummary,
  TitleSource,
  TurnImage,
  WorkspaceKind,
} from "./protocol.js";
import { QuestionDesk, type AnswerResult, type ResolvedQuestionRecord } from "./question-desk.js";
import type { NewSessionRow } from "./registry/schema.js";
import {
  normalizeTitleSource,
  type PersistedSessionInteraction,
  type SessionRowPatch,
} from "./registry/session-registry.js";
import {
  stripOrchestrationInstructions,
  wrapPromptWithOrchestrationInstructions,
} from "./orchestration-instructions.js";
import {
  cleanProvisionalTitle,
  isTrivialGreeting,
  sanitizeGeneratedTitle,
  TITLE_PROMPT_MAX_TURNS,
  type TitlePromptTurn,
} from "./titles.js";

export { cleanProvisionalTitle as deriveTitle };

export const GATEWAY_VERSION = "0.1.0";

/** Agent startup (initialize + session/new|load|resume) may include a cold start; never wait forever. */
const STARTUP_TIMEOUT_MS = 90_000;
/**
 * Events kept in memory per run. Transcripts are not stored by the gateway (the agent's own
 * history is the source of truth), so this covers refreshes and reconnects for a whole run.
 */
const MAX_BUFFERED_EVENTS = 50_000;
/** Default fast-ack window for mid-turn steering RPCs so immediate agent rejections return 409 without polluting the transcript. */
const DEFAULT_STEER_ACK_WINDOW_MS = 50;
/** Official Antigravity ACP server name reported in `initialize.agentInfo.name`. */
const ANTIGRAVITY_AGENT_NAME = "Antigravity ACP Server";
/** Events that change what a session list shows; only these update the registry row. */
const LIFECYCLE_EVENTS = new Set<GatewayEventBody["type"]>([
  "status",
  "turn_started",
  "turn_steered",
  "turn_ended",
  "permission_request",
  "permission_resolved",
  "question_request",
  "question_resolved",
  "sandbox_status",
  "session_title",
]);

/** Agents may ask the user structured questions (ACP elicitation): forms and "visit this link". */
const CLIENT_CAPABILITIES = { elicitation: { form: {}, url: {} } };

/** Launch parameters passed to a sandbox-aware connector (feature 004). */
export interface SandboxLaunch {
  sessionId: string;
  sandboxName: string;
  mode: SandboxMode;
  policy: SandboxPolicySummary;
  callerToken: string;
  projectId: string;
  isReopen?: boolean;
  onStatus?: (status: SandboxStatus, message?: string) => void;
  onNotice?: (message: string, level?: "info" | "warning") => void;
}

/** A running agent the session talks to: a child process stream, or an in-process app in tests. */
export type AgentLink =
  | { kind: "stream"; stream: Stream; dispose: () => void; exited: Promise<string>; stderrTail: () => string }
  | { kind: "in-process"; agent: AgentApp; dispose: () => void };

export type AgentConnectorFn = (
  spec: AgentSpec,
  cwd: string,
  options?: { sandbox?: SandboxLaunch },
) => AgentLink | Promise<AgentLink>;

export interface AgentConnectorLike {
  connect(spec: AgentSpec, cwd: string, options?: { sandbox?: SandboxLaunch }): AgentLink | Promise<AgentLink>;
}

export type AgentConnector = AgentConnectorFn | AgentConnectorLike;

function invokeConnector(
  connector: AgentConnector,
  spec: AgentSpec,
  cwd: string,
  options?: { sandbox?: SandboxLaunch },
): AgentLink | Promise<AgentLink> {
  return typeof connector === "function" ? connector(spec, cwd, options) : connector.connect(spec, cwd, options);
}

/** What the agent declared it can do with a saved conversation (ACP `initialize`). */
export interface ReopenCapabilities {
  canLoad: boolean;
  canResume: boolean;
  canDelete: boolean;
}

/** State carried over from the registry when an existing Studio session is reopened. */
export interface RestoredSession {
  id: string;
  createdAt: string;
  lastActivityAt: string;
  title: string | null;
  isTitleCustom: boolean;
  titleSource?: TitleSource | null;
  isArchived: boolean;
  turnCount: number;
  agentSessionId: string;
  /** Resolved questions & permissions previously persisted for this session, oldest first. */
  persistedInteractions?: PersistedSessionInteraction[];
}

export interface PromptStartedDetails {
  text: string;
  images: ValidatedPromptImage[];
  autoTitle: boolean;
  titleReason: "initial" | "refinement" | null;
}

export interface AgentSessionOptions {
  /** Optional preallocated Studio session UUID (used so MCP env can receive the exact session id before start). */
  id?: string;
  spec: AgentSpec;
  projectId: string;
  workspaceKind?: WorkspaceKind;
  cwd: string;
  mcpServers: McpServer[];
  connector: AgentConnector;
  /** Present when this run reopens an existing Studio session. */
  restore?: RestoredSession;
  /** Called after every change a session list shows (status, turns, permissions, rename, archive). */
  onChange?: (session: AgentSession) => void;
  /** Called once when the run reaches closed or failed. */
  onEnd?: (session: AgentSession) => void;
  /** Called immediately after a prompt turn starts so SessionManager can schedule background title work. */
  onPromptStarted?: (session: AgentSession, details: PromptStartedDetails) => void;
  /** Called when a native ACP `session_info_update` title is adopted so pending title jobs can be aborted. */
  onNativeTitleAdopted?: (session: AgentSession) => void;
  /** Called when a live update or turn response carries harness usage/rate-limit telemetry. */
  onHarnessUsageTelemetry?: (session: AgentSession, payload: unknown) => HarnessUsageSnapshot | null;
  /** Called whenever a question or permission resolves so SessionManager can persist it for replay. */
  onInteractionResolved?: (session: AgentSession, interaction: PersistedSessionInteraction) => void;
  /** Server-wide default for automatic title generation (defaults to true). */
  autoTitleEnabled?: boolean;
  /** In-memory event cap; defaults to MAX_BUFFERED_EVENTS (tests use a tiny one). */
  bufferSize?: number;
  /** Per-session decoded image byte budget in memory; defaults to MAX_SESSION_IMAGE_BYTES. */
  imageBufferBytes?: number;
  /** Fast-ack window in ms before committing an in-flight mid-turn steering RPC; defaults to DEFAULT_STEER_ACK_WINDOW_MS. */
  steerAckWindowMs?: number;
  /** Present when this run executes inside a Docker Sandbox. */
  sandbox?: Omit<SandboxLaunch, "onStatus" | "onNotice">;
  /** Validated harness launch options active for this session. */
  launchOptions?: Record<string, boolean>;
  /** Returns currently enabled ACP harnesses so first-turn orchestration instructions list valid agentIds. */
  getAvailableHarnesses?: () => ReadonlyArray<{ id: string; label: string }>;
  /** Extra `_meta` passed to `session/new` (e.g. Claude Code SDK options). */
  sessionMeta?: Record<string, unknown>;
  /** Optional initial mode to request immediately after `session/new` (e.g. `bypassPermissions`). */
  initialModeId?: string;
  /** Optional initial ACP config options (model, effort, toggles) to apply immediately after `session/new`. */
  initialConfigOptions?: Record<string, string | boolean>;
  /** Parent Studio session UUID when spawned by cross-harness delegation. */
  parentSessionId?: string | null;
  /** Structured warnings; must never receive user content. */
  log?: (message: string, details: Record<string, unknown>) => void;
}

/** Thrown by `start()` for a reopen when the agent declares neither replay nor resume. */
export class CannotReopenError extends Error {}

/** Thrown by `steer()` when the agent immediately rejects a mid-turn steering prompt. */
export class SteerRejectedError extends Error {}

type Listener = (event: GatewayEvent) => void;

interface PendingPermissionEntry {
  requestId: string;
  toolCall: ToolCallUpdate;
  options: PermissionOption[];
  resolve: (response: RequestPermissionResponse) => void;
}

interface ReplayInteractionState {
  remaining: PersistedSessionInteraction[];
  emittedIds: Set<string>;
  replayedTurnIndex: number;
  inUserTurn: boolean;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** ACP declares a session capability with an object (often `{}`); `true` is accepted too. Anything else is "not declared". */
function isDeclared(value: unknown): boolean {
  return value === true || (value !== null && typeof value === "object");
}

/** Read the reopen capabilities from untrusted `initialize` output, assuming nothing that wasn't declared. */
export function readReopenCapabilities(agentCapabilities: unknown): ReopenCapabilities {
  const caps = (agentCapabilities ?? {}) as { loadSession?: unknown; sessionCapabilities?: Record<string, unknown> | null };
  const sessionCaps = caps.sessionCapabilities !== null && typeof caps.sessionCapabilities === "object" ? caps.sessionCapabilities : {};
  return {
    canLoad: caps.loadSession === true,
    canResume: isDeclared(sessionCaps.resume),
    canDelete: isDeclared(sessionCaps.delete),
  };
}

export function reopenModeOf(capabilities: Pick<ReopenCapabilities, "canLoad" | "canResume">): ReopenMode {
  if (capabilities.canLoad) return "replay";
  if (capabilities.canResume) return "resume";
  return "none";
}

/**
 * Read prompt capabilities from untrusted `initialize` output, failing closed to `{ image: false, steering: false }`.
 * Precedence for `steering`:
 *   1. Explicit `agentCapabilities.promptCapabilities.steering` or `agentCapabilities._meta.steering.supported`
 *   2. Explicit `spec.supportsSteering`
 *   3. Antigravity ACP server capability signature (`_meta.antigravity` or `agentInfo.name`)
 *   4. Default `false`
 */
export function readPromptCapabilities(
  agentCapabilities: unknown,
  spec?: Pick<AgentSpec, "supportsSteering">,
  agentInfo?: { name?: string | null } | null,
): PromptCapabilitiesSummary {
  const caps = (agentCapabilities ?? {}) as { promptCapabilities?: unknown; _meta?: unknown };
  const promptCaps =
    caps.promptCapabilities !== null && typeof caps.promptCapabilities === "object"
      ? (caps.promptCapabilities as { image?: unknown; steering?: unknown })
      : null;
  const meta =
    caps._meta !== null && typeof caps._meta === "object"
      ? (caps._meta as { steering?: unknown; antigravity?: unknown })
      : null;
  const metaSteering =
    meta?.steering !== null && typeof meta?.steering === "object"
      ? (meta.steering as { supported?: unknown })
      : null;

  let steering = false;
  if (typeof promptCaps?.steering === "boolean") {
    steering = promptCaps.steering;
  } else if (typeof metaSteering?.supported === "boolean") {
    steering = metaSteering.supported;
  } else if (typeof spec?.supportsSteering === "boolean") {
    steering = spec.supportsSteering;
  } else if (
    (meta?.antigravity !== null && typeof meta?.antigravity === "object") ||
    agentInfo?.name === ANTIGRAVITY_AGENT_NAME
  ) {
    steering = true;
  }

  return {
    image: promptCaps?.image === true,
    steering,
  };
}

/**
 * Ask an agent to delete its own saved conversation, using a short-lived agent process
 * (`initialize`, then ACP `session/delete`). Only call when the agent declared delete.
 * Rejects when the agent refuses or doesn't answer within `timeoutMs`; the process is always stopped.
 */
export async function deleteAgentConversation(input: {
  spec: AgentSpec;
  cwd: string;
  connector: AgentConnector;
  agentSessionId: string;
  timeoutMs: number;
}): Promise<void> {
  const link = await invokeConnector(input.connector, input.spec, input.cwd);
  const app = client({ name: "speckit-acp" });
  const connection = link.kind === "stream" ? app.connect(link.stream) : app.connect(link.agent);
  const conversation = async () => {
    await connection.agent.request(methods.agent.initialize, {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: {},
      clientInfo: { name: "speckit-acp", title: "Spec Kit Studio", version: GATEWAY_VERSION },
    });
    await connection.agent.request(methods.agent.session.delete, { sessionId: input.agentSessionId });
  };
  // ACP cancellation only asks the agent to stop and still waits for its answer, so an agent
  // that never answers would hold the delete forever: race against our own deadline instead.
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${input.spec.label} did not answer within ${input.timeoutMs} ms`)), input.timeoutMs);
  });
  try {
    await Promise.race([conversation(), deadline]);
  } finally {
    clearTimeout(timer);
    connection.close();
    link.dispose();
  }
}

/** Monotonic counter for deterministic idle LRU ordering across sessions (even within the same millisecond). */
let nextTouchOrder = 0;

/**
 * One run of an ACP agent for one Studio session, exposed as a replayable in-memory event log.
 * A new Studio session gets a fresh id; a reopened one keeps its id and earlier state, and
 * every run gets a new `runId` because its event log starts again at seq 1.
 */
export class AgentSession {
  readonly id: string;
  readonly createdAt: string;
  readonly runId = crypto.randomUUID();
  private lastActivityAt: string;
  private lastUsedOrder = ++nextTouchOrder;
  private title: string | null;
  private isTitleCustom: boolean;
  private titleSource: TitleSource | null;
  private autoTitleEligible: boolean;
  private awaitingGreetingRefinement = false;
  private renameVersion = 0;
  /** Set by `archive()` before the run closes, so the final row write carries it. */
  private isArchived: boolean;
  private endReason: EndReason | null = null;
  private hasReportedStorageFailure = false;
  private hasEnded = false;
  private capabilities: ReopenCapabilities = { canLoad: false, canResume: false, canDelete: false };
  private promptCaps: PromptCapabilitiesSummary | null = null;
  private status: SessionStatus = "starting";
  private isBusy = false;
  private activeTurnGeneration = 0;
  private nextPromptRpcId = 0;
  private readonly activePromptIds = new Set<number>();
  private activeTurnStopReason: StopReason | "error" | null = null;
  private wasActiveTurnCancelled = false;
  private activeTurnOutputCount = 0;
  private availableCommandNames: string[] = [];
  private turnCount: number;
  private agentInfo: SessionSummary["agentInfo"] = null;
  private events: GatewayEvent[] = [];
  private seq = 0;
  private readonly listeners = new Set<Listener>();
  private readonly pendingPermissions = new Map<string, PendingPermissionEntry>();
  /** In-progress tool calls in insertion order, used to anchor questions whose elicitation omits toolCallId. */
  private readonly activeToolCallIds: string[] = [];
  /** Captured anchor toolCallId for each question at request time (before the tool completes). */
  private readonly questionAnchorToolCallIds = new Map<string, string | null>();
  /** Monotonic ordering counter for persisted resolved interactions across reopens. */
  private nextInteractionSeqOrder: number;
  /** Active only while ACP `session/load` is replaying history. */
  private replayInteractions: ReplayInteractionState | null = null;
  private readonly questions = new QuestionDesk(
    (body) => {
      if (body.type === "question_request") {
        const anchor = body.question.toolCallId ?? this.activeToolCallIds[this.activeToolCallIds.length - 1] ?? null;
        this.questionAnchorToolCallIds.set(body.question.questionId, anchor);
      }
      this.emit(body);
    },
    (fieldKey) => this.options.log?.("dropped an agent question pattern that does not compile", { sessionId: this.id, fieldKey }),
    (record) => this.recordResolvedQuestion(record),
  );
  private link: AgentLink | null = null;
  private connection: ClientConnection | null = null;
  private acpSessionId: string | null = null;
  private modes: SessionModeState | null = null;
  private configOptions: SessionConfigOption[] = [];
  private sandboxSummary: SandboxSummary | undefined;
  /** True once `<speckit_orchestration_instructions>` has been delivered on a wire prompt in this session. */
  private orchestrationDelivered: boolean;

  constructor(private readonly options: AgentSessionOptions) {
    const restore = options.restore;
    this.id = restore?.id ?? options.id ?? crypto.randomUUID();
    this.createdAt = restore?.createdAt ?? new Date().toISOString();
    this.lastActivityAt = restore?.lastActivityAt ?? this.createdAt;
    this.title = restore?.title ?? null;
    this.isTitleCustom = restore?.isTitleCustom ?? false;
    this.titleSource = restore
      ? normalizeTitleSource({
          title: restore.title,
          isTitleCustom: restore.isTitleCustom,
          titleSource: restore.titleSource ?? null,
        })
      : null;
    this.autoTitleEligible =
      (options.autoTitleEnabled ?? true) &&
      !this.isTitleCustom &&
      (this.titleSource === null || this.titleSource === "provisional");
    this.awaitingGreetingRefinement =
      this.autoTitleEligible &&
      this.titleSource === "provisional" &&
      this.title !== null &&
      isTrivialGreeting(this.title);
    this.isArchived = restore?.isArchived ?? false;
    this.turnCount = restore?.turnCount ?? 0;
    this.orchestrationDelivered = this.turnCount > 0;
    this.acpSessionId = restore?.agentSessionId ?? null;
    this.nextInteractionSeqOrder =
      (restore?.persistedInteractions?.reduce((max, item) => Math.max(max, item.seqOrder), 0) ?? 0) + 1;
    if (options.sandbox) {
      this.sandboxSummary = { mode: options.sandbox.mode, status: "creating", policy: options.sandbox.policy };
    }
  }

  summary(): SessionSummary {
    return {
      id: this.id,
      agentId: this.options.spec.id,
      agentLabel: this.options.spec.label,
      agentSessionId: this.acpSessionId,
      projectId: this.options.projectId,
      workspaceKind: this.options.workspaceKind ?? "project",
      cwd: this.options.cwd,
      title: this.title,
      titleSource: this.titleSource,
      status: this.status,
      endReason: this.endReason,
      isLive: this.isLive(),
      isBusy: this.isBusy,
      pendingPermissions: this.pendingPermissions.size,
      pendingQuestions: this.questions.pendingCount,
      hasSpeckitTools: this.options.mcpServers.length > 0,
      turnCount: this.turnCount,
      createdAt: this.createdAt,
      lastActivityAt: this.lastActivityAt,
      agentInfo: this.agentInfo,
      isArchived: this.isArchived,
      runId: this.isLive() ? this.runId : null,
      reopen: reopenModeOf(this.capabilities),
      ...(this.sandboxSummary ? { sandbox: this.sandboxSummary } : {}),
      ...(this.isLive() && this.promptCaps ? { promptCapabilities: this.promptCaps } : {}),
      ...(this.options.launchOptions ? { launchOptions: { ...this.options.launchOptions } } : {}),
      ...(this.options.parentSessionId ? { parentSessionId: this.options.parentSessionId } : {}),
    };
  }

  /** Update sandbox summary status/export and emit a `sandbox_status` lifecycle event. */
  setSandboxStatus(status: SandboxStatus, message?: string): void {
    if (!this.sandboxSummary) return;
    this.sandboxSummary = { ...this.sandboxSummary, status };
    this.emit({ type: "sandbox_status", status, ...(message ? { message } : {}) });
  }

  /** Record a completed branch export on the live summary. */
  setSandboxExport(exported: SandboxSummary["export"]): void {
    if (!this.sandboxSummary) return;
    this.sandboxSummary = { ...this.sandboxSummary, ...(exported ? { export: exported } : {}) };
  }

  /** Capabilities the agent declared in this run's `initialize`. */
  reopenCapabilities(): ReopenCapabilities {
    return this.capabilities;
  }

  /** Prompt capabilities declared in this run's `initialize` (fail-closed before initialization). */
  promptCapabilities(): PromptCapabilitiesSummary {
    return this.promptCaps ?? { image: false, steering: false };
  }

  /** True when the active turn is paused waiting for an unresolved permission approval or agent question. */
  hasPendingInteractions(): boolean {
    return this.pendingPermissions.size > 0 || this.questions.pendingCount > 0;
  }

  /** The agent's own ACP session id, once `session/new` (or a reopen) has it. */
  agentSessionId(): string | null {
    return this.acpSessionId;
  }

  spec(): AgentSpec {
    return this.options.spec;
  }

  cwd(): string {
    return this.options.cwd;
  }

  sandboxName(): string | null {
    return this.options.sandbox?.sandboxName ?? null;
  }

  currentRenameVersion(): number {
    return this.renameVersion;
  }

  /**
   * Recent user prompt context read strictly from in-memory events (no SQLite transcript storage).
   * Falls back to replayed `user_message_chunk` updates when a session was reopened via `session/load`.
   */
  recentPromptContext(maxTurns: number = TITLE_PROMPT_MAX_TURNS): TitlePromptTurn[] {
    const turns: TitlePromptTurn[] = [];
    for (const event of this.events) {
      if (event.type === "turn_started" || event.type === "turn_steered") {
        const imageNames = (event.images ?? []).map((img) => img.name ?? "");
        turns.push({
          text: event.text,
          ...(imageNames.length > 0 ? { imageNames } : {}),
        });
      }
    }
    if (turns.length === 0) {
      let currentText = "";
      let currentImages = 0;
      const flush = () => {
        const cleaned = stripOrchestrationInstructions(currentText);
        if (cleaned.trim().length > 0 || currentImages > 0) {
          turns.push({
            text: cleaned,
            ...(currentImages > 0 ? { imageNames: Array.from({ length: currentImages }, () => "") } : {}),
          });
        }
        currentText = "";
        currentImages = 0;
      };
      for (const event of this.events) {
        if (event.type === "update" && event.update.sessionUpdate === "user_message_chunk") {
          const content = event.update.content;
          if (content.type === "text") currentText += content.text;
          else if (content.type === "image") currentImages += 1;
        } else if (event.type === "update" && event.update.sessionUpdate === "agent_message_chunk") {
          flush();
        }
      }
      flush();
    }
    return turns.slice(-maxTurns);
  }

  /** Everything the registry row holds that this run can change. */
  rowPatch(): SessionRowPatch {
    return {
      title: this.title,
      isTitleCustom: this.isTitleCustom,
      titleSource: this.titleSource,
      isArchived: this.isArchived,
      status: this.status,
      endReason: this.endReason,
      turnCount: this.turnCount,
      canLoad: this.capabilities.canLoad,
      canResume: this.capabilities.canResume,
      canDelete: this.capabilities.canDelete,
      agentInfo: this.agentInfo,
      lastActivityAt: this.lastActivityAt,
      ...(this.options.sandbox && this.sandboxSummary
        ? {
            sandboxName: this.options.sandbox.sandboxName,
            sandboxMode: this.sandboxSummary.mode,
            sandboxStatus: this.sandboxSummary.status,
            sandboxPolicy: this.sandboxSummary.policy,
          }
        : {}),
    };
  }

  /** The full row for a newly created session; only valid once `session/new` succeeded. */
  newRow(): NewSessionRow {
    if (!this.acpSessionId) throw new Error("The agent has not created its session yet");
    const at = new Date().toISOString();
    return {
      title: this.title,
      isTitleCustom: this.isTitleCustom,
      titleSource: this.titleSource,
      isArchived: this.isArchived,
      status: this.status,
      endReason: this.endReason,
      turnCount: this.turnCount,
      canLoad: this.capabilities.canLoad,
      canResume: this.capabilities.canResume,
      canDelete: this.capabilities.canDelete,
      agentInfo: this.agentInfo,
      lastActivityAt: this.lastActivityAt,
      id: this.id,
      projectId: this.options.projectId,
      workspaceKind: this.options.workspaceKind ?? "project",
      agentId: this.options.spec.id,
      agentSessionId: this.acpSessionId,
      cwd: this.options.cwd,
      hasSpeckitTools: this.options.mcpServers.length > 0,
      createdAt: this.createdAt,
      updatedAt: at,
      ...(this.options.parentSessionId ? { parentSessionId: this.options.parentSessionId } : {}),
      ...(this.options.sandbox && this.sandboxSummary
        ? {
            sandboxName: this.options.sandbox.sandboxName,
            sandboxMode: this.sandboxSummary.mode,
            sandboxStatus: this.sandboxSummary.status,
            sandboxPolicy: this.sandboxSummary.policy,
          }
        : {}),
    };
  }

  /** Saving session details failed: tell viewers once; the run keeps going. */
  reportStorageFailure(reason: string): void {
    if (this.hasReportedStorageFailure) return;
    this.hasReportedStorageFailure = true;
    this.emit({ type: "error", message: `Session details may not be saved: ${reason}` });
  }

  isLive(): boolean {
    return this.status === "starting" || this.status === "ready";
  }

  /** True when this live run is idle and its agent can reopen the conversation, so it may be LRU-evicted. */
  isIdleEvictable(): boolean {
    return (
      this.status === "ready" &&
      !this.isBusy &&
      this.pendingPermissions.size === 0 &&
      this.questions.pendingCount === 0 &&
      reopenModeOf(this.capabilities) !== "none"
    );
  }

  /** Number of active SSE event subscribers currently watching this run. */
  listenerCount(): number {
    return this.listeners.size;
  }

  /** Monotonic recency counter (higher = more recently used). */
  lruOrder(): number {
    return this.lastUsedOrder;
  }

  /** Mark this run as recently used for idle LRU eviction ordering. */
  touch(): void {
    this.lastUsedOrder = ++nextTouchOrder;
  }

  /**
   * Every event after `seq` in this run. A viewer asking from before the oldest event still in
   * memory first gets a notice (not part of the log) saying earlier output is gone.
   */
  eventsAfter(seq: number): GatewayEvent[] {
    const oldestKept = this.events[0]?.seq ?? this.seq + 1;
    const kept = this.events.filter((e) => e.seq > seq);
    if (seq + 1 >= oldestKept) return kept;
    const notice: GatewayEvent = {
      type: "notice",
      message: "Earlier output from this run is no longer in memory. Reopen the session later to see the whole conversation.",
      seq: oldestKept - 1,
      at: new Date().toISOString(),
    };
    return [notice, ...kept];
  }

  /** User rename; from now on prompts and automatic/native titles no longer change the title. */
  rename(title: string): void {
    this.title = title;
    this.isTitleCustom = true;
    this.titleSource = "custom";
    this.autoTitleEligible = false;
    this.awaitingGreetingRefinement = false;
    this.renameVersion += 1;
    if (this.isLive()) {
      this.emit({ type: "session_title", title, source: "custom" });
    } else {
      this.lastActivityAt = new Date().toISOString();
      this.options.onChange?.(this);
    }
  }

  /** Apply an isolated background generated title if lifecycle invariants still allow it. */
  applyGeneratedTitle(
    title: string,
    options: { reason: "initial" | "refinement" | "regenerate"; expectedRenameVersion?: number },
  ): boolean {
    if (options.reason === "regenerate") {
      if (options.expectedRenameVersion !== undefined && this.renameVersion !== options.expectedRenameVersion) {
        return false;
      }
    } else {
      if (this.isTitleCustom || this.titleSource !== "provisional" || !this.autoTitleEligible) {
        return false;
      }
    }
    this.title = title;
    this.isTitleCustom = false;
    this.titleSource = "generated";
    this.autoTitleEligible = false;
    this.awaitingGreetingRefinement = false;
    this.emit({ type: "session_title", title, source: "generated" });
    return true;
  }

  /** Archive: end the run (archived sessions are never live). The closing row write carries the flag. */
  archive(): void {
    this.isArchived = true;
    this.close("user");
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    if (this.isLive()) this.touch();
    return () => this.listeners.delete(listener);
  }

  /** Emit a gateway-level notice onto this session's event stream (e.g. delegated task completion). */
  postNotice(message: string, level: "info" | "warning" = "info"): void {
    if (!this.isLive()) return;
    this.emit({ type: "notice", message, level });
  }

  /**
   * Launch the agent and run `initialize`, then `session/new` for a new session, or for a
   * reopen `session/load` (history replayed) when declared, else `session/resume`. Rejects
   * (and closes the run) on failure; a reopen the agent can't do rejects with CannotReopenError.
   */
  async start(): Promise<void> {
    this.emit({ type: "status", status: "starting" });
    try {
      const sandboxOpt = this.options.sandbox
        ? {
            ...this.options.sandbox,
            onStatus: (status: SandboxStatus, message?: string) => this.setSandboxStatus(status, message),
            onNotice: (message: string, level?: "info" | "warning") => this.emit({ type: "notice", message, ...(level ? { level } : {}) }),
          }
        : undefined;
      const link = await invokeConnector(
        this.options.connector,
        this.options.spec,
        this.options.cwd,
        sandboxOpt ? { sandbox: sandboxOpt } : undefined,
      );
      this.link = link;
      if (link.kind === "stream") void link.exited.then((reason) => this.handleExit(reason));

      const app = client({ name: "speckit-acp" })
        .onRequest(methods.client.session.requestPermission, (ctx) => this.askPermission(ctx.params))
        .onRequest(methods.client.elicitation.create, (ctx) => this.questions.ask(ctx.params, ctx.signal))
        .onNotification(methods.client.elicitation.complete, (ctx) => this.questions.complete(ctx.params.elicitationId))
        .onNotification(methods.client.session.update, (ctx) => this.handleUpdate(ctx.params.update));
      this.connection = link.kind === "stream" ? app.connect(link.stream) : app.connect(link.agent);

      const startupSignal = () => ({ cancellationSignal: AbortSignal.timeout(STARTUP_TIMEOUT_MS) });
      // No fs/terminal capabilities: agents use their own tools, and every risky
      // action still comes back to the user as a permission request.
      const init = await this.connection.agent.request(
        methods.agent.initialize,
        {
          protocolVersion: PROTOCOL_VERSION,
          clientCapabilities: CLIENT_CAPABILITIES,
          clientInfo: { name: "speckit-acp", title: "Spec Kit Studio", version: GATEWAY_VERSION },
        },
        startupSignal(),
      );
      this.agentInfo = init.agentInfo ? { name: init.agentInfo.title || init.agentInfo.name, version: init.agentInfo.version } : null;
      this.capabilities = readReopenCapabilities(init.agentCapabilities);
      this.promptCaps = readPromptCapabilities(init.agentCapabilities, this.options.spec, init.agentInfo);

      let opened: { modes?: SessionModeState | null; configOptions?: SessionConfigOption[] | null };
      if (this.options.restore) {
        opened = await this.reopenConversation(this.connection, this.options.restore.agentSessionId, startupSignal);
      } else {
        const created = await this.connection.agent.request(
          methods.agent.session.new,
          {
            cwd: this.options.cwd,
            mcpServers: this.options.mcpServers,
            ...(this.options.sessionMeta ? { _meta: this.options.sessionMeta } : {}),
          },
          startupSignal(),
        );
        this.acpSessionId = created.sessionId;
        opened = created;
      }
      this.modes = opened.modes ?? null;
      this.configOptions = opened.configOptions ?? [];
      if (!this.options.restore && this.acpSessionId) {
        if (this.options.initialModeId) {
          await this.applyInitialMode(this.connection, this.acpSessionId, this.options.initialModeId, startupSignal);
        }
        if (this.options.initialConfigOptions) {
          await this.applyInitialConfigOptions(
            this.connection,
            this.acpSessionId,
            this.options.initialConfigOptions,
            startupSignal,
          );
        }
      }
      this.emitConfig();
      this.setStatus("ready");
    } catch (error) {
      const stderr = this.link?.kind === "stream" ? this.link.stderrTail().trim() : "";
      const message = stderr ? `${describeError(error)}\n${stderr}` : describeError(error);
      this.setStatus("failed", message);
      this.close();
      if (error instanceof CannotReopenError || (error instanceof Error && "code" in error && "status" in error)) {
        throw error;
      }
      throw new Error(message);
    }
  }

  /** Apply a requested launch mode (e.g. Claude `bypassPermissions`) if the agent advertises it. */
  private async applyInitialMode(
    connection: ClientConnection,
    sessionId: string,
    modeId: string,
    signalFactory: () => { cancellationSignal: AbortSignal },
  ): Promise<void> {
    try {
      const modeOption = this.configOptions.find(
        (opt) => opt.category === "mode" && opt.type === "select",
      );
      if (modeOption && modeOption.type === "select") {
        const flatChoices = modeOption.options.flatMap((entry) => ("group" in entry ? entry.options : [entry]));
        if (flatChoices.some((c) => c.value === modeId)) {
          const updated = await connection.agent.request(
            methods.agent.session.setConfigOption,
            { sessionId, configId: modeOption.id, value: modeId },
            signalFactory(),
          );
          if (updated.configOptions) this.configOptions = updated.configOptions;
          return;
        }
      }
      if (this.modes?.availableModes.some((m) => m.id === modeId)) {
        await connection.agent.request(
          methods.agent.session.setMode,
          { sessionId, modeId },
          signalFactory(),
        );
        this.modes = { ...this.modes, currentModeId: modeId };
      }
    } catch (error) {
      this.options.log?.("failed to apply initial launch mode", {
        sessionId: this.id,
        modeId,
        reason: describeError(error),
      });
    }
  }

  /** Apply pre-session config selections (model, effort, toggles) if advertised by the agent. */
  private async applyInitialConfigOptions(
    connection: ClientConnection,
    sessionId: string,
    initial: Record<string, string | boolean>,
    signalFactory: () => { cancellationSignal: AbortSignal },
  ): Promise<void> {
    // Apply `model` before dependent options (such as thought_level/effort or toggles) so switching
    // models cannot reset or reject the user's saved effort preference.
    const ordered = Object.entries(initial).sort(([idA], [idB]) => {
      const optA = findConfigOption(this.configOptions, idA);
      const optB = findConfigOption(this.configOptions, idB);
      const isModelA = optA?.category === "model" || idA === "model" ? 0 : 1;
      const isModelB = optB?.category === "model" || idB === "model" ? 0 : 1;
      return isModelA - isModelB;
    });
    for (const [configId, value] of ordered) {
      const option = findConfigOption(this.configOptions, configId);
      if (!option) continue;
      let resolvedValue: string | boolean = value;
      if (option.type === "boolean") {
        if (typeof value !== "boolean" || option.currentValue === value) continue;
      } else if (option.type === "select") {
        if (typeof value !== "string") continue;
        const flatChoices = option.options.flatMap((entry) => ("group" in entry ? entry.options : [entry]));
        const isModelOption = option.category === "model" || option.id === "model";
        const matched = matchSelectOptionValue(flatChoices, value, { fuzzyModel: isModelOption });
        if (!matched || option.currentValue === matched) continue;
        resolvedValue = matched;
      } else {
        continue;
      }
      try {
        const updated = await connection.agent.request(
          methods.agent.session.setConfigOption,
          option.type === "boolean"
            ? { sessionId, configId: option.id, type: "boolean", value: resolvedValue as boolean }
            : { sessionId, configId: option.id, value: resolvedValue as string },
          signalFactory(),
        );
        if (updated.configOptions) this.configOptions = updated.configOptions;
      } catch (error) {
        this.options.log?.("failed to apply initial config option", {
          sessionId: this.id,
          configId: option.id,
          reason: describeError(error),
        });
      }
    }
  }

  /** `session/load` when declared (the agent replays history as updates first), else `session/resume`. */
  private async reopenConversation(
    connection: ClientConnection,
    agentSessionId: string,
    startupSignal: () => { cancellationSignal: AbortSignal },
  ): Promise<{ modes?: SessionModeState | null; configOptions?: SessionConfigOption[] | null }> {
    const params = { sessionId: agentSessionId, cwd: this.options.cwd, mcpServers: this.options.mcpServers };
    if (this.capabilities.canLoad) {
      this.emit({ type: "reopened", mode: "replay" });
      const persisted = this.options.restore?.persistedInteractions ?? [];
      this.replayInteractions =
        persisted.length > 0
          ? { remaining: [...persisted], emittedIds: new Set(), replayedTurnIndex: 0, inUserTurn: false }
          : null;
      try {
        const result = await connection.agent.request(methods.agent.session.load, params, startupSignal());
        this.flushRemainingReplayInteractions();
        return result;
      } finally {
        this.replayInteractions = null;
      }
    }
    if (this.capabilities.canResume) {
      this.emit({ type: "reopened", mode: "resume" });
      return connection.agent.request(methods.agent.session.resume, params, startupSignal());
    }
    throw new CannotReopenError(`${this.options.spec.label} can't reopen saved conversations`);
  }



  /**
   * Start one prompt turn. Throws synchronously when the session can't take a turn;
   * otherwise returns a promise that never rejects and settles when the turn ends.
   */
  prompt(text: string, images: ValidatedPromptImage[] = [], options: { autoTitle?: boolean } = {}): Promise<void> {
    if (this.status !== "ready" || !this.connection || !this.acpSessionId) throw new Error("Session is not ready");
    if (this.isBusy) throw new Error("A turn is already running");
    this.isBusy = true;
    this.activeTurnGeneration += 1;
    this.activeTurnStopReason = null;
    this.wasActiveTurnCancelled = false;
    this.activeTurnOutputCount = 0;
    const generation = this.activeTurnGeneration;
    const promptRpcId = ++this.nextPromptRpcId;
    this.activePromptIds.add(promptRpcId);
    this.turnCount += 1;

    const effectiveAutoTitle = (this.options.autoTitleEnabled ?? true) && options.autoTitle !== false;
    let titleReason: "initial" | "refinement" | null = null;
    let provisionalRefinementTitle: string | null = null;

    if (this.title === null && !this.isTitleCustom) {
      const derived = cleanProvisionalTitle(text, images);
      if (derived) {
        this.title = derived;
        this.titleSource = "provisional";
      }
      this.autoTitleEligible = effectiveAutoTitle;
      if (effectiveAutoTitle) {
        if (isTrivialGreeting(text, images)) {
          this.awaitingGreetingRefinement = true;
        } else {
          this.awaitingGreetingRefinement = false;
          titleReason = "initial";
        }
      } else {
        this.awaitingGreetingRefinement = false;
      }
    } else if (this.awaitingGreetingRefinement && !this.isTitleCustom && this.titleSource === "provisional") {
      if (!effectiveAutoTitle) {
        this.autoTitleEligible = false;
        this.awaitingGreetingRefinement = false;
      } else if (!isTrivialGreeting(text, images)) {
        const refined = cleanProvisionalTitle(text, images);
        if (refined) {
          this.title = refined;
          this.titleSource = "provisional";
          provisionalRefinementTitle = refined;
        }
        this.awaitingGreetingRefinement = false;
        this.autoTitleEligible = true;
        titleReason = "refinement";
      }
    } else if (!effectiveAutoTitle) {
      this.autoTitleEligible = false;
      this.awaitingGreetingRefinement = false;
    }

    const turnImages: TurnImage[] = images.map((img) => ({
      id: img.id,
      mimeType: img.mimeType,
      byteSize: img.byteSize,
      ...(img.name ? { name: img.name } : {}),
      data: img.data,
    }));
    this.emit({
      type: "turn_started",
      text,
      ...(turnImages.length > 0 ? { images: turnImages } : {}),
    });
    if (provisionalRefinementTitle) {
      this.emit({ type: "session_title", title: provisionalRefinementTitle, source: "provisional" });
    }
    const turnPromise = this.runTurnPrompt(this.connection, this.acpSessionId, text, images, generation, promptRpcId);
    this.options.onPromptStarted?.(this, {
      text,
      images,
      autoTitle: effectiveAutoTitle,
      titleReason,
    });
    return turnPromise;
  }

  /**
   * Inject a mid-turn steering prompt into an actively running turn without cancelling it.
   * Rejects with `SteerRejectedError` if the agent immediately refuses the steer within the
   * fast-ack window, leaving the active turn healthy and uninterrupted.
   */
  async steer(text: string, images: ValidatedPromptImage[] = []): Promise<void> {
    if (this.status !== "ready" || !this.connection || !this.acpSessionId) throw new Error("Session is not ready");
    if (!this.isBusy) throw new Error("No active turn to steer");
    if (!this.promptCapabilities().steering) throw new Error("Session does not support mid-turn steering");
    if (this.hasPendingInteractions()) {
      throw new Error("Answer the pending permission or question, or cancel the turn, before steering");
    }

    const connection = this.connection;
    const sessionId = this.acpSessionId;
    const generation = this.activeTurnGeneration;
    const promptRpcId = ++this.nextPromptRpcId;
    this.activePromptIds.add(promptRpcId);

    const turnImages: TurnImage[] = images.map((img) => ({
      id: img.id,
      mimeType: img.mimeType,
      byteSize: img.byteSize,
      ...(img.name ? { name: img.name } : {}),
      data: img.data,
    }));
    const rewritten = this.prepareWirePromptText(text);
    const prompt: ContentBlock[] = [
      ...images.map((img): ContentBlock => ({ type: "image", data: img.data, mimeType: img.mimeType })),
      ...(rewritten.wireText.length > 0 ? [{ type: "text" as const, text: rewritten.wireText }] : []),
    ];

    let committed = false;
    const commitSteer = () => {
      if (committed) return;
      committed = true;
      this.turnCount += 1;
      this.emit({
        type: "turn_steered",
        text,
        ...(turnImages.length > 0 ? { images: turnImages } : {}),
      });
    };

    const ackWindowMs = Math.max(0, this.options.steerAckWindowMs ?? DEFAULT_STEER_ACK_WINDOW_MS);
    let ackTimer: NodeJS.Timeout | undefined;
    let resolveAck!: () => void;
    let rejectAck!: (error: Error) => void;
    const ackPromise = new Promise<void>((resolve, reject) => {
      resolveAck = resolve;
      rejectAck = reject;
    });

    const rpcPromise = connection.agent.request(methods.agent.session.prompt, {
      sessionId,
      prompt,
    });

    rpcPromise.then(
      (res) => {
        if (ackTimer) clearTimeout(ackTimer);
        if (!committed) {
          commitSteer();
          resolveAck();
        }
        this.forwardUsageTelemetry((res as { _meta?: unknown })._meta);
        if (generation === this.activeTurnGeneration) {
          this.activeTurnStopReason = res.stopReason;
        }
        this.settleTurnPrompt(generation, promptRpcId);
      },
      (error) => {
        if (ackTimer) clearTimeout(ackTimer);
        const message = describeError(error);
        if (!committed) {
          // Fast rejection before commit: remove only this failed steer RPC and keep the active turn healthy.
          if (generation === this.activeTurnGeneration) {
            this.activePromptIds.delete(promptRpcId);
          }
          rejectAck(new SteerRejectedError(message));
          return;
        }
        // Late error after steer was already committed: report without killing still-running turn RPCs.
        this.emit({ type: "error", message });
        if (generation === this.activeTurnGeneration && this.activeTurnStopReason === null) {
          this.activeTurnStopReason = "error";
        }
        this.settleTurnPrompt(generation, promptRpcId);
      },
    );

    ackTimer = setTimeout(() => {
      if (!committed) {
        commitSteer();
        resolveAck();
      }
    }, ackWindowMs);
    ackTimer.unref?.();

    await ackPromise;
  }

  private async runTurnPrompt(
    connection: ClientConnection,
    sessionId: string,
    text: string,
    images: ValidatedPromptImage[],
    generation: number,
    promptRpcId: number,
  ): Promise<void> {
    try {
      const rewritten = this.prepareWirePromptText(text);
      let wireText = rewritten.wireText;
      if (
        !this.orchestrationDelivered &&
        this.options.mcpServers.length > 0 &&
        wireText.trim().length > 0 &&
        !wireText.trimStart().startsWith("/")
      ) {
        wireText = wrapPromptWithOrchestrationInstructions(wireText, {
          isChildSession: Boolean(this.options.parentSessionId),
          availableHarnesses: this.options.getAvailableHarnesses?.(),
        });
        this.orchestrationDelivered = true;
      }
      const prompt: ContentBlock[] = [
        ...images.map((img): ContentBlock => ({ type: "image", data: img.data, mimeType: img.mimeType })),
        ...(wireText.length > 0 ? [{ type: "text" as const, text: wireText }] : []),
      ];
      const res = await connection.agent.request(methods.agent.session.prompt, {
        sessionId,
        prompt,
      });
      this.forwardUsageTelemetry((res as { _meta?: unknown })._meta);
      if (
        rewritten.mode === "unrewritten_command" &&
        res.stopReason === "end_turn" &&
        generation === this.activeTurnGeneration &&
        this.activeTurnOutputCount === 0
      ) {
        this.emit({
          type: "notice",
          level: "warning",
          message: `OpenCode's ACP server runs /${rewritten.commandName} asynchronously without streaming updates back to Studio. The command may still be running in OpenCode; try the skill command or reopen the session to see its output.`,
        });
      }
      if (generation === this.activeTurnGeneration) {
        this.activeTurnStopReason = res.stopReason;
      }
    } catch (error) {
      this.emit({ type: "error", message: describeError(error) });
      if (generation === this.activeTurnGeneration && this.activeTurnStopReason === null) {
        this.activeTurnStopReason = "error";
      }
    } finally {
      this.settleTurnPrompt(generation, promptRpcId);
    }
  }

  private settleTurnPrompt(generation: number, promptRpcId: number): void {
    if (generation !== this.activeTurnGeneration || !this.activePromptIds.has(promptRpcId)) return;
    this.activePromptIds.delete(promptRpcId);
    if (this.activePromptIds.size > 0) return;
    this.isBusy = false;
    const stopReason = this.wasActiveTurnCancelled ? "cancelled" : (this.activeTurnStopReason ?? "end_turn");
    this.activeTurnStopReason = null;
    this.wasActiveTurnCancelled = false;
    if (!this.hasEnded) {
      this.emit({ type: "turn_ended", stopReason });
    }
  }

  /** Current harness settings, for validating changes before sending them. */
  config(): { modes: SessionModeState | null; configOptions: SessionConfigOption[] } {
    return { modes: this.modes, configOptions: this.configOptions };
  }

  /** ACP `session/set_mode`. The caller validates `modeId` against `config().modes`. */
  async setMode(modeId: string): Promise<void> {
    const { connection, sessionId } = this.requireReady();
    this.touch();
    await connection.agent.request(methods.agent.session.setMode, { sessionId, modeId });
    if (this.modes) this.modes = { ...this.modes, currentModeId: modeId };
    this.emitConfig();
  }

  /** ACP `session/set_config_option`. The agent answers with the full, possibly changed, option set. */
  async setConfigOption(configId: string, value: string | boolean): Promise<void> {
    const { connection, sessionId } = this.requireReady();
    this.touch();
    const res = await connection.agent.request(
      methods.agent.session.setConfigOption,
      typeof value === "boolean" ? { sessionId, configId, type: "boolean", value } : { sessionId, configId, value },
    );
    this.configOptions = res.configOptions;
    this.emitConfig();
  }

  /** ACP cancel: notify the agent and answer every open permission request and question with "cancelled". */
  async cancel(): Promise<void> {
    this.touch();
    if (this.isBusy) {
      this.wasActiveTurnCancelled = true;
    }
    for (const requestId of [...this.pendingPermissions.keys()]) this.resolvePermission(requestId, null);
    this.questions.cancelAll("cancelled");
    if (this.connection && this.acpSessionId) {
      await this.connection.agent.notify(methods.agent.session.cancel, { sessionId: this.acpSessionId });
    }
  }

  /** Answer a permission request; `optionId: null` declines it as cancelled. Returns false if unknown. */
  resolvePermission(requestId: string, optionId: string | null): boolean {
    const entry = this.pendingPermissions.get(requestId);
    if (!entry) return false;
    this.pendingPermissions.delete(requestId);
    entry.resolve({ outcome: optionId === null ? { outcome: "cancelled" } : { outcome: "selected", optionId } });
    this.emit({ type: "permission_resolved", requestId, optionId });
    this.options.onInteractionResolved?.(this, {
      id: requestId,
      kind: "permission",
      toolCallId: entry.toolCall.toolCallId ?? null,
      turnIndex: this.turnCount,
      seqOrder: this.nextInteractionSeqOrder++,
      requestId,
      toolCall: entry.toolCall,
      options: entry.options,
      resolution: { optionId },
    });
    return true;
  }

  /** Answer an agent question; validated against the question before it reaches the agent. */
  answerQuestion(questionId: string, response: QuestionResponse): AnswerResult {
    return this.questions.answer(questionId, response);
  }

  /** Stop the agent. `reason` records why for history; a failed session keeps its own reason. */
  close(reason: EndReason = "user"): void {
    this.activePromptIds.clear();
    this.isBusy = false;
    for (const requestId of [...this.pendingPermissions.keys()]) this.resolvePermission(requestId, null);
    this.questions.cancelAll("closed");
    this.connection?.close();
    this.link?.dispose();
    this.connection = null;
    if (this.hasEnded) return;
    this.hasEnded = true;
    if (this.status !== "failed") {
      this.endReason ??= reason;
      this.setStatus("closed");
    }
    this.options.onEnd?.(this);
  }

  private requireReady(): { connection: ClientConnection; sessionId: string } {
    if (this.status !== "ready" || !this.connection || !this.acpSessionId) throw new Error("Session is not ready");
    return { connection: this.connection, sessionId: this.acpSessionId };
  }

  private prepareWirePromptText(text: string): OpencodePromptRewriteResult {
    if (resolveHarnessOptionKey(this.options.spec) !== "opencode") {
      return { wireText: text, mode: "unchanged" };
    }
    return resolveOpencodePromptText(text, {
      cwd: this.options.cwd,
      advertisedCommands: this.availableCommandNames,
      isSandboxed: Boolean(this.options.sandbox),
    });
  }

  /** Mode/config changes the agent makes on its own are folded into one `session_config` event. */
  private handleUpdate(update: SessionUpdate): void {
    if (
      update.sessionUpdate === "user_message_chunk" &&
      update.content.type === "text" &&
      update.content.text.includes("<speckit_orchestration_instructions>")
    ) {
      const stripped = stripOrchestrationInstructions(update.content.text);
      if (stripped !== update.content.text) {
        update = {
          ...update,
          content: { ...update.content, text: stripped },
        };
      }
    }
    if (update.sessionUpdate === "available_commands_update") {
      const commands = (update as { availableCommands?: ReadonlyArray<{ name?: unknown }> }).availableCommands;
      if (Array.isArray(commands)) {
        this.availableCommandNames = commands
          .map((c) => c.name)
          .filter((name): name is string => typeof name === "string" && name.length > 0);
      }
    }
    if (update.sessionUpdate === "current_mode_update") {
      if (this.modes) this.modes = { ...this.modes, currentModeId: update.currentModeId };
      this.emitConfig();
      return;
    }
    if (update.sessionUpdate === "config_option_update") {
      this.configOptions = update.configOptions;
      this.emitConfig();
      return;
    }
    if (update.sessionUpdate === "session_info_update") {
      this.handleSessionInfoUpdate(update.title);
      return;
    }
    if (update.sessionUpdate === "usage_update") {
      const raw = update as { _meta?: unknown; rate_limits?: unknown; rateLimits?: unknown };
      this.forwardUsageTelemetry(raw._meta ?? (raw.rate_limits || raw.rateLimits ? raw : null));
    }
    if (this.replayInteractions) {
      this.handleReplayedUpdate(update);
      return;
    }
    if (
      update.sessionUpdate === "agent_message_chunk" ||
      update.sessionUpdate === "agent_thought_chunk" ||
      update.sessionUpdate === "tool_call" ||
      update.sessionUpdate === "tool_call_update" ||
      update.sessionUpdate === "plan"
    ) {
      this.activeTurnOutputCount += 1;
    }
    this.trackActiveToolCall(update);
    this.emit({ type: "update", update });
  }

  private trackActiveToolCall(update: SessionUpdate): void {
    if (update.sessionUpdate !== "tool_call" && update.sessionUpdate !== "tool_call_update") return;
    const toolCallId = (update as { toolCallId?: unknown }).toolCallId;
    if (typeof toolCallId !== "string" || toolCallId.length === 0) return;
    const status = (update as { status?: unknown }).status;
    const existingIdx = this.activeToolCallIds.indexOf(toolCallId);
    if (status === "completed" || status === "failed") {
      if (existingIdx !== -1) this.activeToolCallIds.splice(existingIdx, 1);
    } else if (existingIdx === -1) {
      this.activeToolCallIds.push(toolCallId);
    }
  }

  private recordResolvedQuestion(record: ResolvedQuestionRecord): void {
    const anchorToolCallId =
      this.questionAnchorToolCallIds.get(record.question.questionId) ?? record.question.toolCallId ?? null;
    if (record.resolution.outcome !== "accepted" || record.question.mode !== "url") {
      this.questionAnchorToolCallIds.delete(record.question.questionId);
    }
    this.options.onInteractionResolved?.(this, {
      id: record.question.questionId,
      kind: "question",
      toolCallId: anchorToolCallId,
      turnIndex: this.turnCount,
      seqOrder: this.nextInteractionSeqOrder++,
      question: record.question,
      resolution: record.resolution,
    });
  }

  private emitReplayedInteraction(interaction: PersistedSessionInteraction): void {
    const state = this.replayInteractions;
    if (!state || state.emittedIds.has(interaction.id)) return;
    state.emittedIds.add(interaction.id);
    if (interaction.kind === "question") {
      this.emit({ type: "question_request", question: interaction.question }, { isReplay: true });
      this.emit(
        {
          type: "question_resolved",
          questionId: interaction.question.questionId,
          outcome: interaction.resolution.outcome,
          ...(interaction.resolution.content ? { content: interaction.resolution.content } : {}),
        },
        { isReplay: true },
      );
      return;
    }
    this.emit(
      {
        type: "permission_request",
        requestId: interaction.requestId,
        toolCall: interaction.toolCall,
        options: interaction.options,
      },
      { isReplay: true },
    );
    this.emit(
      {
        type: "permission_resolved",
        requestId: interaction.requestId,
        optionId: interaction.resolution.optionId,
      },
      { isReplay: true },
    );
  }

  private handleReplayedUpdate(update: SessionUpdate): void {
    const state = this.replayInteractions;
    if (!state) {
      this.emit({ type: "update", update });
      return;
    }

    if (update.sessionUpdate === "user_message_chunk") {
      if (!state.inUserTurn) {
        if (state.replayedTurnIndex > 0) {
          for (const item of state.remaining) {
            if (item.turnIndex > 0 && item.turnIndex <= state.replayedTurnIndex) {
              this.emitReplayedInteraction(item);
            }
          }
        }
        state.replayedTurnIndex += 1;
        state.inUserTurn = true;
      }
      this.emit({ type: "update", update });
      return;
    }

    state.inUserTurn = false;

    if (update.sessionUpdate === "agent_message_chunk" && state.replayedTurnIndex > 0) {
      for (const item of state.remaining) {
        if (item.toolCallId === null && item.turnIndex === state.replayedTurnIndex) {
          this.emitReplayedInteraction(item);
        }
      }
    }

    this.emit({ type: "update", update });

    if (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") {
      const toolCallId = (update as { toolCallId?: unknown }).toolCallId;
      if (typeof toolCallId === "string" && toolCallId.length > 0) {
        for (const item of state.remaining) {
          if (item.toolCallId === toolCallId) {
            this.emitReplayedInteraction(item);
          }
        }
      }
    }
  }

  private flushRemainingReplayInteractions(): void {
    const state = this.replayInteractions;
    if (!state) return;
    for (const item of state.remaining) {
      this.emitReplayedInteraction(item);
    }
  }

  private forwardUsageTelemetry(payload: unknown): void {
    if (!payload || typeof payload !== "object") return;
    const normalized = this.options.onHarnessUsageTelemetry?.(this, payload);
    if (normalized) {
      this.emit({ type: "harness_usage", usage: normalized });
    }
  }

  private handleSessionInfoUpdate(rawTitle: string | null | undefined): void {
    if (!this.autoTitleEligible || this.isTitleCustom) return;
    const sanitized = sanitizeGeneratedTitle(rawTitle);
    if (!sanitized) return;
    this.title = sanitized;
    this.titleSource = "native";
    this.autoTitleEligible = false;
    this.awaitingGreetingRefinement = false;
    this.emit({ type: "session_title", title: sanitized, source: "native" });
    this.options.onNativeTitleAdopted?.(this);
  }

  private emitConfig(): void {
    this.emit({
      type: "session_config",
      modes: this.modes,
      configOptions: this.configOptions,
      promptCapabilities: this.promptCapabilities(),
    });
  }

  private askPermission(params: RequestPermissionRequest): Promise<RequestPermissionResponse> {
    const requestId = crypto.randomUUID();
    return new Promise((resolve) => {
      this.pendingPermissions.set(requestId, {
        requestId,
        toolCall: params.toolCall,
        options: params.options,
        resolve,
      });
      this.emit({ type: "permission_request", requestId, toolCall: params.toolCall, options: params.options });
    });
  }

  private handleExit(reason: string): void {
    if (this.status === "closed" || this.status === "failed") return;
    this.endReason = "agent_exit";
    this.setStatus("failed", `Agent process exited (${reason})`);
    this.close();
  }

  private setStatus(status: SessionStatus, message?: string): void {
    this.status = status;
    const endReason = status === "closed" || status === "failed" ? this.endReason : null;
    this.emit({
      type: "status",
      status,
      ...(message ? { message } : {}),
      ...(endReason ? { endReason } : {}),
    });
  }

  private enforceImageBudget(protectedEventSeq: number): void {
    const budget = this.options.imageBufferBytes ?? MAX_SESSION_IMAGE_BYTES;
    let total = 0;
    for (const event of this.events) {
      if ((event.type !== "turn_started" && event.type !== "turn_steered") || !event.images) continue;
      for (const img of event.images) {
        if (img.data) total += img.byteSize;
      }
    }
    if (total <= budget) return;

    for (let i = 0; i < this.events.length && total > budget; i += 1) {
      const event = this.events[i]!;
      if ((event.type !== "turn_started" && event.type !== "turn_steered") || !event.images || event.seq === protectedEventSeq) continue;
      let changed = false;
      const nextImages = event.images.map((img): TurnImage => {
        if (total <= budget || !img.data) return img;
        total -= img.byteSize;
        changed = true;
        const { data: _dropped, ...rest } = img;
        return { ...rest, evicted: true };
      });
      if (changed) {
        this.events[i] = { ...event, images: nextImages };
      }
    }
  }

  private emit(body: GatewayEventBody, options?: { isReplay?: boolean }): void {
    const event = { ...body, seq: ++this.seq, at: new Date().toISOString() } as GatewayEvent;
    this.events.push(event);
    if ((event.type === "turn_started" || event.type === "turn_steered") && event.images && event.images.length > 0) {
      this.enforceImageBudget(event.seq);
    }
    const bufferSize = this.options.bufferSize ?? MAX_BUFFERED_EVENTS;
    if (this.events.length > bufferSize) this.events.splice(0, this.events.length - bufferSize);
    for (const listener of this.listeners) listener(event);
    if (options?.isReplay || !LIFECYCLE_EVENTS.has(body.type)) return;
    const isPassiveClose =
      body.type === "status" &&
      body.status === "closed" &&
      (this.endReason === "idle_evicted" || this.endReason === "gateway_restart");
    const isAutoTitle = body.type === "session_title" && body.source !== "custom";
    if (!isPassiveClose && !isAutoTitle) {
      this.lastActivityAt = event.at;
      this.touch();
    }
    this.options.onChange?.(this);
  }
}

function findConfigOption(
  options: readonly SessionConfigOption[],
  configId: string,
): SessionConfigOption | undefined {
  const exact = options.find((opt) => opt.id === configId);
  if (exact) return exact;
  if (configId === "model") {
    return options.find((opt) => opt.category === "model");
  }
  if (configId === "thought_level" || configId === "effort") {
    return options.find((opt) => opt.category === "thought_level" || opt.id === "effort" || opt.id === "thought_level");
  }
  return undefined;
}

function stripProviderPrefix(value: string): string {
  const trimmed = value.trim();
  const slashIdx = trimmed.lastIndexOf("/");
  return slashIdx >= 0 ? trimmed.slice(slashIdx + 1) : trimmed;
}

function normalizeModelSlug(value: string): string {
  return stripProviderPrefix(value)
    .toLowerCase()
    .replace(/^models?[/_:-]/, "")
    .replace(/\((?:thinking|reasoning|high|medium|low|default|latest)\)/g, "")
    .replace(/[-_\s]+(?:thinking|reasoning|latest)$/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Resolves a requested config select value against a harness's advertised choices.
 * When `fuzzyModel` is enabled, matches across harness-specific model ID formats
 * (e.g. `claude-opus-4-6` <-> `anthropic/claude-opus-4-6` <-> `Claude Opus 4.6`).
 */
export function matchSelectOptionValue(
  choices: ReadonlyArray<{ value: string; name?: string }>,
  requested: string,
  opts: { fuzzyModel?: boolean } = {},
): string | null {
  const trimmed = requested.trim();
  if (!trimmed) return null;

  const exact = choices.find((c) => c.value === trimmed);
  if (exact) return exact.value;

  const lower = trimmed.toLowerCase();
  const ciExact = choices.find((c) => c.value.toLowerCase() === lower);
  if (ciExact) return ciExact.value;

  if (!opts.fuzzyModel) {
    const ciName = choices.find((c) => c.name?.trim().toLowerCase() === lower);
    return ciName ? ciName.value : null;
  }

  const reqNoProvider = stripProviderPrefix(trimmed).toLowerCase();
  const noProviderMatch = choices.find((c) => stripProviderPrefix(c.value).toLowerCase() === reqNoProvider);
  if (noProviderMatch) return noProviderMatch.value;

  const nameMatch = choices.find((c) => c.name?.trim().toLowerCase() === lower);
  if (nameMatch) return nameMatch.value;

  const reqSlug = normalizeModelSlug(trimmed);
  if (!reqSlug) return null;
  const slugMatch = choices.find(
    (c) => normalizeModelSlug(c.value) === reqSlug || (c.name ? normalizeModelSlug(c.name) === reqSlug : false),
  );
  return slugMatch ? slugMatch.value : null;
}
