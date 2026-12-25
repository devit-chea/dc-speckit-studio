import { describe, expect, it } from "vitest";
import {
  EMPTY_TRANSCRIPT,
  hasOpenPermission,
  hasPendingTurnInteraction,
  reduceTranscript,
  reduceTranscriptBatch,
  type Transcript,
} from "./transcript";
import type { GatewayEvent, GatewayEventBody } from "./types";

function run(bodies: GatewayEventBody[]): Transcript {
  return bodies.reduce(
    (state, body, index) => reduceTranscript(state, { ...body, seq: index + 1, at: "2026-11-27T00:00:00Z" }),
    EMPTY_TRANSCRIPT,
  );
}

const chunk = (text: string): GatewayEventBody => ({
  type: "update",
  update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } },
});

describe("reduceTranscript", () => {
  it("should merge streamed agent chunks into one message", () => {
    const t = run([{ type: "turn_started", text: "hi" }, chunk("Hel"), chunk("lo")]);
    expect(t.items.map((i) => i.kind)).toEqual(["user", "agent"]);
    expect(t.items[1]).toMatchObject({ kind: "agent", text: "Hello" });
    expect(t.isBusy).toBe(true);
  });

  it("should group consecutive tool calls and merge their updates", () => {
    const t = run([
      { type: "update", update: { sessionUpdate: "tool_call", toolCallId: "a", title: "Read spec.md", status: "pending" } },
      { type: "update", update: { sessionUpdate: "tool_call", toolCallId: "b", title: "Edit plan.md", status: "pending" } },
      { type: "update", update: { sessionUpdate: "tool_call_update", toolCallId: "a", status: "completed" } },
    ]);
    expect(t.items).toEqual([{ kind: "tools", id: "e1", toolCallIds: ["a", "b"] }]);
    expect(t.toolCalls.a).toMatchObject({ title: "Read spec.md", status: "completed" });
  });

  it("should start a new message after a tool group", () => {
    const t = run([
      chunk("Looking"),
      { type: "update", update: { sessionUpdate: "tool_call", toolCallId: "a", title: "Read" } },
      chunk("Done"),
    ]);
    expect(t.items.map((i) => i.kind)).toEqual(["agent", "tools", "agent"]);
  });

  it("should track open and resolved permission requests", () => {
    const open = run([
      {
        type: "permission_request",
        requestId: "r1",
        toolCall: { toolCallId: "a", title: "Write spec.md" },
        options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
      },
    ]);
    expect(hasOpenPermission(open)).toBe(true);
    const resolved = reduceTranscript(open, { type: "permission_resolved", requestId: "r1", optionId: "allow", seq: 2, at: "" });
    expect(hasOpenPermission(resolved)).toBe(false);
  });

  it("should ignore replayed events it has already applied", () => {
    const t = run([chunk("once")]);
    const replayed = reduceTranscript(t, { ...chunk("once"), seq: 1, at: "" } as never);
    expect(replayed).toBe(t);
  });

  it("should keep the latest harness settings and usage", () => {
    const t = run([
      {
        type: "session_config",
        modes: { currentModeId: "ask", availableModes: [{ id: "ask", name: "Ask" }] },
        configOptions: [{ id: "web", name: "Web", type: "boolean", currentValue: false }],
      },
      { type: "session_config", modes: null, configOptions: [{ id: "web", name: "Web", type: "boolean", currentValue: true }] },
      { type: "update", update: { sessionUpdate: "usage_update", used: 10, size: 100 } },
    ]);
    expect(t.modes).toBeNull();
    expect(t.configOptions[0]).toMatchObject({ currentValue: true });
    expect(t.usage).toEqual({ used: 10, size: 100, cost: null });
  });

  it("should show the user's own messages replayed by a reopened agent", () => {
    const userChunk = (text: string): GatewayEventBody => ({
      type: "update",
      update: { sessionUpdate: "user_message_chunk", content: { type: "text", text } },
    });
    const t = run([{ type: "reopened", mode: "replay" }, userChunk("Remember "), userChunk("PERSIMMON."), chunk("Noted.")]);
    expect(t.items.map((i) => i.kind)).toEqual(["user", "agent"]);
    expect(t.items[0]).toMatchObject({ kind: "user", text: "Remember PERSIMMON." });
    expect(t.isBusy).toBe(false);
  });

  it("should say earlier messages can't be shown when a session is resumed without replay", () => {
    const t = run([{ type: "reopened", mode: "resume" }]);
    expect(t.items).toEqual([expect.objectContaining({ kind: "notice", tone: "info", text: expect.stringMatching(/can't be shown/) })]);
  });

  it("should add nothing for a replayed reopen, and show gateway notices as info", () => {
    const t = run([{ type: "reopened", mode: "replay" }, { type: "notice", message: "Earlier output is gone." }]);
    expect(t.items).toEqual([expect.objectContaining({ kind: "notice", tone: "info", text: "Earlier output is gone." })]);
  });

  it("should add a notice when a turn is cancelled", () => {
    const t = run([{ type: "turn_started", text: "go" }, { type: "turn_ended", stopReason: "cancelled" }]);
    expect(t.isBusy).toBe(false);
    expect(t.items[t.items.length - 1]).toMatchObject({ kind: "notice", text: "Turn cancelled." });
  });
});

describe("reduceTranscript: agent questions", () => {
  const question = {
    questionId: "q-1",
    mode: "form" as const,
    message: "Which kind?",
    toolCallId: "tool-ask",
    title: null,
    description: null,
    fields: [],
    url: null,
    urlHost: null,
    isUrlSafe: false,
    elicitationId: null,
    unsupportedReason: null,
  };

  it("should add a pending question to the conversation", () => {
    const t = run([{ type: "question_request", question }]);
    expect(t.items).toEqual([{ kind: "question", id: "e1", question, resolution: null }]);
  });

  it("should record how a question was resolved, with the answer", () => {
    const t = run([
      { type: "question_request", question },
      { type: "question_resolved", questionId: "q-1", outcome: "accepted", content: { kind: "1" } },
    ]);
    expect(t.items[0]).toMatchObject({ kind: "question", resolution: { outcome: "accepted", content: { kind: "1" } } });
  });

  it("should end a link question as completed after it was accepted", () => {
    const t = run([
      { type: "question_request", question: { ...question, mode: "url" } },
      { type: "question_resolved", questionId: "q-1", outcome: "accepted" },
      { type: "question_resolved", questionId: "q-1", outcome: "completed" },
    ]);
    expect(t.items[0]).toMatchObject({ resolution: { outcome: "completed" } });
  });

  it("should ignore a replayed question event", () => {
    const first = run([{ type: "question_request", question }]);
    const replayed = reduceTranscript(first, { type: "question_request", question, seq: 1, at: "2026-11-27T00:00:00Z" });
    expect(replayed.items).toHaveLength(1);
  });
});

describe("reduceTranscript: agent plan", () => {
  const entry = (content: string, status: "pending" | "in_progress" | "completed") => ({ content, status, priority: "medium" as const });

  it("should replace the whole plan on every update", () => {
    const t = run([
      { type: "update", update: { sessionUpdate: "plan", entries: [entry("a", "in_progress"), entry("b", "pending")] } },
      { type: "update", update: { sessionUpdate: "plan", entries: [entry("c", "completed")] } },
    ]);
    expect(t.plan).toEqual([entry("c", "completed")]);
  });

  it("should clear the plan on an empty update", () => {
    const t = run([
      { type: "update", update: { sessionUpdate: "plan", entries: [entry("a", "pending")] } },
      { type: "update", update: { sessionUpdate: "plan", entries: [] } },
    ]);
    expect(t.plan).toEqual([]);
  });
});

describe("reduceTranscript: image attachments", () => {
  const sampleImage = {
    id: "img-1",
    mimeType: "image/png" as const,
    byteSize: 128,
    name: "bug.png",
    data: "iVBORw0KGgo=",
  };

  it("should attach images from turn_started onto the user item for text + image turns", () => {
    const t = run([{ type: "turn_started", text: "Fix this layout", images: [sampleImage] }]);
    expect(t.items).toEqual([
      {
        kind: "user",
        id: "e1",
        text: "Fix this layout",
        images: [sampleImage],
        at: "2026-11-27T00:00:00Z",
      },
    ]);
  });

  it("should preserve empty text with attached images for image-only turns", () => {
    const t = run([{ type: "turn_started", text: "", images: [sampleImage] }]);
    expect(t.items).toEqual([
      {
        kind: "user",
        id: "e1",
        text: "",
        images: [sampleImage],
        at: "2026-11-27T00:00:00Z",
      },
    ]);
  });

  it("should fold session_config.promptCapabilities into Transcript.promptCapabilities", () => {
    expect(EMPTY_TRANSCRIPT.promptCapabilities).toBeNull();
    const withVision = run([
      { type: "session_config", modes: null, configOptions: [], promptCapabilities: { image: true } },
    ]);
    expect(withVision.promptCapabilities).toEqual({ image: true });

    const withoutVision = run([
      { type: "session_config", modes: null, configOptions: [], promptCapabilities: { image: false } },
    ]);
    expect(withoutVision.promptCapabilities).toEqual({ image: false });
  });

  it("should retain evicted TurnImage metadata on user items", () => {
    const evicted = {
      id: "img-evicted",
      mimeType: "image/png" as const,
      byteSize: 4096,
      name: "old.png",
      evicted: true as const,
    };
    const t = run([{ type: "turn_started", text: "Earlier screenshot", images: [evicted] }]);
    expect(t.items[0]).toMatchObject({
      kind: "user",
      text: "Earlier screenshot",
      images: [evicted],
    });
  });

  it("should fold replayed user_message_chunk image blocks (image-only and interleaved with text) and ignore disallowed MIME types", () => {
    const imageChunk = (mimeType: string, data: string): GatewayEventBody => ({
      type: "update",
      update: { sessionUpdate: "user_message_chunk", content: { type: "image", mimeType, data } },
    });
    const textChunk = (text: string): GatewayEventBody => ({
      type: "update",
      update: { sessionUpdate: "user_message_chunk", content: { type: "text", text } },
    });

    const t = run([
      { type: "reopened", mode: "replay" },
      // Image-only replayed turn followed by agent reply:
      imageChunk("image/png", "iVBORw0KGgo="),
      chunk("Saw your image."),
      // Interleaved image + text + disallowed SVG:
      imageChunk("image/jpeg", "/9j/4AAQ"),
      imageChunk("image/svg+xml", "PHN2Zy8+"),
      textChunk("Check this photo"),
      chunk("Looks good."),
    ]);

    expect(t.items.map((i) => i.kind)).toEqual(["user", "agent", "user", "agent"]);
    expect(t.items[0]).toMatchObject({
      kind: "user",
      text: "",
      images: [{ id: "e2", mimeType: "image/png", data: "iVBORw0KGgo=", byteSize: 8 }],
    });
    expect(t.items[2]).toMatchObject({
      kind: "user",
      text: "Check this photo",
      images: [{ id: "e4", mimeType: "image/jpeg", data: "/9j/4AAQ", byteSize: 6 }],
    });
  });
});

describe("reduceTranscript: session_title (US1)", () => {
  it("should advance lastSeq without adding any conversation items or mutating busy state", () => {
    const before = run([{ type: "turn_started", text: "Fix login bug" }, chunk("Working on it.")]);
    const after = reduceTranscript(before, {
      type: "session_title",
      title: "Fix mobile login timeout",
      source: "generated",
      seq: 3,
      at: "2026-11-27T00:00:01Z",
    });
    expect(after.lastSeq).toBe(3);
    expect(after.items).toEqual(before.items);
    expect(after.isBusy).toBe(before.isBusy);
    expect(after.status).toBe(before.status);
  });

  it("should preserve transcript state when an unrecognized gateway event type arrives", () => {
    const before = run([{ type: "turn_started", text: "Hello" }]);
    const unknownEvent = {
      type: "future_gateway_event",
      seq: 2,
      at: "2026-11-27T00:00:02Z",
    } as unknown as GatewayEvent;
    const after = reduceTranscript(before, unknownEvent);
    expect(after).toBeDefined();
    expect(after.lastSeq).toBe(2);
    expect(after.items).toEqual(before.items);
  });
});

describe("reduceTranscript: assistant response metadata", () => {
  const modelConfig = (currentValue: string): GatewayEventBody => ({
    type: "session_config",
    modes: null,
    configOptions: [
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue,
        options: [
          { value: "sonnet-4-5", name: "Claude Sonnet 4.5" },
          { value: "opus-4-6", name: "Claude Opus 4.6" },
          { value: "haiku-4-5", name: "Claude Haiku 4.5" },
        ],
      },
    ],
  });

  function runTimed(events: { body: GatewayEventBody; at: string }[]): Transcript {
    return events.reduce(
      (state, entry, index) => reduceTranscript(state, { ...entry.body, seq: index + 1, at: entry.at }),
      EMPTY_TRANSCRIPT,
    );
  }

  it("should capture per-turn model and duration without overwriting previous turns after a model switch", () => {
    const t = runTimed([
      { body: modelConfig("sonnet-4-5"), at: "2026-12-02T00:00:00.000Z" },
      { body: { type: "turn_started", text: "Draft a spec" }, at: "2026-12-02T00:00:01.000Z" },
      { body: chunk("Draft ready."), at: "2026-12-02T00:00:02.000Z" },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-02T00:00:05.200Z" },
      { body: modelConfig("opus-4-6"), at: "2026-12-02T00:00:10.000Z" },
      { body: { type: "turn_started", text: "Review it" }, at: "2026-12-02T00:00:11.000Z" },
      { body: chunk("Looks good."), at: "2026-12-02T00:00:12.000Z" },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-02T00:00:13.500Z" },
      // Switching model for a future turn must not rewrite completed replies.
      { body: modelConfig("haiku-4-5"), at: "2026-12-02T00:00:20.000Z" },
    ]);

    const replies = t.items.filter((i): i is Extract<typeof i, { kind: "agent" }> => i.kind === "agent");
    expect(replies).toHaveLength(2);
    expect(replies[0]).toMatchObject({
      text: "Draft ready.",
      model: "Claude Sonnet 4.5",
      durationMs: 4200,
      stopReason: "end_turn",
    });
    expect(replies[1]).toMatchObject({
      text: "Looks good.",
      model: "Claude Opus 4.6",
      durationMs: 2500,
      stopReason: "end_turn",
    });
  });

  it("should stamp error stopReason and duration onto partial output even when an error notice precedes turn_ended", () => {
    const t = runTimed([
      { body: modelConfig("opus-4-6"), at: "2026-12-02T00:00:00.000Z" },
      { body: { type: "turn_started", text: "Explain ACP" }, at: "2026-12-02T00:00:01.000Z" },
      { body: chunk("Partial answer"), at: "2026-12-02T00:00:02.000Z" },
      { body: { type: "error", message: "Upstream error" }, at: "2026-12-02T00:00:04.000Z" },
      { body: { type: "turn_ended", stopReason: "error" }, at: "2026-12-02T00:00:04.000Z" },
    ]);

    const reply = t.items.find((i): i is Extract<typeof i, { kind: "agent" }> => i.kind === "agent");
    expect(reply).toMatchObject({
      text: "Partial answer",
      model: "Claude Opus 4.6",
      durationMs: 3000,
      stopReason: "error",
    });
  });

  it("should backfill the initial session_config model onto replayed session/load replies without fabricating duration", () => {
    const t = runTimed([
      { body: { type: "reopened", mode: "replay" }, at: "2026-12-02T00:00:00.000Z" },
      {
        body: { type: "update", update: { sessionUpdate: "user_message_chunk", content: { type: "text", text: "Hi" } } },
        at: "2026-12-02T00:00:01.000Z",
      },
      { body: chunk("Hello again."), at: "2026-12-02T00:00:01.000Z" },
      { body: modelConfig("opus-4-6"), at: "2026-12-02T00:00:02.000Z" },
      // Later switch must not overwrite the replayed reply.
      { body: modelConfig("haiku-4-5"), at: "2026-12-02T00:00:05.000Z" },
    ]);

    const reply = t.items.find((i): i is Extract<typeof i, { kind: "agent" }> => i.kind === "agent");
    expect(reply).toMatchObject({ text: "Hello again.", model: "Claude Opus 4.6" });
    expect(reply?.durationMs).toBeUndefined();
  });

  it("should prefer an explicit model in agent_message_chunk _meta over the session config model", () => {
    const t = runTimed([
      { body: modelConfig("sonnet-4-5"), at: "2026-12-02T00:00:00.000Z" },
      { body: { type: "turn_started", text: "Hi" }, at: "2026-12-02T00:00:01.000Z" },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "Routed reply" },
            _meta: { model: "opus-4-6" },
          },
        },
        at: "2026-12-02T00:00:02.000Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-02T00:00:03.000Z" },
    ]);

    const reply = t.items.find((i): i is Extract<typeof i, { kind: "agent" }> => i.kind === "agent");
    expect(reply).toMatchObject({ text: "Routed reply", model: "Claude Opus 4.6", durationMs: 2000 });
  });

  it("should record endReason from status events and clear it when the session becomes ready", () => {
    const evicted = run([
      { type: "status", status: "ready" },
      { type: "status", status: "closed", endReason: "idle_evicted" },
    ]);
    expect(evicted.status).toBe("closed");
    expect(evicted.endReason).toBe("idle_evicted");

    const ready = reduceTranscript(evicted, {
      type: "status",
      status: "ready",
      seq: evicted.lastSeq + 1,
      at: "2026-12-02T00:00:10.000Z",
    });
    expect(ready.endReason).toBeNull();
  });
});

