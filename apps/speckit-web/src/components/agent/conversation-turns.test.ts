import { describe, expect, it } from "vitest";
import { toConversationBlocks } from "../../acp/conversation-blocks";
import { wrapInjectedContext } from "../../acp/injected-context";
import { EMPTY_TRANSCRIPT, reduceTranscript, type Transcript } from "../../acp/transcript";
import type { GatewayEventBody } from "../../acp/types";
import {
  buildBlockToTurnMap,
  buildTurnSnapshots,
  computeVisibleTurns,
  extractConversationTurns,
  summarizeTurnPrompt,
} from "./conversation-turns";

function buildTranscript(events: { body: GatewayEventBody; at: string }[]): Transcript {
  return events.reduce(
    (state, entry, index) => reduceTranscript(state, { ...entry.body, seq: index + 1, at: entry.at }),
    EMPTY_TRANSCRIPT,
  );
}

describe("summarizeTurnPrompt", () => {
  it("should strip light Markdown formatting and collapse whitespace into a clean single-line preview", () => {
    expect(
      summarizeTurnPrompt("## Fix `auth.ts`\n\nPlease check [the docs](https://example.com) and **retry**.", {
        index: 1,
      }),
    ).toBe("Fix auth.ts Please check the docs and retry.");
  });

  it("should replace fenced code blocks with a compact marker", () => {
    expect(
      summarizeTurnPrompt("Can you explain:\n```ts\nconst x = 1;\n```\nplease?", { index: 2 }),
    ).toBe("Can you explain: [code] please?");
  });

  it("should fall back gracefully for image-only prompts or empty text", () => {
    expect(summarizeTurnPrompt("   ", { imageCount: 1, index: 1 })).toBe("Image attachment");
    expect(summarizeTurnPrompt("", { imageCount: 3, index: 2 })).toBe("3 image attachments");
    expect(summarizeTurnPrompt("", { fallbackContextLabel: "ERD Context", index: 3 })).toBe("ERD Context");
    expect(summarizeTurnPrompt("", { index: 4 })).toBe("Turn 4");
  });
});

describe("extractConversationTurns", () => {
  it("should group each user prompt with its following assistant reply into one turn and strip injected context", () => {
    const wrappedPrompt = wrapInjectedContext(
      { label: "Project Scope", content: "Context details here" },
      "Add a users table",
    );
    const transcript = buildTranscript([
      { body: { type: "turn_started", text: wrappedPrompt }, at: "2026-12-14T10:00:00Z" },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Added users table." } },
        },
        at: "2026-12-14T10:00:02Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-14T10:00:03Z" },
      { body: { type: "turn_started", text: "Now add indexes" }, at: "2026-12-14T10:01:00Z" },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Working on indexes…" } },
        },
        at: "2026-12-14T10:01:02Z",
      },
    ]);

    const blocks = toConversationBlocks(transcript.items);
    const turns = extractConversationTurns(blocks, { isBusy: transcript.isBusy });

    expect(turns).toHaveLength(2);
    expect(turns[0]).toMatchObject({
      index: 1,
      label: "Add a users table",
      isLive: false,
    });
    expect(turns[0]!.blockIds).toHaveLength(2);

    expect(turns[1]).toMatchObject({
      index: 2,
      label: "Now add indexes",
      isLive: true,
    });
    expect(turns[1]!.blockIds).toHaveLength(2);

    const blockMap = buildBlockToTurnMap(turns);
    expect(blockMap.get(blocks[0]!.id)).toBe(turns[0]!.id);
    expect(blockMap.get(blocks[1]!.id)).toBe(turns[0]!.id);
    expect(blockMap.get(blocks[2]!.id)).toBe(turns[1]!.id);
    expect(blockMap.get(blocks[3]!.id)).toBe(turns[1]!.id);
  });
});

