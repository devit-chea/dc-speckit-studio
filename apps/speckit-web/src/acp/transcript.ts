import { isAllowedImageMimeType } from "@speckit-studio/agent-chat-ui";
import { parseAcpSubagentUpdate, type NativeSubagentRecord } from "./native-subagents";
import { computeDurationMs, extractModelFromMeta, resolveActiveModelLabel } from "./response-metadata";
import type {
  AvailableCommand,
  EndReason,
  GatewayEvent,
  PermissionOption,
  PlanEntry,
  PromptCapabilitiesSummary,
  Question,
  QuestionOutcome,
  QuestionValue,
  SessionConfigOption,
  SessionModeState,
  SessionStatus,
  StopReason,
  ToolCallContentBlock,
  ToolCallFields,
  TurnImage,
  UsageInfo,
} from "./types";

export type TranscriptImage = TurnImage;

export type TranscriptItem =
  | { kind: "user"; id: string; text: string; images?: TranscriptImage[]; at: string; isSteer?: true }
  | { kind: "agent"; id: string; text: string; at: string; model?: string; durationMs?: number; stopReason?: StopReason }
  | { kind: "thought"; id: string; text: string }
  | { kind: "tools"; id: string; toolCallIds: string[] }
  | {
      kind: "permission";
      id: string;
      requestId: string;
      toolCall: ToolCallFields;
      options: PermissionOption[];
      resolution: { optionId: string | null } | null;
    }
  | {
      kind: "question";
      id: string;
      question: Question;
      resolution: { outcome: QuestionOutcome; content?: Record<string, QuestionValue> } | null;
    }
  | { kind: "notice"; id: string; text: string; tone: "info" | "error" };

export type StoredNativeSubagent = Omit<NativeSubagentRecord, "agentId" | "agentLabel">;

export interface Transcript {
  items: TranscriptItem[];
  toolCalls: Record<string, ToolCallFields>;
  /** ACP v2 `subagent_update` native subagents observed in this session (keyed by `acp:<sessionId>`). */
  nativeSubagents?: Record<string, StoredNativeSubagent>;
  plan: PlanEntry[];
  commands: AvailableCommand[];
  modes: SessionModeState | null;
  configOptions: SessionConfigOption[];
  promptCapabilities: PromptCapabilitiesSummary | null;
  usage: UsageInfo | null;
  status: SessionStatus;
  statusMessage: string | null;
  endReason: EndReason | null;
  isBusy: boolean;
  lastStopReason: StopReason | null;
  lastSeq: number;
  /** Timestamp of the currently running turn's `turn_started` event, used to compute response duration. */
  activeTurnStartedAt: string | null;
  /** True between `reopened (replay)` and the first `session_config` so replayed replies can inherit the session's initial model. */
  isAwaitingReplayConfig: boolean;
  /** True while replaying saved session history so wall-clock arrival times do not fabricate tool durations. */
  isReplaying: boolean;
}

export const EMPTY_TRANSCRIPT: Transcript = {
  items: [],
  toolCalls: {},
  plan: [],
  commands: [],
  modes: null,
  configOptions: [],
  promptCapabilities: null,
  usage: null,
  status: "starting",
  statusMessage: null,
  endReason: null,
  isBusy: false,
  lastStopReason: null,
  lastSeq: 0,
  activeTurnStartedAt: null,
  isAwaitingReplayConfig: false,
  isReplaying: false,
};

const STOP_NOTICES: Partial<Record<StopReason, string>> = {
  cancelled: "Turn cancelled.",
  refusal: "The agent declined this request.",
  max_tokens: "The agent hit its output limit.",
  max_turn_requests: "The agent hit its step limit for this turn.",
};

/** Shown when an agent continues a saved conversation but can't replay it. */
const RESUME_NOTICE = "Earlier messages can't be shown for this agent. It still remembers the conversation.";

function textOf(content: { type: string; text?: unknown }): string {
  return content.type === "text" && typeof content.text === "string" ? content.text : "";
}

function estimateBase64ByteSize(data: string): number {
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((data.length * 3) / 4) - padding);
}

function appendUserImage(
  items: TranscriptItem[],
  image: TranscriptImage,
  seq: number,
  at: string,
): TranscriptItem[] {
  const last = items[items.length - 1];
  if (last && last.kind === "user") {
    return [...items.slice(0, -1), { ...last, images: [...(last.images ?? []), image] }];
  }
  return [...items, { kind: "user", id: `e${seq}`, text: "", images: [image], at }];
}

