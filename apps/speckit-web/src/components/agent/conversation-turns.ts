import {
  toConversationBlocksStable,
  type ConversationBlock,
} from "../../acp/conversation-blocks";
import { parseInjectedContext } from "../../acp/injected-context";
import type { TranscriptItem } from "../../acp/transcript";
import type { ToolCallFields } from "../../acp/types";

export interface ConversationTurn {
  /** Stable id of the user block that begins this turn. */
  id: string;
  /** 1-based ordinal shown in labels and previews. */
  index: number;
  /** Clean single-line preview derived from the user's prompt. */
  label: string;
  /** ISO timestamp when the user submitted this turn. */
  at: string;
  /** True when the agent is currently streaming a reply for this turn. */
  isLive: boolean;
  /** Ordered block ids belonging to this turn (user prompt + following assistant/notice blocks). */
  blockIds: string[];
}

export interface TurnSpan {
  id: string;
  /** Top edge relative to the scroll viewport top (px). */
  top: number;
  /** Bottom edge relative to the scroll viewport top (px). */
  bottom: number;
}

export interface VisibleTurnsResult {
  /** Ordered turn ids currently intersecting the visible message viewport. */
  visibleIds: string[];
  /** Primary turn id for aria-current and active rail alignment. */
  primaryId: string | null;
}

export interface ComputeVisibleTurnsOptions {
  /** Height of the visible message viewport above the docked composer (px). */
  viewportHeight: number;
  /** Current scrollTop of the scroll container (px). */
  scrollTop?: number;
  /** Distance from the bottom of the scroll container (px). */
  distanceFromBottom?: number;
}

/** Minimum number of user turns required before showing the step rail. */
export const MIN_TURNS_FOR_RAIL = 2;

const MAX_TURN_LABEL_LENGTH = 140;
const EDGE_SLIVER_PX = 24;
const EDGE_LOCK_PX = 16;

/**
 * Strips light Markdown syntax and normalizes whitespace so a user's prompt reads cleanly
 * as a concise single-line preview in the step rail popover and accessible labels.
 */
export function summarizeTurnPrompt(
  rawText: string,
  options: {
    imageCount?: number;
    fallbackContextLabel?: string;
    index: number;
  },
): string {
  const cleaned = rawText
    // Replace fenced code blocks with a compact marker rather than dumping raw syntax.
    .replace(/```[^\n]*\n[\s\S]*?```/g, " [code] ")
    // Unwrap Markdown links [label](url) -> label.
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    // Strip inline code backticks, heading hashes, blockquote carets, and emphasis markers.
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/[*_~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length > 0) {
    if (cleaned.length <= MAX_TURN_LABEL_LENGTH) return cleaned;
    return `${cleaned.slice(0, MAX_TURN_LABEL_LENGTH - 1).trimEnd()}…`;
  }

  const imageCount = options.imageCount ?? 0;
  if (imageCount === 1) return "Image attachment";
  if (imageCount > 1) return `${imageCount} image attachments`;
  if (options.fallbackContextLabel?.trim()) return options.fallbackContextLabel.trim();
  return `Turn ${options.index}`;
}

/**
 * Groups rendered conversation blocks into user-initiated turns: each user prompt starts
 * a turn that spans the user message plus all subsequent assistant/notice blocks until
 * the next user message.
 */
export function extractConversationTurns(
  blocks: ConversationBlock[],
  options?: { isBusy?: boolean },
): ConversationTurn[] {
  const turns: ConversationTurn[] = [];

  for (const block of blocks) {
    if (block.kind === "user") {
      const index = turns.length + 1;
      const parsed = parseInjectedContext(block.item.text);
      const label = summarizeTurnPrompt(parsed.userText, {
        imageCount: block.item.images?.length ?? 0,
        fallbackContextLabel: parsed.contexts[0]?.label,
        index,
      });
      turns.push({
        id: block.id,
        index,
        label,
        at: block.item.at,
        isLive: false,
        blockIds: [block.id],
      });
      continue;
    }

    const current = turns[turns.length - 1];
    if (current) {
      current.blockIds.push(block.id);
    }
  }

  if (options?.isBusy && turns.length > 0) {
    turns[turns.length - 1]!.isLive = true;
  }

  return turns;
}

/** Builds a lookup from every conversation block id to its owning turn id. */
export function buildBlockToTurnMap(turns: ConversationTurn[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const turn of turns) {
    for (const blockId of turn.blockIds) {
      map.set(blockId, turn.id);
    }
  }
  return map;
}

/**
 * Determines which turns are currently visible in the scroll viewport and which turn
 * is the primary active one. Multiple turns can be visible simultaneously when a user
 * sees the end of one reply and the start of the next turn in the same viewport.
 */
