import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentSpec } from "../src/agents.js";
import { loadConfig } from "../src/config.js";
import { DelegationManager } from "../src/delegation.js";
import type { GatewayEvent } from "../src/protocol.js";
import { buildGateway, type Gateway } from "../src/server.js";
import { matchSelectOptionValue } from "../src/session.js";
import type { SessionManager } from "../src/sessions.js";
// @ts-expect-error - plain .mjs fixture without type declarations
import { createFakeAgent } from "./fixtures/fake-agent.mjs";

type Listener = (event: GatewayEvent) => void;

function makeMockSession(id: string) {
  const listeners = new Set<Listener>();
  const notices: Array<{ message: string; level: string }> = [];
  const prompts: string[] = [];
  let cancelled = false;
  let seq = 0;

  return {
    id,
    prompts,
    notices,
    get cancelled() {
      return cancelled;
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(body: Omit<GatewayEvent, "seq" | "at"> | GatewayEvent) {
      const event = { ...body, seq: ++seq, at: new Date().toISOString() } as GatewayEvent;
      for (const l of [...listeners]) l(event);
    },
    async prompt(text: string) {
      prompts.push(text);
    },
    async cancel() {
      cancelled = true;
    },
    postNotice(message: string, level: "info" | "warning" = "info") {
      notices.push({ message, level });
    },
  };
}

const CLAUDE_SPEC: AgentSpec = {
  id: "claude",
  label: "Claude Code",
  description: "Anthropic Claude Code",
  command: "claude-acp",
  args: [],
};

const CODEX_SPEC: AgentSpec = {
  id: "codex",
  label: "Codex",
  description: "OpenAI Codex",
  command: "codex-acp",
  args: [],
};

describe("DelegationManager (T3-inspired cross-harness delegation)", () => {
  function setup() {
    const parentId = "11111111-1111-4111-8111-111111111111";
    const parent = makeMockSession(parentId);
    const live = new Map<string, ReturnType<typeof makeMockSession>>([[parentId, parent]]);
    const created: ReturnType<typeof makeMockSession>[] = [];
    const closed: string[] = [];

    const sessions = {
      summary: vi.fn((id: string) => ({
        id,
        projectId: "demo-proj",
        workspaceKind: "project" as const,
        cwd: "/tmp/demo-proj",
      })),
      findLive: vi.fn((id: string) => live.get(id)),
      create: vi.fn(async () => {
        const childId = `22222222-2222-4222-8222-22222222220${created.length + 1}`;
        const child = makeMockSession(childId);
        live.set(childId, child);
        created.push(child);
        return child;
      }),
      close: vi.fn(async (id: string) => {
        closed.push(id);
        live.delete(id);
      }),
    } as unknown as SessionManager;

    const manager = new DelegationManager({
      sessions,
      agentById: new Map([
        [CLAUDE_SPEC.id, CLAUDE_SPEC],
        [CODEX_SPEC.id, CODEX_SPEC],
      ]),
      isAvailable: async () => true,
      resolveProject: async (_token, projectId) =>
        projectId === "demo-proj"
          ? { id: "demo-proj", cwd: "/tmp/demo-proj", workspaceKind: "project" }
          : null,
      hasSpeckitTools: true,
      maxDepth: 2,
    });

    return { manager, parent, parentId, created, closed, sessions };
  }

  it("delegates asynchronously, captures streamed output, and notifies the parent on completion", async () => {
    const { manager, parent, parentId, created } = setup();

    const started = await manager.delegate({
      token: "tok",
      input: {
        task: "Review auth middleware",
        target: { agentId: "codex" },
        parentSessionId: parentId,
        role: "review",
        mode: "async",
      },
    });

    expect(started.status).toBe("running");
    expect(started.workState).toBe("working");
    expect(started.agentId).toBe("codex");
    expect(created).toHaveLength(1);
    expect(created[0]!.prompts[0]).toBe("Act as the review sub-agent for this task.\n\nReview auth middleware");

    created[0]!.emit({
      type: "update",
      update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Looks " } } as never,
    });
    created[0]!.emit({
      type: "update",
      update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "solid." } } as never,
    });
    created[0]!.emit({ type: "turn_ended", stopReason: "end_turn" });

    const done = manager.get(started.taskId);
    expect(done.status).toBe("completed");
    expect(done.workState).toBe("result_available");
    expect(done.summary).toBe("Looks solid.");
    expect(parent.notices).toHaveLength(1);
    expect(parent.notices[0]!.message).toContain("Looks solid.");
  });

  it("supports idempotent retries via clientRequestId", async () => {
    const { manager, parentId, created } = setup();

    const first = await manager.delegate({
      token: "tok",
      input: {
        task: "Write unit tests",
        target: { agentId: "claude" },
        parentSessionId: parentId,
        mode: "async",
        clientRequestId: "req-42",
      },
    });

    const retry = await manager.delegate({
      token: "tok",
      input: {
        task: "Write unit tests",
        target: { agentId: "claude" },
        parentSessionId: parentId,
        mode: "async",
        clientRequestId: "req-42",
      },
    });

    expect(retry.taskId).toBe(first.taskId);
    expect(created).toHaveLength(1);
  });

  it("returns waitTimedOut=true without cancelling when mode='wait' exceeds timeoutMs", async () => {
    const { manager, parentId, created } = setup();

    const result = await manager.delegate({
      token: "tok",
      input: {
        task: "Slow audit",
        target: { agentId: "codex" },
        parentSessionId: parentId,
        mode: "wait",
        timeoutMs: 100,
      },
    });

    expect(result.status).toBe("running");
    expect(result.waitTimedOut).toBe(true);
    expect(created[0]!.cancelled).toBe(false);
  });

  it("cancels a running delegated task and enforces max delegation depth", async () => {
    const { manager, parentId, created, closed } = setup();

    const depth1 = await manager.delegate({
      token: "tok",
      input: { task: "Level 1", target: { agentId: "codex" }, parentSessionId: parentId, mode: "async" },
    });
    const depth2 = await manager.delegate({
      token: "tok",
      input: {
        task: "Level 2",
        target: { agentId: "claude" },
        parentSessionId: depth1.childSessionId!,
        mode: "async",
      },
    });

    await expect(
      manager.delegate({
        token: "tok",
        input: {
          task: "Level 3",
          target: { agentId: "codex" },
          parentSessionId: depth2.childSessionId!,
          mode: "async",
        },
      }),
    ).rejects.toMatchObject({ status: 400, code: "delegation_depth_exceeded" });

    const cancelRes = await manager.cancel(depth2.taskId);
    expect(cancelRes.cancelled).toBe(true);
    expect(cancelRes.status).toBe("cancelled");
    expect(created[1]!.cancelled).toBe(true);
    expect(closed).toContain(depth2.childSessionId);
  });

  it("cascades cancelForParent recursively across nested children and forgets deleted sessions", async () => {
    const { manager, parent, parentId, created, closed } = setup();

    const depth1 = await manager.delegate({
      token: "tok",
      input: { task: "Outer work", target: { agentId: "codex" }, parentSessionId: parentId, mode: "async" },
    });
    const depth2 = await manager.delegate({
      token: "tok",
      input: {
        task: "Nested work",
        target: { agentId: "claude" },
        parentSessionId: depth1.childSessionId!,
        mode: "async",
      },
    });

    const cancelled = await manager.cancelForParent(parentId, {
      reason: "Parent turn cancelled",
      notifyParent: false,
    });
    expect(cancelled).toHaveLength(2);
    expect(cancelled.every((c) => c.cancelled && c.status === "cancelled")).toBe(true);
    expect(created[0]!.cancelled).toBe(true);
    expect(created[1]!.cancelled).toBe(true);
    expect(closed).toEqual([depth2.childSessionId, depth1.childSessionId]);
    expect(parent.notices).toHaveLength(0);

    manager.forgetSessions([parentId, depth1.childSessionId!, depth2.childSessionId!]);
    expect(manager.list()).toHaveLength(0);
  });
});

