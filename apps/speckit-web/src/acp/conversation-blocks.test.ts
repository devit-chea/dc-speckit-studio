import { describe, expect, it } from "vitest";
import {
  groupAssistantParts,
  replyMetadata,
  replyText,
  toConversationBlocks,
  toConversationBlocksStable,
  type AssistantPart,
} from "./conversation-blocks";
import type { TranscriptItem } from "./transcript";

const items: TranscriptItem[] = [
  { kind: "user", id: "u1", text: "plan it", at: "" },
  { kind: "thought", id: "t1", text: "thinking" },
  { kind: "agent", id: "a1", text: "Looking.", at: "2026-12-02T00:00:01Z", model: "Claude Sonnet 4.5" },
  { kind: "tools", id: "x1", toolCallIds: ["c1"] },
  {
    kind: "agent",
    id: "a2",
    text: "Done.",
    at: "2026-12-02T00:00:04Z",
    model: "Claude Opus 4.6",
    durationMs: 4200,
    stopReason: "end_turn",
  },
  { kind: "notice", id: "n1", text: "Turn cancelled.", tone: "info" },
  { kind: "user", id: "u2", text: "again", at: "" },
];

describe("toConversationBlocks", () => {
  it("should group everything the agent produced between user messages into one reply", () => {
    const blocks = toConversationBlocks(items);
    expect(blocks.map((b) => b.kind)).toEqual(["user", "assistant", "notice", "user"]);
    const reply = blocks[1];
    expect(reply?.kind === "assistant" && reply.parts.map((p) => p.id)).toEqual(["t1", "a1", "x1", "a2"]);
  });

  it("should copy only the agent's own words", () => {
    const reply = toConversationBlocks(items)[1];
    expect(reply?.kind === "assistant" && replyText(reply.parts)).toBe("Looking.\n\nDone.");
  });

  it("should extract reply timestamp from first agent part and model/duration/stopReason from latest agent part", () => {
    const reply = toConversationBlocks(items)[1];
    expect(reply?.kind === "assistant" ? replyMetadata(reply.parts) : null).toEqual({
      at: "2026-12-02T00:00:01Z",
      model: "Claude Opus 4.6",
      durationMs: 4200,
      stopReason: "end_turn",
    });
  });
});

