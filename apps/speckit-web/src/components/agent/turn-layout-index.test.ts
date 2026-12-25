import { describe, expect, it } from "vitest";
import { EMPTY_TRANSCRIPT, reduceTranscriptBatch } from "../../acp/transcript";
import type { GatewayEvent } from "../../acp/types";
import { buildTurnSnapshots, type TurnSnapshot } from "./conversation-turns";
import {
  computeAnchorScrollDelta,
  computeTurnWindowPlan,
  INITIAL_TAIL_TURNS,
  TurnLayoutIndex,
  WINDOWING_TURN_THRESHOLD,
} from "./turn-layout-index";

function buildSnapshots(turnCount: number): TurnSnapshot[] {
  const events: GatewayEvent[] = [];
  let seq = 1;
  for (let i = 0; i < turnCount; i += 1) {
    const ts = `2026-12-18T10:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`;
    events.push({ type: "turn_started", text: `Prompt ${i + 1}`, seq: seq++, at: `${ts}.000Z` });
    events.push({
      type: "update",
      update: {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: `Response for turn ${i + 1}\n`.repeat((i % 4) + 1) },
      },
      seq: seq++,
      at: `${ts}.200Z`,
    });
    if (i < turnCount - 1) {
      events.push({ type: "turn_ended", stopReason: "end_turn", seq: seq++, at: `${ts}.900Z` });
    }
  }
  const transcript = reduceTranscriptBatch(EMPTY_TRANSCRIPT, events);
  return buildTurnSnapshots(transcript.items, transcript.toolCalls, { isBusy: transcript.isBusy });
}

describe("TurnLayoutIndex", () => {
  it("should compute prefix sums, preserve measured heights across syncTurns, and update offsets on recordMeasuredHeight", () => {
    const snapshots = buildSnapshots(200);
    const index = new TurnLayoutIndex();
    index.syncTurns(snapshots, 16);

    expect(index.turnIds).toHaveLength(200);
    expect(index.gapPx).toBe(16);
    expect(index.offsets[0]).toBe(0);
    expect(index.totalHeight).toBeGreaterThan(200 * 88);
    expect(index.measuredIds.size).toBe(0);

    const turn10 = snapshots[10]!;
    const before = index.getTurnOffset(turn10.turn.id)!;
    expect(before.isMeasured).toBe(false);

    // Record real DOM measurement for turn 10
    const change = index.recordMeasuredHeight(turn10.turn.id, before.height + 240);
    expect(change.changed).toBe(true);
    expect(change.deltaPx).toBe(240);
    expect(change.turnIndex).toBe(10);
    expect(change.previousTop).toBe(before.top);
    expect(index.measuredIds.has(turn10.turn.id)).toBe(true);

    // Sub-1px jitter is ignored
    const noop = index.recordMeasuredHeight(turn10.turn.id, before.height + 240.4);
    expect(noop.changed).toBe(false);

    // Offset of turn 11 shifted by exactly +240
    const afterTurn11 = index.getTurnOffset(snapshots[11]!.turn.id)!;
    expect(afterTurn11.top).toBe(before.bottom + 16 + 240);

    // Syncing updated snapshots preserves measured height for turn 10
    index.syncTurns(snapshots, 16);
    expect(index.getTurnOffset(turn10.turn.id)!.isMeasured).toBe(true);
    expect(index.getTurnOffset(turn10.turn.id)!.height).toBe(before.height + 240);

    // Clearing resets all measurements
    index.clear();
    expect(index.measuredIds.size).toBe(0);
    expect(index.turnIds).toHaveLength(0);
    expect(index.totalHeight).toBe(0);
  });

  it("should find visible range and compute visible turns in O(log N) across 200 turns", () => {
    const snapshots = buildSnapshots(200);
    const index = new TurnLayoutIndex();
    index.syncTurns(snapshots, 16);

    const turn100 = index.getTurnOffset(snapshots[100]!.turn.id)!;
    const range = index.findVisibleRange(turn100.top, 600, 900);
    expect(range.startIndex).toBeLessThan(100);
    expect(range.endIndex).toBeGreaterThan(100);
    expect(range.endIndex - range.startIndex + 1).toBeLessThanOrEqual(35);

    const visibleMid = index.computeVisibleTurns(turn100.top, 600, index.totalHeight - turn100.top - 600);
    expect(visibleMid.visibleIds).toContain(snapshots[100]!.turn.id);
    expect(visibleMid.visibleIds).toContain(visibleMid.primaryId);

    // Tall turn occupying the viewport becomes the primary turn
    index.recordMeasuredHeight(snapshots[100]!.turn.id, 720);
    const updated100 = index.getTurnOffset(snapshots[100]!.turn.id)!;
    const visibleTall = index.computeVisibleTurns(updated100.top, 600, index.totalHeight - updated100.top - 600);
    expect(visibleTall.primaryId).toBe(snapshots[100]!.turn.id);

    // Bottom-locked fast path picks the last turn
    const bottomScrollTop = Math.max(0, index.totalHeight - 600);
    const visibleBottom = index.computeVisibleTurns(bottomScrollTop, 600, 0);
    expect(visibleBottom.primaryId).toBe(snapshots[199]!.turn.id);

    // Top-locked picks the first turn
    const visibleTop = index.computeVisibleTurns(0, 600, index.totalHeight);
    expect(visibleTop.primaryId).toBe(snapshots[0]!.turn.id);
  });
});