/** Appends streamed text to the last item of the same kind, or starts a new one. */
function appendChunk(
  items: TranscriptItem[],
  kind: "user" | "agent" | "thought",
  text: string,
  seq: number,
  at: string,
  agentModel?: { resolved: string | null; isExplicit: boolean },
) {
  const last = items[items.length - 1];
  if (last && last.kind === kind) {
    if (last.kind === "agent" && agentModel?.resolved && (agentModel.isExplicit || !last.model)) {
      return [...items.slice(0, -1), { ...last, text: last.text + text, model: agentModel.resolved }];
    }
    return [...items.slice(0, -1), { ...last, text: last.text + text }];
  }
  if (kind === "thought") return [...items, { kind, id: `e${seq}`, text }];
  if (kind === "agent") {
    return [...items, { kind, id: `e${seq}`, text, at, ...(agentModel?.resolved ? { model: agentModel.resolved } : {}) }];
  }
  return [...items, { kind, id: `e${seq}`, text, at }];
}

/** True when the transcript has an unanswered permission request or agent question pausing the active turn. */
export function hasPendingTurnInteraction(items: readonly TranscriptItem[]): boolean {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]!;
    if ((item.kind === "permission" || item.kind === "question") && item.resolution === null) {
      return true;
    }
  }
  return false;
}

/** Stamps completion metadata on the last `agent` item belonging to the current turn (after the most recent non-steer user message). */
function stampCurrentTurnEnd(
  items: TranscriptItem[],
  details: { durationMs?: number; stopReason: StopReason; fallbackModel: string | null },
): TranscriptItem[] {
  let targetIndex = -1;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i]!;
    if (item.kind === "user" && !item.isSteer) break;
    if (item.kind === "agent") {
      targetIndex = i;
      break;
    }
  }
  if (targetIndex === -1) return items;
  const target = items[targetIndex] as Extract<TranscriptItem, { kind: "agent" }>;
  const updated: Extract<TranscriptItem, { kind: "agent" }> = {
    ...target,
    stopReason: details.stopReason,
    ...(details.durationMs !== undefined ? { durationMs: details.durationMs } : {}),
    ...(!target.model && details.fallbackModel ? { model: details.fallbackModel } : {}),
  };
  return [...items.slice(0, targetIndex), updated, ...items.slice(targetIndex + 1)];
}

/** Fills missing `model` labels on `agent` items (all items after a replay, or only the active turn). */
function backfillMissingAgentModel(
  items: TranscriptItem[],
  model: string,
  onlyCurrentTurn: boolean,
): TranscriptItem[] {
  let startIndex = 0;
  if (onlyCurrentTurn) {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const item = items[i]!;
      if (item.kind === "user" && !item.isSteer) {
        startIndex = i + 1;
        break;
      }
    }
  }
  let changed = false;
  const next = items.map((item, index) => {
    if (index < startIndex || item.kind !== "agent" || item.model) return item;
    changed = true;
    return { ...item, model };
  });
  return changed ? next : items;
}

/** Consecutive tool calls share one collapsible group, like a chat transcript. */
function addToolCall(items: TranscriptItem[], toolCallId: string, seq: number): TranscriptItem[] {
  const isKnown = items.some((i) => i.kind === "tools" && i.toolCallIds.includes(toolCallId));
  if (isKnown) return items;
  const last = items[items.length - 1];
  if (last?.kind === "tools") {
    return [...items.slice(0, -1), { ...last, toolCallIds: [...last.toolCallIds, toolCallId] }];
  }
  return [...items, { kind: "tools", id: `e${seq}`, toolCallIds: [toolCallId] }];
}