export function computeVisibleTurns(
  spans: TurnSpan[],
  options: ComputeVisibleTurnsOptions,
): VisibleTurnsResult {
  if (spans.length === 0) {
    return { visibleIds: [], primaryId: null };
  }

  const viewportHeight = Math.max(1, options.viewportHeight);
  const sliver = Math.min(EDGE_SLIVER_PX, viewportHeight * 0.2);

  const visibleSpans = spans.filter((span) => {
    const height = Math.max(0, span.bottom - span.top);
    const minVisible = Math.min(sliver, height * 0.5);
    const overlapTop = Math.max(0, span.top);
    const overlapBottom = Math.min(viewportHeight, span.bottom);
    return overlapBottom - overlapTop > minVisible;
  });

  if (visibleSpans.length === 0) {
    // Fallback when scrolled into padding or a tall gap between turns: pick nearest to upper-third focal line.
    const focalY = viewportHeight * 0.3;
    let closest = spans[0]!;
    let bestDist = Infinity;
    for (const span of spans) {
      const dist = focalY < span.top ? span.top - focalY : focalY > span.bottom ? focalY - span.bottom : 0;
      if (dist < bestDist) {
        bestDist = dist;
        closest = span;
      }
    }
    return { visibleIds: [closest.id], primaryId: closest.id };
  }

  const visibleIds = visibleSpans.map((s) => s.id);
  if (visibleSpans.length === 1) {
    return { visibleIds, primaryId: visibleSpans[0]!.id };
  }

  if (options.distanceFromBottom !== undefined && options.distanceFromBottom <= EDGE_LOCK_PX) {
    return { visibleIds, primaryId: visibleSpans[visibleSpans.length - 1]!.id };
  }
  if (options.scrollTop !== undefined && options.scrollTop <= EDGE_LOCK_PX) {
    return { visibleIds, primaryId: visibleSpans[0]!.id };
  }

  // Pick the visible turn with the largest visible area in the message viewport.
  let best = visibleSpans[0]!;
  let bestOverlap = -1;
  for (const span of visibleSpans) {
    const overlap = Math.min(viewportHeight, span.bottom) - Math.max(0, span.top);
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      best = span;
    }
  }
  return { visibleIds, primaryId: best.id };
}

export interface TurnSnapshot {
  readonly turn: ConversationTurn;
  readonly blocks: readonly ConversationBlock[];
  readonly toolCalls: Readonly<Record<string, ToolCallFields>>;
  readonly estimatedHeightPx: number;
  readonly isLive: boolean;
}

const EMPTY_TOOL_CALLS: Readonly<Record<string, ToolCallFields>> = Object.freeze({});

function collectTurnToolCallIds(blocks: readonly ConversationBlock[]): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const block of blocks) {
    if (block.kind !== "assistant") continue;
    for (const part of block.parts) {
      if (part.kind === "tools") {
        for (const id of part.toolCallIds) {
          if (!seen.has(id)) {
            seen.add(id);
            ids.push(id);
          }
        }
      } else if (part.kind === "permission") {
        const id = part.toolCall.toolCallId;
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
    }
  }
  return ids;
}

function sliceTurnToolCalls(
  ids: readonly string[],
  allToolCalls: Readonly<Record<string, ToolCallFields>>,
  previous?: Readonly<Record<string, ToolCallFields>>,
): Readonly<Record<string, ToolCallFields>> {
  if (ids.length === 0) return EMPTY_TOOL_CALLS;

  if (previous && previous !== EMPTY_TOOL_CALLS) {
    let prevKeyCount = 0;
    for (const _ in previous) prevKeyCount += 1;

    let resolvedCount = 0;
    let allSame = true;
    for (const id of ids) {
      const nextCall = allToolCalls[id];
      if (!nextCall) continue;
      resolvedCount += 1;
      if (previous[id] !== nextCall) {
        allSame = false;
        break;
      }
    }
    if (allSame && resolvedCount === prevKeyCount) {
      return previous;
    }
  }

  let hasAny = false;
  const slice: Record<string, ToolCallFields> = {};
  for (const id of ids) {
    const call = allToolCalls[id];
    if (call) {
      slice[id] = call;
      hasAny = true;
    }
  }
  return hasAny ? slice : EMPTY_TOOL_CALLS;
}

