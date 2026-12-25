import { z } from "zod";
import type { AgentLaunchOptionSpec } from "./index.js";

export const DELEGATED_TASK_ROLES = [
  "implementation",
  "research",
  "review",
  "design",
  "test",
  "general",
] as const;
export type DelegatedTaskRole = (typeof DELEGATED_TASK_ROLES)[number];

export const DELEGATED_TASK_MODES = ["async", "wait"] as const;
export type DelegatedTaskMode = (typeof DELEGATED_TASK_MODES)[number];

export const DELEGATED_TASK_STATUSES = [
  "queued",
  "starting",
  "running",
  "completed",
  "failed",
  "cancelled",
] as const;
export type DelegatedTaskStatus = (typeof DELEGATED_TASK_STATUSES)[number];

export const TERMINAL_DELEGATED_TASK_STATUSES = [
  "completed",
  "failed",
  "cancelled",
] as const;
export type TerminalDelegatedTaskStatus = (typeof TERMINAL_DELEGATED_TASK_STATUSES)[number];

export type DelegatedTaskWorkState = "working" | "result_available";

export const MAX_DELEGATE_WAIT_TIMEOUT_MS = 45_000;
export const DEFAULT_DELEGATE_WAIT_TIMEOUT_MS = 30_000;
export const MAX_DELEGATION_DEPTH = 2;

export function isTerminalDelegatedTaskStatus(
  status: DelegatedTaskStatus,
): status is TerminalDelegatedTaskStatus {
  return status === "completed" || status === "failed" || status === "cancelled";
}

export function formatDelegatedTaskPrompt(task: string, role?: DelegatedTaskRole): string {
  if (!role || role === "general") return task;
  return `Act as the ${role} sub-agent for this task.\n\n${task}`;
}

function parseJsonObjectIfString(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed.startsWith("{")) return value;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // Fall through to let Zod report a structured validation error.
  }
  return value;
}

function parseDelegateTargetInput(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  if (trimmed.startsWith("{")) {
    return parseJsonObjectIfString(trimmed);
  }
  // Allow a bare harness ID string (e.g. "claude") as shorthand for { agentId }.
  return { agentId: trimmed };
}

function parseIntIfNumericString(value: unknown): unknown {
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return value;
}

const rawDelegatedTaskTargetSchema = z.object({
  agentId: z
    .string()
    .trim()
    .transform((s) => s.toLowerCase())
    .pipe(
      z
        .string()
        .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, "agentId must be a valid harness identifier"),
    ),
  model: z.string().trim().min(1).max(200).optional(),
  modeId: z.string().trim().min(1).max(128).optional(),
  configOptions: z
    .preprocess(
      parseJsonObjectIfString,
      z.record(z.string(), z.union([z.string(), z.boolean()])),
    )
    .optional(),
  launchOptions: z
    .preprocess(parseJsonObjectIfString, z.record(z.string(), z.boolean()))
    .optional(),
});

export const delegatedTaskTargetSchema = z.preprocess(
  parseDelegateTargetInput,
  rawDelegatedTaskTargetSchema,
);
export type DelegatedTaskTarget = z.infer<typeof rawDelegatedTaskTargetSchema>;

export const delegateTaskInputSchema = z.object({
  task: z.string().trim().min(1, "task is required").max(120_000),
  target: delegatedTaskTargetSchema,
  projectId: z.string().trim().min(1).max(200).optional(),
  parentSessionId: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  role: z.enum(DELEGATED_TASK_ROLES).optional(),
  mode: z.enum(DELEGATED_TASK_MODES).default("async"),
  timeoutMs: z
    .preprocess(
      parseIntIfNumericString,
      z.number().int().min(100).max(MAX_DELEGATE_WAIT_TIMEOUT_MS),
    )
    .optional(),
  clientRequestId: z.string().trim().min(1).max(256).optional(),
});
export type DelegateTaskInput = z.infer<typeof delegateTaskInputSchema>;

export interface DelegatedTaskResult {
  taskId: string;
  parentSessionId: string | null;
  childSessionId: string | null;
  projectId: string;
  agentId: string;
  agentLabel: string;
  title: string;
  role: DelegatedTaskRole;
  status: DelegatedTaskStatus;
  workState: DelegatedTaskWorkState;
  summary: string | null;
  error: string | null;
  waitTimedOut?: boolean;
  createdAt: string;
  completedAt: string | null;
}

export interface DelegatedTaskCancelResult {
  taskId: string;
  childSessionId: string | null;
  status: DelegatedTaskStatus;
  cancelled: boolean;
}

export interface HarnessCapabilityEntry {
  agentId: string;
  label: string;
  description: string;
  command: string;
  isAvailable: boolean;
  canSandbox: boolean;
  supportsSteering: boolean;
  installHint?: string;
  launchOptions: AgentLaunchOptionSpec[];
}

export interface OrchestratorCapabilitiesResult {
  harnesses: HarnessCapabilityEntry[];
  hasSpeckitTools: boolean;
  maxWaitTimeoutMs: number;
  maxDelegationDepth: number;
}