function applyUpdate(state: Transcript, event: GatewayEvent & { type: "update" }): Transcript {
  const update = event.update;
  switch (update.sessionUpdate) {
    // A reopened agent replays the user's own earlier messages as user_message_chunk.
    case "user_message_chunk": {
      const content = (update as { content: { type: string; text?: unknown; mimeType?: unknown; data?: unknown } }).content;
      if (content.type === "image") {
        if (!isAllowedImageMimeType(content.mimeType) || typeof content.data !== "string" || content.data.length === 0) {
          return state;
        }
        const image: TranscriptImage = {
          id: `e${event.seq}`,
          mimeType: content.mimeType,
          byteSize: estimateBase64ByteSize(content.data),
          data: content.data,
        };
        return { ...state, items: appendUserImage(state.items, image, event.seq, event.at) };
      }
      const text = textOf(content);
      if (!text) return state;
      return { ...state, items: appendChunk(state.items, "user", text, event.seq, event.at) };
    }
    case "agent_message_chunk":
    case "agent_thought_chunk": {
      const chunkUpdate = update as {
        content: { type: string; text?: unknown };
        _meta?: Record<string, unknown> | null;
      };
      const text = textOf(chunkUpdate.content);
      if (!text) return state;
      const kind = update.sessionUpdate === "agent_message_chunk" ? "agent" : "thought";
      if (kind === "agent") {
        const explicitModel = extractModelFromMeta(chunkUpdate._meta, state.configOptions);
        const resolved = explicitModel ?? resolveActiveModelLabel(state.configOptions);
        return {
          ...state,
          items: appendChunk(state.items, "agent", text, event.seq, event.at, {
            resolved,
            isExplicit: explicitModel !== null,
          }),
        };
      }
      return { ...state, items: appendChunk(state.items, kind, text, event.seq, event.at) };
    }
    case "tool_call":
    case "tool_call_update": {
      const { sessionUpdate: _kind, ...incoming } = update as unknown as ToolCallFields & { sessionUpdate?: string };
      const existing = state.toolCalls[incoming.toolCallId];
      const mergedMeta = mergeRecord(existing?._meta, incoming._meta);
      const mergedContent = mergeToolContent(existing?.content, incoming.content);
      const stripped = stripUndefined(incoming);
      const nextStatus = stripped.status ?? existing?.status;
      const isTerminal = nextStatus === "completed" || nextStatus === "failed";
      const startedAt = existing?.startedAt ?? (!state.isReplaying && event.at ? event.at : undefined);
      const completedAt = existing?.completedAt ?? (isTerminal && !state.isReplaying && event.at ? event.at : undefined);
      const explicitDurationMs = extractExplicitDurationMs(mergedMeta);
      const wallDurationMs = computeDurationMs(startedAt, completedAt);
      const durationMs = explicitDurationMs ?? existing?.durationMs ?? wallDurationMs;

      const merged: ToolCallFields = {
        ...existing,
        ...stripped,
        toolCallId: incoming.toolCallId,
        ...(mergedMeta !== undefined ? { _meta: mergedMeta } : {}),
        ...(mergedContent !== undefined ? { content: mergedContent } : {}),
        ...(startedAt !== undefined ? { startedAt } : {}),
        ...(completedAt !== undefined ? { completedAt } : {}),
        ...(durationMs !== undefined ? { durationMs } : {}),
      };
      return {
        ...state,
        toolCalls: { ...state.toolCalls, [incoming.toolCallId]: merged },
        items: addToolCall(state.items, incoming.toolCallId, event.seq),
      };
    }
    case "plan":
      return { ...state, plan: (update as { entries: PlanEntry[] }).entries };
    case "usage_update": {
      const { used, size, cost } = update as unknown as UsageInfo;
      return { ...state, usage: { used, size, cost: cost ?? null } };
    }
    case "available_commands_update":
      return { ...state, commands: (update as { availableCommands: AvailableCommand[] }).availableCommands };
    default: {
      const parsed = parseAcpSubagentUpdate(update, event.at);
      if (!parsed) return state;
      const existing = state.nativeSubagents?.[parsed.id];
      const merged: StoredNativeSubagent = {
        ...existing,
        ...parsed,
        createdAt: existing?.createdAt ?? parsed.createdAt,
        title: parsed.title !== "Subagent" ? parsed.title : (existing?.title ?? parsed.title),
        prompt: parsed.prompt ?? existing?.prompt ?? null,
        output: parsed.output ?? existing?.output ?? null,
        error: parsed.error ?? existing?.error ?? null,
        completedAt: parsed.completedAt ?? existing?.completedAt ?? null,
      };
      return {
        ...state,
        nativeSubagents: { ...state.nativeSubagents, [parsed.id]: merged },
      };
    }
  }
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== null)) as Partial<T>;
}

function mergeRecord(
  existing: Record<string, unknown> | null | undefined,
  incoming: Record<string, unknown> | null | undefined,
): Record<string, unknown> | undefined {
  if (!existing && !incoming) return undefined;
  if (!existing) return incoming ? { ...incoming } : undefined;
  if (!incoming) return existing;
  return { ...existing, ...incoming };
}

function extractExplicitDurationMs(meta: Record<string, unknown> | null | undefined): number | undefined {
  if (!meta) return undefined;
  for (const key of ["durationMs", "duration_ms", "elapsedMs", "elapsed_ms"]) {
    const raw = meta[key];
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return raw;
  }
  return undefined;
}

function serializeContentBlock(block: ToolCallContentBlock): string {
  try {
    return JSON.stringify(block);
  } catch {
    return String(block.type);
  }
}

