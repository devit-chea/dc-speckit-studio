export type {
  SandboxExportSummary,
  SandboxMode,
  SandboxPolicyPreset,
  SandboxPolicySummary,
  SandboxRuntime,
  SandboxStatus,
  SandboxSummary,
} from "../sandbox/index.js";

export type {
  ExtraAllowance,
  ExtraAllowanceTone,
  HarnessUsageSnapshot,
  HarnessUsageStatus,
  LocalUsageModelEntry,
  LocalUsageSummary,
  UsageDisplayMode,
  UsagePool,
  UsageWindow,
  UsageWindowKind,
} from "./usage.js";
export { SNAPSHOT_LIMITS } from "./usage.js";

/**
 * Shared wire contract primitives between speckit-acp and speckit-web.
 */
export type SessionStatus = "starting" | "ready" | "closed" | "failed";

/** Whether a session's workspace is a single project, a Project Group, an isolated ERD Schema Project, or an isolated System Design Project. */
export type WorkspaceKind = "project" | "group" | "erd" | "system-design";

/** Provenance of a session's current display title (data-model.md §1). */
export type TitleSource = "provisional" | "native" | "generated" | "custom";

export interface AgentLaunchOptionSpec {
  id: string;
  label: string;
  description: string;
  defaultValue: boolean;
}

/** A value the user gave for one question field (ACP `ElicitationContentValue`). */
export type QuestionValue = string | number | boolean | string[];

export type QuestionFieldKind = "text" | "number" | "integer" | "boolean" | "single_choice" | "multi_choice";

/** One input of a form question, normalized from the agent's JSON-schema property (data-model.md §2). */
export interface QuestionField {
  key: string;
  kind: QuestionFieldKind;
  title: string;
  description: string | null;
  isRequired: boolean;
  format: "email" | "uri" | "date" | "date-time" | null;
  minLength: number | null;
  maxLength: number | null;
  pattern: string | null;
  minimum: number | null;
  maximum: number | null;
  minItems: number | null;
  maxItems: number | null;
  choices: { value: string; label: string; description: string | null }[];
  defaultValue: QuestionValue | null;
}

/** An ACP `elicitation/create` request, normalized by the gateway (data-model.md §1). */
export interface Question {
  questionId: string;
  mode: "form" | "url" | "unsupported";
  message: string;
  toolCallId: string | null;
  title: string | null;
  description: string | null;
  fields: QuestionField[];
  url: string | null;
  urlHost: string | null;
  isUrlSafe: boolean;
  elicitationId: string | null;
  unsupportedReason: string | null;
}

/** How a question ended (data-model.md §3). */
export type QuestionOutcome = "accepted" | "declined" | "cancelled" | "withdrawn" | "completed" | "closed";

/** The user's answer, as sent by the web. */
export type QuestionResponse =
  | { action: "accept"; content?: Record<string, QuestionValue> }
  | { action: "decline" }
  | { action: "cancel" };

export type AllowedImageMimeType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

export interface PromptImageInput {
  mimeType: AllowedImageMimeType;
  data: string;
  name?: string;
}

export interface TurnImage {
  id: string;
  mimeType: AllowedImageMimeType;
  byteSize: number;
  name?: string;
  data?: string;
  evicted?: true;
}

export interface PromptCapabilitiesSummary {
  image: boolean;
  steering?: boolean;
}

/** Why a session stopped: ended by the user, idle LRU eviction, agent exit, gateway shutdown, or reopen failure. */
export type EndReason = "user" | "idle_evicted" | "agent_exit" | "gateway_restart" | "reopen_failed";

/** What opening a session that isn't live does, from the capabilities its agent declared. */
export type ReopenMode = "replay" | "resume" | "none";

export * from "./delegation.js";
export * from "./registry.js";