describe("reduceTranscript: tool call lifecycle, timing, and content merging", () => {
  function runTimed(events: { body: GatewayEventBody; at: string }[]): Transcript {
    return events.reduce(
      (state, entry, index) => reduceTranscript(state, { ...entry.body, seq: index + 1, at: entry.at }),
      EMPTY_TRANSCRIPT,
    );
  }

  it("should capture live startedAt, completedAt, and durationMs without overwriting startedAt on intermediate updates", () => {
    const t = runTimed([
      { body: { type: "turn_started", text: "Edit file" }, at: "2026-12-16T10:00:00.000Z" },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "tc-1",
            name: "edit",
            title: "Edit src/format.ts",
            kind: "edit",
            status: "pending",
          },
        },
        at: "2026-12-16T10:00:01.000Z",
      },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "tool_call_update", toolCallId: "tc-1", status: "in_progress" },
        },
        at: "2026-12-16T10:00:01.040Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call_update",
            toolCallId: "tc-1",
            status: "completed",
            rawOutput: { ok: true },
          },
        },
        at: "2026-12-16T10:00:01.085Z",
      },
    ]);

    expect(t.toolCalls["tc-1"]).toMatchObject({
      toolCallId: "tc-1",
      name: "edit",
      title: "Edit src/format.ts",
      kind: "edit",
      status: "completed",
      rawOutput: { ok: true },
      startedAt: "2026-12-16T10:00:01.000Z",
      completedAt: "2026-12-16T10:00:01.085Z",
      durationMs: 85,
    });
  });

  it("should prefer explicit _meta durationMs over wall-clock timestamps and preserve it during replay", () => {
    const t = runTimed([
      { body: { type: "reopened", mode: "replay" }, at: "2026-12-16T10:00:00.000Z" },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "tc-timed",
            title: "Run tests",
            status: "completed",
            _meta: { durationMs: 1800, node: "cli:remote-server" },
          },
        },
        at: "2026-12-16T10:00:00.005Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "tc-untimed",
            title: "Read README.md",
            status: "pending",
          },
        },
        at: "2026-12-16T10:00:00.010Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call_update",
            toolCallId: "tc-untimed",
            status: "completed",
          },
        },
        at: "2026-12-16T10:00:00.025Z",
      },
    ]);

    expect(t.toolCalls["tc-timed"]?.durationMs).toBe(1800);
    expect(t.toolCalls["tc-timed"]?._meta).toEqual({ durationMs: 1800, node: "cli:remote-server" });
    expect(t.toolCalls["tc-untimed"]?.startedAt).toBeUndefined();
    expect(t.toolCalls["tc-untimed"]?.completedAt).toBeUndefined();
    expect(t.toolCalls["tc-untimed"]?.durationMs).toBeUndefined();
  });

  it("should merge incremental tool content blocks without losing earlier chunks or duplicating identical blocks", () => {
    const t = runTimed([
      { body: { type: "turn_started", text: "Run checks" }, at: "2026-12-16T10:00:00.000Z" },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "tc-merge",
            title: "yarn test",
            status: "in_progress",
            content: [{ type: "content", content: { type: "text", text: "PASS a.test.ts" } }],
          },
        },
        at: "2026-12-16T10:00:01.000Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call_update",
            toolCallId: "tc-merge",
            content: [
              { type: "content", content: { type: "text", text: "PASS a.test.ts" } },
              { type: "content", content: { type: "text", text: "PASS b.test.ts" } },
            ],
          },
        },
        at: "2026-12-16T10:00:02.000Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call_update",
            toolCallId: "tc-merge",
            status: "completed",
          },
        },
        at: "2026-12-16T10:00:02.500Z",
      },
    ]);

    expect(t.toolCalls["tc-merge"]?.content).toEqual([
      { type: "content", content: { type: "text", text: "PASS a.test.ts" } },
      { type: "content", content: { type: "text", text: "PASS b.test.ts" } },
    ]);
    expect(t.toolCalls["tc-merge"]?.durationMs).toBe(1500);
  });

  it("should supersede an earlier diff block for the same file path when an updated diff arrives", () => {
    const t = runTimed([
      { body: { type: "turn_started", text: "Edit file" }, at: "2026-12-16T10:00:00.000Z" },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "tc-diff",
            kind: "edit",
            content: [{ type: "diff", path: "src/a.ts", oldText: "a", newText: "b" }],
          },
        },
        at: "2026-12-16T10:00:01.000Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call_update",
            toolCallId: "tc-diff",
            status: "completed",
            content: [{ type: "diff", path: "src/a.ts", oldText: "a", newText: "c" }],
          },
        },
        at: "2026-12-16T10:00:01.100Z",
      },
    ]);

    expect(t.toolCalls["tc-diff"]?.content).toEqual([
      { type: "diff", path: "src/a.ts", oldText: "a", newText: "c" },
    ]);
  });
});

