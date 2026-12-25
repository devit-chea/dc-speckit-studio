/**
 * T3 Code–inspired orchestration instructions injected on the first non-slash prompt
 * of an ACP session that has `speckit` MCP tools attached.
 *
 * ACP has no dedicated system-prompt field and several harnesses ignore MCP server
 * `instructions`, so wrapping the first wire prompt guarantees the agent sees the
 * split routing rules while `stripOrchestrationInstructions` keeps replayed chat
 * transcripts clean.
 */

export interface OrchestrationInstructionOptions {
  /** True when this session was spawned as a delegated child via `delegate_task`. */
  isChildSession?: boolean;
  /** True when this harness supports native subagent tools tracked by Studio (default true). */
  nativeSubagents?: boolean;
  /** Enabled ACP harnesses currently configured in Studio so the agent knows valid `target.agentId` values immediately. */
  availableHarnesses?: ReadonlyArray<{ id: string; label: string }>;
}

const ORCHESTRATION_ENVELOPE_RE =
  /^\s*<speckit_orchestration_instructions>[\s\S]*?<\/speckit_orchestration_instructions>\s*<user_request>(?:\r?\n([\s\S]*)\r?\n|([\s\S]*))<\/user_request>\s*$/;

export function buildOrchestrationInstructions(opts: OrchestrationInstructionOptions = {}): string {
  if (opts.isChildSession) {
    return [
      "## Spec Kit Studio orchestration (delegated subagent)",
      "- You are running as a delegated subagent. Complete the assigned task directly yourself.",
      "- Do not spawn subagents or call `delegate_task` unless your task explicitly instructs you to.",
    ].join("\n");
  }

  const nativeSubagents = opts.nativeSubagents !== false;
  const routingRule = nativeSubagents
    ? "- Subagents: use your native subagent tool for same-harness foreground work (e.g. Claude `Agent` with `run_in_background:false`, Antigravity `invoke_subagent`). Use `delegate_task` for another harness (cross-harness delegation), background/parallel agents (`mode:\"async\"`), explicit harness/mode/model overrides, or whenever the user asks to delegate or names another harness. For background agents, use `delegate_task` rather than a background native subagent."
    : "- Subagents: use `delegate_task` for all subagents, including same-harness work.";

  const harnessHint =
    opts.availableHarnesses && opts.availableHarnesses.length > 0
      ? `- Configured \`delegate_task\` harnesses (\`target.agentId\`): ${opts.availableHarnesses.map((h) => `\`${h.id}\` (${h.label})`).join(", ")}.`
      : null;

  return [
    "## Spec Kit Studio orchestration",
    "",
    "Ordinary coding tasks need no orchestration tools.",
    "",
    routingRule,
    ...(harnessHint ? [harnessHint] : []),
    "- Call `orchestrator_capabilities` once per session before your first `delegate_task` call to inspect live harness availability and launch options. Re-call only after an error or when asked to refresh harnesses. If a requested harness is unavailable, say so—never silently switch or fall back to native tools.",
    "- Pass a self-contained `task` prompt and a JSON object `target: { \"agentId\": \"...\" }` to `delegate_task` (the child never inherits your transcript). Reuse `clientRequestId` only when retrying the exact same delegation.",
    "- Default to `mode:\"async\"` for parallel/background work; use `mode:\"wait\"` (max 45s) only when this turn strictly needs the result immediately. Track runs with `task_status` and stop unneeded runs with `task_cancel`.",
    "- As a delegated child, do the work yourself and do not delegate further unless explicitly asked.",
  ].join("\n");
}

/**
 * Wraps the first wire prompt of an ACP session with `<speckit_orchestration_instructions>`.
 * Native slash commands (`/command`) are left untouched so harnesses still parse them.
 */
export function wrapPromptWithOrchestrationInstructions(
  prompt: string,
  opts: OrchestrationInstructionOptions = {},
): string {
  if (!prompt.trim() || prompt.trimStart().startsWith("/")) return prompt;
  if (ORCHESTRATION_ENVELOPE_RE.test(prompt)) return prompt;
  const instructions = buildOrchestrationInstructions(opts);
  return `<speckit_orchestration_instructions>\n${instructions}\n</speckit_orchestration_instructions>\n\n<user_request>\n${prompt}\n</user_request>`;
}

/**
 * Unwraps `<speckit_orchestration_instructions>` + `<user_request>` envelopes when
 * a harness echoes or replays a stored prompt during ACP `session/load`.
 */
export function stripOrchestrationInstructions(text: string): string {
  const match = ORCHESTRATION_ENVELOPE_RE.exec(text);
  if (!match) return text;
  return match[1] ?? match[2] ?? "";
}