describe("Gateway parent-child cascade cancel & delete", () => {
  const gateways: Gateway[] = [];
  const WRITER = "w".repeat(48);
  const headers = { authorization: `Bearer ${WRITER}`, host: "127.0.0.1:8766" };

  afterEach(async () => {
    while (gateways.length > 0) {
      await gateways.pop()!.app.close();
    }
  });

  function makeTestGateway() {
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    const gateway = buildGateway({
      config: loadConfig({}, { port: 0, mcpCliPath: "/opt/speckit-mcp/cli.js", maxSessions: 6, stateDir: null }),
      agents: [CLAUDE_SPEC, CODEX_SPEC],
      verifier: {
        async verify(token) {
          return token === WRITER ? { token, scope: "write", isServerReadonly: false } : null;
        },
      },
      projects: {
        async listVisible() {
          return [{ id: "demo", path: "/tmp/demo" }];
        },
        async resolve(_token, id) {
          return id === "demo" ? { id: "demo", path: "/tmp/demo" } : null;
        },
      },
      connector: () => ({
        kind: "in-process",
        agent: createFakeAgent({
          waitForTurnGate: (_sid: string, text: string) => (text.includes("hold") ? gate : Promise.resolve()),
        }),
        dispose: () => {},
      }),
      isAgentAvailable: () => true,
    });
    gateways.push(gateway);
    return { gateway, releaseGate };
  }

  it("cancels active delegated subagents when the parent session is cancelled", async () => {
    const { gateway, releaseGate } = makeTestGateway();
    try {
      const parentRes = await gateway.app.inject({
        method: "POST",
        url: "/v1/acp/sessions",
        headers,
        payload: { agentId: "claude", projectId: "demo" },
      });
      const parentId = parentRes.json().session.id as string;

      const delegatedRes = await gateway.app.inject({
        method: "POST",
        url: "/v1/acp/delegations",
        headers,
        payload: {
          task: "hold delegated task",
          target: { agentId: "codex" },
          parentSessionId: parentId,
          mode: "async",
        },
      });
      expect(delegatedRes.statusCode).toBe(201);
      const task = delegatedRes.json().task as { taskId: string; childSessionId: string; status: string };
      expect(task.status).toBe("running");

      const cancelRes = await gateway.app.inject({
        method: "POST",
        url: `/v1/acp/sessions/${parentId}/cancel`,
        headers,
      });
      expect(cancelRes.statusCode).toBe(200);

      const statusRes = await gateway.app.inject({
        method: "GET",
        url: `/v1/acp/delegations/${task.taskId}`,
        headers,
      });
      expect(statusRes.json().task.status).toBe("cancelled");
      expect(gateway.sessions.findLive(task.childSessionId)).toBeNull();
    } finally {
      releaseGate();
    }
  });

  it("deletes all delegated child subsessions and clears delegations when the parent session is removed", async () => {
    const { gateway, releaseGate } = makeTestGateway();
    try {
      const parentRes = await gateway.app.inject({
        method: "POST",
        url: "/v1/acp/sessions",
        headers,
        payload: { agentId: "claude", projectId: "demo" },
      });
      const parentId = parentRes.json().session.id as string;

      const childRes = await gateway.app.inject({
        method: "POST",
        url: "/v1/acp/delegations",
        headers,
        payload: {
          task: "hold child task",
          target: { agentId: "codex" },
          parentSessionId: parentId,
          mode: "async",
        },
      });
      const childTask = childRes.json().task as { taskId: string; childSessionId: string };

      const grandChildRes = await gateway.app.inject({
        method: "POST",
        url: "/v1/acp/delegations",
        headers,
        payload: {
          task: "hold grandchild task",
          target: { agentId: "claude" },
          parentSessionId: childTask.childSessionId,
          mode: "async",
        },
      });
      const grandChildTask = grandChildRes.json().task as { taskId: string; childSessionId: string };

      const delRes = await gateway.app.inject({
        method: "DELETE",
        url: `/v1/acp/sessions/${parentId}`,
        headers,
      });
      expect(delRes.statusCode).toBe(200);
      expect(delRes.json().deletedChildSessionIds).toEqual(
        expect.arrayContaining([childTask.childSessionId, grandChildTask.childSessionId]),
      );

      const listRes = await gateway.app.inject({
        method: "GET",
        url: "/v1/acp/sessions?projectId=demo",
        headers,
      });
      expect(listRes.json().sessions).toHaveLength(0);

      const delegationsRes = await gateway.app.inject({
        method: "GET",
        url: "/v1/acp/delegations?projectId=demo",
        headers,
      });
      expect(delegationsRes.json().tasks).toHaveLength(0);
    } finally {
      releaseGate();
    }
  });

  it("inherits the parent session's active model and effort into delegated child sessions unless overridden", async () => {
    const { gateway, releaseGate } = makeTestGateway();
    try {
      const parentRes = await gateway.app.inject({
        method: "POST",
        url: "/v1/acp/sessions",
        headers,
        payload: { agentId: "claude", projectId: "demo" },
      });
      const parentId = parentRes.json().session.id as string;

      // Switch parent away from default model ("neon-mini") and effort ("low")
      await gateway.app.inject({
        method: "POST",
        url: `/v1/acp/sessions/${parentId}/config`,
        headers,
        payload: { configId: "model", value: "neon-4" },
      });
      await gateway.app.inject({
        method: "POST",
        url: `/v1/acp/sessions/${parentId}/config`,
        headers,
        payload: { configId: "effort", value: "extra" },
      });

      // Cross-harness delegation with no explicit model inherits parent's model + effort
      const inheritedRes = await gateway.app.inject({
        method: "POST",
        url: "/v1/acp/delegations",
        headers,
        payload: {
          task: "hold inherited check",
          target: { agentId: "codex" },
          parentSessionId: parentId,
          mode: "async",
        },
      });
      expect(inheritedRes.statusCode).toBe(201);
      const inheritedChildId = inheritedRes.json().task.childSessionId as string;
      const inheritedChildConfig = gateway.sessions.get(inheritedChildId).config();
      expect(inheritedChildConfig.configOptions.find((o) => o.id === "model")?.currentValue).toBe("neon-4");
      expect(inheritedChildConfig.configOptions.find((o) => o.id === "effort")?.currentValue).toBe("extra");

      // Explicit target.model override wins over parent inheritance
      const overrideRes = await gateway.app.inject({
        method: "POST",
        url: "/v1/acp/delegations",
        headers,
        payload: {
          task: "hold override check",
          target: { agentId: "codex", model: "text-only" },
          parentSessionId: parentId,
          mode: "async",
        },
      });
      expect(overrideRes.statusCode).toBe(201);
      const overrideChildId = overrideRes.json().task.childSessionId as string;
      const overrideChildConfig = gateway.sessions.get(overrideChildId).config();
      expect(overrideChildConfig.configOptions.find((o) => o.id === "model")?.currentValue).toBe("text-only");
    } finally {
      releaseGate();
    }
  });
});