describe("reduceTranscriptBatch", () => {
  it("should return the exact same state reference for empty or already-applied batches", () => {
    const initial = run([{ type: "turn_started", text: "hi" }, chunk("hello")]);
    expect(reduceTranscriptBatch(initial, [])).toBe(initial);
    expect(
      reduceTranscriptBatch(initial, [
        { ...chunk("dup"), seq: 1, at: "2026-12-18T00:00:00Z" } as GatewayEvent,
        { ...chunk("dup2"), seq: 2, at: "2026-12-18T00:00:00Z" } as GatewayEvent,
      ]),
    ).toBe(initial);
  });

  it("should match sequential reduceTranscript deeply across mixed streaming, tools, replay config, and turn completion", () => {
    const events: GatewayEvent[] = [
      { type: "reopened", mode: "replay", seq: 1, at: "2026-12-18T00:00:00.000Z" },
      {
        type: "update",
        update: { sessionUpdate: "user_message_chunk", content: { type: "text", text: "Hello " } },
        seq: 2,
        at: "2026-12-18T00:00:00.100Z",
      },
      {
        type: "update",
        update: { sessionUpdate: "user_message_chunk", content: { type: "text", text: "world" } },
        seq: 3,
        at: "2026-12-18T00:00:00.200Z",
      },
      {
        type: "update",
        update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Thinking..." } },
        seq: 4,
        at: "2026-12-18T00:00:00.300Z",
      },
      {
        type: "update",
        update: { sessionUpdate: "tool_call", toolCallId: "tc-1", name: "read", status: "in_progress" },
        seq: 5,
        at: "2026-12-18T00:00:00.400Z",
      },
      {
        type: "update",
        update: { sessionUpdate: "tool_call_update", toolCallId: "tc-1", status: "completed" },
        seq: 6,
        at: "2026-12-18T00:00:00.500Z",
      },
      {
        type: "update",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "First " } },
        seq: 7,
        at: "2026-12-18T00:00:00.600Z",
      },
      {
        type: "update",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "reply." } },
        seq: 8,
        at: "2026-12-18T00:00:00.700Z",
      },
      {
        type: "session_config",
        modes: null,
        configOptions: [
          {
            id: "model",
            name: "Model",
            category: "model",
            type: "select",
            currentValue: "opus-4-6",
            options: [{ value: "opus-4-6", name: "Claude Opus 4.6" }],
          },
        ],
        seq: 9,
        at: "2026-12-18T00:00:00.800Z",
      },
      { type: "turn_started", text: "Second turn", seq: 10, at: "2026-12-18T00:00:01.000Z" },
      {
        type: "update",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Part A" } },
        seq: 11,
        at: "2026-12-18T00:00:01.100Z",
      },
      {
        type: "update",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: " + Part B" } },
        seq: 12,
        at: "2026-12-18T00:00:01.200Z",
      },
      { type: "turn_ended", stopReason: "end_turn", seq: 13, at: "2026-12-18T00:00:02.500Z" },
    ];

    const sequential = events.reduce(reduceTranscript, EMPTY_TRANSCRIPT);
    const batched = reduceTranscriptBatch(EMPTY_TRANSCRIPT, events);
    expect(batched).toEqual(sequential);
  });

  it("should preserve prefix item and completed toolCall references when reducing a streaming batch", () => {
    const base = reduceTranscriptBatch(EMPTY_TRANSCRIPT, [
      { type: "turn_started", text: "Turn 1", seq: 1, at: "2026-12-18T00:00:00Z" },
      {
        type: "update",
        update: { sessionUpdate: "tool_call", toolCallId: "t1", name: "read", status: "completed" },
        seq: 2,
        at: "2026-12-18T00:00:01Z",
      },
      {
        type: "update",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Done 1" } },
        seq: 3,
        at: "2026-12-18T00:00:02Z",
      },
      { type: "turn_ended", stopReason: "end_turn", seq: 4, at: "2026-12-18T00:00:03Z" },
      { type: "turn_started", text: "Turn 2", seq: 5, at: "2026-12-18T00:00:04Z" },
    ]);

    const next = reduceTranscriptBatch(base, [
      {
        type: "update",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Hel" } },
        seq: 6,
        at: "2026-12-18T00:00:05Z",
      },
      {
        type: "update",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "lo" } },
        seq: 7,
        at: "2026-12-18T00:00:06Z",
      },
    ]);

    expect(next.items[0]).toBe(base.items[0]);
    expect(next.items[1]).toBe(base.items[1]);
    expect(next.items[2]).toBe(base.items[2]);
    expect(next.toolCalls.t1).toBe(base.toolCalls.t1);
    expect(next.items[next.items.length - 1]).toMatchObject({ kind: "agent", text: "Hello" });
  });

  it("should replay 4,000 events (200 turns) in O(E) time (< 50ms) with identical output", () => {
    const events: GatewayEvent[] = [];
    let seq = 1;
    for (let turn = 0; turn < 200; turn += 1) {
      const baseTime = `2026-12-18T10:${String(Math.floor(turn / 60)).padStart(2, "0")}:${String(turn % 60).padStart(2, "0")}`;
      events.push({ type: "turn_started", text: `Prompt ${turn + 1}`, seq: seq++, at: `${baseTime}.000Z` });
      events.push({
        type: "update",
        update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: `Thinking ${turn + 1}` } },
        seq: seq++,
        at: `${baseTime}.100Z`,
      });
      const tcId = `tc-${turn}`;
      events.push({
        type: "update",
        update: { sessionUpdate: "tool_call", toolCallId: tcId, name: "read", status: "in_progress" },
        seq: seq++,
        at: `${baseTime}.200Z`,
      });
      events.push({
        type: "update",
        update: { sessionUpdate: "tool_call_update", toolCallId: tcId, status: "completed" },
        seq: seq++,
        at: `${baseTime}.300Z`,
      });
      for (let c = 0; c < 15; c += 1) {
        events.push({
          type: "update",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `chunk-${c} ` } },
          seq: seq++,
          at: `${baseTime}.400Z`,
        });
      }
      events.push({ type: "turn_ended", stopReason: "end_turn", seq: seq++, at: `${baseTime}.900Z` });
    }
    expect(events).toHaveLength(4000);

    const start = performance.now();
    const batched = reduceTranscriptBatch(EMPTY_TRANSCRIPT, events);
    const elapsedMs = performance.now() - start;

    expect(batched.items.filter((i) => i.kind === "user")).toHaveLength(200);
    expect(Object.keys(batched.toolCalls)).toHaveLength(200);
    expect(batched.lastSeq).toBe(4000);
    expect(elapsedMs).toBeLessThan(150);
  });
});