describe("groupAssistantParts", () => {
  it("should collapse alternating thinking and tool calls into one activity segment while coalescing consecutive same-kind steps across whitespace", () => {
    const parts: AssistantPart[] = [
      { kind: "thought", id: "t1", text: "Check skills" },
      { kind: "tools", id: "x1", toolCallIds: ["c1"] },
      { kind: "agent", id: "ws1", text: "\n  \n", at: "2026-12-02T00:00:01Z" },
      { kind: "tools", id: "x2", toolCallIds: ["c1", "c2", "c3"] },
      { kind: "thought", id: "t2", text: "Search specs" },
      { kind: "agent", id: "ws2", text: "   ", at: "2026-12-02T00:00:02Z" },
      { kind: "thought", id: "t3", text: "Ready" },
      { kind: "agent", id: "a1", text: "Created and validated the feature spec.", at: "2026-12-02T00:00:05Z" },
    ];
    const segments = groupAssistantParts(parts);
    expect(segments).toEqual([
      {
        kind: "activity",
        id: "activity-t1",
        steps: [
          { kind: "thought", id: "t1", text: "Check skills" },
          { kind: "tools", id: "x1", toolCallIds: ["c1", "c2", "c3"] },
          { kind: "thought", id: "t2", text: "Search specs\n\nReady" },
        ],
      },
      { kind: "agent", id: "a1", text: "Created and validated the feature spec.", at: "2026-12-02T00:00:05Z" },
    ]);
  });

  it("should keep pending permission/question cards and mid-turn prose outside collapsed activity segments", () => {
    const parts: AssistantPart[] = [
      { kind: "thought", id: "t1", text: "Inspect" },
      { kind: "tools", id: "x1", toolCallIds: ["c1"] },
      {
        kind: "permission",
        id: "p1",
        requestId: "r1",
        toolCall: { toolCallId: "c2", title: "Run shell" },
        options: [],
        resolution: null,
      },
      { kind: "thought", id: "t2", text: "Verify" },
      {
        kind: "question",
        id: "q1",
        question: {
          questionId: "q-1",
          mode: "form",
          message: "Pick an option",
          toolCallId: "c3",
          title: null,
          description: null,
          fields: [],
          url: null,
          urlHost: null,
          isUrlSafe: false,
          elicitationId: null,
          unsupportedReason: null,
        },
        resolution: null,
      },
      { kind: "agent", id: "a1", text: "Done.", at: "2026-12-02T00:00:05Z" },
    ];
    const segments = groupAssistantParts(parts);
    expect(segments.map((s) => s.kind)).toEqual(["activity", "permission", "activity", "question", "agent"]);
  });

  it("should fold resolved questions and permissions into the surrounding activity segment without splitting it", () => {
    const parts: AssistantPart[] = [
      { kind: "thought", id: "t1", text: "Inspect" },
      { kind: "tools", id: "x1", toolCallIds: ["c1", "c-ask"] },
      {
        kind: "question",
        id: "q1",
        question: {
          questionId: "q-1",
          mode: "form",
          message: "Pick an option",
          toolCallId: "c-ask",
          title: null,
          description: null,
          fields: [],
          url: null,
          urlHost: null,
          isUrlSafe: false,
          elicitationId: null,
          unsupportedReason: null,
        },
        resolution: { outcome: "accepted", content: { choice: "a" } },
      },
      {
        kind: "permission",
        id: "p1",
        requestId: "r1",
        toolCall: { toolCallId: "c2", title: "Run shell" },
        options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
        resolution: { optionId: "allow" },
      },
      { kind: "tools", id: "x2", toolCallIds: ["c2"] },
      { kind: "thought", id: "t2", text: "Wrap up" },
      { kind: "agent", id: "a1", text: "All set.", at: "2026-12-02T00:00:05Z" },
    ];

    const segments = groupAssistantParts(parts);
    expect(segments.map((s) => s.kind)).toEqual(["activity", "agent"]);
    const activity = segments[0];
    expect(activity?.kind === "activity" && activity.steps.map((s) => s.kind)).toEqual([
      "thought",
      "tools",
      "question",
      "permission",
      "tools",
      "thought",
    ]);
  });

  it("should drop empty thoughts and empty tool groups", () => {
    const parts: AssistantPart[] = [
      { kind: "thought", id: "t1", text: "   " },
      { kind: "tools", id: "x1", toolCallIds: [] },
      { kind: "agent", id: "a1", text: "Hi", at: "2026-12-02T00:00:01Z" },
    ];
    expect(groupAssistantParts(parts).map((s) => s.kind)).toEqual(["agent"]);
  });
});

describe("toConversationBlocksStable", () => {
  it("should preserve block references for unchanged historical turns when trailing assistant item updates", () => {
    const prevItems: TranscriptItem[] = [
      { kind: "user", id: "u1", text: "first", at: "2026-12-18T00:00:00Z" },
      { kind: "agent", id: "a1", text: "reply 1", at: "2026-12-18T00:00:01Z" },
      { kind: "user", id: "u2", text: "second", at: "2026-12-18T00:00:02Z" },
      { kind: "agent", id: "a2", text: "Hel", at: "2026-12-18T00:00:03Z" },
    ];
    const prevBlocks = toConversationBlocksStable(prevItems);

    const nextItems: TranscriptItem[] = [
      prevItems[0]!,
      prevItems[1]!,
      prevItems[2]!,
      { kind: "agent", id: "a2", text: "Hello world", at: "2026-12-18T00:00:03Z" },
    ];
    const nextBlocks = toConversationBlocksStable(nextItems, prevBlocks);

    expect(nextBlocks).toHaveLength(4);
    expect(nextBlocks[0]).toBe(prevBlocks[0]);
    expect(nextBlocks[1]).toBe(prevBlocks[1]);
    expect(nextBlocks[2]).toBe(prevBlocks[2]);
    expect(nextBlocks[3]).not.toBe(prevBlocks[3]);
    expect(nextBlocks).toEqual(toConversationBlocks(nextItems));
  });
});