/**
 * Merges incoming ACP tool call content blocks with previously accumulated ones.
 * Handles both full-array replacement updates and incremental chunk updates without duplicating blocks.
 */
function mergeToolContent(
  existing: ToolCallContentBlock[] | null | undefined,
  incoming: ToolCallContentBlock[] | null | undefined,
): ToolCallContentBlock[] | undefined {
  if (!incoming || incoming.length === 0) return existing ?? undefined;
  if (!existing || existing.length === 0) return incoming;

  const existingKeys = existing.map(serializeContentBlock);
  const incomingKeys = incoming.map(serializeContentBlock);
  if (incoming.length >= existing.length && existingKeys.every((key, idx) => incomingKeys[idx] === key)) {
    return incoming;
  }

  const merged = [...existing];
  const seen = new Set(existingKeys);
  for (let i = 0; i < incoming.length; i += 1) {
    const block = incoming[i]!;
    const key = incomingKeys[i]!;
    if (seen.has(key)) continue;
    if (block.type === "diff" && typeof block.path === "string") {
      const existingDiffIdx = merged.findIndex(
        (candidate) => candidate.type === "diff" && candidate.path === block.path,
      );
      if (existingDiffIdx !== -1) {
        merged[existingDiffIdx] = block;
        seen.add(key);
        continue;
      }
    }
    merged.push(block);
    seen.add(key);
  }
  return merged;
}

/** Folds one gateway event into the transcript. Events at or below `lastSeq` are ignored (replay-safe). */
export function reduceTranscript(state: Transcript, event: GatewayEvent): Transcript {
  if (event.seq <= state.lastSeq) return state;
  const next = { ...state, lastSeq: event.seq };
  switch (event.type) {
    case "status": {
      const isTerminal = event.status === "closed" || event.status === "failed";
      return {
        ...next,
        status: event.status,
        statusMessage: event.message ?? null,
        endReason: isTerminal ? (event.endReason ?? next.endReason) : null,
        ...(isTerminal ? { isBusy: false } : {}),
      };
    }
    case "update":
      return applyUpdate(next, event);
    case "turn_started":
      return {
        ...next,
        isBusy: true,
        lastStopReason: null,
        activeTurnStartedAt: event.at,
        isAwaitingReplayConfig: false,
        isReplaying: false,
        items: [
          ...next.items,
          {
            kind: "user",
            id: `e${event.seq}`,
            text: event.text,
            ...(event.images && event.images.length > 0 ? { images: event.images } : {}),
            at: event.at,
          },
        ],
      };
    case "turn_steered":
      return {
        ...next,
        isBusy: true,
        isAwaitingReplayConfig: false,
        isReplaying: false,
        items: [
          ...next.items,
          {
            kind: "user",
            id: `e${event.seq}`,
            text: event.text,
            ...(event.images && event.images.length > 0 ? { images: event.images } : {}),
            at: event.at,
            isSteer: true,
          },
        ],
      };
    case "turn_ended": {
      const durationMs = computeDurationMs(next.activeTurnStartedAt, event.at);
      const stamped = stampCurrentTurnEnd(next.items, {
        durationMs,
        stopReason: event.stopReason,
        fallbackModel: resolveActiveModelLabel(next.configOptions),
      });
      const notice = STOP_NOTICES[event.stopReason];
      const items = notice
        ? [...stamped, { kind: "notice" as const, id: `e${event.seq}`, text: notice, tone: "info" as const }]
        : stamped;
      return {
        ...next,
        isBusy: false,
        lastStopReason: event.stopReason,
        activeTurnStartedAt: null,
        items,
      };
    }
    case "permission_request":
      return {
        ...next,
        items: [
          ...next.items,
          {
            kind: "permission",
            id: `e${event.seq}`,
            requestId: event.requestId,
            toolCall: event.toolCall,
            options: event.options,
            resolution: null,
          },
        ],
      };
    case "permission_resolved":
      return {
        ...next,
        items: next.items.map((item) =>
          item.kind === "permission" && item.requestId === event.requestId
            ? { ...item, resolution: { optionId: event.optionId } }
            : item,
        ),
      };
    case "question_request":
      return { ...next, items: [...next.items, { kind: "question", id: `e${event.seq}`, question: event.question, resolution: null }] };
    case "question_resolved":
      return {
        ...next,
        items: next.items.map((item) =>
          item.kind === "question" && item.question.questionId === event.questionId
            ? { ...item, resolution: { outcome: event.outcome, ...(event.content ? { content: event.content } : {}) } }
            : item,
        ),
      };
    case "error":
      return { ...next, items: [...next.items, { kind: "notice", id: `e${event.seq}`, text: event.message, tone: "error" }] };
    case "session_config": {
      const activeModel = resolveActiveModelLabel(event.configOptions);
      let items = next.items;
      if (activeModel) {
        if (next.isAwaitingReplayConfig) {
          items = backfillMissingAgentModel(items, activeModel, false);
        } else if (next.isBusy) {
          items = backfillMissingAgentModel(items, activeModel, true);
        }
      }
      return {
        ...next,
        modes: event.modes,
        configOptions: event.configOptions,
        promptCapabilities:
          event.promptCapabilities !== undefined ? event.promptCapabilities : next.promptCapabilities,
        isAwaitingReplayConfig: false,
        isReplaying: false,
        items,
      };
    }
    case "reopened":
      if (event.mode === "replay") return { ...next, isAwaitingReplayConfig: true, isReplaying: true };
      return { ...next, items: [...next.items, { kind: "notice", id: `e${event.seq}`, text: RESUME_NOTICE, tone: "info" }] };
    case "sandbox_status":
      return event.message
        ? { ...next, items: [...next.items, { kind: "notice", id: `e${event.seq}`, text: event.message, tone: event.status === "failed" ? "error" : "info" }] }
        : next;
    case "notice":
      return { ...next, items: [...next.items, { kind: "notice", id: `e${event.seq}`, text: event.message, tone: "info" }] };
    case "session_title":
      return next;
    default:
      return next;
  }
}

