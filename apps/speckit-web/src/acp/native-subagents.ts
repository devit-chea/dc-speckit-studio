import type { ToolCallContentBlock, ToolCallFields } from "./types";

export type NativeSubagentStatus = "running" | "completed" | "failed" | "cancelled";

export interface NativeSubagentRecord {
  id: string;
  source: "tool_call" | "acp_update";
  agentId: string;
  agentLabel: string;
  title: string;
  role: string | null;
  model: string | null;
  prompt: string | null;
  output: string | null;
  error: string | null;
  status: NativeSubagentStatus;
  createdAt: string;
  completedAt: string | null;
  durationMs: number | null;
}

const NATIVE_SUBAGENT_TOOL_NAMES = new Set([
  "agent",
  "task",
  "dispatch_agent",
  "invoke_subagent",
  "spawn_agent",
  "run_subagent",
  "subagent",
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function firstLine(value: string | null | undefined, maxChars = 90): string | null {
  if (!value) return null;
  const line = value
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!line) return null;
  return line.length <= maxChars ? line : `${line.slice(0, maxChars - 1).trimEnd()}…`;
}

function extractTextFromContent(content: ToolCallContentBlock[] | null | undefined): string | null {
  if (!Array.isArray(content) || content.length === 0) return null;
  const chunks: string[] = [];
  for (const block of content) {
    if (block.type !== "content") continue;
    const inner = asRecord(block.content);
    if (inner?.type === "text" && typeof inner.text === "string" && inner.text.trim()) {
      chunks.push(inner.text.trim());
    }
  }
  return chunks.length > 0 ? chunks.join("\n\n") : null;
}

function extractTextFromRawOutput(rawOutput: unknown): string | null {
  if (typeof rawOutput === "string") {
    return rawOutput.trim() || null;
  }
  const obj = asRecord(rawOutput);
  if (!obj) return null;
  return (
    str(obj.output) ??
    str(obj.result) ??
    str(obj.summary) ??
    str(obj.text) ??
    str(obj.message) ??
    str(obj.content) ??
    null
  );
}

/**
 * Checks whether an ACP tool call represents a provider-native subagent spawn
 * (e.g. Claude `Agent`/`Task`, Antigravity `invoke_subagent`, Codex `spawn_agent`, OpenCode `task`).
 * Excludes Spec Kit's own `delegate_task` / `task_status` / `task_cancel` MCP tools.
 */
export function isNativeSubagentToolCall(call: ToolCallFields): boolean {
  const candidates = [call.name, call.title].filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  for (const raw of candidates) {
    const lower = raw.trim().toLowerCase();
    // Never treat Spec Kit's own cross-harness delegation tools as native subagents.
    if (
      lower.includes("delegate_task") ||
      lower.includes("task_status") ||
      lower.includes("task_cancel") ||
      lower.includes("orchestrator_capabilities")
    ) {
      return false;
    }
    const bare = lower.split(/(?:__|\/|:|\.)/).pop() ?? lower;
    if (NATIVE_SUBAGENT_TOOL_NAMES.has(bare)) return true;
    // Also catch Claude/OpenCode titles like "Agent: Review tests" or "Task: Explore codebase"
    const prefix = /^([a-z_]+)\s*[:(]/.exec(lower)?.[1];
    if (prefix && NATIVE_SUBAGENT_TOOL_NAMES.has(prefix)) return true;
  }
  // Heuristic: rawInput with `subagent_type` or `Subagents` array is unambiguously a native subagent tool.
  const input = asRecord(call.rawInput);
  if (input && (typeof input.subagent_type === "string" || Array.isArray(input.Subagents))) {
    return true;
  }
  return false;
}

function mapToolStatus(status: ToolCallFields["status"]): NativeSubagentStatus {
  if (status === "completed") return "completed";
  if (status === "failed") return "failed";
  return "running";
}

/**
 * Parses an ACP v2 `subagent_update` sessionUpdate payload (mirroring T3 Code's
 * `extractAcpSubagentSessionEvent`) into a partial `NativeSubagentRecord`.
 */
export function parseAcpSubagentUpdate(
  update: unknown,
  at: string,
): Omit<NativeSubagentRecord, "agentId" | "agentLabel"> | null {
  const rec = asRecord(update);
  if (!rec || rec.sessionUpdate !== "subagent_update") return null;
  const sessionId = str(rec.sessionId);
  if (!sessionId) return null;

  const stateObj = asRecord(rec.state);
  const rawState = str(stateObj?.state);
  const stopReason = str(stateObj?.stopReason);
  const errorObj = asRecord(stateObj?.error);
  const errorMessage = str(errorObj?.message);

  let status: NativeSubagentStatus = "running";
  if (rawState && rawState !== "running" && rawState !== "requires_action") {
    if (stopReason === "error" || errorMessage) status = "failed";
    else if (stopReason === "cancelled" || rawState === "unknown") status = "cancelled";
    else status = "completed";
  }

  const title = str(rec.title) ?? str(rec.description) ?? "Subagent";
  const isTerminal = status !== "running";

  return {
    id: `acp:${sessionId}`,
    source: "acp_update",
    title,
    role: null,
    model: str(rec.model),
    prompt: str(rec.description),
    output: null,
    error: errorMessage,
    status,
    createdAt: at,
    completedAt: isTerminal ? at : null,
    durationMs: null,
  };
}

/**
 * Extracts all provider-native subagents observed in a parent session's transcript
 * (both ACP v2 `subagent_update` records and native subagent tool calls).
 */
export function extractNativeSubagents(
  transcript: {
    toolCalls: Readonly<Record<string, ToolCallFields>>;
    nativeSubagents?: Readonly<Record<string, Omit<NativeSubagentRecord, "agentId" | "agentLabel">>>;
  },
  parentAgent: { agentId: string; agentLabel: string },
): NativeSubagentRecord[] {
  const results: NativeSubagentRecord[] = [];
  const seenIds = new Set<string>();

  if (transcript.nativeSubagents) {
    for (const item of Object.values(transcript.nativeSubagents)) {
      seenIds.add(item.id);
      results.push({
        ...item,
        agentId: parentAgent.agentId,
        agentLabel: parentAgent.agentLabel,
      });
    }
  }

  for (const call of Object.values(transcript.toolCalls)) {
    if (!isNativeSubagentToolCall(call)) continue;
    const input = asRecord(call.rawInput);
    const status = mapToolStatus(call.status);
    const output = extractTextFromContent(call.content) ?? extractTextFromRawOutput(call.rawOutput);
    const error = status === "failed" ? (output ?? "Subagent failed") : null;
    const createdAt = call.startedAt ?? new Date(0).toISOString();
    const completedAt = call.completedAt ?? null;
    const durationMs = typeof call.durationMs === "number" ? call.durationMs : null;

    // Antigravity `invoke_subagent` may batch multiple entries in `rawInput.Subagents`.
    const batch = Array.isArray(input?.Subagents) ? input.Subagents : null;
    if (batch && batch.length > 0) {
      batch.forEach((entry, idx) => {
        const spec = asRecord(entry);
        const id = batch.length === 1 ? `native:${call.toolCallId}` : `native:${call.toolCallId}:${idx}`;
        if (seenIds.has(id)) return;
        seenIds.add(id);
        const role = str(spec?.Role) ?? str(spec?.TypeName);
        const prompt = str(spec?.Prompt);
        const model = str(spec?.Model);
        const title = role ?? firstLine(prompt) ?? str(call.title) ?? "Subagent";
        results.push({
          id,
          source: "tool_call",
          agentId: parentAgent.agentId,
          agentLabel: parentAgent.agentLabel,
          title,
          role: str(spec?.TypeName) ?? null,
          model: model && model !== "inherit" ? model : null,
          prompt,
          output: status === "failed" ? null : output,
          error,
          status,
          createdAt,
          completedAt,
          durationMs,
        });
      });
      continue;
    }

    const id = `native:${call.toolCallId}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const role = str(input?.subagent_type) ?? str(input?.role) ?? str(input?.Role) ?? str(input?.TypeName);
    const prompt = str(input?.prompt) ?? str(input?.Prompt) ?? str(input?.task);
    const description = str(input?.description) ?? str(input?.title);
    const model = str(input?.model) ?? str(input?.Model);
    const cleanedCallTitle =
      str(call.title)?.replace(/^(?:agent|task|dispatch_agent|invoke_subagent|spawn_agent)\s*[:\-]\s*/i, "").trim() ||
      null;
    const title =
      description ??
      firstLine(prompt) ??
      (cleanedCallTitle && !NATIVE_SUBAGENT_TOOL_NAMES.has(cleanedCallTitle.toLowerCase()) ? cleanedCallTitle : null) ??
      role ??
      "Subagent";

    results.push({
      id,
      source: "tool_call",
      agentId: parentAgent.agentId,
      agentLabel: parentAgent.agentLabel,
      title,
      role,
      model: model && model !== "inherit" ? model : null,
      prompt,
      output: status === "failed" ? null : output,
      error,
      status,
      createdAt,
      completedAt,
      durationMs,
    });
  }

  return results;
}