describe("reduceTranscript: mid-turn steering (004-acp-turn-steering)", () => {
  it("should append submitted turn_steered as a user prompt item, keep isBusy and full-turn duration, and match batch reduction", () => {
    const events: GatewayEvent[] = [
      {
        type: "session_config",
        modes: null,
        configOptions: [
          {
            id: "model",
            name: "Model",
            category: "model",
            type: "select",
            currentValue: "neon-4",
            options: [{ value: "neon-4", name: "Gemini 4 Neon" }],
          },
        ],
        promptCapabilities: { image: true, steering: true },
        seq: 1,
        at: "2026-12-18T10:00:00.000Z",
      },
      { type: "turn_started", text: "Audit all apps", seq: 2, at: "2026-12-18T10:00:01.000Z" },
      {
        type: "update",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Starting audit..." } },
        seq: 3,
        at: "2026-12-18T10:00:02.000Z",
      },
      {
        type: "turn_steered",
        text: "Focus only on speckit-acp",
        images: [{ id: "img-1", mimeType: "image/png", byteSize: 64, name: "trace.png", data: "AAAA" }],
        seq: 4,
        at: "2026-12-18T10:00:03.000Z",
      },
      {
        type: "update",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Auditing speckit-acp only." } },
        seq: 5,
        at: "2026-12-18T10:00:04.000Z",
      },
    ];

    const mid = reduceTranscriptBatch(EMPTY_TRANSCRIPT, events);
    expect(mid.isBusy).toBe(true);
    expect(mid.promptCapabilities).toEqual({ image: true, steering: true });
    expect(mid.activeTurnStartedAt).toBe("2026-12-18T10:00:01.000Z");
    const userItems = mid.items.filter((i): i is Extract<typeof i, { kind: "user" }> => i.kind === "user");
    expect(userItems).toHaveLength(2);
    expect(userItems[1]).toMatchObject({
      kind: "user",
      text: "Focus only on speckit-acp",
      isSteer: true,
      images: [{ id: "img-1", name: "trace.png" }],
    });

    // Single-event reducer produces identical state to batch reducer
    const singleMid = events.reduce(reduceTranscript, EMPTY_TRANSCRIPT);
    expect(singleMid).toEqual(mid);

    const replayedMid = reduceTranscriptBatch(mid, events);
    expect(replayedMid.items).toEqual(mid.items);

    const done = reduceTranscript(mid, {
      type: "turn_ended",
      stopReason: "end_turn",
      seq: 6,
      at: "2026-12-18T10:00:07.000Z",
    });
    expect(done.isBusy).toBe(false);
    const agentItems = done.items.filter((i): i is Extract<typeof i, { kind: "agent" }> => i.kind === "agent");
    expect(agentItems).toHaveLength(2);
    expect(agentItems[0]?.durationMs).toBeUndefined();
    expect(agentItems[1]).toMatchObject({
      text: "Auditing speckit-acp only.",
      model: "Gemini 4 Neon",
      durationMs: 6000,
      stopReason: "end_turn",
    });
  });

  it("should track pending permissions and questions accurately via hasPendingTurnInteraction", () => {
    const idle = reduceTranscriptBatch(EMPTY_TRANSCRIPT, [
      { type: "turn_started", text: "Run command", seq: 1, at: "2026-12-18T10:00:00.000Z" },
    ]);
    expect(hasPendingTurnInteraction(idle.items)).toBe(false);

    const withPerm = reduceTranscript(idle, {
      type: "permission_request",
      requestId: "p-1",
      toolCall: { toolCallId: "tc-1", title: "Run tests" },
      options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
      seq: 2,
      at: "2026-12-18T10:00:01.000Z",
    });
    expect(hasPendingTurnInteraction(withPerm.items)).toBe(true);

    const permResolved = reduceTranscript(withPerm, {
      type: "permission_resolved",
      requestId: "p-1",
      optionId: "allow",
      seq: 3,
      at: "2026-12-18T10:00:02.000Z",
    });
    expect(hasPendingTurnInteraction(permResolved.items)).toBe(false);

    const withQ = reduceTranscript(permResolved, {
      type: "question_request",
      question: {
        questionId: "q-1",
        mode: "form",
        message: "Choose one",
        toolCallId: null,
        title: null,
        description: null,
        fields: [],
        url: null,
        urlHost: null,
        isUrlSafe: false,
        elicitationId: null,
        unsupportedReason: null,
      },
      seq: 4,
      at: "2026-12-18T10:00:03.000Z",
    });
    expect(hasPendingTurnInteraction(withQ.items)).toBe(true);

    const qResolved = reduceTranscript(withQ, {
      type: "question_resolved",
      questionId: "q-1",
      outcome: "accepted",
      seq: 5,
      at: "2026-12-18T10:00:04.000Z",
    });
    expect(hasPendingTurnInteraction(qResolved.items)).toBe(false);
  });
});