export function hasOpenPermission(transcript: Transcript): boolean {
  return transcript.items.some((item) => item.kind === "permission" && item.resolution === null);
}

const knownToolCallIdsCache = new WeakMap<readonly TranscriptItem[], Set<string>>();

function getKnownToolCallIds(items: readonly TranscriptItem[]): Set<string> {
  const cached = knownToolCallIdsCache.get(items);
  if (cached) return new Set(cached);
  const set = new Set<string>();
  for (const item of items) {
    if (item.kind === "tools") {
      for (const id of item.toolCallIds) set.add(id);
    }
  }
  return set;
}

/**
 * Folds a batch of gateway events into a transcript in O(E) time while preserving
 * strict referential identity (`===`) for all untouched prefix items and completed tool calls.
 * Deeply equivalent to `events.reduce(reduceTranscript, state)`.
 */
export function reduceTranscriptBatch(state: Transcript, events: readonly GatewayEvent[]): Transcript {
  if (events.length === 0) return state;

  let firstNewIndex = -1;
  for (let i = 0; i < events.length; i += 1) {
    if (events[i]!.seq > state.lastSeq) {
      firstNewIndex = i;
      break;
    }
  }
  if (firstNewIndex === -1) return state;

  let lastSeq = state.lastSeq;
  let status = state.status;
  let statusMessage = state.statusMessage;
  let endReason = state.endReason;
  let isBusy = state.isBusy;
  let lastStopReason = state.lastStopReason;
  let activeTurnStartedAt = state.activeTurnStartedAt;
  let isAwaitingReplayConfig = state.isAwaitingReplayConfig;
  let isReplaying = state.isReplaying;
  let plan = state.plan;
  let commands = state.commands;
  let modes = state.modes;
  let configOptions = state.configOptions;
  let promptCapabilities = state.promptCapabilities;
  let usage = state.usage;

  let items: TranscriptItem[] = state.items;
  let itemsCloned = false;
  const ownedItemIndices = new Set<number>();

  let toolCalls: Record<string, ToolCallFields> = state.toolCalls;
  let toolCallsCloned = false;
  let knownToolCallIds: Set<string> | null = null;
  let nativeSubagents: Record<string, StoredNativeSubagent> | undefined = state.nativeSubagents;
  let nativeSubagentsCloned = false;

  const ensureMutableItems = (): TranscriptItem[] => {
    if (!itemsCloned) {
      items = state.items.slice();
      itemsCloned = true;
    }
    return items;
  };

  const ensureMutableToolCalls = (): Record<string, ToolCallFields> => {
    if (!toolCallsCloned) {
      toolCalls = { ...state.toolCalls };
      toolCallsCloned = true;
    }
    return toolCalls;
  };

  const ensureKnownToolCallIds = (): Set<string> => {
    if (knownToolCallIds === null) {
      knownToolCallIds = getKnownToolCallIds(items);
    }
    return knownToolCallIds;
  };

  const pushOwnedItem = (item: TranscriptItem): void => {
    const arr = ensureMutableItems();
    ownedItemIndices.add(arr.length);
    arr.push(item);
  };

  const appendUserImageInPlace = (image: TranscriptImage, seq: number, at: string): void => {
    const arr = ensureMutableItems();
    const lastIdx = arr.length - 1;
    const last = arr[lastIdx];
    if (last && last.kind === "user") {
      if (ownedItemIndices.has(lastIdx)) {
        if (last.images) last.images.push(image);
        else last.images = [image];
      } else {
        arr[lastIdx] = { ...last, images: [...(last.images ?? []), image] };
        ownedItemIndices.add(lastIdx);
      }
      return;
    }
    pushOwnedItem({ kind: "user", id: `e${seq}`, text: "", images: [image], at });
  };

  const appendChunkInPlace = (
    kind: "user" | "agent" | "thought",
    text: string,
    seq: number,
    at: string,
    agentModel?: { resolved: string | null; isExplicit: boolean },
  ): void => {
    const arr = ensureMutableItems();
    const lastIdx = arr.length - 1;
    const last = arr[lastIdx];
    if (last && last.kind === kind) {
      const nextModel =
        last.kind === "agent" && agentModel?.resolved && (agentModel.isExplicit || !last.model)
          ? agentModel.resolved
          : undefined;
      if (ownedItemIndices.has(lastIdx)) {
        last.text += text;
        if (nextModel && last.kind === "agent") last.model = nextModel;
      } else if (last.kind === "agent" && nextModel) {
        arr[lastIdx] = { ...last, text: last.text + text, model: nextModel };
        ownedItemIndices.add(lastIdx);
      } else {
        arr[lastIdx] = { ...last, text: last.text + text };
        ownedItemIndices.add(lastIdx);
      }
      return;
    }
    if (kind === "thought") {
      pushOwnedItem({ kind, id: `e${seq}`, text });
    } else if (kind === "agent") {
      pushOwnedItem({ kind, id: `e${seq}`, text, at, ...(agentModel?.resolved ? { model: agentModel.resolved } : {}) });
    } else {
      pushOwnedItem({ kind, id: `e${seq}`, text, at });
    }
  };

  const addToolCallInPlace = (toolCallId: string, seq: number): void => {
    const known = ensureKnownToolCallIds();
    if (known.has(toolCallId)) return;
    known.add(toolCallId);
    const arr = ensureMutableItems();
    const lastIdx = arr.length - 1;
    const last = arr[lastIdx];
    if (last?.kind === "tools") {
      if (ownedItemIndices.has(lastIdx)) {
        last.toolCallIds.push(toolCallId);
      } else {
        arr[lastIdx] = { ...last, toolCallIds: [...last.toolCallIds, toolCallId] };
        ownedItemIndices.add(lastIdx);
      }
      return;
    }
    pushOwnedItem({ kind: "tools", id: `e${seq}`, toolCallIds: [toolCallId] });
  };

  const stampCurrentTurnEndInPlace = (details: {
    durationMs?: number;
    stopReason: StopReason;
    fallbackModel: string | null;
  }): void => {
    let targetIndex = -1;
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const item = items[i]!;
      if (item.kind === "user" && !item.isSteer) break;
      if (item.kind === "agent") {
        targetIndex = i;
        break;
      }
    }
    if (targetIndex === -1) return;
    const arr = ensureMutableItems();
    const target = arr[targetIndex] as Extract<TranscriptItem, { kind: "agent" }>;
    arr[targetIndex] = {
      ...target,
      stopReason: details.stopReason,
      ...(details.durationMs !== undefined ? { durationMs: details.durationMs } : {}),
      ...(!target.model && details.fallbackModel ? { model: details.fallbackModel } : {}),
    };
    ownedItemIndices.add(targetIndex);
  };

  const backfillMissingAgentModelInPlace = (model: string, onlyCurrentTurn: boolean): void => {
    let startIndex = 0;
    if (onlyCurrentTurn) {
      for (let i = items.length - 1; i >= 0; i -= 1) {
        const item = items[i]!;
        if (item.kind === "user" && !item.isSteer) {
          startIndex = i + 1;
          break;
        }
      }
    }
    for (let i = startIndex; i < items.length; i += 1) {
      const item = items[i]!;
      if (item.kind !== "agent" || item.model) continue;
      const arr = ensureMutableItems();
      if (ownedItemIndices.has(i)) {
        (arr[i] as Extract<TranscriptItem, { kind: "agent" }>).model = model;
      } else {
        arr[i] = { ...item, model };
        ownedItemIndices.add(i);
      }
    }
  };

  for (let i = firstNewIndex; i < events.length; i += 1) {
    const event = events[i]!;
    if (event.seq <= lastSeq) continue;
    lastSeq = event.seq;

    switch (event.type) {
      case "status": {
        const isTerminal = event.status === "closed" || event.status === "failed";
        status = event.status;
        statusMessage = event.message ?? null;
        endReason = isTerminal ? (event.endReason ?? endReason) : null;
        if (isTerminal) {
          isBusy = false;
        }
        break;
      }
      case "update": {
        const update = event.update;
        switch (update.sessionUpdate) {
          case "user_message_chunk": {
            const content = (update as { content: { type: string; text?: unknown; mimeType?: unknown; data?: unknown } }).content;
            if (content.type === "image") {
              if (!isAllowedImageMimeType(content.mimeType) || typeof content.data !== "string" || content.data.length === 0) {
                break;
              }
              appendUserImageInPlace(
                {
                  id: `e${event.seq}`,
                  mimeType: content.mimeType,
                  byteSize: estimateBase64ByteSize(content.data),
                  data: content.data,
                },
                event.seq,
                event.at,
              );
              break;
            }
            const text = textOf(content);
            if (text) appendChunkInPlace("user", text, event.seq, event.at);
            break;
          }
          case "agent_message_chunk":
          case "agent_thought_chunk": {
            const chunkUpdate = update as {
              content: { type: string; text?: unknown };
              _meta?: Record<string, unknown> | null;
            };
            const text = textOf(chunkUpdate.content);
            if (!text) break;
            const kind = update.sessionUpdate === "agent_message_chunk" ? "agent" : "thought";
            if (kind === "agent") {
              const explicitModel = extractModelFromMeta(chunkUpdate._meta, configOptions);
              const resolved = explicitModel ?? resolveActiveModelLabel(configOptions);
              appendChunkInPlace("agent", text, event.seq, event.at, {
                resolved,
                isExplicit: explicitModel !== null,
              });
            } else {
              appendChunkInPlace("thought", text, event.seq, event.at);
            }
            break;
          }
          case "tool_call":
          case "tool_call_update": {
            const { sessionUpdate: _kind, ...incoming } = update as unknown as ToolCallFields & { sessionUpdate?: string };
            const existing = toolCalls[incoming.toolCallId];
            const mergedMeta = mergeRecord(existing?._meta, incoming._meta);
            const mergedContent = mergeToolContent(existing?.content, incoming.content);
            const stripped = stripUndefined(incoming);
            const nextStatus = stripped.status ?? existing?.status;
            const isTerminal = nextStatus === "completed" || nextStatus === "failed";
            const startedAt = existing?.startedAt ?? (!isReplaying && event.at ? event.at : undefined);
            const completedAt = existing?.completedAt ?? (isTerminal && !isReplaying && event.at ? event.at : undefined);
            const explicitDurationMs = extractExplicitDurationMs(mergedMeta);
            const wallDurationMs = computeDurationMs(startedAt, completedAt);
            const durationMs = explicitDurationMs ?? existing?.durationMs ?? wallDurationMs;

            const merged: ToolCallFields = {
              ...existing,
              ...stripped,
              toolCallId: incoming.toolCallId,
              ...(mergedMeta !== undefined ? { _meta: mergedMeta } : {}),
              ...(mergedContent !== undefined ? { content: mergedContent } : {}),
              ...(startedAt !== undefined ? { startedAt } : {}),
              ...(completedAt !== undefined ? { completedAt } : {}),
              ...(durationMs !== undefined ? { durationMs } : {}),
            };
            ensureMutableToolCalls()[incoming.toolCallId] = merged;
            addToolCallInPlace(incoming.toolCallId, event.seq);
            break;
          }
          case "plan":
            plan = (update as { entries: PlanEntry[] }).entries;
            break;
          case "usage_update": {
            const { used, size, cost } = update as unknown as UsageInfo;
            usage = { used, size, cost: cost ?? null };
            break;
          }
          case "available_commands_update":
            commands = (update as { availableCommands: AvailableCommand[] }).availableCommands;
            break;
          default: {
            const parsed = parseAcpSubagentUpdate(update, event.at);
            if (parsed) {
              if (!nativeSubagentsCloned) {
                nativeSubagents = { ...nativeSubagents };
                nativeSubagentsCloned = true;
              }
              const existing = nativeSubagents![parsed.id];
              nativeSubagents![parsed.id] = {
                ...existing,
                ...parsed,
                createdAt: existing?.createdAt ?? parsed.createdAt,
                title: parsed.title !== "Subagent" ? parsed.title : (existing?.title ?? parsed.title),
                prompt: parsed.prompt ?? existing?.prompt ?? null,
                output: parsed.output ?? existing?.output ?? null,
                error: parsed.error ?? existing?.error ?? null,
                completedAt: parsed.completedAt ?? existing?.completedAt ?? null,
              };
            }
            break;
          }
        }
        break;
      }
      case "turn_started":
        isBusy = true;
        lastStopReason = null;
        activeTurnStartedAt = event.at;
        isAwaitingReplayConfig = false;
        isReplaying = false;
        pushOwnedItem({
          kind: "user",
          id: `e${event.seq}`,
          text: event.text,
          ...(event.images && event.images.length > 0 ? { images: event.images } : {}),
          at: event.at,
        });
        break;
      case "turn_steered":
        isBusy = true;
        isAwaitingReplayConfig = false;
        isReplaying = false;
        pushOwnedItem({
          kind: "user",
          id: `e${event.seq}`,
          text: event.text,
          ...(event.images && event.images.length > 0 ? { images: event.images } : {}),
          at: event.at,
          isSteer: true,
        });
        break;
      case "turn_ended": {
        const durationMs = computeDurationMs(activeTurnStartedAt, event.at);
        stampCurrentTurnEndInPlace({
          durationMs,
          stopReason: event.stopReason,
          fallbackModel: resolveActiveModelLabel(configOptions),
        });
        const notice = STOP_NOTICES[event.stopReason];
        if (notice) {
          pushOwnedItem({ kind: "notice", id: `e${event.seq}`, text: notice, tone: "info" });
        }
        isBusy = false;
        lastStopReason = event.stopReason;
        activeTurnStartedAt = null;
        break;
      }
      case "permission_request":
        pushOwnedItem({
          kind: "permission",
          id: `e${event.seq}`,
          requestId: event.requestId,
          toolCall: event.toolCall,
          options: event.options,
          resolution: null,
        });
        break;
      case "permission_resolved":
        for (let idx = items.length - 1; idx >= 0; idx -= 1) {
          const item = items[idx]!;
          if (item.kind === "permission" && item.requestId === event.requestId) {
            const arr = ensureMutableItems();
            arr[idx] = { ...item, resolution: { optionId: event.optionId } };
            ownedItemIndices.add(idx);
          }
        }
        break;
      case "question_request":
        pushOwnedItem({ kind: "question", id: `e${event.seq}`, question: event.question, resolution: null });
        break;
      case "question_resolved":
        for (let idx = items.length - 1; idx >= 0; idx -= 1) {
          const item = items[idx]!;
          if (item.kind === "question" && item.question.questionId === event.questionId) {
            const arr = ensureMutableItems();
            arr[idx] = {
              ...item,
              resolution: { outcome: event.outcome, ...(event.content ? { content: event.content } : {}) },
            };
            ownedItemIndices.add(idx);
          }
        }
        break;
      case "error":
        pushOwnedItem({ kind: "notice", id: `e${event.seq}`, text: event.message, tone: "error" });
        break;
      case "session_config": {
        const activeModel = resolveActiveModelLabel(event.configOptions);
        if (activeModel) {
          if (isAwaitingReplayConfig) {
            backfillMissingAgentModelInPlace(activeModel, false);
          } else if (isBusy) {
            backfillMissingAgentModelInPlace(activeModel, true);
          }
        }
        modes = event.modes;
        configOptions = event.configOptions;
        if (event.promptCapabilities !== undefined) {
          promptCapabilities = event.promptCapabilities;
        }
        isAwaitingReplayConfig = false;
        isReplaying = false;
        break;
      }
      case "reopened":
        if (event.mode === "replay") {
          isAwaitingReplayConfig = true;
          isReplaying = true;
        } else {
          pushOwnedItem({ kind: "notice", id: `e${event.seq}`, text: RESUME_NOTICE, tone: "info" });
        }
        break;
      case "sandbox_status":
        if (event.message) {
          pushOwnedItem({
            kind: "notice",
            id: `e${event.seq}`,
            text: event.message,
            tone: event.status === "failed" ? "error" : "info",
          });
        }
        break;
      case "notice":
        pushOwnedItem({ kind: "notice", id: `e${event.seq}`, text: event.message, tone: "info" });
        break;
      default:
        break;
    }
  }

  if (knownToolCallIds !== null) {
    knownToolCallIdsCache.set(items, knownToolCallIds);
  }

  return {
    items,
    toolCalls,
    ...(nativeSubagents ? { nativeSubagents } : {}),
    plan,
    commands,
    modes,
    configOptions,
    promptCapabilities,
    usage,
    status,
    statusMessage,
    endReason,
    isBusy,
    lastStopReason,
    lastSeq,
    activeTurnStartedAt,
    isAwaitingReplayConfig,
    isReplaying,
  };
}
