import { SandboxRuntimeProbe, SbxCli } from "@speckit-studio/sandbox-sdk";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentSpec } from "../src/agents.js";
import type { Principal, TokenVerifier } from "../src/auth.js";
import { loadConfig } from "../src/config.js";
import type { ProjectResolver } from "../src/projects.js";
import type { GatewayEvent, SessionSummary } from "../src/protocol.js";
import { DockerSandboxConnector } from "../src/sandbox/sandbox-connector.js";
import { buildGateway, type Gateway } from "../src/server.js";
import type { AgentConnector } from "../src/session.js";
// @ts-expect-error - plain .mjs fixture without type declarations
import { ALL_CAPABILITIES, createFakeAgent, fakeConversations } from "./fixtures/fake-agent.mjs";

const WRITER = "w".repeat(48);
const FAKE_SBX = path.resolve(import.meta.dirname, "fixtures", "fake-sbx.mjs");
const FAKE_AGENT = path.resolve(import.meta.dirname, "fixtures", "fake-agent.mjs");
const FAKE_SPEC: AgentSpec = { id: "fake", label: "Fake", description: "", command: "fake", args: [] };
const NON_REOPENABLE_SPEC: AgentSpec = {
  id: "ephemeral",
  label: "Ephemeral",
  description: "",
  command: "ephemeral",
  args: [],
};

const verifier: TokenVerifier = {
  async verify(token: string): Promise<Principal | null> {
    return token === WRITER ? { token, scope: "write", isServerReadonly: false } : null;
  },
};

const headers = { authorization: `Bearer ${WRITER}`, host: "127.0.0.1:8766" };

const gateways: Gateway[] = [];
const tmpDirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function makeProjects(projectDir: string): ProjectResolver {
  return {
    async listVisible() {
      return [{ id: "demo", path: projectDir }];
    },
    async resolve(_t, id) {
      return id === "demo" ? { id: "demo", path: projectDir } : null;
    },
    async getSettings() {
      return { isDefaultEnabled: false, defaultMode: "shared", denyNetwork: [], isJobsSandboxed: false };
    },
  };
}

function makeGateway(opts: {
  maxSessions?: number;
  connector?: AgentConnector;
  agents?: AgentSpec[];
  logger?: Parameters<typeof buildGateway>[0]["logger"];
  projectDir?: string;
} = {}): Gateway {
  const projectDir = opts.projectDir ?? tempDir("speckit-lru-proj-");
  const connector: AgentConnector =
    opts.connector ??
    ((spec) => ({
      kind: "in-process",
      agent: createFakeAgent({
        capabilities:
          spec.id === "ephemeral"
            ? { loadSession: false, resume: false, delete: false, image: false }
            : ALL_CAPABILITIES,
      }),
      dispose: () => {},
    }));

  const gateway = buildGateway({
    config: loadConfig({}, { port: 0, mcpCliPath: "/opt/speckit-mcp/cli.js", maxSessions: opts.maxSessions ?? 2, stateDir: null }),
    agents: opts.agents ?? [FAKE_SPEC, NON_REOPENABLE_SPEC],
    verifier,
    projects: makeProjects(projectDir),
    connector,
    isAgentAvailable: () => true,
    ...(opts.logger !== undefined ? { logger: opts.logger } : {}),
  });
  gateways.push(gateway);
  return gateway;
}

async function createSession(gateway: Gateway, agentId = "fake") {
  return gateway.app.inject({
    method: "POST",
    url: "/v1/acp/sessions",
    headers,
    payload: { agentId, projectId: "demo" },
  });
}

async function sendPrompt(gateway: Gateway, id: string, text: string) {
  return gateway.app.inject({
    method: "POST",
    url: `/v1/acp/sessions/${id}/prompt`,
    headers,
    payload: { text },
  });
}

function waitForEvent(gateway: Gateway, id: string, match: (e: GatewayEvent) => boolean, timeoutMs = 3_000): Promise<GatewayEvent> {
  const session = gateway.sessions.get(id);
  const existing = session.eventsAfter(0).find(match);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      unsubscribe();
      reject(new Error(`Timed out waiting for event on ${id}`));
    }, timeoutMs);
    const unsubscribe = session.subscribe((event) => {
      if (match(event)) {
        clearTimeout(timer);
        unsubscribe();
        resolve(event);
      }
    });
  });
}

async function completeTurn(gateway: Gateway, id: string, text: string): Promise<void> {
  const before = gateway.sessions.get(id).eventsAfter(0).filter((e) => e.type === "turn_ended").length;
  const res = await sendPrompt(gateway, id, text);
  expect(res.statusCode).toBe(202);
  let seen = 0;
  await waitForEvent(gateway, id, (e) => {
    if (e.type !== "turn_ended") return false;
    seen += 1;
    return seen > before;
  });
}