describe("matchSelectOptionValue (cross-harness model matching)", () => {
  const choices = [
    { value: "anthropic/claude-opus-4-6", name: "Claude Opus 4.6" },
    { value: "anthropic/claude-sonnet-4-5", name: "Claude Sonnet 4.5" },
    { value: "openai/gpt-5.4", name: "GPT-5.4" },
  ];

  it("matches exact, provider-stripped, display-name, and thinking-suffix variants", () => {
    expect(matchSelectOptionValue(choices, "anthropic/claude-opus-4-6", { fuzzyModel: true })).toBe(
      "anthropic/claude-opus-4-6",
    );
    expect(matchSelectOptionValue(choices, "claude-opus-4-6", { fuzzyModel: true })).toBe(
      "anthropic/claude-opus-4-6",
    );
    expect(matchSelectOptionValue(choices, "Claude Opus 4.6 (Thinking)", { fuzzyModel: true })).toBe(
      "anthropic/claude-opus-4-6",
    );
    expect(matchSelectOptionValue(choices, "MODEL_CLAUDE_SONNET_4_5", { fuzzyModel: true })).toBe(
      "anthropic/claude-sonnet-4-5",
    );
    expect(matchSelectOptionValue(choices, "gemini-2.5-pro", { fuzzyModel: true })).toBeNull();
  });
});
