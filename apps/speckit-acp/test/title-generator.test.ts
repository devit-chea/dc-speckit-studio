import { describe, expect, it } from "vitest";
import type { AgentSpec } from "../src/agents.js";
import type { AgentConnector, AgentLink } from "../src/session.js";
import {
  MAX_CONCURRENT_TITLE_JOBS,
  TITLE_COLLECT_MAX_BYTES,
  TITLE_DELETE_CLEANUP_TIMEOUT_MS,
  TitleGenerator,
} from "../src/title-generator.js";
// @ts-expect-error - plain .mjs fixture without type declarations
import { ALL_CAPABILITIES, createFakeAgent } from "./fixtures/fake-agent.mjs";

const FAKE_SPEC: AgentSpec = { id: "fake", label: "Fake", description: "", command: "fake", args: [] };

function makeCounters() {
  return {
    spawns: 0,
    titleSpawns: 0,
    titlePrompts: [] as string[],
    deletes: 0,
    titleDeletes: 0,
    cancels: 0,
    permissionOutcomes: [] as string[],
    elicitationOutcomes: [] as string[],
    mcpServerCounts: [] as number[],
    clientCapabilities: [] as unknown[],
  };
}

describe("TitleGenerator", () => {
  it("should export bounded constants matching data-model.md §1", () => {
    expect(TITLE_COLLECT_MAX_BYTES).toBe(4_096);
    expect(TITLE_DELETE_CLEANUP_TIMEOUT_MS).toBe(2_000);
    expect(MAX_CONCURRENT_TITLE_JOBS).toBe(2);
  });

  it("should run an isolated ephemeral session with empty capabilities/MCP, delete it, dispose it, and log without raw prompt text", async () => {
    const counters = makeCounters();
    let disposed = 0;
    const logs: { message: string; details: Record<string, unknown> }[] = [];

    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({ titleResponse: '"Fix OAuth refresh race."', counters }),
      dispose: () => {
        disposed += 1;
      },
    });

    const generator = new TitleGenerator({
      connector,
      defaultDelayMs: 0,
      defaultTimeoutMs: 5_000,
      log: (message, details) => logs.push({ message, details }),
    });

    const secretPrompt = "TOP_SECRET_PROMPT_CONTENT_12345 investigate OAuth refresh race";
    const result = await generator.generateNow({
      sessionId: "sess-1",
      spec: FAKE_SPEC,
      cwd: "/tmp/demo",
      turns: [{ text: secretPrompt }],
      reason: "initial",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.title).toBe("Fix OAuth refresh race");
    }
    expect(counters.titleSpawns).toBe(1);
    expect(counters.titleDeletes).toBe(1);
    expect(counters.mcpServerCounts).toEqual([0]);
    expect(counters.clientCapabilities).toHaveLength(1);
    const caps = counters.clientCapabilities[0] as Record<string, unknown>;
    expect(caps.elicitation).toBeUndefined();
    expect(caps.terminal).toBeFalsy();
    expect(caps.fs).toEqual({ readTextFile: false, writeTextFile: false });
    expect(disposed).toBe(1);
    expect(generator.hasActiveJob("sess-1")).toBe(false);

    // Structured log must record metadata only and never contain raw prompt or title text
    expect(logs.length).toBeGreaterThanOrEqual(1);
    const serializedLogs = JSON.stringify(logs);
    expect(serializedLogs).not.toContain(secretPrompt);
    expect(serializedLogs).not.toContain("TOP_SECRET_PROMPT_CONTENT_12345");
    expect(serializedLogs).not.toContain("Fix OAuth refresh race");
    expect(logs[0]?.details).toMatchObject({
      sessionId: "sess-1",
      agentId: "fake",
      reason: "initial",
      outcome: "ok",
      sandboxed: false,
    });
  });

  it("should auto-cancel permission and elicitation requests from the ephemeral helper", async () => {
    const counters = makeCounters();
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({
        titleResponse: "Safe generated title",
        titleRequestPermission: true,
        titleRequestElicitation: true,
        counters,
      }),
      dispose: () => {},
    });

    const generator = new TitleGenerator({ connector, defaultDelayMs: 0, defaultTimeoutMs: 5_000 });
    const result = await generator.generateNow({
      sessionId: "sess-perm",
      spec: FAKE_SPEC,
      cwd: "/tmp/demo",
      turns: [{ text: "Audit permissions" }],
      reason: "initial",
    });

    expect(result.ok).toBe(true);
    expect(counters.permissionOutcomes).toEqual(["cancelled"]);
    expect(counters.elicitationOutcomes).toEqual(["cancel"]);
  });

  it("should enforce hard timeout and unconditionally dispose the helper connection", async () => {
    let disposed = 0;
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({ titleTimeout: true }),
      dispose: () => {
        disposed += 1;
      },
    });

    const generator = new TitleGenerator({ connector, defaultDelayMs: 0, defaultTimeoutMs: 80 });
    const result = await generator.generateNow({
      sessionId: "sess-timeout",
      spec: FAKE_SPEC,
      cwd: "/tmp/demo",
      turns: [{ text: "Slow prompt" }],
      reason: "initial",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("timeout");
    expect(disposed).toBe(1);
    expect(generator.hasActiveJob("sess-timeout")).toBe(false);
  });

  it("should cap buffered output to 4 KiB and reject oversized chatter cleanly", async () => {
    let disposed = 0;
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({ titleChunkSpamBytes: 16_384 }),
      dispose: () => {
        disposed += 1;
      },
    });

    const generator = new TitleGenerator({ connector, defaultDelayMs: 0, defaultTimeoutMs: 5_000 });
    const result = await generator.generateNow({
      sessionId: "sess-spam",
      spec: FAKE_SPEC,
      cwd: "/tmp/demo",
      turns: [{ text: "Spam test" }],
      reason: "initial",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("invalid_output");
    expect(disposed).toBe(1);
  });

  it("should enforce MAX_CONCURRENT_TITLE_JOBS concurrency semaphore across sessions", async () => {
    let currentRunning = 0;
    let maxObserved = 0;
    const connector: AgentConnector = () => {
      currentRunning += 1;
      maxObserved = Math.max(maxObserved, currentRunning);
      return {
        kind: "in-process",
        agent: createFakeAgent({ titleResponse: "Concise title", titleDelayMs: 60 }),
        dispose: () => {
          currentRunning -= 1;
        },
      };
    };

    const generator = new TitleGenerator({
      connector,
      defaultDelayMs: 0,
      defaultTimeoutMs: 5_000,
      maxConcurrent: MAX_CONCURRENT_TITLE_JOBS,
    });

    const results = await Promise.all(
      ["s1", "s2", "s3", "s4"].map((sessionId) =>
        generator.generateNow({
          sessionId,
          spec: FAKE_SPEC,
          cwd: "/tmp/demo",
          turns: [{ text: `Task for ${sessionId}` }],
          reason: "initial",
        }),
      ),
    );

    expect(results.every((r) => r.ok)).toBe(true);
    expect(maxObserved).toBeLessThanOrEqual(MAX_CONCURRENT_TITLE_JOBS);
    expect(currentRunning).toBe(0);
  });

  it("should cancel pending delay timers and in-flight jobs immediately and dispose processes", async () => {
    let disposed = 0;
    const counters = makeCounters();
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({ titleResponse: "Late title", titleDelayMs: 500, counters }),
      dispose: () => {
        disposed += 1;
      },
    });

    const generator = new TitleGenerator({ connector, defaultDelayMs: 200, defaultTimeoutMs: 5_000 });
    let completed = false;

    // 1. Cancel during grace delay -> zero spawns
    generator.schedule(
      { sessionId: "s-delay", spec: FAKE_SPEC, cwd: "/tmp/demo", turns: [{ text: "Delayed" }], reason: "initial" },
      () => {
        completed = true;
      },
    );
    expect(generator.hasActiveJob("s-delay")).toBe(true);
    generator.cancel("s-delay");
    expect(generator.hasActiveJob("s-delay")).toBe(false);
    await new Promise((r) => setTimeout(r, 250));
    expect(completed).toBe(false);
    expect(counters.spawns).toBe(0);

    // 2. Cancel mid-flight -> disposes and returns aborted
    const pending = generator.generateNow({
      sessionId: "s-inflight",
      spec: FAKE_SPEC,
      cwd: "/tmp/demo",
      turns: [{ text: "In flight" }],
      reason: "regenerate",
    });
    await new Promise((r) => setTimeout(r, 30));
    generator.cancel("s-inflight");
    const outcome = await pending;
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.code).toBe("aborted");
    expect(disposed).toBe(1);
  });

  it("should skip session/delete when the agent does not declare delete capability", async () => {
    const counters = makeCounters();
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({
        capabilities: { ...ALL_CAPABILITIES, delete: false },
        titleResponse: "No delete cap title",
        counters,
      }),
      dispose: () => {},
    });

    const generator = new TitleGenerator({ connector, defaultDelayMs: 0, defaultTimeoutMs: 5_000 });
    const result = await generator.generateNow({
      sessionId: "s-nodel",
      spec: FAKE_SPEC,
      cwd: "/tmp/demo",
      turns: [{ text: "No delete" }],
      reason: "initial",
    });

    expect(result.ok).toBe(true);
    expect(counters.deletes).toBe(0);
  });

  it("should execute sandboxed title generation via sandboxExec and fail closed without host fallback", async () => {
    let hostSpawns = 0;
    let sandboxSpawns = 0;
    const connector: AgentConnector = () => {
      hostSpawns += 1;
      return { kind: "in-process", agent: createFakeAgent({ titleResponse: "Host leak" }), dispose: () => {} };
    };

    // Without sandboxExec -> must fail closed and NEVER call host connector
    const failClosedGen = new TitleGenerator({ connector, defaultDelayMs: 0, defaultTimeoutMs: 5_000 });
    const failClosed = await failClosedGen.generateNow({
      sessionId: "s-sb-missing",
      spec: FAKE_SPEC,
      cwd: "/tmp/demo",
      turns: [{ text: "Sandboxed prompt" }],
      reason: "initial",
      sandboxName: "speckit-acp-1234",
    });
    expect(failClosed.ok).toBe(false);
    if (!failClosed.ok) expect(failClosed.code).toBe("sandbox_not_running");
    expect(hostSpawns).toBe(0);

    // With sandboxExec -> runs inside sandbox only
    const sandboxGen = new TitleGenerator({
      connector,
      sandboxExec: async (): Promise<AgentLink> => {
        sandboxSpawns += 1;
        return { kind: "in-process", agent: createFakeAgent({ titleResponse: "Sandbox title" }), dispose: () => {} };
      },
      defaultDelayMs: 0,
      defaultTimeoutMs: 5_000,
    });
    const ok = await sandboxGen.generateNow({
      sessionId: "s-sb-ok",
      spec: FAKE_SPEC,
      cwd: "/tmp/demo",
      turns: [{ text: "Sandboxed prompt" }],
      reason: "initial",
      sandboxName: "speckit-acp-1234",
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.title).toBe("Sandbox title");
    expect(sandboxSpawns).toBe(1);
    expect(hostSpawns).toBe(0);
  });
});
