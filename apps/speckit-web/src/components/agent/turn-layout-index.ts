import { computeVisibleTurns, type TurnSnapshot, type TurnSpan, type VisibleTurnsResult } from "./conversation-turns";

/** Conversations at or below this turn count render all turns directly with zero windowing overhead. */
export const WINDOWING_TURN_THRESHOLD = 24;
/** Number of trailing turns mounted initially when opening a long conversation (> threshold). */
export const INITIAL_TAIL_TURNS = 18;
/** Default overscan margin above and below the viewport (px) to avoid blank flashes during rapid scroll. */
export const DEFAULT_OVERSCAN_PX = 900;

const HEIGHT_CHANGE_EPSILON_PX = 1;
const EDGE_LOCK_PX = 16;

export interface TurnOffsetEntry {
  readonly index: number;
  readonly top: number;
  readonly bottom: number;
  readonly height: number;
  readonly isMeasured: boolean;
}

export interface HeightMeasurementChange {
  readonly changed: boolean;
  readonly deltaPx: number;
  readonly turnIndex: number;
  readonly previousTop: number;
  readonly previousBottom: number;
  readonly wasMeasured: boolean;
}

export interface TurnWindowState {
  readonly isWindowed: boolean;
  readonly rangeStart: number;
  readonly rangeEnd: number;
  readonly pinnedIndices: readonly number[];
  readonly topSpacerPx: number;
  readonly bottomSpacerPx: number;
}

export type TurnWindowSegment =
  | { readonly kind: "spacer"; readonly key: string; readonly heightPx: number }
  | { readonly kind: "turn"; readonly index: number };

export interface TurnWindowPlan extends TurnWindowState {
  readonly mountedIndices: readonly number[];
  readonly segments: readonly TurnWindowSegment[];
}

/**
 * Pure prefix-sum vertical geometry index for variable-height conversation turns.
 * Enables O(log N) visible-range windowing, O(log N) step-rail scroll-spy, and
 * O(1) offset lookup for jumping to any unmounted turn in long histories.
 */
export class TurnLayoutIndex {
  turnIds: string[] = [];
  heights: Float64Array = new Float64Array(0);
  offsets: Float64Array = new Float64Array(0);
  measuredIds: Set<string> = new Set();
  totalHeight = 0;
  gapPx = 16;

  private idToIndex = new Map<string, number>();
  private measuredHeights = new Map<string, number>();
  private userTurnFlags: Uint8Array = new Uint8Array(0);

  /** Synchronizes the index with the latest `TurnSnapshot` array while preserving measured heights. */
  syncTurns(snapshots: readonly TurnSnapshot[], gapPx: number): void {
    const count = snapshots.length;
    this.gapPx = gapPx;
    this.turnIds = new Array<string>(count);
    this.heights = new Float64Array(count);
    this.offsets = new Float64Array(count);
    this.userTurnFlags = new Uint8Array(count);
    this.idToIndex.clear();

    const retainedIds = new Set<string>();
    let cursor = 0;

    for (let i = 0; i < count; i += 1) {
      const snap = snapshots[i]!;
      const id = snap.turn.id;
      this.turnIds[i] = id;
      this.idToIndex.set(id, i);
      retainedIds.add(id);
      this.userTurnFlags[i] = snap.turn.index > 0 ? 1 : 0;

      const measured = this.measuredHeights.get(id);
      const height = measured !== undefined ? measured : snap.estimatedHeightPx;
      this.heights[i] = height;
      this.offsets[i] = cursor;
      cursor += height + (i < count - 1 ? gapPx : 0);
    }

    this.totalHeight = cursor;

    // Prune stale measurements for removed/replaced sessions so memory stays bounded.
    if (this.measuredHeights.size > retainedIds.size) {
      for (const id of this.measuredHeights.keys()) {
        if (!retainedIds.has(id)) {
          this.measuredHeights.delete(id);
          this.measuredIds.delete(id);
        }
      }
    }
  }

  /** Records a measured DOM height for a turn and updates downstream prefix offsets. */
  recordMeasuredHeight(turnId: string, heightPx: number): HeightMeasurementChange {
    const turnIndex = this.idToIndex.get(turnId);
    if (turnIndex === undefined || !Number.isFinite(heightPx) || heightPx <= 0) {
      return { changed: false, deltaPx: 0, turnIndex: -1, previousTop: 0, previousBottom: 0, wasMeasured: false };
    }

    const rounded = Math.round(heightPx);
    const previousHeight = this.heights[turnIndex]!;
    const previousTop = this.offsets[turnIndex]!;
    const previousBottom = previousTop + previousHeight;
    const wasMeasured = this.measuredIds.has(turnId);
    const deltaPx = rounded - previousHeight;

    this.measuredIds.add(turnId);
    this.measuredHeights.set(turnId, rounded);

    if (Math.abs(deltaPx) < HEIGHT_CHANGE_EPSILON_PX) {
      return { changed: false, deltaPx: 0, turnIndex, previousTop, previousBottom, wasMeasured };
    }

    this.heights[turnIndex] = rounded;
    for (let i = turnIndex + 1; i < this.offsets.length; i += 1) {
      this.offsets[i] = this.offsets[i]! + deltaPx;
    }
    this.totalHeight = Math.max(0, this.totalHeight + deltaPx);

    return { changed: true, deltaPx, turnIndex, previousTop, previousBottom, wasMeasured };
  }

