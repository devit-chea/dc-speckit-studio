import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AcpDelegationClient } from "@speckit-studio/client";
import { SpecKitRestError } from "@speckit-studio/client";
import {
  DELEGATED_TASK_MODES,
  DELEGATED_TASK_ROLES,
  delegatedTaskTargetSchema,
  MAX_DELEGATE_WAIT_TIMEOUT_MS,
} from "@speckit-studio/contracts/acp";
import { z } from "zod";

const okJson = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});

const errJson = (err: unknown) => {
  const payload =
    err instanceof SpecKitRestError
      ? {
          error: {
            status: err.status,
            code: err.code,
            message: err.message,
            ...(err.body !== undefined ? { details: err.body } : {}),
          },
        }
      : { error: { code: "internal_error", message: err instanceof Error ? err.message : String(err) } };
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  };
};

async function runTool<T>(fn: () => Promise<T>) {
  try {
    return okJson(await fn());
  } catch (err) {
    return errJson(err);
  }
}

export interface RegisterDelegationToolsOptions {
  acpClient: AcpDelegationClient;
  parentSessionId?: string;
  readonly?: boolean;
}

/** Concise agent-facing rules for cross-harness task delegation (surfaced via MCP server instructions). */
export function buildDelegationServerInstructions(opts: { readonly?: boolean } = {}): string {
  const lines = [
    "## Cross-Harness Task Delegation",
    "- Call `orchestrator_capabilities` once per session before delegating to inspect available `agentId` harnesses, sandbox support, and launch options. Re-call only after an error or when asked to refresh harnesses.",
  ];
  if (!opts.readonly) {
    lines.push(
      "- Use `delegate_task` with a self-contained `task` prompt (child harnesses never inherit the parent transcript). Reuse `clientRequestId` only when retrying the same delegation; generate a new key for a new task.",
      "- Default to `mode: \"async\"` for background/parallel work; use `mode: \"wait\"` (max 45s) only when the current turn strictly needs the result immediately. A wait timeout returns `waitTimedOut: true` without cancelling the child.",
      "- Track delegated runs with `task_status` (read `summary` once `workState === \"result_available\"`) and stop unneeded runs with `task_cancel`.",
      "- Delegated child sessions should complete their assigned task directly rather than delegating further unless explicitly asked (server enforces a maximum delegation depth of 2).",
    );
  }
  return lines.join("\n");
}

const coerceBoolOptional = z.preprocess(
  (v) => (v === "true" ? true : v === "false" ? false : v),
  z.boolean().optional(),
);

const coerceTimeoutMsOptional = z.preprocess(
  (v) => (typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v),
  z.number().int().min(100).max(MAX_DELEGATE_WAIT_TIMEOUT_MS).optional(),
);

/**
 * Registers T3-inspired cross-harness delegation tools on speckit-mcp:
 * - `orchestrator_capabilities`: discover installed harnesses & launch options
 * - `delegate_task`: delegate a self-contained task to another harness
 * - `task_status`: read status and final summary of a delegated task
 * - `task_cancel`: cancel a running delegated task
 */
export function registerDelegationTools(
  server: McpServer,
  opts: RegisterDelegationToolsOptions,
): void {
  const { acpClient, parentSessionId, readonly = false } = opts;

  server.registerTool(
    "orchestrator_capabilities",
    {
      title: "Get harness orchestration capabilities",
      description:
        "List available coding agent harnesses, launch options, and delegation limits for `delegate_task`. Call once before delegating to another harness.",
      inputSchema: {
        refresh: coerceBoolOptional.describe("Re-probe installed harness binaries instead of using cached availability."),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ refresh }) => runTool(() => acpClient.capabilities({ refresh })),
  );

  server.registerTool(
    "task_status",
    {
      title: "Get delegated task status",
      description:
        "Read status, `workState` (`working` | `result_available`), and final `summary` for a delegated task by `taskId`.",
      inputSchema: {
        taskId: z.string().uuid().describe("Task ID returned by `delegate_task`."),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ taskId }) => runTool(() => acpClient.getTask(taskId)),
  );

  if (readonly) return;

  server.registerTool(
    "delegate_task",
    {
      title: "Delegate a task to another harness",
      description:
        "Start an isolated child session on a target harness with only `task` (no parent transcript). Pass `target` as a JSON object like `{ \"agentId\": \"claude\" }`. Use `orchestrator_capabilities` to discover valid `target.agentId` values. Keep `taskId` for `task_status` and `task_cancel`.",
      inputSchema: {
        task: z.string().trim().min(1).max(120_000).describe("Self-contained prompt for the target harness."),
        target: delegatedTaskTargetSchema.describe("Target harness selection (`agentId`, optional `modeId`, `configOptions`, `launchOptions`)."),
        projectId: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .optional()
          .describe("Project ID to run in. Optional when called from an ACP session (inherits parent project)."),
        title: z.string().trim().min(1).max(200).optional().describe("Optional short title for the delegated task."),
        role: z.enum(DELEGATED_TASK_ROLES).optional().describe("Optional role framing for the delegated child harness."),
        mode: z
          .enum(DELEGATED_TASK_MODES)
          .optional()
          .describe("'async' (default) returns immediately; 'wait' blocks up to timeoutMs (max 45s) without cancelling on timeout."),
        timeoutMs: coerceTimeoutMsOptional.describe("Wait timeout in ms (mode='wait' only, max 45000)."),
        clientRequestId: z
          .string()
          .trim()
          .min(1)
          .max(256)
          .optional()
          .describe("Idempotency key; reuse when retrying the same delegation."),
      },
      annotations: { destructiveHint: false, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        acpClient.delegateTask({
          task: args.task,
          target: args.target,
          mode: args.mode ?? "async",
          ...(args.projectId ? { projectId: args.projectId } : {}),
          ...(parentSessionId ? { parentSessionId } : {}),
          ...(args.title ? { title: args.title } : {}),
          ...(args.role ? { role: args.role } : {}),
          ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
          ...(args.clientRequestId ? { clientRequestId: args.clientRequestId } : {}),
        }),
      ),
  );

  server.registerTool(
    "task_cancel",
    {
      title: "Cancel delegated task",
      description:
        "Cancel a running delegated task by `taskId`, stopping its child harness turn and closing its child session. Finished tasks preserve their result.",
      inputSchema: {
        taskId: z.string().uuid().describe("Task ID returned by `delegate_task`."),
      },
      annotations: { destructiveHint: true },
    },
    async ({ taskId }) => runTool(() => acpClient.cancelTask(taskId)),
  );
}