describe("computeVisibleTurns", () => {
  it("should highlight all turns currently intersecting the viewport (e.g. bottom two turns)", () => {
    const spans = [
      { id: "t1", top: -1800, bottom: -1400 },
      { id: "t2", top: -1380, bottom: -900 },
      { id: "t3", top: -880, bottom: -450 },
      { id: "t4", top: -430, bottom: -10 },
      { id: "t5", top: 10, bottom: 340 },
      { id: "t6", top: 360, bottom: 580 },
    ];

    const result = computeVisibleTurns(spans, {
      viewportHeight: 600,
      scrollTop: 1800,
      distanceFromBottom: 0,
    });

    expect(result.visibleIds).toEqual(["t5", "t6"]);
    expect(result.primaryId).toBe("t6");
  });

  it("should keep a single long turn highlighted while scrolling through its tall assistant reply", () => {
    const spans = [
      { id: "t1", top: -1600, bottom: -1000 },
      { id: "t2", top: -300, bottom: 900 },
      { id: "t3", top: 920, bottom: 1400 },
    ];

    const result = computeVisibleTurns(spans, {
      viewportHeight: 600,
      scrollTop: 1300,
      distanceFromBottom: 800,
    });

    expect(result.visibleIds).toEqual(["t2"]);
    expect(result.primaryId).toBe("t2");
  });

  it("should ignore tiny edge slivers peeking into the viewport", () => {
    const spans = [
      { id: "t1", top: -400, bottom: 10 },
      { id: "t2", top: 30, bottom: 560 },
      { id: "t3", top: 590, bottom: 900 },
    ];

    const result = computeVisibleTurns(spans, {
      viewportHeight: 600,
      scrollTop: 400,
      distanceFromBottom: 300,
    });

    expect(result.visibleIds).toEqual(["t2"]);
    expect(result.primaryId).toBe("t2");
  });

  it("should pick the turn with largest visible area mid-scroll when multiple turns are visible", () => {
    const spans = [
      { id: "t1", top: -200, bottom: 120 },
      { id: "t2", top: 140, bottom: 520 },
      { id: "t3", top: 540, bottom: 900 },
    ];

    const result = computeVisibleTurns(spans, {
      viewportHeight: 600,
      scrollTop: 300,
      distanceFromBottom: 300,
    });

    expect(result.visibleIds).toEqual(["t1", "t2", "t3"]);
    expect(result.primaryId).toBe("t2");
  });

  it("should fall back to the nearest turn when scrolled into an empty gap", () => {
    const spans = [
      { id: "t1", top: -500, bottom: -100 },
      { id: "t2", top: 700, bottom: 1100 },
    ];

    const result = computeVisibleTurns(spans, {
      viewportHeight: 600,
      scrollTop: 500,
      distanceFromBottom: 500,
    });

    expect(result.visibleIds).toEqual(["t1"]);
    expect(result.primaryId).toBe("t1");
  });
});

describe("buildTurnSnapshots", () => {
  it("should preserve TurnSnapshot references and scoped toolCalls for unchanged historical turns during streaming", () => {
    const base = buildTranscript([
      { body: { type: "turn_started", text: "Turn 1" }, at: "2026-12-18T10:00:00Z" },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "tool_call", toolCallId: "tc-1", name: "read", status: "completed" },
        },
        at: "2026-12-18T10:00:01Z",
      },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Reply 1" } },
        },
        at: "2026-12-18T10:00:02Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-18T10:00:03Z" },
      { body: { type: "turn_started", text: "Turn 2" }, at: "2026-12-18T10:01:00Z" },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "tool_call", toolCallId: "tc-2", name: "bash", status: "in_progress" },
        },
        at: "2026-12-18T10:01:01Z",
      },
    ]);

    const prevSnapshots = buildTurnSnapshots(base.items, base.toolCalls, { isBusy: base.isBusy });
    expect(prevSnapshots).toHaveLength(2);
    expect(Object.keys(prevSnapshots[0]!.toolCalls)).toEqual(["tc-1"]);
    expect(Object.keys(prevSnapshots[1]!.toolCalls)).toEqual(["tc-2"]);
    expect(prevSnapshots[0]!.estimatedHeightPx).toBeGreaterThan(0);
    expect(prevSnapshots[0]!.isLive).toBe(false);
    expect(prevSnapshots[1]!.isLive).toBe(true);

    const updated = reduceTranscript(base, {
      type: "update",
      update: { sessionUpdate: "tool_call_update", toolCallId: "tc-2", status: "completed" },
      seq: base.lastSeq + 1,
      at: "2026-12-18T10:01:02Z",
    });
    const nextSnapshots = buildTurnSnapshots(updated.items, updated.toolCalls, {
      isBusy: updated.isBusy,
      previous: prevSnapshots,
    });

    expect(nextSnapshots).toHaveLength(2);
    expect(nextSnapshots[0]).toBe(prevSnapshots[0]);
    expect(nextSnapshots[0]!.turn).toBe(prevSnapshots[0]!.turn);
    expect(nextSnapshots[0]!.blocks).toBe(prevSnapshots[0]!.blocks);
    expect(nextSnapshots[0]!.toolCalls).toBe(prevSnapshots[0]!.toolCalls);
    expect(nextSnapshots[1]).not.toBe(prevSnapshots[1]);
    expect(nextSnapshots[1]!.toolCalls["tc-2"]?.status).toBe("completed");
  });

  it("should group leading orphan notice/assistant blocks before the first user turn without dropping them", () => {
    const transcript = buildTranscript([
      { body: { type: "notice", message: "Resumed session" }, at: "2026-12-18T10:00:00Z" },
      { body: { type: "turn_started", text: "Hello" }, at: "2026-12-18T10:00:01Z" },
    ]);

    const snapshots = buildTurnSnapshots(transcript.items, transcript.toolCalls, { isBusy: transcript.isBusy });
    expect(snapshots).toHaveLength(2);
    expect(snapshots[0]!.turn.index).toBe(0);
    expect(snapshots[0]!.blocks).toHaveLength(1);
    expect(snapshots[0]!.blocks[0]!.kind).toBe("notice");
    expect(snapshots[1]!.turn.index).toBe(1);
    expect(snapshots[1]!.turn.label).toBe("Hello");
  });
});