afterEach(async () => {
  for (const g of gateways.splice(0)) await g.app.close();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  fakeConversations.clear();
});

describe("Idle LRU session auto-eviction", () => {
  it("should auto-evict the oldest idle reopenable session at capacity, preserve lastActivityAt, and emit a structured info log", async () => {
    const logs: string[] = [];
    const logStream = new Writable({
      write(chunk, _enc, cb) {
        logs.push(chunk.toString());
        cb();
      },
    });
    const gateway = makeGateway({ maxSessions: 2, logger: { level: "info", stream: logStream } });

    const s1: SessionSummary = (await createSession(gateway)).json().session;
    await completeTurn(gateway, s1.id, "Remember TOPSECRET_ALPHA");
    const s1ActivityBefore = gateway.sessions.summary(s1.id).lastActivityAt;

    const s2: SessionSummary = (await createSession(gateway)).json().session;
    await completeTurn(gateway, s2.id, "Remember BETA");

    // Creating a 3rd session auto-evicts s1 (oldest idle) and succeeds with 201
    const res3 = await createSession(gateway);
    expect(res3.statusCode).toBe(201);
    const s3: SessionSummary = res3.json().session;

    expect(gateway.sessions.list().map((s) => s.id).sort()).toEqual([s2.id, s3.id].sort());
    expect(gateway.sessions.summary(s1.id)).toMatchObject({
      isLive: false,
      status: "closed",
      endReason: "idle_evicted",
      lastActivityAt: s1ActivityBefore,
    });

    // Structured info log emitted with session metadata and zero prompt leakage
    const parsedLogs = logs
      .join("")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const evictionLog = parsedLogs.find((entry) => entry.reason === "idle_evicted");
    expect(evictionLog).toBeDefined();
    expect(evictionLog?.level).toBe(30); // pino info level
    expect(evictionLog?.evictedSessionId).toBe(s1.id);
    expect(logs.join("")).not.toContain("TOPSECRET_ALPHA");
  });

  it("should respect LRU recency updated by prompts, settings changes, and SSE views", async () => {
    const gateway = makeGateway({ maxSessions: 2 });

    const s1: SessionSummary = (await createSession(gateway)).json().session;
    const s2: SessionSummary = (await createSession(gateway)).json().session;

    // Prompting s1 makes s1 more recently used than s2 -> s2 should be evicted next
    await completeTurn(gateway, s1.id, "keep s1 warm");
    const s3: SessionSummary = (await createSession(gateway)).json().session;
    expect(gateway.sessions.summary(s2.id)).toMatchObject({ isLive: false, endReason: "idle_evicted" });
    expect(gateway.sessions.summary(s1.id).isLive).toBe(true);

    // Viewing s1 (subscribing and detaching) makes s1 more recent than s3 -> s3 should be evicted next
    const unsub = gateway.sessions.get(s1.id).subscribe(() => {});
    unsub();
    const s4: SessionSummary = (await createSession(gateway)).json().session;
    expect(gateway.sessions.summary(s3.id)).toMatchObject({ isLive: false, endReason: "idle_evicted" });
    expect(gateway.sessions.summary(s1.id).isLive).toBe(true);
    expect(gateway.sessions.summary(s4.id).isLive).toBe(true);
  });

  it("should prefer evicting unwatched idle sessions before ones with active SSE viewers, and fall back to oldest watched if all are watched", async () => {
    const gateway = makeGateway({ maxSessions: 2 });

    const s1: SessionSummary = (await createSession(gateway)).json().session;
    const s2: SessionSummary = (await createSession(gateway)).json().session;

    // Attach an active viewer to s1 (older); s2 has no viewer -> s2 should be evicted first
    const s1Events: GatewayEvent[] = [];
    const unsub1 = gateway.sessions.get(s1.id).subscribe((e) => s1Events.push(e));
    try {
      const s3: SessionSummary = (await createSession(gateway)).json().session;
      expect(gateway.sessions.summary(s2.id)).toMatchObject({ isLive: false, endReason: "idle_evicted" });
      expect(gateway.sessions.summary(s1.id).isLive).toBe(true);

      // Now attach a viewer to s3 as well so BOTH live sessions are watched -> s1 (older) is evicted cleanly
      const unsub3 = gateway.sessions.get(s3.id).subscribe(() => {});
      try {
        const res4 = await createSession(gateway);
        expect(res4.statusCode).toBe(201);
        expect(gateway.sessions.summary(s1.id)).toMatchObject({ isLive: false, endReason: "idle_evicted" });
        expect(s1Events.some((e) => e.type === "status" && e.status === "closed" && e.endReason === "idle_evicted")).toBe(true);
      } finally {
        unsub3();
      }
    } finally {
      unsub1();
    }
  });

  it("should never evict busy, permission-waiting, question-waiting, or non-reopenable sessions and should return 429 when none are evictable", async () => {
    const gateway = makeGateway({ maxSessions: 3 });

    const permSession: SessionSummary = (await createSession(gateway, "fake")).json().session;
    await sendPrompt(gateway, permSession.id, "needs permission");
    await waitForEvent(gateway, permSession.id, (e) => e.type === "permission_request");

    const questionSession: SessionSummary = (await createSession(gateway, "fake")).json().session;
    await sendPrompt(gateway, questionSession.id, "ask choice");
    await waitForEvent(gateway, questionSession.id, (e) => e.type === "question_request");

    const nonReopenable: SessionSummary = (await createSession(gateway, "ephemeral")).json().session;

    // All 3 live sessions are protected -> must fail with 429 and leave all 3 live
    const blocked = await createSession(gateway, "fake");
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe("too_many_sessions");
    expect(gateway.sessions.list()).toHaveLength(3);
    expect(gateway.sessions.summary(permSession.id).isLive).toBe(true);
    expect(gateway.sessions.summary(questionSession.id).isLive).toBe(true);
    expect(gateway.sessions.summary(nonReopenable.id).isLive).toBe(true);
  });

  it("should never evict a session that is busy executing a turn", async () => {
    const gateway = makeGateway({
      maxSessions: 1,
      connector: () => ({
        kind: "in-process",
        agent: createFakeAgent({ turnDelayMs: 200 }),
        dispose: () => {},
      }),
    });

    const s1: SessionSummary = (await createSession(gateway)).json().session;
    expect((await sendPrompt(gateway, s1.id, "slow work")).statusCode).toBe(202);
    expect(gateway.sessions.summary(s1.id).isBusy).toBe(true);

    // Busy -> blocked with 429
    const whileBusy = await createSession(gateway);
    expect(whileBusy.statusCode).toBe(429);
    expect(whileBusy.json().error.code).toBe("too_many_sessions");

    // Once turn finishes -> idle -> evicted cleanly for the new session
    await waitForEvent(gateway, s1.id, (e) => e.type === "turn_ended");
    const afterIdle = await createSession(gateway);
    expect(afterIdle.statusCode).toBe(201);
    expect(gateway.sessions.summary(s1.id)).toMatchObject({ isLive: false, endReason: "idle_evicted" });
  });

  it("should auto-evict an idle session on reopen and allow an idle_evicted session to be reopened with full memory", async () => {
    const gateway = makeGateway({ maxSessions: 2 });

    const s1: SessionSummary = (await createSession(gateway)).json().session;
    await completeTurn(gateway, s1.id, "Remember PINEAPPLE");

    const s2: SessionSummary = (await createSession(gateway)).json().session;
    await completeTurn(gateway, s2.id, "Remember MANGO");

    // Creating s3 evicts s1
    const s3: SessionSummary = (await createSession(gateway)).json().session;
    expect(gateway.sessions.summary(s1.id)).toMatchObject({ isLive: false, endReason: "idle_evicted" });

    // Reopening s1 evicts s2 (oldest remaining idle) and restores s1 with replayed history
    const reopened = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${s1.id}/reopen`,
      headers,
    });
    expect(reopened.statusCode).toBe(200);
    expect(reopened.json().session).toMatchObject({ id: s1.id, isLive: true, status: "ready" });
    expect(gateway.sessions.summary(s2.id)).toMatchObject({ isLive: false, endReason: "idle_evicted" });
    expect(gateway.sessions.summary(s3.id).isLive).toBe(true);

    const events = gateway.sessions.get(s1.id).eventsAfter(0);
    expect(events.some((e) => e.type === "reopened" && e.mode === "replay")).toBe(true);
    expect(
      events.some(
        (e) =>
          e.type === "update" &&
          e.update.sessionUpdate === "user_message_chunk" &&
          e.update.content.type === "text" &&
          e.update.content.text.includes("PINEAPPLE"),
      ),
    ).toBe(true);
  });

  it("should serialize concurrent creates at capacity without overshooting maxSessions or evicting starting sessions", async () => {
    let releaseStarts: (() => void)[] = [];
    let isSlow = false;
    const gateway = makeGateway({
      maxSessions: 2,
      connector: () => {
        if (!isSlow) {
          return { kind: "in-process", agent: createFakeAgent(), dispose: () => {} };
        }
        return new Promise((resolve) => {
          releaseStarts.push(() => resolve({ kind: "in-process", agent: createFakeAgent(), dispose: () => {} }));
        });
      },
    });

    const s1: SessionSummary = (await createSession(gateway)).json().session;
    const s2: SessionSummary = (await createSession(gateway)).json().session;

    // Trigger 3 concurrent creates while 2 idle sessions exist and connector pauses mid-start
    isSlow = true;
    const p1 = createSession(gateway);
    const p2 = createSession(gateway);
    const p3 = createSession(gateway);

    // Wait until the first two have entered connector (and 3rd should fail 429 because both slots are starting)
    const deadline = Date.now() + 2_000;
    while (releaseStarts.length < 2 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(releaseStarts).toHaveLength(2);
    expect(gateway.sessions.list().length).toBeLessThanOrEqual(2);

    for (const release of releaseStarts) release();
    const results = await Promise.all([p1, p2, p3]);
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, 201, 429]);
    expect(gateway.sessions.list()).toHaveLength(2);
    expect(gateway.sessions.summary(s1.id)).toMatchObject({ isLive: false, endReason: "idle_evicted" });
    expect(gateway.sessions.summary(s2.id)).toMatchObject({ isLive: false, endReason: "idle_evicted" });
  });

  it("should return 429 when maxSessions is 0", async () => {
    const gateway = makeGateway({ maxSessions: 0 });
    const res = await createSession(gateway);
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe("too_many_sessions");
  });

  it("should stop the Docker sandbox VM when evicting an idle sandboxed session, and never evict on failed preflight", async () => {
    const dir = tempDir("speckit-lru-sbx-");
    const repoDir = path.join(dir, "repo");
    const bundleDir = path.join(dir, "bundle");
    fs.mkdirSync(repoDir, { recursive: true });
    fs.mkdirSync(bundleDir, { recursive: true });
    const logPath = path.join(dir, "sbx.jsonl");
    const statePath = path.join(dir, "state.json");
    const env = { ...process.env, FAKE_SBX_LOG: logPath, FAKE_SBX_STATE: statePath };

    const sbxCli = new SbxCli({ bin: FAKE_SBX, env, runtimeCacheTtlMs: 0 });
    const runtimeStatus = new SandboxRuntimeProbe(sbxCli.sdk.sandboxes, sbxCli.sdk.policy, 0);
    const config = loadConfig({}, { port: 0, mcpSandboxDir: bundleDir, stateDir: null, maxSessions: 1 });
    const agents: AgentSpec[] = [
      {
        id: "claude",
        label: "Claude",
        description: "",
        command: process.execPath,
        args: [FAKE_AGENT],
        sandbox: { kit: "claude", command: process.execPath, args: [FAKE_AGENT] },
      },
      {
        id: "agy",
        label: "Antigravity",
        description: "",
        command: process.execPath,
        args: [FAKE_AGENT],
      },
    ];
    const connector = new DockerSandboxConnector({
      cli: sbxCli,
      runtimeStatus,
      restUrl: config.restUrl,
      mcpSandboxDir: bundleDir,
      startTimeoutMs: 15_000,
      fallbackConnector: () => ({ kind: "in-process", agent: createFakeAgent(), dispose: () => {} }),
      env,
    });
    const gateway = buildGateway({
      config,
      agents,
      verifier,
      projects: makeProjects(repoDir),
      connector,
      isAgentAvailable: () => true,
      sbxCli,
      sandboxRuntime: runtimeStatus,
    });
    gateways.push(gateway);

    // Start 1 sandboxed session (fills maxSessions=1)
    const created1 = await gateway.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers,
      payload: { agentId: "claude", projectId: "demo", sandbox: { mode: "shared" } },
    });
    expect(created1.statusCode).toBe(201);
    const s1: SessionSummary = created1.json().session;
    const sandbox1 = DockerSandboxConnector.nameForSession(s1.id);

    // A failing sandbox preflight (agy is not sandboxable) must NOT evict s1
    const badReq = await gateway.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers,
      payload: { agentId: "agy", projectId: "demo", sandbox: { mode: "shared" } },
    });
    expect(badReq.statusCode).toBe(409);
    expect(gateway.sessions.summary(s1.id).isLive).toBe(true);

    // Starting a valid 2nd session evicts s1 and stops its sandbox VM
    const created2 = await gateway.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers,
      payload: { agentId: "agy", projectId: "demo" },
    });
    expect(created2.statusCode).toBe(201);
    expect(gateway.sessions.summary(s1.id)).toMatchObject({
      isLive: false,
      status: "closed",
      endReason: "idle_evicted",
    });
    const listAfter = await sbxCli.list();
    expect(listAfter.find((x) => x.name === sandbox1)?.status).toBe("stopped");
  });
});