  /** O(1) lookup of a turn's layout offset and measurement status. */
  getTurnOffset(turnId: string): TurnOffsetEntry | null {
    const index = this.idToIndex.get(turnId);
    if (index === undefined) return null;
    const top = this.offsets[index]!;
    const height = this.heights[index]!;
    return {
      index,
      top,
      bottom: top + height,
      height,
      isMeasured: this.measuredIds.has(turnId),
    };
  }

  /** Returns the index of `turnId`, or `-1` if absent. */
  getTurnIndex(turnId: string): number {
    return this.idToIndex.get(turnId) ?? -1;
  }

  /** Exact flex-flow spacer height for an omitted contiguous index range `[startIdx..endIdx]`. */
  measureRangeHeight(startIdx: number, endIdx: number): number {
    if (startIdx > endIdx || startIdx < 0 || endIdx >= this.turnIds.length) return 0;
    return Math.max(0, this.offsets[endIdx]! + this.heights[endIdx]! - this.offsets[startIdx]!);
  }

  /** O(log N) binary search for the inclusive turn index range intersecting `[scrollTop - overscan, scrollTop + viewport + overscan]`. */
  findVisibleRange(scrollTop: number, viewportHeight: number, overscanPx: number): { startIndex: number; endIndex: number } {
    const count = this.turnIds.length;
    if (count === 0) return { startIndex: 0, endIndex: -1 };

    const minY = Math.max(0, scrollTop - overscanPx);
    const maxY = scrollTop + Math.max(1, viewportHeight) + overscanPx;

    // First index whose bottom (`offsets[i] + heights[i]`) > minY
    let lo = 0;
    let hi = count - 1;
    let startIndex = count - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (this.offsets[mid]! + this.heights[mid]! > minY) {
        startIndex = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }

    // Last index whose top (`offsets[i]`) <= maxY
    lo = startIndex;
    hi = count - 1;
    let endIndex = startIndex;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (this.offsets[mid]! <= maxY) {
        endIndex = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    return { startIndex, endIndex };
  }

  /**
   * O(log N) visible-turns calculation for `ConversationStepRail` without scanning DOM nodes.
   * Evaluates only the small band intersecting `[scrollTop, scrollTop + viewportHeight]`.
   */
  computeVisibleTurns(scrollTop: number, viewportHeight: number, distanceFromBottom: number): VisibleTurnsResult {
    const count = this.turnIds.length;
    if (count === 0) return { visibleIds: [], primaryId: null };

    // Fast path when anchored at the bottom: highlight visible bottom turns without wide scans.
    if (distanceFromBottom <= EDGE_LOCK_PX) {
      let lastUserIdx = count - 1;
      while (lastUserIdx >= 0 && this.userTurnFlags[lastUserIdx] !== 1) lastUserIdx -= 1;
      if (lastUserIdx < 0) return { visibleIds: [], primaryId: null };

      const range = this.findVisibleRange(scrollTop, viewportHeight, 0);
      const spans: TurnSpan[] = [];
      for (let i = range.startIndex; i <= range.endIndex; i += 1) {
        if (this.userTurnFlags[i] !== 1) continue;
        const top = this.offsets[i]! - scrollTop;
        spans.push({ id: this.turnIds[i]!, top, bottom: top + this.heights[i]! });
      }
      if (spans.length === 0) {
        const id = this.turnIds[lastUserIdx]!;
        return { visibleIds: [id], primaryId: id };
      }
      return computeVisibleTurns(spans, { viewportHeight, scrollTop, distanceFromBottom });
    }

    const range = this.findVisibleRange(scrollTop, viewportHeight, 0);
    const scanStart = Math.max(0, range.startIndex - 1);
    const scanEnd = Math.min(count - 1, range.endIndex + 1);
    const spans: TurnSpan[] = [];
    for (let i = scanStart; i <= scanEnd; i += 1) {
      if (this.userTurnFlags[i] !== 1) continue;
      const top = this.offsets[i]! - scrollTop;
      spans.push({ id: this.turnIds[i]!, top, bottom: top + this.heights[i]! });
    }
    return computeVisibleTurns(spans, { viewportHeight, scrollTop, distanceFromBottom });
  }

  /** Clears all cached offsets and measurements (called on session switch). */
  clear(): void {
    this.turnIds = [];
    this.heights = new Float64Array(0);
    this.offsets = new Float64Array(0);
    this.userTurnFlags = new Uint8Array(0);
    this.idToIndex.clear();
    this.measuredHeights.clear();
    this.measuredIds.clear();
    this.totalHeight = 0;
  }
}

export interface ComputeTurnWindowPlanOptions {
  /** Current scrollTop, or `null` on initial bottom-anchored mount before container measurement. */
  scrollTop: number | null;
  viewportHeight: number;
  overscanPx: number;
  isBottomAnchored: boolean;
  /** Out-of-window turn indices pinned by live streaming, text selection, focus, or step-rail jump. */
  pinnedIndices: readonly number[];
}

/**
 * Computes the mounted turn window, retention islands, and flow-based spacer segments.
 * Bypasses windowing completely for conversations at or below `WINDOWING_TURN_THRESHOLD`.
 */
export function computeTurnWindowPlan(index: TurnLayoutIndex, options: ComputeTurnWindowPlanOptions): TurnWindowPlan {
  const count = index.turnIds.length;
  if (count === 0) {
    return {
      isWindowed: false,
      rangeStart: 0,
      rangeEnd: -1,
      pinnedIndices: [],
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      mountedIndices: [],
      segments: [],
    };
  }

  if (count <= WINDOWING_TURN_THRESHOLD) {
    const mountedIndices: number[] = [];
    const segments: TurnWindowSegment[] = [];
    for (let i = 0; i < count; i += 1) {
      mountedIndices.push(i);
      segments.push({ kind: "turn", index: i });
    }
    return {
      isWindowed: false,
      rangeStart: 0,
      rangeEnd: count - 1,
      pinnedIndices: [],
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      mountedIndices,
      segments,
    };
  }

  let rangeStart: number;
  let rangeEnd: number;
  if (options.scrollTop === null || options.isBottomAnchored) {
    rangeEnd = count - 1;
    rangeStart = Math.max(0, count - INITIAL_TAIL_TURNS);
    if (options.scrollTop !== null) {
      const visible = index.findVisibleRange(options.scrollTop, options.viewportHeight, options.overscanPx);
      rangeStart = Math.min(rangeStart, visible.startIndex);
    }
  } else {
    const visible = index.findVisibleRange(options.scrollTop, options.viewportHeight, options.overscanPx);
    rangeStart = visible.startIndex;
    rangeEnd = visible.endIndex;
  }

  const mountedSet = new Set<number>();
  for (let i = rangeStart; i <= rangeEnd; i += 1) {
    mountedSet.add(i);
  }

  const outOfWindowPins: number[] = [];
  for (const idx of options.pinnedIndices) {
    if (idx < 0 || idx >= count) continue;
    if (!mountedSet.has(idx)) {
      mountedSet.add(idx);
      outOfWindowPins.push(idx);
    }
  }
  outOfWindowPins.sort((a, b) => a - b);

  const mountedIndices = Array.from(mountedSet).sort((a, b) => a - b);
  const segments: TurnWindowSegment[] = [];

  let cursor = 0;
  let topSpacerPx = 0;
  let bottomSpacerPx = 0;

  for (let m = 0; m < mountedIndices.length; m += 1) {
    const idx = mountedIndices[m]!;
    if (idx > cursor) {
      const gapHeight = index.measureRangeHeight(cursor, idx - 1);
      if (gapHeight > 0) {
        if (m === 0) topSpacerPx = gapHeight;
        segments.push({ kind: "spacer", key: `spacer-${cursor}-${idx - 1}`, heightPx: gapHeight });
      }
    }
    segments.push({ kind: "turn", index: idx });
    cursor = idx + 1;
  }

  if (cursor < count) {
    const tailHeight = index.measureRangeHeight(cursor, count - 1);
    if (tailHeight > 0) {
      bottomSpacerPx = tailHeight;
      segments.push({ kind: "spacer", key: `spacer-${cursor}-${count - 1}`, heightPx: tailHeight });
    }
  }

  return {
    isWindowed: true,
    rangeStart,
    rangeEnd,
    pinnedIndices: outOfWindowPins,
    topSpacerPx,
    bottomSpacerPx,
    mountedIndices,
    segments,
  };
}

/**
 * Computes the `scrollTop` correction needed when a previously unmeasured turn strictly above
 * the viewport finishes its initial measurement during upward scrolling (unlocked from bottom).
 * Never adjusts `scrollTop` for straddling turns or interactive disclosure toggles on already-measured turns.
 */
export function computeAnchorScrollDelta(params: {
  previousTop: number;
  previousBottom: number;
  wasMeasured: boolean;
  deltaPx: number;
  scrollTop: number;
  isLockedToBottom: boolean;
}): number {
  if (params.isLockedToBottom || params.wasMeasured || params.deltaPx === 0) return 0;
  if (params.previousBottom <= params.scrollTop) {
    return params.deltaPx;
  }
  return 0;
}