/** Deterministic content-based height estimate (px) used for unmeasured turns before DOM layout. */
export function estimateTurnHeightPx(blocks: readonly ConversationBlock[]): number {
  let height = 24;
  for (const block of blocks) {
    if (block.kind === "user") {
      const textLines = Math.max(1, Math.ceil(block.item.text.length / 72));
      const imageRows = block.item.images?.length ? 120 : 0;
      height += 48 + Math.min(260, textLines * 22) + imageRows;
      continue;
    }
    if (block.kind === "notice") {
      height += 56;
      continue;
    }
    height += 44; // assistant header + metadata
    for (const part of block.parts) {
      if (part.kind === "agent") {
        const newlineCount = (part.text.match(/\n/g)?.length ?? 0) + 1;
        const wrappedLines = Math.max(newlineCount, Math.ceil(part.text.length / 80));
        height += Math.min(900, wrappedLines * 22 + 16);
      } else if (part.kind === "thought") {
        height += 32;
      } else if (part.kind === "tools") {
        height += 36;
      } else if (part.kind === "permission" || part.kind === "question") {
        height += part.resolution ? 36 : 160;
      }
    }
  }
  return Math.max(88, Math.round(height));
}

function areBlockArraysIdentical(a: readonly ConversationBlock[], b: readonly ConversationBlock[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Derives structurally shared `TurnSnapshot`s from `Transcript.items` and `Transcript.toolCalls`.
 * Reuses identical `TurnSnapshot` references (`===`) for every historical turn whose constituent
 * blocks, scoped tool call records, and live state have not changed.
 */
export function buildTurnSnapshots(
  items: readonly TranscriptItem[],
  toolCalls: Readonly<Record<string, ToolCallFields>>,
  options: {
    isBusy: boolean;
    previous?: readonly TurnSnapshot[];
  },
): TurnSnapshot[] {
  const prevSnapshots = options.previous;
  let prevBlocks: ConversationBlock[] | undefined;
  if (prevSnapshots && prevSnapshots.length > 0) {
    prevBlocks = [];
    for (const snap of prevSnapshots) {
      for (const block of snap.blocks) prevBlocks.push(block);
    }
  }

  const blocks = toConversationBlocksStable(items, prevBlocks);
  if (blocks.length === 0) return [];

  const groups: Array<{ userBlock: Extract<ConversationBlock, { kind: "user" }> | null; blocks: ConversationBlock[] }> = [];
  for (const block of blocks) {
    if (block.kind === "user") {
      groups.push({ userBlock: block, blocks: [block] });
    } else {
      const current = groups[groups.length - 1];
      if (current) {
        current.blocks.push(block);
      } else {
        groups.push({ userBlock: null, blocks: [block] });
      }
    }
  }

  const snapshots: TurnSnapshot[] = [];
  let userTurnIndex = 0;
  let allSame = Boolean(prevSnapshots && prevSnapshots.length === groups.length);

  for (let i = 0; i < groups.length; i += 1) {
    const group = groups[i]!;
    const isLast = i === groups.length - 1;
    const isLive = options.isBusy && isLast;
    const firstBlock = group.blocks[0]!;
    const turnId = firstBlock.id;
    const index = group.userBlock ? ++userTurnIndex : 0;

    const prev = prevSnapshots?.[i];
    const blocksUnchanged = Boolean(
      prev &&
        prev.turn.id === turnId &&
        prev.turn.index === index &&
        prev.isLive === isLive &&
        areBlockArraysIdentical(prev.blocks, group.blocks),
    );

    const toolCallIds = collectTurnToolCallIds(group.blocks);
    const scopedTools = sliceTurnToolCalls(toolCallIds, toolCalls, prev?.toolCalls);

    if (blocksUnchanged && prev && scopedTools === prev.toolCalls) {
      snapshots.push(prev);
      continue;
    }

    allSame = false;
    let turn: ConversationTurn;
    if (
      prev &&
      prev.turn.id === turnId &&
      prev.turn.index === index &&
      prev.turn.isLive === isLive &&
      prev.blocks[0] === firstBlock &&
      prev.turn.blockIds.length === group.blocks.length &&
      prev.turn.blockIds.every((id, idx) => id === group.blocks[idx]!.id)
    ) {
      turn = prev.turn;
    } else if (group.userBlock) {
      const parsed = parseInjectedContext(group.userBlock.item.text);
      const label = summarizeTurnPrompt(parsed.userText, {
        imageCount: group.userBlock.item.images?.length ?? 0,
        fallbackContextLabel: parsed.contexts[0]?.label,
        index,
      });
      turn = {
        id: turnId,
        index,
        label,
        at: group.userBlock.item.at,
        isLive,
        blockIds: group.blocks.map((b) => b.id),
      };
    } else {
      turn = {
        id: turnId,
        index: 0,
        label: "",
        at: "",
        isLive,
        blockIds: group.blocks.map((b) => b.id),
      };
    }

    snapshots.push({
      turn,
      blocks: prev && areBlockArraysIdentical(prev.blocks, group.blocks) ? prev.blocks : group.blocks,
      toolCalls: scopedTools,
      estimatedHeightPx: estimateTurnHeightPx(group.blocks),
      isLive,
    });
  }

  return allSame && prevSnapshots ? (prevSnapshots as TurnSnapshot[]) : snapshots;
}