describe("computeTurnWindowPlan & upward scroll anchoring", () => {
  it("should bypass windowing at or below WINDOWING_TURN_THRESHOLD", () => {
    const snapshots = buildSnapshots(WINDOWING_TURN_THRESHOLD);
    const index = new TurnLayoutIndex();
    index.syncTurns(snapshots, 16);

    const plan = computeTurnWindowPlan(index, {
      scrollTop: 0,
      viewportHeight: 600,
      overscanPx: 900,
      isBottomAnchored: true,
      pinnedIndices: [],
    });

    expect(plan.isWindowed).toBe(false);
    expect(plan.rangeStart).toBe(0);
    expect(plan.rangeEnd).toBe(WINDOWING_TURN_THRESHOLD - 1);
    expect(plan.topSpacerPx).toBe(0);
    expect(plan.bottomSpacerPx).toBe(0);
  });

  it("should mount only the trailing tail window on initial open of a 200-turn session", () => {
    const snapshots = buildSnapshots(200);
    const index = new TurnLayoutIndex();
    index.syncTurns(snapshots, 16);

    const plan = computeTurnWindowPlan(index, {
      scrollTop: null,
      viewportHeight: 600,
      overscanPx: 900,
      isBottomAnchored: true,
      pinnedIndices: [],
    });

    expect(plan.isWindowed).toBe(true);
    expect(plan.rangeEnd).toBe(199);
    expect(plan.rangeStart).toBe(200 - INITIAL_TAIL_TURNS);
    expect(plan.topSpacerPx).toBeGreaterThan(0);
    expect(plan.bottomSpacerPx).toBe(0);
  });

  it("should retain out-of-window pinned indices (selection/focus/live/jump) without breaking spacer math", () => {
    const snapshots = buildSnapshots(200);
    const index = new TurnLayoutIndex();
    index.syncTurns(snapshots, 16);

    const turn50 = index.getTurnOffset(snapshots[50]!.turn.id)!;
    const plan = computeTurnWindowPlan(index, {
      scrollTop: turn50.top,
      viewportHeight: 600,
      overscanPx: 400,
      isBottomAnchored: false,
      pinnedIndices: [0, 199],
    });

    expect(plan.isWindowed).toBe(true);
    expect(plan.pinnedIndices).toEqual([0, 199]);
    expect(plan.mountedIndices).toContain(0);
    expect(plan.mountedIndices).toContain(50);
    expect(plan.mountedIndices).toContain(199);
  });

  it("should compute upward scroll anchor delta only for unmeasured turns strictly above the viewport while unlocked", () => {
    // Strictly above viewport and previously unmeasured: anchor scrollTop smoothly
    expect(
      computeAnchorScrollDelta({
        previousTop: 400,
        previousBottom: 900,
        wasMeasured: false,
        deltaPx: 120,
        scrollTop: 1500,
        isLockedToBottom: false,
      }),
    ).toBe(120);

    // Straddling the top of the viewport (user is toggling a disclosure inside this turn): NEVER yank scrollTop
    expect(
      computeAnchorScrollDelta({
        previousTop: 1200,
        previousBottom: 1900,
        wasMeasured: false,
        deltaPx: 240,
        scrollTop: 1500,
        isLockedToBottom: false,
      }),
    ).toBe(0);

    // Already measured turn changing height (interactive expand/collapse): NEVER yank scrollTop
    expect(
      computeAnchorScrollDelta({
        previousTop: 400,
        previousBottom: 900,
        wasMeasured: true,
        deltaPx: 240,
        scrollTop: 1500,
        isLockedToBottom: false,
      }),
    ).toBe(0);

    // Locked at bottom: let ChatLayout spring follow instead of adjusting scrollTop
    expect(
      computeAnchorScrollDelta({
        previousTop: 400,
        previousBottom: 900,
        wasMeasured: false,
        deltaPx: 120,
        scrollTop: 1500,
        isLockedToBottom: true,
      }),
    ).toBe(0);

    // Below current viewport top: no upward anchor adjustment needed
    expect(
      computeAnchorScrollDelta({
        previousTop: 1600,
        previousBottom: 2000,
        wasMeasured: false,
        deltaPx: 120,
        scrollTop: 1500,
        isLockedToBottom: false,
      }),
    ).toBe(0);
  });
});
