import type { AgentResponseMeta } from "./response-metadata";
import type { TranscriptItem } from "./transcript";

export type AssistantPart = Extract<TranscriptItem, { kind: "agent" | "thought" | "tools" | "permission" | "question" }>;

export type ResolvedPermissionStep = Extract<AssistantPart, { kind: "permission" }> & {
  resolution: NonNullable<Extract<AssistantPart, { kind: "permission" }>["resolution"]>;
};

export type ResolvedQuestionStep = Extract<AssistantPart, { kind: "question" }> & {
  resolution: NonNullable<Extract<AssistantPart, { kind: "question" }>["resolution"]>;
};

export type ActivityStep =
  | Extract<AssistantPart, { kind: "thought" | "tools" }>
  | ResolvedPermissionStep
  | ResolvedQuestionStep;

export type AssistantRenderSegment =
  | { kind: "activity"; id: string; steps: ActivityStep[] }
  | Extract<AssistantPart, { kind: "agent" | "permission" | "question" }>;

export type ConversationBlock =
  | { kind: "user"; id: string; item: Extract<TranscriptItem, { kind: "user" }> }
  | { kind: "assistant"; id: string; parts: AssistantPart[] }
  | { kind: "notice"; id: string; item: Extract<TranscriptItem, { kind: "notice" }> };

/**
 * Groups a transcript into chat blocks: everything the agent produces between two
 * user messages (text, thinking, tool calls, permission prompts, questions) is one reply, so it
 * renders under a single avatar instead of one avatar per fragment.
 */
export function toConversationBlocks(items: readonly TranscriptItem[]): ConversationBlock[] {
  const blocks: ConversationBlock[] = [];
  for (const item of items) {
    if (item.kind === "user") {
      blocks.push({ kind: "user", id: item.id, item });
      continue;
    }
    if (item.kind === "notice") {
      blocks.push({ kind: "notice", id: item.id, item });
      continue;
    }
    const last = blocks[blocks.length - 1];
    if (last?.kind === "assistant") last.parts.push(item);
    else blocks.push({ kind: "assistant", id: item.id, parts: [item] });
  }
  return blocks;
}

function isSameBlock(prev: ConversationBlock, next: ConversationBlock): boolean {
  if (prev.kind !== next.kind || prev.id !== next.id) return false;
  if (prev.kind === "user" && next.kind === "user") return prev.item === next.item;
  if (prev.kind === "notice" && next.kind === "notice") return prev.item === next.item;
  if (prev.kind === "assistant" && next.kind === "assistant") {
    if (prev.parts.length !== next.parts.length) return false;
    for (let i = 0; i < prev.parts.length; i += 1) {
      if (prev.parts[i] !== next.parts[i]) return false;
    }
    return true;
  }
  return false;
}

/**
 * Structurally shared variant of `toConversationBlocks`: reuses identical `ConversationBlock`
 * references from `previous` for every block whose constituent `TranscriptItem` references are unchanged.
 */
export function toConversationBlocksStable(
  items: readonly TranscriptItem[],
  previous?: readonly ConversationBlock[],
): ConversationBlock[] {
  const raw = toConversationBlocks(items);
  if (!previous || previous.length === 0) return raw;

  let allUnchanged = raw.length === previous.length;
  for (let i = 0; i < raw.length; i += 1) {
    const prev = previous[i];
    const next = raw[i]!;
    if (prev && isSameBlock(prev, next)) {
      raw[i] = prev;
    } else {
      allUnchanged = false;
    }
  }
  return allUnchanged ? (previous as ConversationBlock[]) : raw;
}

/** Plain text of a reply, for the copy button: the agent's own words, not tools or thinking. */
export function replyText(parts: AssistantPart[]): string {
  return parts
    .flatMap((part) => (part.kind === "agent" ? [part.text.trim()] : []))
    .filter(Boolean)
    .join("\n\n");
}

/** Combined timestamp and response metadata (model, duration, stop reason) for a grouped assistant reply. */
export function replyMetadata(parts: AssistantPart[]): AgentResponseMeta & { at?: string } {
  let at: string | undefined;
  let model: string | undefined;
  let durationMs: number | undefined;
  let stopReason: AgentResponseMeta["stopReason"];
  for (const part of parts) {
    if (part.kind !== "agent") continue;
    if (at === undefined && part.at) at = part.at;
    if (part.model) model = part.model;
    if (part.durationMs !== undefined) durationMs = part.durationMs;
    if (part.stopReason !== undefined) stopReason = part.stopReason;
  }
  return {
    ...(at !== undefined ? { at } : {}),
    ...(model !== undefined ? { model } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(stopReason !== undefined ? { stopReason } : {}),
  };
}

function appendActivityStep(steps: ActivityStep[], next: ActivityStep): void {
  const prev = steps[steps.length - 1];
  if (next.kind === "thought") {
    if (prev?.kind === "thought") {
      steps[steps.length - 1] = { ...prev, text: `${prev.text}\n\n${next.text}` };
    } else {
      steps.push(next);
    }
    return;
  }

  if (next.kind === "tools") {
    if (prev?.kind === "tools") {
      const seen = new Set(prev.toolCallIds);
      const mergedIds = [...prev.toolCallIds];
      for (const id of next.toolCallIds) {
        if (seen.has(id)) continue;
        seen.add(id);
        mergedIds.push(id);
      }
      steps[steps.length - 1] = { ...prev, toolCallIds: mergedIds };
    } else {
      steps.push({ ...next, toolCallIds: [...new Set(next.toolCallIds)] });
    }
    return;
  }

  steps.push(next);
}

function appendActivity(segments: AssistantRenderSegment[], step: ActivityStep): void {
  const last = segments[segments.length - 1];
  if (last?.kind === "activity") {
    appendActivityStep(last.steps, step);
    return;
  }
  const initialStep = step.kind === "tools" ? { ...step, toolCallIds: [...new Set(step.toolCallIds)] } : step;
  segments.push({ kind: "activity", id: `activity-${step.id}`, steps: [initialStep] });
}

/**
 * Collapses contiguous thinking, tool-call, and resolved interaction steps (answered questions,
 * resolved permissions) within an assistant reply into one collapsible `activity` segment while
 * keeping prose and pending interactive prompts top-level in order.
 * Consecutive same-kind thinking/tool steps coalesce cleanly across whitespace-only agent chunks.
 */
export function groupAssistantParts(parts: AssistantPart[]): AssistantRenderSegment[] {
  const segments: AssistantRenderSegment[] = [];
  for (const part of parts) {
    if (part.kind === "thought") {
      if (part.text.trim().length === 0) continue;
      appendActivity(segments, part);
      continue;
    }
    if (part.kind === "tools") {
      if (part.toolCallIds.length === 0) continue;
      appendActivity(segments, part);
      continue;
    }
    if (part.kind === "permission" && part.resolution !== null) {
      appendActivity(segments, { ...part, resolution: part.resolution });
      continue;
    }
    if (part.kind === "question" && part.resolution !== null) {
      appendActivity(segments, { ...part, resolution: part.resolution });
      continue;
    }
    if (part.kind === "agent" && part.text.trim().length === 0) {
      continue;
    }
    segments.push(part);
  }
  return segments;
}
