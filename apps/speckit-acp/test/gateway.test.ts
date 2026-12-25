import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { AgentSpec } from "../src/agents.js";
import type { Principal, TokenVerifier } from "../src/auth.js";
import { loadConfig } from "../src/config.js";
import { spawnAgentProcess } from "../src/process.js";
import type { ProjectResolver } from "../src/projects.js";
import type { GatewayEvent } from "../src/protocol.js";
import { buildGateway, type Gateway } from "../src/server.js";
import { AgentSession, type AgentConnector } from "../src/session.js";
// @ts-expect-error - plain .mjs fixture without type declarations
import { ALL_CAPABILITIES, createFakeAgent, lastClientCapabilities, lastPromptBlocks } from "./fixtures/fake-agent.mjs";

const WRITER = "w".repeat(48);
const READER = "r".repeat(48);
/** A writer whose token only sees a different project. */
const OUTSIDER = "o".repeat(48);
const PROJECT_DIR = "/tmp/speckit-acp-project";
const FAKE_AGENT_SCRIPT = path.resolve(import.meta.dirname, "fixtures", "fake-agent.mjs");

const FAKE_SPEC: AgentSpec = { id: "fake", label: "Fake", description: "", command: "fake", args: [] };

const verifier: TokenVerifier = {
  async verify(token: string): Promise<Principal | null> {
    if (token === WRITER) return { token, scope: "write", isServerReadonly: false };
    if (token === READER) return { token, scope: "read", isServerReadonly: false };
    if (token === OUTSIDER) return { token, scope: "write", isServerReadonly: false };
    return null;
  },
};

const projects: ProjectResolver = {
  async listVisible(token) {
    return token === OUTSIDER ? [{ id: "other", path: "/tmp/other" }] : [{ id: "demo", path: PROJECT_DIR }];
  },
  async resolve(token, projectId) {
    return (await this.listVisible(token)).find((p) => p.id === projectId) ?? null;
  },
};

const inProcessConnector: AgentConnector = () => ({
  kind: "in-process",
  agent: createFakeAgent(),
  dispose: () => {},
});

const gateways: Gateway[] = [];

function makeGateway(
  connector: AgentConnector = inProcessConnector,
  agents: AgentSpec[] = [FAKE_SPEC],
  options: {
    stateDir?: string;
    logger?: Parameters<typeof buildGateway>[0]["logger"];
    config?: Partial<ReturnType<typeof loadConfig>>;
    usageCommandRunner?: Parameters<typeof buildGateway>[0]["usageCommandRunner"];
  } = {},
): Gateway {
  const config = loadConfig(
    {},
    {
      port: 0,
      mcpCliPath: "/opt/speckit-mcp/cli.js",
      maxSessions: 2,
      stateDir: options.stateDir ?? null,
      ...options.config,
    },
  );
  const gateway = buildGateway({
    config,
    agents,
    verifier,
    projects,
    connector,
    isAgentAvailable: () => true,
    ...(options.logger !== undefined ? { logger: options.logger } : {}),
    ...(options.usageCommandRunner !== undefined ? { usageCommandRunner: options.usageCommandRunner } : {}),
  });
  gateways.push(gateway);
  return gateway;
}

const headers = (token = WRITER) => ({ authorization: `Bearer ${token}`, host: "127.0.0.1:8766" });

async function createSession(gateway: Gateway, body: object = { agentId: "fake", projectId: "demo" }) {
  return gateway.app.inject({ method: "POST", url: "/v1/acp/sessions", headers: headers(), payload: body });
}

async function waitForEvent(gateway: Gateway, sessionId: string, match: (e: GatewayEvent) => boolean): Promise<GatewayEvent> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const found = gateway.sessions.get(sessionId).eventsAfter(0).find(match);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("Timed out waiting for gateway event");
}

async function sendPrompt(gateway: Gateway, sessionId: string, text: string) {
  return gateway.app.inject({
    method: "POST",
    url: `/v1/acp/sessions/${sessionId}/prompt`,
    headers: headers(),
    payload: { text },
  });
}

interface SseFrame {
  event: string;
  data: unknown;
}

/** Read SSE frames from a listening gateway until `stop` says so, the server ends the stream, or 5 s pass. */
async function readFrames(
  address: string,
  sessionId: string,
  after: number,
  stop: (frames: SseFrame[]) => boolean = () => false,
): Promise<SseFrame[]> {
  const abort = new AbortController();
  const res = await fetch(`${address}/v1/acp/sessions/${sessionId}/events?after=${after}`, {
    headers: headers(),
    signal: abort.signal,
  });
  const frames: SseFrame[] = [];
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const timeout = setTimeout(() => abort.abort(), 5_000);
  try {
    while (!stop(frames)) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        const lines = block.split("\n");
        const data = lines.find((line) => line.startsWith("data: "));
        if (!data) continue;
        const event = lines.find((line) => line.startsWith("event: "))?.slice("event: ".length) ?? "message";
        frames.push({ event, data: JSON.parse(data.slice("data: ".length)) });
      }
    }
  } finally {
    clearTimeout(timeout);
    abort.abort();
  }
  return frames;
}

/** Read gateway events (not markers) until `count` arrive or the server ends the stream. */
async function readEvents(address: string, sessionId: string, after: number, count = Infinity): Promise<GatewayEvent[]> {
  const isGateway = (frame: SseFrame) => frame.event === "gateway";
  const frames = await readFrames(address, sessionId, after, (all) => all.filter(isGateway).length >= count);
  return frames.filter(isGateway).map((frame) => frame.data as GatewayEvent);
}

function messageText(gateway: Gateway, sessionId: string): string {
  return gateway.sessions
    .get(sessionId)
    .eventsAfter(0)
    .flatMap((e) =>
      e.type === "update" && e.update.sessionUpdate === "agent_message_chunk" && e.update.content.type === "text"
        ? [e.update.content.text]
        : [],
    )
    .join("\n");
}

beforeAll(() => {
  // The stdio test spawns a real process, which needs its cwd to exist.
  fs.mkdirSync(PROJECT_DIR, { recursive: true });
});

afterEach(async () => {
  await Promise.all(gateways.splice(0).map((g) => g.app.close()));
});

describe("speckit-acp gateway", () => {
  it("should reject requests without a valid token", async () => {
    const gateway = makeGateway();
    const res = await gateway.app.inject({ method: "GET", url: "/v1/acp/agents", headers: { host: "127.0.0.1:8766" } });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: { code: "unauthorized", message: expect.any(String) } });
  });

  it("should reject non-loopback Host headers to block DNS rebinding", async () => {
    const gateway = makeGateway();
    const res = await gateway.app.inject({
      method: "GET",
      url: "/v1/acp/agents",
      headers: { ...headers(), host: "evil.example:8766" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("should reject cross-origin browser requests", async () => {
    const gateway = makeGateway();
    const res = await gateway.app.inject({
      method: "GET",
      url: "/v1/acp/agents",
      headers: { ...headers(), origin: "https://evil.example" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("should forbid read-only tokens from starting agents", async () => {
    const gateway = makeGateway();
    const res = await gateway.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: headers(READER),
      payload: { agentId: "fake", projectId: "demo" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("should return 404 for unknown agents and projects", async () => {
    const gateway = makeGateway();
    expect((await createSession(gateway, { agentId: "nope", projectId: "demo" })).statusCode).toBe(404);
    expect((await createSession(gateway, { agentId: "fake", projectId: "nope" })).statusCode).toBe(404);
  });

  it("should start the agent in the project directory with Spec Kit tools attached", async () => {
    const gateway = makeGateway();
    const res = await createSession(gateway);
    expect(res.statusCode).toBe(201);
    const { session } = res.json();
    expect(session).toMatchObject({ status: "ready", cwd: PROJECT_DIR, hasSpeckitTools: true, isBusy: false, turnCount: 0 });
    expect(session.agentInfo).toEqual({ name: "Fake Agent", version: "1.0.0" });
  });

  it("should omit Spec Kit tools when the caller opts out", async () => {
    const gateway = makeGateway();
    const res = await createSession(gateway, { agentId: "fake", projectId: "demo", withSpeckitTools: false });
    expect(res.json().session.hasSpeckitTools).toBe(false);
  });

  it("should stream agent output and end the turn when a prompt is sent", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    const res = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: { text: "draft the spec" },
    });
    expect(res.statusCode).toBe(202);
    const ended = await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
    expect(ended).toMatchObject({ type: "turn_ended", stopReason: "end_turn" });
    expect(gateway.sessions.get(session.id).summary().turnCount).toBe(1);
    const echoed = messageText(gateway, session.id);
    expect(echoed).toContain("draft the spec");
    expect(echoed).toContain("<speckit_orchestration_instructions>");
    expect(echoed).toContain(`(cwd ${PROJECT_DIR})`);
    const started = gateway.sessions.get(session.id).eventsAfter(0).find((e) => e.type === "turn_started");
    expect(started).toMatchObject({ type: "turn_started", text: "draft the spec" });
  });

  it("should forward the user's permission choice to the agent", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: { text: "needs permission" },
    });
    const request = await waitForEvent(gateway, session.id, (e) => e.type === "permission_request");
    if (request.type !== "permission_request") throw new Error("unreachable");
    expect(request.options.map((o) => o.optionId)).toEqual(["allow", "reject"]);

    const answer = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/permissions/${request.requestId}`,
      headers: headers(),
      payload: { optionId: "allow" },
    });
    expect(answer.statusCode).toBe(200);
    await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
    expect(messageText(gateway, session.id)).toContain("permission: allow");
  });

  it("should answer open permission requests as cancelled when the turn is cancelled", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: { text: "needs permission" },
    });
    await waitForEvent(gateway, session.id, (e) => e.type === "permission_request");
    const res = await gateway.app.inject({ method: "POST", url: `/v1/acp/sessions/${session.id}/cancel`, headers: headers() });
    expect(res.statusCode).toBe(200);
    const ended = await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
    expect(ended).toMatchObject({ stopReason: "cancelled" });
  });

  it("should refuse a second prompt while a turn is running", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    const send = () =>
      gateway.app.inject({
        method: "POST",
        url: `/v1/acp/sessions/${session.id}/prompt`,
        headers: headers(),
        payload: { text: "needs permission" },
      });
    expect((await send()).statusCode).toBe(202);
    const second = await send();
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe("turn_in_progress");
  });

  it("should cap the number of concurrent sessions when all running sessions are active", async () => {
    const gateway = makeGateway();
    const first = await createSession(gateway);
    const second = await createSession(gateway);
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    await sendPrompt(gateway, first.json().session.id, "needs permission");
    await waitForEvent(gateway, first.json().session.id, (e) => e.type === "permission_request");
    await sendPrompt(gateway, second.json().session.id, "needs permission");
    await waitForEvent(gateway, second.json().session.id, (e) => e.type === "permission_request");
    expect((await createSession(gateway)).statusCode).toBe(429);
  });

  it("should publish the harness's modes and config options when the session starts", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    const config = await waitForEvent(gateway, session.id, (e) => e.type === "session_config");
    if (config.type !== "session_config") throw new Error("unreachable");
    expect(config.modes?.currentModeId).toBe("ask");
    expect(config.configOptions.map((o) => o.id)).toEqual(["model", "effort", "web"]);
  });

  it("should switch the session mode through the agent", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    const res = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/mode`,
      headers: headers(),
      payload: { modeId: "yolo" },
    });
    expect(res.statusCode).toBe(200);
    expect(gateway.sessions.get(session.id).config().modes?.currentModeId).toBe("yolo");
  });

  it("should apply a config change and adopt the agent's returned option set", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    const res = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/config`,
      headers: headers(),
      payload: { configId: "model", value: "neon-4" },
    });
    expect(res.statusCode).toBe(200);
    const options = gateway.sessions.get(session.id).config().configOptions;
    expect(options.find((o) => o.id === "model")?.currentValue).toBe("neon-4");
    // The agent coupled reasoning to the model; the gateway must reflect that, not just the field it sent.
    expect(options.find((o) => o.id === "effort")?.currentValue).toBe("extra");
  });

  it("should reject modes and option values the agent did not offer", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    const post = (url: string, payload: object) =>
      gateway.app.inject({ method: "POST", url: `/v1/acp/sessions/${session.id}/${url}`, headers: headers(), payload });
    expect((await post("mode", { modeId: "root" })).statusCode).toBe(400);
    expect((await post("config", { configId: "model", value: "gpt-99" })).statusCode).toBe(400);
    expect((await post("config", { configId: "web", value: "yes" })).statusCode).toBe(400);
    expect((await post("config", { configId: "web", value: true })).statusCode).toBe(200);
  });

  it("should forbid read-only tokens from changing session settings", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    const res = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/mode`,
      headers: headers(READER),
      payload: { modeId: "yolo" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("should shut down promptly while a browser holds an event stream open", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    const address = await gateway.app.listen({ host: "127.0.0.1", port: 0 });
    const stream = await fetch(`${address}/v1/acp/sessions/${session.id}/events`, { headers: headers() });
    expect(stream.status).toBe(200);
    const live = gateway.sessions.get(session.id);

    const started = Date.now();
    await gateway.app.close();
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(live.summary().status).toBe("closed");
    await stream.body?.cancel().catch(() => {});
  });

  it("should talk to a real agent process over stdio", async () => {
    const spec: AgentSpec = { ...FAKE_SPEC, command: process.execPath, args: [FAKE_AGENT_SCRIPT] };
    const gateway = makeGateway(spawnAgentProcess, [spec]);
    const created = await createSession(gateway, { agentId: "fake", projectId: "demo", withSpeckitTools: false });
    expect(created.statusCode).toBe(201);
    const { session } = created.json();
    await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: { text: "hello over stdio" },
    });
    const ended = await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
    expect(ended).toMatchObject({ stopReason: "end_turn" });
    expect(messageText(gateway, session.id)).toContain("echo: hello over stdio");
  });

  describe("project access", () => {
    it("should hide a session from tokens that cannot see its project", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      const base = `/v1/acp/sessions/${session.id}`;
      const routes: { method: "GET" | "POST"; url: string; payload?: object }[] = [
        { method: "GET", url: base },
        { method: "GET", url: `${base}/events` },
        { method: "POST", url: `${base}/prompt`, payload: { text: "hi" } },
        { method: "POST", url: `${base}/cancel` },
        { method: "POST", url: `${base}/permissions/req-1`, payload: { optionId: "allow" } },
        { method: "POST", url: `${base}/mode`, payload: { modeId: "yolo" } },
        { method: "POST", url: `${base}/config`, payload: { configId: "web", value: true } },
      ];
      for (const route of routes) {
        const res = await gateway.app.inject({ ...route, headers: headers(OUTSIDER) });
        expect({ url: route.url, status: res.statusCode }).toEqual({ url: route.url, status: 404 });
        expect(res.json().error.code).toBe("session_not_found");
      }
      const deleted = await gateway.app.inject({ method: "DELETE", url: base, headers: headers(OUTSIDER) });
      expect(deleted.statusCode).toBe(404);
      expect(gateway.sessions.findLive(session.id)).not.toBeNull();
    });

    it("should reject session ids that are not UUIDs", async () => {
      const gateway = makeGateway();
      const res = await gateway.app.inject({ method: "GET", url: "/v1/acp/sessions/not-a-uuid", headers: headers() });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe("invalid_input");
    });

    it("should list only live sessions in visible projects when no project is given", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      const mine = await gateway.app.inject({ method: "GET", url: "/v1/acp/sessions", headers: headers() });
      expect(mine.json().sessions.map((s: { id: string }) => s.id)).toEqual([session.id]);
      const theirs = await gateway.app.inject({ method: "GET", url: "/v1/acp/sessions", headers: headers(OUTSIDER) });
      expect(theirs.json().sessions).toEqual([]);
    });

    it("should return 404 when listing a project the token cannot see", async () => {
      const gateway = makeGateway();
      const res = await gateway.app.inject({ method: "GET", url: "/v1/acp/sessions?projectId=demo", headers: headers(OUTSIDER) });
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe("project_not_found");
    });
  });

  describe("refresh survival", () => {
    it("should replay exactly the events after the given seq when a viewer reconnects", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      await sendPrompt(gateway, session.id, "first");
      await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
      const all = gateway.sessions.get(session.id).eventsAfter(0);
      const address = await gateway.app.listen({ host: "127.0.0.1", port: 0 });

      const missed = await readEvents(address, session.id, 3, all.length - 3);
      expect(missed.map((e) => e.seq)).toEqual(all.slice(3).map((e) => e.seq));
    });

    it("should mark the end of the replay on a live session's stream with the last replayed seq", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      await sendPrompt(gateway, session.id, "first");
      await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
      const all = gateway.sessions.get(session.id).eventsAfter(0);
      const address = await gateway.app.listen({ host: "127.0.0.1", port: 0 });

      const frames = await readFrames(address, session.id, 0, (f) => f.some((frame) => frame.event === "replayed"));
      const markerIndex = frames.findIndex((frame) => frame.event === "replayed");
      expect(markerIndex).toBe(all.length);
      expect(frames[markerIndex]?.data).toEqual({ seq: all.at(-1)?.seq, runId: session.runId });
    });

    it("should send the replayed marker with the given seq when there is nothing new to replay", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      const lastSeq = gateway.sessions.get(session.id).eventsAfter(0).at(-1)?.seq ?? 0;
      const address = await gateway.app.listen({ host: "127.0.0.1", port: 0 });

      const frames = await readFrames(address, session.id, lastSeq, (f) => f.some((frame) => frame.event === "replayed"));
      expect(frames).toEqual([{ event: "replayed", data: { seq: lastSeq, runId: session.runId } }]);
    });

    it("should tell a viewer when the run's oldest output is no longer in memory", async () => {
      const session = new AgentSession({
        spec: FAKE_SPEC,
        projectId: "demo",
        cwd: PROJECT_DIR,
        mcpServers: [],
        connector: inProcessConnector,
        bufferSize: 3,
      });
      await session.start();
      await session.prompt("one");
      await session.prompt("two");

      const [notice, ...kept] = session.eventsAfter(0);
      expect(notice).toMatchObject({ type: "notice" });
      expect(kept).toHaveLength(3);
      expect(notice!.seq).toBe(kept[0]!.seq - 1);
      expect(kept.map((e) => e.seq)).toEqual([kept[0]!.seq, kept[0]!.seq + 1, kept[0]!.seq + 2]);
      session.close();
    });

    it("should keep a pending permission answerable after the event stream reconnects", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      await sendPrompt(gateway, session.id, "needs permission");
      await waitForEvent(gateway, session.id, (e) => e.type === "permission_request");
      const address = await gateway.app.listen({ host: "127.0.0.1", port: 0 });

      const replayed = await readEvents(address, session.id, 0, gateway.sessions.get(session.id).eventsAfter(0).length);
      const request = replayed.find((e) => e.type === "permission_request");
      if (request?.type !== "permission_request") throw new Error("permission request was not replayed");
      expect(gateway.sessions.get(session.id).summary().pendingPermissions).toBe(1);

      const answer = await gateway.app.inject({
        method: "POST",
        url: `/v1/acp/sessions/${session.id}/permissions/${request.requestId}`,
        headers: headers(),
        payload: { optionId: "allow" },
      });
      expect(answer.statusCode).toBe(200);
      await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
      expect(messageText(gateway, session.id)).toContain("permission: allow");
    });

    it("should send only an empty replay marker for a session that isn't running, then end the stream", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      await sendPrompt(gateway, session.id, "hello");
      await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
      gateway.sessions.get(session.id).close();

      const res = await gateway.app.inject({ method: "GET", url: `/v1/acp/sessions/${session.id}/events`, headers: headers() });
      expect(res.statusCode).toBe(200);
      const frames = res.body
        .split("\n\n")
        .filter((frame) => frame.includes("data: "))
        .map((frame) => {
          const lines = frame.split("\n");
          const event = lines.find((l) => l.startsWith("event: "))?.slice(7);
          const data = JSON.parse(lines.find((l) => l.startsWith("data: "))!.slice(6)) as unknown;
          return { event, data };
        });
      // The gateway keeps no transcript; the agent does. Clients reopen the session to see it.
      expect(frames).toEqual([{ event: "replayed", data: { seq: 0, runId: null } }]);
    });

    it("should refuse to drive a session that has ended", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      gateway.sessions.get(session.id).close();
      const res = await sendPrompt(gateway, session.id, "too late");
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe("session_ended");
    });
  });

  describe("concurrent sessions", () => {
    const close = (gateway: Gateway, id: string, token = WRITER) =>
      gateway.app.inject({ method: "POST", url: `/v1/acp/sessions/${id}/close`, headers: headers(token) });

    it("should end a live session but keep it listed", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      await sendPrompt(gateway, session.id, "keep me");
      await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");

      const res = await close(gateway, session.id);
      expect(res.statusCode).toBe(200);
      expect(res.json().session).toMatchObject({ status: "closed", endReason: "user", isLive: false });
      const got = await gateway.app.inject({ method: "GET", url: `/v1/acp/sessions/${session.id}`, headers: headers() });
      expect(got.json().session).toMatchObject({ status: "closed", title: "keep me", reopen: "replay" });
    });

    it("should refuse to end a session twice", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      await close(gateway, session.id);
      const again = await close(gateway, session.id);
      expect(again.statusCode).toBe(409);
      expect(again.json().error.code).toBe("session_ended");
    });

    it("should forbid read-only tokens from ending a session", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      expect((await close(gateway, session.id, READER)).statusCode).toBe(403);
    });

    it("should free a slot under the session limit when an active session is ended", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      const { session: second } = (await createSession(gateway)).json();
      await sendPrompt(gateway, session.id, "needs permission");
      await waitForEvent(gateway, session.id, (e) => e.type === "permission_request");
      await sendPrompt(gateway, second.id, "needs permission");
      await waitForEvent(gateway, second.id, (e) => e.type === "permission_request");
      expect((await createSession(gateway)).statusCode).toBe(429);
      await close(gateway, session.id);
      expect((await createSession(gateway)).statusCode).toBe(201);
    });

    it("should count open permission requests on the session summary", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      await sendPrompt(gateway, session.id, "needs permission");
      const request = await waitForEvent(gateway, session.id, (e) => e.type === "permission_request");
      if (request.type !== "permission_request") throw new Error("unreachable");
      expect(gateway.sessions.summary(session.id).pendingPermissions).toBe(1);

      gateway.sessions.get(session.id).resolvePermission(request.requestId, "allow");
      expect(gateway.sessions.summary(session.id).pendingPermissions).toBe(0);
    });
  });

  describe("session history", () => {
    const rename = (gateway: Gateway, id: string, title: unknown, token = WRITER) =>
      gateway.app.inject({ method: "PATCH", url: `/v1/acp/sessions/${id}`, headers: headers(token), payload: { title } });

    it("should title a session from its first prompt, on one line and shortened", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      const long = `Draft   the spec\nfor ${"persistent ".repeat(10)}sessions`;
      await sendPrompt(gateway, session.id, long);
      await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
      await sendPrompt(gateway, session.id, "second prompt");
      await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended" && e.seq > 10);

      const title = gateway.sessions.summary(session.id).title!;
      expect(title.startsWith("Draft the spec for persistent")).toBe(true);
      expect(title.endsWith("…")).toBe(true);
      expect(title.length).toBeLessThanOrEqual(61);
    });

    it("should keep a user's name instead of deriving one from prompts", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      expect((await rename(gateway, session.id, "  My session  ")).json().session.title).toBe("My session");
      await sendPrompt(gateway, session.id, "a prompt");
      await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
      expect(gateway.sessions.summary(session.id).title).toBe("My session");
    });

    it("should rename ended sessions too", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      gateway.sessions.get(session.id).close();
      const res = await rename(gateway, session.id, "Archived");
      expect(res.statusCode).toBe(200);
      expect(gateway.sessions.summary(session.id).title).toBe("Archived");
    });

    it("should reject empty, overlong, and control-character names", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      for (const title of ["   ", "x".repeat(121), "two\nlines", 42]) {
        const res = await rename(gateway, session.id, title);
        expect(res.statusCode).toBe(400);
        expect(res.json().error.code).toBe("invalid_input");
      }
    });

    const patch = (gateway: Gateway, id: string, payload: unknown, token = WRITER) =>
      gateway.app.inject({ method: "PATCH", url: `/v1/acp/sessions/${id}`, headers: headers(token), payload: payload as object });

    it("should end a live session when it is archived and keep it registered", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      await sendPrompt(gateway, session.id, "keep me");
      await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");

      const res = await patch(gateway, session.id, { isArchived: true });
      expect(res.statusCode).toBe(200);
      expect(res.json().session).toMatchObject({ isArchived: true, isLive: false, status: "closed", endReason: "user" });
      expect(gateway.sessions.summary(session.id)).toMatchObject({ isArchived: true, title: "keep me" });
    });

    it("should list archived sessions flagged, and unarchive them without restarting the agent", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      await sendPrompt(gateway, session.id, "archive me");
      await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
      await patch(gateway, session.id, { isArchived: true });

      const list = await gateway.app.inject({ method: "GET", url: "/v1/acp/sessions?projectId=demo", headers: headers() });
      expect(list.json().sessions).toMatchObject([{ id: session.id, isArchived: true }]);

      const res = await patch(gateway, session.id, { isArchived: false });
      expect(res.json().session).toMatchObject({ isArchived: false, isLive: false });
    });

    it("should keep a session archived after the gateway restarts", async () => {
      const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "speckit-acp-gw-"));
      try {
        const first = makeGateway(inProcessConnector, [FAKE_SPEC], { stateDir });
        const { session } = (await createSession(first)).json();
        await sendPrompt(first, session.id, "archived across restarts");
        await waitForEvent(first, session.id, (e) => e.type === "turn_ended");
        await patch(first, session.id, { isArchived: true });
        await first.app.close();

        const second = makeGateway(inProcessConnector, [FAKE_SPEC], { stateDir });
        expect(second.sessions.summary(session.id)).toMatchObject({ isArchived: true, endReason: "user" });
      } finally {
        fs.rmSync(stateDir, { recursive: true, force: true });
      }
    });

    it("should rename and archive in one request", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      const res = await patch(gateway, session.id, { title: "Done", isArchived: true });
      expect(res.json().session).toMatchObject({ title: "Done", isArchived: true });
    });

    it("should reject an empty patch or a non-boolean isArchived without changing anything", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      for (const payload of [{}, { isArchived: "yes" }, { title: "", isArchived: true }]) {
        const res = await patch(gateway, session.id, payload);
        expect(res.statusCode).toBe(400);
        expect(res.json().error.code).toBe("invalid_input");
      }
      expect(gateway.sessions.summary(session.id)).toMatchObject({ isArchived: false, isLive: true });
    });

    it("should forbid read-only tokens from archiving", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      expect((await patch(gateway, session.id, { isArchived: true }, READER)).statusCode).toBe(403);
      expect(gateway.sessions.summary(session.id).isArchived).toBe(false);
    });

    it("should forbid read-only tokens from renaming or deleting", async () => {
      const gateway = makeGateway();
      const { session } = (await createSession(gateway)).json();
      expect((await rename(gateway, session.id, "nope", READER)).statusCode).toBe(403);
      const del = await gateway.app.inject({ method: "DELETE", url: `/v1/acp/sessions/${session.id}`, headers: headers(READER) });
      expect(del.statusCode).toBe(403);
    });

    it("should delete live and ended sessions from the registry", async () => {
      const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "speckit-acp-gw-"));
      try {
        const gateway = makeGateway(inProcessConnector, [FAKE_SPEC], { stateDir });
        const live = (await createSession(gateway)).json().session;
        const ended = (await createSession(gateway)).json().session;
        gateway.sessions.get(ended.id).close();

        for (const id of [live.id, ended.id]) {
          const del = await gateway.app.inject({ method: "DELETE", url: `/v1/acp/sessions/${id}`, headers: headers() });
          expect(del.statusCode).toBe(200);
          const got = await gateway.app.inject({ method: "GET", url: `/v1/acp/sessions/${id}`, headers: headers() });
          expect(got.statusCode).toBe(404);
        }
      } finally {
        fs.rmSync(stateDir, { recursive: true, force: true });
      }
    });

    it("should list a project's ended sessions newest first and leave out unused ones", async () => {
      const gateway = makeGateway();
      const older = (await createSession(gateway)).json().session;
      await sendPrompt(gateway, older.id, "older");
      await waitForEvent(gateway, older.id, (e) => e.type === "turn_ended");
      gateway.sessions.get(older.id).close();
      const unused = (await createSession(gateway)).json().session;
      gateway.sessions.get(unused.id).close();
      const newer = (await createSession(gateway)).json().session;
      await sendPrompt(gateway, newer.id, "newer");
      await waitForEvent(gateway, newer.id, (e) => e.type === "turn_ended");

      const res = await gateway.app.inject({ method: "GET", url: "/v1/acp/sessions?projectId=demo", headers: headers() });
      expect(res.json().sessions.map((s: { id: string }) => s.id)).toEqual([newer.id, older.id]);
    });
  });
});

describe("agent questions (ACP elicitation)", () => {
  type QuestionRequest = Extract<GatewayEvent, { type: "question_request" }>;

  async function ask(gateway: Gateway, scenario: string) {
    const { session } = (await createSession(gateway)).json();
    await sendPrompt(gateway, session.id, `please ask ${scenario}`);
    const event = (await waitForEvent(gateway, session.id, (e) => e.type === "question_request")) as QuestionRequest;
    return { sessionId: session.id as string, question: event.question };
  }

  const answer = (gateway: Gateway, sessionId: string, questionId: string, payload: object, token = WRITER) =>
    gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/questions/${questionId}`,
      headers: headers(token),
      payload,
    });

  const resolvedOutcome = async (gateway: Gateway, sessionId: string) =>
    waitForEvent(gateway, sessionId, (e) => e.type === "question_resolved");

  it("should advertise form and url elicitation to the agent", async () => {
    const gateway = makeGateway();
    await createSession(gateway);
    expect(lastClientCapabilities.value).toMatchObject({ elicitation: { form: {}, url: {} } });
  });

  it("should deliver an accepted choice to the agent and record the answer", async () => {
    const gateway = makeGateway();
    const { sessionId, question } = await ask(gateway, "choice");
    expect(question).toMatchObject({ mode: "form", toolCallId: "tool-ask", message: "What kind of middleware would you like me to code?" });
    expect(gateway.sessions.summary(sessionId).pendingQuestions).toBe(1);

    const res = await answer(gateway, sessionId, question.questionId, { action: "accept", content: { kind: "1" } });
    expect(res.statusCode).toBe(200);
    expect(await resolvedOutcome(gateway, sessionId)).toMatchObject({ outcome: "accepted", content: { kind: "1" } });
    await waitForEvent(gateway, sessionId, (e) => e.type === "turn_ended");
    expect(messageText(gateway, sessionId)).toContain('elicitation: accept {"kind":"1"}');
    expect(gateway.sessions.summary(sessionId).pendingQuestions).toBe(0);
  });

  it("should tell the agent when the user declines", async () => {
    const gateway = makeGateway();
    const { sessionId, question } = await ask(gateway, "choice");
    expect((await answer(gateway, sessionId, question.questionId, { action: "decline" })).statusCode).toBe(200);
    expect(await resolvedOutcome(gateway, sessionId)).toMatchObject({ outcome: "declined" });
    expect(await resolvedOutcome(gateway, sessionId)).not.toHaveProperty("content");
    await waitForEvent(gateway, sessionId, (e) => e.type === "turn_ended");
    expect(messageText(gateway, sessionId)).toContain("elicitation: decline null");
  });

  it("should answer an open question with cancel when the turn is cancelled", async () => {
    const gateway = makeGateway();
    const { sessionId } = await ask(gateway, "choice");
    await gateway.app.inject({ method: "POST", url: `/v1/acp/sessions/${sessionId}/cancel`, headers: headers() });
    expect(await resolvedOutcome(gateway, sessionId)).toMatchObject({ outcome: "cancelled" });
    expect(await waitForEvent(gateway, sessionId, (e) => e.type === "turn_ended")).toMatchObject({ stopReason: "cancelled" });
  });

  it("should accept only the first answer to a question", async () => {
    const gateway = makeGateway();
    const { sessionId, question } = await ask(gateway, "choice");
    await answer(gateway, sessionId, question.questionId, { action: "decline" });
    const second = await answer(gateway, sessionId, question.questionId, { action: "accept", content: { kind: "2" } });
    expect(second.statusCode).toBe(409);
    expect(second.json().error).toMatchObject({ code: "question_closed", details: { outcome: "declined" } });
  });

  it("should return 404 for a question id the run never issued", async () => {
    const gateway = makeGateway();
    const { sessionId } = await ask(gateway, "choice");
    const res = await answer(gateway, sessionId, "00000000-0000-4000-8000-000000000000", { action: "decline" });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("question_not_found");
  });

  it("should reject malformed responses", async () => {
    const gateway = makeGateway();
    const { sessionId, question } = await ask(gateway, "choice");
    for (const payload of [{}, { action: "maybe" }, { action: "accept", content: "kind=1" }, { action: "accept", content: [1] }]) {
      const res = await answer(gateway, sessionId, question.questionId, payload);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe("invalid_input");
    }
  });

  it("should return per-field errors for an invalid answer and keep the question open", async () => {
    const gateway = makeGateway();
    const { sessionId, question } = await ask(gateway, "form");
    const res = await answer(gateway, sessionId, question.questionId, {
      action: "accept",
      content: { name: "Bad Name", port: 70000, platforms: [] },
    });
    expect(res.statusCode).toBe(400);
    const { code, details } = res.json().error;
    expect(code).toBe("invalid_answer");
    expect(Object.keys(details.fields).sort()).toEqual(["name", "platforms", "port"]);
    expect(gateway.sessions.summary(sessionId).pendingQuestions).toBe(1);
  });

  it("should deliver a valid multi-field answer with its JSON types", async () => {
    const gateway = makeGateway();
    const { sessionId, question } = await ask(gateway, "form");
    const content = { name: "auth-hook", port: 8080, ratio: 0.5, withTests: false, platforms: ["web", "ios"] };
    expect((await answer(gateway, sessionId, question.questionId, { action: "accept", content })).statusCode).toBe(200);
    await waitForEvent(gateway, sessionId, (e) => e.type === "turn_ended");
    expect(messageText(gateway, sessionId)).toContain(`elicitation: accept ${JSON.stringify(content)}`);
  });

  it("should mark a question withdrawn when the agent stops waiting for it", async () => {
    const gateway = makeGateway();
    const { sessionId, question } = await ask(gateway, "withdraw");
    expect(await resolvedOutcome(gateway, sessionId)).toMatchObject({ outcome: "withdrawn" });
    const late = await answer(gateway, sessionId, question.questionId, { action: "decline" });
    expect(late.statusCode).toBe(409);
    expect(late.json().error.details).toEqual({ outcome: "withdrawn" });
  });

  it("should close an open question when the session ends", async () => {
    const gateway = makeGateway();
    const { sessionId } = await ask(gateway, "choice");
    const run = gateway.sessions.get(sessionId);
    run.close();
    expect(run.eventsAfter(0).find((e) => e.type === "question_resolved")).toMatchObject({ outcome: "closed" });
  });

  it("should allow only decline or cancel for a question it can't show", async () => {
    const gateway = makeGateway();
    const { sessionId, question } = await ask(gateway, "weird");
    expect(question.mode).toBe("unsupported");
    const accepted = await answer(gateway, sessionId, question.questionId, { action: "accept", content: {} });
    expect(accepted.statusCode).toBe(409);
    expect(accepted.json().error.code).toBe("question_unsupported");
    expect((await answer(gateway, sessionId, question.questionId, { action: "decline" })).statusCode).toBe(200);
  });

  it("should forbid read-only tokens from answering", async () => {
    const gateway = makeGateway();
    const { sessionId, question } = await ask(gateway, "choice");
    expect((await answer(gateway, sessionId, question.questionId, { action: "decline" }, READER)).statusCode).toBe(403);
  });

  it("should keep a pending question answerable after the event stream reconnects", async () => {
    const gateway = makeGateway();
    const { sessionId } = await ask(gateway, "choice");
    const address = await gateway.app.listen({ host: "127.0.0.1", port: 0 });
    const replayed = await readEvents(address, sessionId, 0, gateway.sessions.get(sessionId).eventsAfter(0).length);
    const request = replayed.find((e): e is QuestionRequest => e.type === "question_request");
    if (!request) throw new Error("question was not replayed");
    const res = await answer(gateway, sessionId, request.question.questionId, { action: "accept", content: { kind: "3" } });
    expect(res.statusCode).toBe(200);
  });

  it("should complete a link request after the user accepts and the agent confirms", async () => {
    const gateway = makeGateway();
    const { sessionId, question } = await ask(gateway, "url");
    expect(question).toMatchObject({ mode: "url", urlHost: "example.com", isUrlSafe: true });
    expect((await answer(gateway, sessionId, question.questionId, { action: "accept" })).statusCode).toBe(200);
    await waitForEvent(gateway, sessionId, (e) => e.type === "question_resolved" && e.outcome === "completed");
    const outcomes = gateway.sessions
      .get(sessionId)
      .eventsAfter(0)
      .flatMap((e) => (e.type === "question_resolved" ? [e.outcome] : []));
    expect(outcomes).toEqual(["accepted", "completed"]);
  });

  it("should refuse to accept a link that is not https", async () => {
    const gateway = makeGateway();
    const { sessionId, question } = await ask(gateway, "http");
    expect(question.isUrlSafe).toBe(false);
    expect((await answer(gateway, sessionId, question.questionId, { action: "accept" })).json().error.code).toBe("question_unsupported");
    expect((await answer(gateway, sessionId, question.questionId, { action: "decline" })).statusCode).toBe(200);
  });
});

describe("image prompt attachments (US1)", () => {
  const PNG_HEADER = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);
  const TINY_PNG_B64 = Buffer.from(PNG_HEADER).toString("base64");

  function makePngBase64(bytes: number): string {
    const buf = Buffer.alloc(bytes);
    buf.set(PNG_HEADER, 0);
    return buf.toString("base64");
  }

  it("should accept text + image prompts, forward ACP ImageContent blocks, and emit turn_started.images", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    const res = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: {
        text: "Explain this screenshot",
        images: [{ mimeType: "image/png", data: TINY_PNG_B64, name: "screen.png" }],
      },
    });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ accepted: true, mode: "turn" });
    await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");

    expect(lastPromptBlocks.value).toEqual([
      { type: "image", mimeType: "image/png", data: TINY_PNG_B64 },
      { type: "text", text: expect.stringContaining("Explain this screenshot") },
    ]);
    const started = gateway.sessions
      .get(session.id)
      .eventsAfter(0)
      .find((e) => e.type === "turn_started");
    expect(started).toMatchObject({
      type: "turn_started",
      text: "Explain this screenshot",
      images: [
        {
          id: expect.stringMatching(/^[0-9a-f-]{36}$/i),
          mimeType: "image/png",
          byteSize: PNG_HEADER.byteLength,
          name: "screen.png",
          data: TINY_PNG_B64,
        },
      ],
    });
    expect(messageText(gateway, session.id)).toContain(`image/png:${TINY_PNG_B64.length}`);
  });

  it("should accept image-only prompts without sending an empty ACP text block", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    const res = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: {
        images: [{ mimeType: "image/png", data: TINY_PNG_B64, name: "only.png" }],
      },
    });
    expect(res.statusCode).toBe(202);
    await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");

    expect(lastPromptBlocks.value).toEqual([{ type: "image", mimeType: "image/png", data: TINY_PNG_B64 }]);
    const started = gateway.sessions
      .get(session.id)
      .eventsAfter(0)
      .find((e) => e.type === "turn_started");
    expect(started).toMatchObject({
      type: "turn_started",
      text: "",
      images: [{ mimeType: "image/png", name: "only.png", data: TINY_PNG_B64 }],
    });
  });

  it("should return structured 400 invalid_image and 400 invalid_input errors", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();

    const empty = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: { text: "   ", images: [] },
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json().error.code).toBe("invalid_input");

    const badMime = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: {
        images: [{ mimeType: "image/svg+xml", data: Buffer.from("<svg/>").toString("base64") }],
      },
    });
    expect(badMime.statusCode).toBe(400);
    expect(badMime.json().error).toMatchObject({
      code: "invalid_image",
      details: { index: 0, reason: "unsupported_mime" },
    });

    const badMagic = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: {
        images: [{ mimeType: "image/png", data: Buffer.from("not-a-png").toString("base64") }],
      },
    });
    expect(badMagic.statusCode).toBe(400);
    expect(badMagic.json().error).toMatchObject({
      code: "invalid_image",
      details: { index: 0, reason: "magic_mismatch" },
    });
  });

  it("should allow payloads > 256 KiB on /prompt while preserving the 256 KiB cap on other routes", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    const mediumPng = makePngBase64(512 * 1024);

    const promptRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: { images: [{ mimeType: "image/png", data: mediumPng, name: "medium.png" }] },
    });
    expect(promptRes.statusCode).toBe(202);
    await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");

    const hugePatch = await gateway.app.inject({
      method: "PATCH",
      url: `/v1/acp/sessions/${session.id}`,
      headers: headers(),
      payload: { title: "x".repeat(300 * 1024) },
    });
    expect(hugePatch.statusCode).toBe(413);
  });

  it("should enforce read-only 403 and invisible-project 404 on image prompts", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    const payload = { images: [{ mimeType: "image/png", data: TINY_PNG_B64 }] };

    const readerRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(READER),
      payload,
    });
    expect(readerRes.statusCode).toBe(403);

    const outsiderRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(OUTSIDER),
      payload,
    });
    expect(outsiderRes.statusCode).toBe(404);
  });

  it("should never write raw base64 image payloads to SQLite or gateway logs", async () => {
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "speckit-acp-img-"));
    try {
      const logLines: string[] = [];
      const logStream = new Writable({
        write(chunk, _enc, cb) {
          logLines.push(chunk.toString("utf8"));
          cb();
        },
      });
      const gateway = makeGateway(inProcessConnector, [FAKE_SPEC], {
        stateDir,
        logger: { level: "debug", stream: logStream },
      });

      const markerPayload = Buffer.concat([PNG_HEADER, Buffer.from("UNIQUE_IMAGE_SECRET_BYTES_MARKER_12345")]).toString(
        "base64",
      );
      const { session } = (await createSession(gateway)).json();
      const res = await gateway.app.inject({
        method: "POST",
        url: `/v1/acp/sessions/${session.id}/prompt`,
        headers: headers(),
        payload: {
          text: "Inspect this",
          images: [{ mimeType: "image/png", data: markerPayload, name: "secret.png" }],
        },
      });
      expect(res.statusCode).toBe(202);
      await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");

      // Also test rejected invalid image payload is never logged.
      await gateway.app.inject({
        method: "POST",
        url: `/v1/acp/sessions/${session.id}/prompt`,
        headers: headers(),
        payload: {
          images: [{ mimeType: "image/jpeg", data: markerPayload, name: "wrong-mime.jpg" }],
        },
      });
      await gateway.app.close();

      const dbBytes = fs.readFileSync(path.join(stateDir, "sessions.db"));
      expect(dbBytes.includes(Buffer.from(markerPayload))).toBe(false);
      expect(dbBytes.includes(Buffer.from("UNIQUE_IMAGE_SECRET_BYTES_MARKER_12345"))).toBe(false);
      const allLogs = logLines.join("");
      expect(allLogs.length).toBeGreaterThan(0);
      expect(allLogs).not.toContain(markerPayload);
      expect(allLogs).not.toContain("UNIQUE_IMAGE_SECRET_BYTES_MARKER_12345");
    } finally {
      fs.rmSync(stateDir, { recursive: true, force: true });
    }
  });
});

describe("vision capability gating (US3)", () => {
  const TINY_PNG_B64 = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]).toString("base64");

  it("should expose promptCapabilities.image: true on SessionSummary and session_config for vision agents, and omit on closed history", async () => {
    const gateway = makeGateway();
    const created = await createSession(gateway);
    expect(created.statusCode).toBe(201);
    const { session } = created.json();
    expect(session.promptCapabilities).toEqual({ image: true, steering: false });

    const config = await waitForEvent(gateway, session.id, (e) => e.type === "session_config");
    if (config.type !== "session_config") throw new Error("unreachable");
    expect(config.promptCapabilities).toEqual({ image: true, steering: false });

    // Model _meta is preserved verbatim for per-model vision detection in the browser.
    const modelOption = config.configOptions.find((o) => o.id === "model");
    expect(modelOption && modelOption.type === "select").toBe(true);
    if (modelOption && modelOption.type === "select") {
      const flat = modelOption.options.flatMap((entry) => ("group" in entry ? entry.options : [entry]));
      expect(flat.find((c) => c.value === "text-only")?._meta).toEqual({ vision: false });
      expect(flat.find((c) => c.value === "neon-4")?._meta).toEqual({ vision: true });
    }

    // Ended history rows omit promptCapabilities (no DB persistence).
    await sendPrompt(gateway, session.id, "hello");
    await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
    gateway.sessions.get(session.id).close();
    const closed = await gateway.app.inject({
      method: "GET",
      url: `/v1/acp/sessions/${session.id}`,
      headers: headers(),
    });
    expect(closed.json().session.promptCapabilities).toBeUndefined();
  });

  it("should expose promptCapabilities.image: false and reject image prompts with 409 image_not_supported for non-vision agents", async () => {
    const nonVisionConnector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({ capabilities: { ...ALL_CAPABILITIES, image: false } }),
      dispose: () => {},
    });
    const gateway = makeGateway(nonVisionConnector);
    const { session } = (await createSession(gateway)).json();
    expect(session.promptCapabilities).toEqual({ image: false, steering: false });

    const config = await waitForEvent(gateway, session.id, (e) => e.type === "session_config");
    expect(config).toMatchObject({ type: "session_config", promptCapabilities: { image: false } });

    const rejected = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: {
        text: "Look at this",
        images: [{ mimeType: "image/png", data: TINY_PNG_B64, name: "pic.png" }],
      },
    });
    expect(rejected.statusCode).toBe(409);
    expect(rejected.json().error).toMatchObject({
      code: "image_not_supported",
      details: { agentId: "fake" },
    });

    // Text-only prompts continue to work normally on non-vision agents.
    const textOnly = await sendPrompt(gateway, session.id, "text still works");
    expect(textOnly.statusCode).toBe(202);
    await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
  });

  it("should fail closed to promptCapabilities.image: false when initialize omits or sends malformed capabilities", async () => {
    for (const rawCapabilities of [
      {},
      { promptCapabilities: {} },
      { promptCapabilities: { image: "true" } },
      { promptCapabilities: null },
    ]) {
      const connector: AgentConnector = () => ({
        kind: "in-process",
        agent: createFakeAgent({ rawCapabilities }),
        dispose: () => {},
      });
      const gateway = makeGateway(connector);
      const { session } = (await createSession(gateway)).json();
      expect(session.promptCapabilities).toEqual({ image: false, steering: false });
      const res = await gateway.app.inject({
        method: "POST",
        url: `/v1/acp/sessions/${session.id}/prompt`,
        headers: headers(),
        payload: { images: [{ mimeType: "image/png", data: TINY_PNG_B64 }] },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe("image_not_supported");
    }
  });
});

describe("sent image inspection, memory budget eviction, replay, and fallback titles (US4)", () => {
  const PNG_HEADER = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);

  function makePng(byteSize: number, id: string, name?: string) {
    const buf = Buffer.alloc(byteSize);
    buf.set(PNG_HEADER, 0);
    return {
      id,
      mimeType: "image/png" as const,
      data: buf.toString("base64"),
      byteSize,
      ...(name ? { name } : {}),
    };
  }

  it("should retain turn_started.images on live event replay and evict oldest turns FIFO when exceeding imageBufferBytes", async () => {
    const session = new AgentSession({
      spec: FAKE_SPEC,
      projectId: "demo",
      cwd: PROJECT_DIR,
      mcpServers: [],
      connector: inProcessConnector,
      imageBufferBytes: 200,
    });
    await session.start();

    const img1 = makePng(120, "img-1", "first.png");
    const img2 = makePng(120, "img-2", "second.png");
    const img3 = makePng(250, "img-3", "oversized-for-budget.png");

    await session.prompt("turn 1", [img1]);
    // Still within 200-byte budget: turn 1 retains its base64 data.
    const afterTurn1 = session.eventsAfter(0).filter((e) => e.type === "turn_started");
    expect(afterTurn1[0]?.type === "turn_started" && afterTurn1[0].images?.[0]).toMatchObject({
      id: "img-1",
      data: img1.data,
    });

    // Turn 2 pushes total to 240 > 200: turn 1 is evicted FIFO, turn 2 stays retained.
    await session.prompt("turn 2", [img2]);
    const afterTurn2 = session.eventsAfter(0).filter((e) => e.type === "turn_started");
    expect(afterTurn2[0]?.type === "turn_started" && afterTurn2[0].images?.[0]).toEqual({
      id: "img-1",
      mimeType: "image/png",
      byteSize: 120,
      name: "first.png",
      evicted: true,
    });
    expect(afterTurn2[1]?.type === "turn_started" && afterTurn2[1].images?.[0]).toMatchObject({
      id: "img-2",
      data: img2.data,
    });

    // Turn 3 exceeds the whole 200-byte budget alone: turn 2 is evicted, turn 3 is never evicted on entry.
    await session.prompt("turn 3", [img3]);
    const afterTurn3 = session.eventsAfter(0).filter((e) => e.type === "turn_started");
    expect(afterTurn3[1]?.type === "turn_started" && afterTurn3[1].images?.[0]).toMatchObject({
      id: "img-2",
      evicted: true,
    });
    expect(afterTurn3[1]?.type === "turn_started" && afterTurn3[1].images?.[0]?.data).toBeUndefined();
    expect(afterTurn3[2]?.type === "turn_started" && afterTurn3[2].images?.[0]).toMatchObject({
      id: "img-3",
      data: img3.data,
    });

    session.close();
  });

  it("should replay user_message_chunk image blocks when reopening an ended session via session/load", async () => {
    const gateway = makeGateway();
    const { session } = (await createSession(gateway)).json();
    const pngB64 = Buffer.from(PNG_HEADER).toString("base64");

    const promptRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: {
        text: "Review diagram",
        images: [{ mimeType: "image/png", data: pngB64, name: "arch.png" }],
      },
    });
    expect(promptRes.statusCode).toBe(202);
    await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");

    // End the session, then reopen so fake-agent replays via session/load.
    gateway.sessions.get(session.id).close();
    const reopened = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/reopen`,
      headers: headers(),
    });
    expect(reopened.statusCode).toBe(200);

    const events = gateway.sessions.get(session.id).eventsAfter(0);
    const replayedImage = events.find(
      (e) =>
        e.type === "update" &&
        e.update.sessionUpdate === "user_message_chunk" &&
        e.update.content.type === "image",
    );
    expect(replayedImage).toMatchObject({
      type: "update",
      update: {
        sessionUpdate: "user_message_chunk",
        content: { type: "image", mimeType: "image/png", data: pngB64 },
      },
    });
  });

  it("should derive fallback session titles automatically for image-only first turns", async () => {
    const gateway = makeGateway();
    const pngB64 = Buffer.from(PNG_HEADER).toString("base64");

    const s1 = (await createSession(gateway)).json().session;
    await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${s1.id}/prompt`,
      headers: headers(),
      payload: { images: [{ mimeType: "image/png", data: pngB64, name: "broken-nav.png" }] },
    });
    await waitForEvent(gateway, s1.id, (e) => e.type === "turn_ended");
    expect(gateway.sessions.summary(s1.id).title).toBe("broken-nav.png");

    const s2 = (await createSession(gateway)).json().session;
    await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${s2.id}/prompt`,
      headers: headers(),
      payload: { images: [{ mimeType: "image/png", data: pngB64 }] },
    });
    await waitForEvent(gateway, s2.id, (e) => e.type === "turn_ended");
    expect(gateway.sessions.summary(s2.id).title).toBe("Image attachment");
  });
});

describe("automatic session titles (feature 006)", () => {
  function makeTitleCounters() {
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

  it("T11: should return 202 immediately, generate an isolated title without transcript pollution, emit session_title, and persist across reload", async () => {
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "speckit-acp-titles-t11-"));
    const counters = makeTitleCounters();
    let helperDisposed = 0;

    const connector: AgentConnector = () => {
      const isHelper = counters.spawns > 0;
      return {
        kind: "in-process",
        agent: createFakeAgent({
          titleResponse: "Fix mobile login timeout",
          titleDelayMs: 60,
          counters,
        }),
        dispose: () => {
          if (isHelper) helperDisposed += 1;
        },
      };
    };

    try {
      const gateway = makeGateway(connector, [FAKE_SPEC], {
        stateDir,
        config: { titleGenDelayMs: 25, titleGenTimeoutMs: 2_000 },
      });
      const { session } = (await createSession(gateway)).json();

      const noisyPrompt =
        "/speckit-specify Hey can you check why when I tap login after 5 minutes on mobile Safari it hangs forever?\n```ts\nthrow new Error('timeout');\n```";
      const t0 = performance.now();
      const promptRes = await sendPrompt(gateway, session.id, noisyPrompt);
      const promptElapsedMs = performance.now() - t0;

      expect(promptRes.statusCode).toBe(202);
      expect(promptRes.json()).toEqual({ accepted: true, mode: "turn" });
      // Must return immediately without waiting for the 60ms background helper
      expect(promptElapsedMs).toBeLessThan(60);

      // Immediately shows a cleaned provisional title (slash command + code block stripped)
      const provisionalSummary = gateway.sessions.summary(session.id);
      expect(provisionalSummary.title).toBe("Hey can you check why when I tap login after 5 minutes on…");
      expect(provisionalSummary.titleSource).toBe("provisional");

      // Active turn finishes cleanly with zero extra transcript messages
      await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
      const activityBeforeTitle = gateway.sessions.summary(session.id).lastActivityAt;

      // Isolated background title arrives via SSE session_title
      const titleEvent = await waitForEvent(
        gateway,
        session.id,
        (e) => e.type === "session_title" && e.source === "generated",
      );
      expect(titleEvent).toMatchObject({
        type: "session_title",
        title: "Fix mobile login timeout",
        source: "generated",
      });

      const updated = gateway.sessions.summary(session.id);
      expect(updated.title).toBe("Fix mobile login timeout");
      expect(updated.titleSource).toBe("generated");
      // Automatic title update does not reorder the sidebar by bumping lastActivityAt
      expect(updated.lastActivityAt).toBe(activityBeforeTitle);

      // Zero extra turns or messages in the active session event log
      const events = gateway.sessions.get(session.id).eventsAfter(0);
      expect(events.filter((e) => e.type === "turn_started")).toHaveLength(1);
      expect(events.filter((e) => e.type === "turn_ended")).toHaveLength(1);
      const agentChunks = events.filter(
        (e) => e.type === "update" && e.update.sessionUpdate === "agent_message_chunk",
      );
      expect(agentChunks).toHaveLength(1);

      expect(counters.titleSpawns).toBe(1);
      expect(counters.titleDeletes).toBe(1);
      expect(helperDisposed).toBe(1);

      // Persists across gateway restart / reload from SQLite
      await gateway.app.close();
      gateways.pop();
      const reloaded = makeGateway(connector, [FAKE_SPEC], {
        stateDir,
        config: { titleGenDelayMs: 25, titleGenTimeoutMs: 2_000 },
      });
      const persisted = reloaded.sessions.summary(session.id);
      expect(persisted.title).toBe("Fix mobile login timeout");
      expect(persisted.titleSource).toBe("generated");
    } finally {
      fs.rmSync(stateDir, { recursive: true, force: true });
    }
  });

  it("T10: should adopt native session_info_update before grace delay with 0 helper spawns and persist titleSource: native", async () => {
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "speckit-acp-titles-t10-"));
    const counters = makeTitleCounters();
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({
        nativeTitle: '  "Fix login redirect loop."  ',
        titleResponse: "Fallback helper title",
        counters,
      }),
      dispose: () => {},
    });

    try {
      const gateway = makeGateway(connector, [FAKE_SPEC], {
        stateDir,
        config: { titleGenDelayMs: 80, titleGenTimeoutMs: 2_000 },
      });
      const { session } = (await createSession(gateway)).json();
      await sendPrompt(gateway, session.id, "Investigate why login keeps redirecting after OAuth callback");

      const titleEvent = await waitForEvent(
        gateway,
        session.id,
        (e) => e.type === "session_title" && e.source === "native",
      );
      expect(titleEvent).toMatchObject({
        type: "session_title",
        title: "Fix login redirect loop",
        source: "native",
      });

      // Wait past the grace delay to confirm zero background helpers were spawned
      await new Promise((r) => setTimeout(r, 140));
      expect(counters.titleSpawns).toBe(0);
      expect(gateway.sessions.summary(session.id)).toMatchObject({
        title: "Fix login redirect loop",
        titleSource: "native",
      });

      await gateway.app.close();
      gateways.pop();
      const reloaded = makeGateway(connector, [FAKE_SPEC], { stateDir });
      expect(reloaded.sessions.summary(session.id)).toMatchObject({
        title: "Fix login redirect loop",
        titleSource: "native",
      });
    } finally {
      fs.rmSync(stateDir, { recursive: true, force: true });
    }
  });

  it("T12: should let native session_info_update arriving mid-generation win, abort the helper, and ignore null/invalid native titles", async () => {
    const counters = makeTitleCounters();
    let helperDisposed = 0;

    // Part A: late native title arrives while background helper is already running
    const connector: AgentConnector = () => {
      const isHelper = counters.spawns > 0;
      return {
        kind: "in-process",
        agent: createFakeAgent({
          nativeTitle: "Native mid-flight title",
          nativeTitleAsync: true,
          nativeTitleDelayMs: 60,
          titleResponse: "Late background title",
          titleDelayMs: 250,
          counters,
        }),
        dispose: () => {
          if (isHelper) helperDisposed += 1;
        },
      };
    };

    const gateway = makeGateway(connector, [FAKE_SPEC], {
      config: { titleGenDelayMs: 10, titleGenTimeoutMs: 2_000 },
    });
    const { session } = (await createSession(gateway)).json();
    await sendPrompt(gateway, session.id, "Refactor authentication middleware for multi-tenant tokens");

    const nativeEvt = await waitForEvent(
      gateway,
      session.id,
      (e) => e.type === "session_title" && e.source === "native",
    );
    expect(nativeEvt).toMatchObject({ title: "Native mid-flight title", source: "native" });

    // Wait past the helper's original 250ms delay to verify it was aborted & never overwrote native title
    await new Promise((r) => setTimeout(r, 300));
    expect(helperDisposed).toBe(1);
    expect(gateway.sessions.summary(session.id)).toMatchObject({
      title: "Native mid-flight title",
      titleSource: "native",
    });

    // Part B: null/invalid native title is ignored and falls through to background generation
    const countersInvalid = makeTitleCounters();
    const invalidNativeGateway = makeGateway(
      () => ({
        kind: "in-process",
        agent: createFakeAgent({
          nativeTitle: "I cannot generate a title for this.",
          titleResponse: "Clean background fallback",
          counters: countersInvalid,
        }),
        dispose: () => {},
      }),
      [FAKE_SPEC],
      { config: { titleGenDelayMs: 20, titleGenTimeoutMs: 2_000 } },
    );
    const { session: s2 } = (await createSession(invalidNativeGateway)).json();
    await sendPrompt(invalidNativeGateway, s2.id, "Debug cache invalidation in worker queue");
    const genEvt = await waitForEvent(
      invalidNativeGateway,
      s2.id,
      (e) => e.type === "session_title" && e.source === "generated",
    );
    expect(genEvt).toMatchObject({ title: "Clean background fallback", source: "generated" });
    expect(countersInvalid.titleSpawns).toBe(1);
  });

  it("T13: should skip turn-1 helper on trivial greetings, refine once on the first substantive follow-up, and stay stable on turn 3", async () => {
    const counters = makeTitleCounters();
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({
        titleResponse: "Optimize slow SQLite queries",
        counters,
      }),
      dispose: () => {},
    });

    const gateway = makeGateway(connector, [FAKE_SPEC], {
      config: { titleGenDelayMs: 25, titleGenTimeoutMs: 2_000 },
    });
    const { session } = (await createSession(gateway)).json();

    // Turn 1: trivial greeting -> provisional "Hello", 0 background spawns
    await sendPrompt(gateway, session.id, "Hello");
    await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
    await new Promise((r) => setTimeout(r, 80));
    expect(gateway.sessions.summary(session.id)).toMatchObject({
      title: "Hello",
      titleSource: "provisional",
    });
    expect(counters.titleSpawns).toBe(0);

    // Turn 2: substantive task -> single background refinement
    await sendPrompt(gateway, session.id, "Investigate slow SQLite queries in session registry");
    await waitForEvent(gateway, session.id, (e) => e.type === "session_title" && e.source === "generated");
    expect(gateway.sessions.summary(session.id)).toMatchObject({
      title: "Optimize slow SQLite queries",
      titleSource: "generated",
    });
    expect(counters.titleSpawns).toBe(1);

    // Wait for turn 2 to complete before sending turn 3
    const turn2EndCount = () =>
      gateway.sessions
        .get(session.id)
        .eventsAfter(0)
        .filter((e) => e.type === "turn_ended").length;
    while (turn2EndCount() < 2) await new Promise((r) => setTimeout(r, 10));

    // Turn 3: follow-up message -> title stays stable, 0 additional spawns
    await sendPrompt(gateway, session.id, "Now add benchmarks for 10,000 sessions");
    while (turn2EndCount() < 3) await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 80));
    expect(gateway.sessions.summary(session.id)).toMatchObject({
      title: "Optimize slow SQLite queries",
      titleSource: "generated",
    });
    expect(counters.titleSpawns).toBe(1);
  });

  it("T14: should lock manual renames immediately, emit session_title, abort in-flight helpers, and ignore late native updates", async () => {
    const counters = makeTitleCounters();
    let helperDisposed = 0;
    const connector: AgentConnector = () => {
      const isHelper = counters.spawns > 0;
      return {
        kind: "in-process",
        agent: createFakeAgent({
          titleResponse: "Background title that must lose",
          titleDelayMs: 250,
          nativeTitle: "Late native title that must lose",
          nativeTitleAsync: true,
          nativeTitleDelayMs: 120,
          counters,
        }),
        dispose: () => {
          if (isHelper) helperDisposed += 1;
        },
      };
    };

    const gateway = makeGateway(connector, [FAKE_SPEC], {
      config: { titleGenDelayMs: 10, titleGenTimeoutMs: 2_000 },
    });
    const { session } = (await createSession(gateway)).json();
    await sendPrompt(gateway, session.id, "Build persistent retry queue for webhook delivery");

    // Wait briefly so the background helper is actively in flight
    await new Promise((r) => setTimeout(r, 40));

    const renameRes = await gateway.app.inject({
      method: "PATCH",
      url: `/v1/acp/sessions/${session.id}`,
      headers: headers(),
      payload: { title: "Webhook retry audit" },
    });
    expect(renameRes.statusCode).toBe(200);
    expect(renameRes.json().session).toMatchObject({
      title: "Webhook retry audit",
      titleSource: "custom",
    });

    // Live rename must emit a session_title SSE event with source: "custom"
    const customEvt = await waitForEvent(
      gateway,
      session.id,
      (e) => e.type === "session_title" && e.source === "custom",
    );
    expect(customEvt).toMatchObject({ title: "Webhook retry audit", source: "custom" });

    // Wait past both native delay (120ms) and helper delay (250ms)
    await new Promise((r) => setTimeout(r, 300));
    expect(helperDisposed).toBe(1);
    expect(gateway.sessions.summary(session.id)).toMatchObject({
      title: "Webhook retry audit",
      titleSource: "custom",
    });
  });

  it("T15: should retain provisional title on timeout/error/refusal without disrupting active turn, leaking helpers, or logging raw prompts", async () => {
    const secretPrompt = "SECRET_PROMPT_XYZ_98765 investigate payment settlement timeout";
    const cases: Array<{ label: string; agentOpts: Record<string, unknown>; timeoutMs?: number }> = [
      { label: "timeout", agentOpts: { titleTimeout: true }, timeoutMs: 80 },
      { label: "error", agentOpts: { titleError: "upstream rate limit" } },
      { label: "refusal", agentOpts: { titleResponse: "I cannot generate a title for this prompt." } },
    ];

    for (const c of cases) {
      let helperSpawns = 0;
      let helperDisposed = 0;
      let logOutput = "";
      const logStream = new Writable({
        write(chunk, _enc, cb) {
          logOutput += chunk.toString();
          cb();
        },
      });

      const connector: AgentConnector = () => {
        const isHelper = helperSpawns > 0;
        helperSpawns += 1;
        return {
          kind: "in-process",
          agent: createFakeAgent(c.agentOpts),
          dispose: () => {
            if (isHelper) helperDisposed += 1;
          },
        };
      };

      const gateway = makeGateway(connector, [FAKE_SPEC], {
        logger: { stream: logStream, level: "info" },
        config: { titleGenDelayMs: 15, titleGenTimeoutMs: c.timeoutMs ?? 1_500 },
      });
      const { session } = (await createSession(gateway)).json();
      const promptRes = await sendPrompt(gateway, session.id, secretPrompt);
      expect(promptRes.statusCode, c.label).toBe(202);

      const ended = await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
      expect(ended, c.label).toMatchObject({ type: "turn_ended", stopReason: "end_turn" });

      // Wait for helper to settle (timeout/error/refusal)
      await new Promise((r) => setTimeout(r, 150));

      expect(gateway.sessions.summary(session.id).titleSource, c.label).toBe("provisional");
      expect(gateway.sessions.summary(session.id).title, c.label).toContain("SECRET_PROMPT_XYZ_98765");
      expect(helperDisposed, `${c.label} should dispose helper`).toBe(1);
      // Structured logs must never contain raw prompt contents
      expect(logOutput, `${c.label} logs must exclude raw prompt`).not.toContain("SECRET_PROMPT_XYZ_98765");
      expect(logOutput, `${c.label} logs must record title_generation event`).toContain("title_generation");
    }
  });

  it("T16: should immediately abort in-flight background title jobs on session close or delete without reviving deleted rows", async () => {
    let spawned = 0;
    let helperDisposed = 0;
    const connector: AgentConnector = () => {
      const isHelper = spawned % 2 === 1;
      spawned += 1;
      return {
        kind: "in-process",
        agent: createFakeAgent({ titleResponse: "Ghost title", titleDelayMs: 300 }),
        dispose: () => {
          if (isHelper) helperDisposed += 1;
        },
      };
    };

    const gateway = makeGateway(connector, [FAKE_SPEC], {
      config: { titleGenDelayMs: 10, titleGenTimeoutMs: 2_000 },
    });

    // Close mid-flight
    const s1 = (await createSession(gateway)).json().session;
    await sendPrompt(gateway, s1.id, "Investigate close cancellation during title generation");
    await new Promise((r) => setTimeout(r, 40));
    const closeRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${s1.id}/close`,
      headers: headers(),
    });
    expect(closeRes.statusCode).toBe(200);

    // Delete mid-flight
    const s2 = (await createSession(gateway)).json().session;
    await sendPrompt(gateway, s2.id, "Investigate delete cancellation during title generation");
    await new Promise((r) => setTimeout(r, 40));
    const delRes = await gateway.app.inject({
      method: "DELETE",
      url: `/v1/acp/sessions/${s2.id}`,
      headers: headers(),
    });
    expect(delRes.statusCode).toBe(200);

    await new Promise((r) => setTimeout(r, 320));
    expect(helperDisposed).toBe(2);
    expect(gateway.sessions.summary(s1.id).titleSource).toBe("provisional");

    const getDeleted = await gateway.app.inject({
      method: "GET",
      url: `/v1/acp/sessions/${s2.id}`,
      headers: headers(),
    });
    expect(getDeleted.statusCode).toBe(404);
  });

  it("T17: should honor prompt autoTitle: false and SPECKIT_ACP_AUTO_TITLE=false (0 spawns, native ignored) and validate non-boolean autoTitle", async () => {
    const counters = makeTitleCounters();
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({
        nativeTitle: "Ignored native title",
        titleResponse: "Ignored helper title",
        counters,
      }),
      dispose: () => {},
    });

    // Per-prompt autoTitle: false
    const gateway = makeGateway(connector, [FAKE_SPEC], {
      config: { titleGenDelayMs: 15, titleGenTimeoutMs: 2_000 },
    });
    const { session } = (await createSession(gateway)).json();

    // Non-boolean autoTitle rejected with 400 invalid_input
    const badRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: { text: "Hello world", autoTitle: "false" },
    });
    expect(badRes.statusCode).toBe(400);
    expect(badRes.json().error.code).toBe("invalid_input");

    const okRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: headers(),
      payload: { text: "/speckit-plan Design clean billing retries", autoTitle: false },
    });
    expect(okRes.statusCode).toBe(202);
    await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
    await new Promise((r) => setTimeout(r, 80));

    expect(gateway.sessions.summary(session.id)).toMatchObject({
      title: "Design clean billing retries",
      titleSource: "provisional",
    });
    expect(counters.titleSpawns).toBe(0);

    // Server-wide SPECKIT_ACP_AUTO_TITLE=false
    const serverOffCounters = makeTitleCounters();
    const serverOffConfig = loadConfig({ SPECKIT_ACP_AUTO_TITLE: "false" }, { port: 0, stateDir: null, titleGenDelayMs: 15 });
    expect(serverOffConfig.autoTitleEnabled).toBe(false);
    const serverOffGw = makeGateway(
      () => ({
        kind: "in-process",
        agent: createFakeAgent({ nativeTitle: "Native off", titleResponse: "Helper off", counters: serverOffCounters }),
        dispose: () => {},
      }),
      [FAKE_SPEC],
      { config: { autoTitleEnabled: false, titleGenDelayMs: 15 } },
    );
    const { session: sOff } = (await createSession(serverOffGw)).json();
    await sendPrompt(serverOffGw, sOff.id, "Check server-wide opt-out flag");
    await waitForEvent(serverOffGw, sOff.id, (e) => e.type === "turn_ended");
    await new Promise((r) => setTimeout(r, 80));
    expect(serverOffGw.sessions.summary(sOff.id)).toMatchObject({
      title: "Check server-wide opt-out flag",
      titleSource: "provisional",
    });
    expect(serverOffCounters.titleSpawns).toBe(0);
  });

  it("T18: should handle POST /v1/acp/sessions/:id/title/regenerate concurrently with isBusy and return exact error envelopes", async () => {
    let titleMode: "ok" | "fail" | "timeout" = "ok";
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({
        turnDelayMs: 250,
        ...(titleMode === "ok" ? { titleResponse: "Regenerated concise title" } : {}),
        ...(titleMode === "fail" ? { titleError: "backend down" } : {}),
        ...(titleMode === "timeout" ? { titleTimeout: true } : {}),
      }),
      dispose: () => {},
    });

    const gateway = makeGateway(connector, [FAKE_SPEC], {
      config: { autoTitleEnabled: false, titleGenDelayMs: 50, titleGenTimeoutMs: 100 },
    });
    const { session } = (await createSession(gateway)).json();

    // 403 for read-only token
    const roRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/title/regenerate`,
      headers: headers(READER),
    });
    expect(roRes.statusCode).toBe(403);
    expect(roRes.json().error.code).toBe("forbidden");

    // 404 for invisible / unknown session
    const hiddenRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/title/regenerate`,
      headers: headers(OUTSIDER),
    });
    expect(hiddenRes.statusCode).toBe(404);
    expect(hiddenRes.json().error.code).toBe("session_not_found");

    // 409 no_prompt_context before any turn
    const emptyRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/title/regenerate`,
      headers: headers(),
    });
    expect(emptyRes.statusCode).toBe(409);
    expect(emptyRes.json().error.code).toBe("no_prompt_context");

    // Start a slow active turn (isBusy === true) and regenerate concurrently!
    const promptRes = await sendPrompt(gateway, session.id, "Refactor payment ledger reconciliation logic");
    expect(promptRes.statusCode).toBe(202);
    expect(gateway.sessions.summary(session.id).isBusy).toBe(true);

    const regenRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/title/regenerate`,
      headers: headers(),
    });
    expect(regenRes.statusCode).toBe(200);
    expect(regenRes.json().session).toMatchObject({
      id: session.id,
      title: "Regenerated concise title",
      titleSource: "generated",
    });

    await waitForEvent(gateway, session.id, (e) => e.type === "turn_ended");
    // Transcript still contains only the single active turn
    const events = gateway.sessions.get(session.id).eventsAfter(0);
    expect(events.filter((e) => e.type === "turn_started")).toHaveLength(1);
    expect(events.some((e) => e.type === "session_title" && e.title === "Regenerated concise title")).toBe(true);

    // 502 title_generation_failed preserves existing title
    titleMode = "fail";
    const failRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/title/regenerate`,
      headers: headers(),
    });
    expect(failRes.statusCode).toBe(502);
    expect(failRes.json().error.code).toBe("title_generation_failed");
    expect(gateway.sessions.summary(session.id).title).toBe("Regenerated concise title");

    // 504 title_generation_timeout preserves existing title
    titleMode = "timeout";
    const timeoutRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/title/regenerate`,
      headers: headers(),
    });
    expect(timeoutRes.statusCode).toBe(504);
    expect(timeoutRes.json().error.code).toBe("title_generation_timeout");
    expect(gateway.sessions.summary(session.id).title).toBe("Regenerated concise title");

    // 409 session_ended after close
    await gateway.app.inject({ method: "POST", url: `/v1/acp/sessions/${session.id}/close`, headers: headers() });
    const endedRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/title/regenerate`,
      headers: headers(),
    });
    expect(endedRes.statusCode).toBe(409);
    expect(endedRes.json().error.code).toBe("session_ended");
  });
});

describe("harness usage endpoints & live passive telemetry (feature 007)", () => {
  const CLAUDE_SPEC: AgentSpec = { id: "claude", label: "Claude Code", description: "", command: "claude-agent-acp", args: [] };
  const AGY_SPEC: AgentSpec = { id: "agy", label: "Google Antigravity", description: "", command: "agy", args: ["acp"] };

  it("T13: should serve GET /v1/acp/usage & /v1/acp/usage/:agentId to read-only tokens, reject missing auth and unknown ids, and support custom agents", async () => {
    let commandCalls = 0;
    const gateway = makeGateway(inProcessConnector, [CLAUDE_SPEC, AGY_SPEC, FAKE_SPEC], {
      usageCommandRunner: async (req) => {
        commandCalls += 1;
        if (req.command === "claude") {
          return {
            exitCode: 0,
            stdout: JSON.stringify({ loggedIn: true, authMethod: "claudeai", subscriptionType: "Max" }),
            stderr: "",
            timedOut: false,
            aborted: false,
            notFound: false,
          };
        }
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            planName: "Google AI Pro",
            groups: [
              {
                name: "gemini",
                displayName: "Gemini Models",
                buckets: [{ bucketId: "gemini-5h", window: "5h", remainingFraction: 0.72, resetTime: "2026-12-02T18:00:00Z" }],
              },
            ],
          }),
          stderr: "",
          timedOut: false,
          aborted: false,
          notFound: false,
        };
      },
    });

    // Missing token -> 401
    const unauth = await gateway.app.inject({ method: "GET", url: "/v1/acp/usage", headers: { host: "127.0.0.1:8766" } });
    expect(unauth.statusCode).toBe(401);

    // Read-only token -> 200 (cache-only on default page load: 0 upstream CLI invocations)
    const roRes = await gateway.app.inject({ method: "GET", url: "/v1/acp/usage", headers: headers(READER) });
    expect(roRes.statusCode).toBe(200);
    expect(commandCalls).toBe(0);
    const listBody = roRes.json();
    expect(listBody.harnesses).toHaveLength(3);
    expect(listBody.harnesses.find((h: { harnessId: string }) => h.harnessId === "agy")).toMatchObject({
      status: "partial",
      fetchedAt: null,
      pools: [],
    });
    expect(listBody.harnesses.find((h: { harnessId: string }) => h.harnessId === "fake")).toMatchObject({
      status: "unsupported",
    });

    // Explicit refresh for agy & claude fetches live data on demand
    const agyRefresh = await gateway.app.inject({
      method: "GET",
      url: "/v1/acp/usage/agy?refresh=1",
      headers: headers(READER),
    });
    expect(agyRefresh.statusCode).toBe(200);
    expect(agyRefresh.json().usage).toMatchObject({
      harnessId: "agy",
      status: "ok",
      planLabel: "Google AI Pro",
    });

    const singleRes = await gateway.app.inject({
      method: "GET",
      url: "/v1/acp/usage/claude?refresh=1",
      headers: headers(READER),
    });
    expect(singleRes.statusCode).toBe(200);
    expect(singleRes.json().usage).toMatchObject({
      harnessId: "claude",
      status: "partial",
      planLabel: "Max",
    });

    // Unknown agent -> 404
    const missing = await gateway.app.inject({
      method: "GET",
      url: "/v1/acp/usage/unknown-agent",
      headers: headers(READER),
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe("agent_not_found");

    // Malformed agentId -> 400
    const badId = await gateway.app.inject({
      method: "GET",
      url: "/v1/acp/usage/BAD_ID!",
      headers: headers(READER),
    });
    expect(badId.statusCode).toBe(400);
    expect(badId.json().error.code).toBe("invalid_input");
  });

  it("T14: should emit SSE harness_usage when a live Claude Code turn reports rate_limits and update cached usage", async () => {
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({
        rateLimits: {
          five_hour: { used_percentage: 41, resets_at: "2026-12-02T17:00:00Z" },
          seven_day: { used_percentage: 58, resets_at: "2026-12-07T09:00:00Z" },
        },
      }),
      dispose: () => {},
    });

    const gateway = makeGateway(connector, [CLAUDE_SPEC], {
      usageCommandRunner: async () => ({
        exitCode: 0,
        stdout: JSON.stringify({ loggedIn: true, authMethod: "claudeai", subscriptionType: "Max" }),
        stderr: "",
        timedOut: false,
        aborted: false,
        notFound: false,
      }),
    });

    const { session } = (await createSession(gateway, { agentId: "claude", projectId: "demo" })).json();
    const promptRes = await sendPrompt(gateway, session.id, "Check rate limits");
    expect(promptRes.statusCode).toBe(202);

    const usageEvent = await waitForEvent(gateway, session.id, (e) => e.type === "harness_usage");
    expect(usageEvent.type).toBe("harness_usage");
    if (usageEvent.type === "harness_usage") {
      expect(usageEvent.usage.status).toBe("ok");
      expect(usageEvent.usage.pools[0]?.windows[0]).toMatchObject({
        kind: "5h",
        usedPercent: 41,
      });
    }

    const cached = await gateway.app.inject({ method: "GET", url: "/v1/acp/usage/claude", headers: headers(READER) });
    expect(cached.statusCode).toBe(200);
    expect(cached.json().usage).toMatchObject({
      harnessId: "claude",
      status: "ok",
      isStale: false,
    });
  });

  it("should expose per-harness launchOptions on GET /v1/acp/agents, apply agy flags on POST /v1/acp/sessions, and reject invalid option keys", async () => {
    const observedArgs: string[][] = [];
    const capturingConnector: AgentConnector = (spec) => {
      observedArgs.push([...spec.args]);
      return { kind: "in-process", agent: createFakeAgent(), dispose: () => {} };
    };
    const OPENCODE_SPEC: AgentSpec = { id: "opencode", label: "opencode", description: "", command: "opencode", args: ["acp"] };
    const gateway = makeGateway(capturingConnector, [CLAUDE_SPEC, AGY_SPEC, OPENCODE_SPEC, FAKE_SPEC]);

    const agentsRes = await gateway.app.inject({ method: "GET", url: "/v1/acp/agents", headers: headers(READER) });
    expect(agentsRes.statusCode).toBe(200);
    const agents = agentsRes.json().agents as Array<{ id: string; launchOptions?: Array<{ id: string }> }>;
    expect(agents.find((a) => a.id === "agy")?.launchOptions?.map((o) => o.id)).toContain("dangerouslySkipPermissions");
    expect(agents.find((a) => a.id === "claude")?.launchOptions?.map((o) => o.id)).toContain("strictMcpConfig");
    expect(agents.find((a) => a.id === "opencode")?.launchOptions?.map((o) => o.id)).toContain("pure");
    expect(agents.find((a) => a.id === "fake")?.launchOptions).toEqual([]);

    const badRes = await gateway.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: headers(),
      payload: { agentId: "agy", projectId: "demo", launchOptions: { pure: true } },
    });
    expect(badRes.statusCode).toBe(400);
    expect(badRes.json().error.code).toBe("invalid_input");

    const okRes = await gateway.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: headers(),
      payload: {
        agentId: "agy",
        projectId: "demo",
        launchOptions: { dangerouslySkipPermissions: true, disableTelemetry: true },
      },
    });
    expect(okRes.statusCode).toBe(201);
    expect(okRes.json().session.launchOptions).toMatchObject({
      dangerouslySkipPermissions: true,
      disableTelemetry: true,
      sandbox: false,
      includeDefaultCustomizations: true,
    });
    expect(observedArgs[0]).toEqual(["acp", "--dangerously-skip-permissions", "--disable-telemetry"]);
  });

  it("should probe modes, models, and capabilities in the background without creating a session, coalesce concurrent probes, and apply initialModeId/initialConfigOptions on session start", async () => {
    let connectCount = 0;
    const probingConnector: AgentConnector = () => {
      connectCount += 1;
      return { kind: "in-process", agent: createFakeAgent(), dispose: () => {} };
    };
    const gateway = makeGateway(probingConnector, [AGY_SPEC]);

    // Concurrent background probes coalesce to a single connector spawn and leave 0 sessions created
    const [p1, p2] = await Promise.all([
      gateway.app.inject({ method: "GET", url: "/v1/acp/agents/agy/options?projectId=demo", headers: headers(READER) }),
      gateway.app.inject({ method: "GET", url: "/v1/acp/agents/agy/options?projectId=demo", headers: headers(READER) }),
    ]);
    expect(p1.statusCode).toBe(200);
    expect(p2.statusCode).toBe(200);
    expect(connectCount).toBe(1);
    expect(p1.json().options).toMatchObject({
      agentId: "agy",
      modes: { currentModeId: "ask" },
      promptCapabilities: { image: true },
    });
    expect(p1.json().options.configOptions.some((o: { id: string }) => o.id === "model")).toBe(true);

    // Zero sessions were created by the background probe
    const listRes = await gateway.app.inject({ method: "GET", url: "/v1/acp/sessions?projectId=demo", headers: headers(READER) });
    expect(listRes.json().sessions).toEqual([]);

    // Cached second read does not spawn again
    const p3 = await gateway.app.inject({ method: "GET", url: "/v1/acp/agents/agy/options?projectId=demo", headers: headers(READER) });
    expect(p3.statusCode).toBe(200);
    expect(connectCount).toBe(1);

    // Model-scoped background probe switches the throwaway session to neon-4 so dependent options reflect that model
    const modelProbe = await gateway.app.inject({
      method: "GET",
      url: "/v1/acp/agents/agy/options?projectId=demo&model=neon-4",
      headers: headers(READER),
    });
    expect(modelProbe.statusCode).toBe(200);
    expect(modelProbe.json().options.configOptions.find((o: { id: string }) => o.id === "model")?.currentValue).toBe("neon-4");
    expect(modelProbe.json().options.configOptions.find((o: { id: string }) => o.id === "effort")?.currentValue).toBe("extra");

    // Starting a real session with pre-selected initialModeId + initialConfigOptions applies them automatically
    const created = await gateway.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: headers(),
      payload: {
        agentId: "agy",
        projectId: "demo",
        initialModeId: "yolo",
        initialConfigOptions: { model: "neon-4" },
      },
    });
    expect(created.statusCode).toBe(201);
    const sessionId = created.json().session.id as string;
    const configEvent = await waitForEvent(gateway, sessionId, (e) => e.type === "session_config");
    expect(configEvent.type).toBe("session_config");
    if (configEvent.type === "session_config") {
      expect(configEvent.modes?.currentModeId).toBe("yolo");
      expect(configEvent.configOptions.find((o) => o.id === "model")?.currentValue).toBe("neon-4");
    }
  });
});

describe("Mid-turn agent steering (004-acp-turn-steering)", () => {
  const STEERING_SPEC: AgentSpec = {
    id: "agy-steer",
    label: "Google Antigravity",
    description: "",
    command: "agy",
    args: ["acp"],
    supportsSteering: true,
  };
  const NON_STEERING_SPEC: AgentSpec = {
    id: "plain-agent",
    label: "Plain Agent",
    description: "",
    command: "plain",
    args: [],
  };
  const SAMPLE_PNG_BASE64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=";

  it("should resolve steering capability via protocol flag, _meta.steering, AgentSpec.supportsSteering, _meta.antigravity, agentInfo, and fail-closed default", async () => {
    const cases: Array<{
      name: string;
      spec: AgentSpec;
      agentOpts: Record<string, unknown>;
      expectedSteering: boolean;
    }> = [
      {
        name: "fail-closed default",
        spec: NON_STEERING_SPEC,
        agentOpts: { capabilities: { ...ALL_CAPABILITIES } },
        expectedSteering: false,
      },
      {
        name: "promptCapabilities.steering=true",
        spec: NON_STEERING_SPEC,
        agentOpts: { capabilities: { ...ALL_CAPABILITIES, steering: true } },
        expectedSteering: true,
      },
      {
        name: "_meta.steering.supported=true",
        spec: NON_STEERING_SPEC,
        agentOpts: { capabilities: { ...ALL_CAPABILITIES, meta: { steering: { supported: true } } } },
        expectedSteering: true,
      },
      {
        name: "_meta.antigravity signature",
        spec: NON_STEERING_SPEC,
        agentOpts: { capabilities: { ...ALL_CAPABILITIES, meta: { antigravity: { tier: true } } } },
        expectedSteering: true,
      },
      {
        name: "Antigravity agentInfo.name signature",
        spec: NON_STEERING_SPEC,
        agentOpts: {
          capabilities: { ...ALL_CAPABILITIES },
          agentInfo: { name: "Antigravity ACP Server", version: "1.6.0" },
        },
        expectedSteering: true,
      },
      {
        name: "AgentSpec.supportsSteering=true",
        spec: STEERING_SPEC,
        agentOpts: { capabilities: { ...ALL_CAPABILITIES } },
        expectedSteering: true,
      },
      {
        name: "explicit protocol false overrides AgentSpec.supportsSteering=true",
        spec: STEERING_SPEC,
        agentOpts: { capabilities: { ...ALL_CAPABILITIES, steering: false } },
        expectedSteering: false,
      },
    ];

    for (const c of cases) {
      const connector: AgentConnector = () => ({
        kind: "in-process",
        agent: createFakeAgent(c.agentOpts),
        dispose: () => {},
      });
      const gateway = makeGateway(connector, [c.spec]);
      const probe = await gateway.app.inject({
        method: "GET",
        url: `/v1/acp/agents/${c.spec.id}/options?projectId=demo`,
        headers: headers(READER),
      });
      expect(probe.statusCode, c.name).toBe(200);
      expect(probe.json().options.promptCapabilities.steering, c.name).toBe(c.expectedSteering);

      const created = await createSession(gateway, { agentId: c.spec.id, projectId: "demo" });
      expect(created.statusCode, c.name).toBe(201);
      expect(created.json().session.promptCapabilities.steering, c.name).toBe(c.expectedSteering);
      const sessionId = created.json().session.id as string;
      const cfg = await waitForEvent(gateway, sessionId, (e) => e.type === "session_config");
      if (cfg.type === "session_config") {
        expect(cfg.promptCapabilities.steering, c.name).toBe(c.expectedSteering);
      }
    }
  });

  it("should steer an active turn sequentially (shared settlement), preserve title, and emit turn_ended once", async () => {
    let releaseTurn!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseTurn = resolve;
    });
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({
        capabilities: { ...ALL_CAPABILITIES, steering: true },
        steerMode: "shared",
        waitForTurnGate: () => gate,
      }),
      dispose: () => {},
    });
    const gateway = makeGateway(connector, [STEERING_SPEC]);
    const created = await createSession(gateway, { agentId: STEERING_SPEC.id, projectId: "demo" });
    const sessionId = created.json().session.id as string;

    // Start long-running turn
    const first = await sendPrompt(gateway, sessionId, "Analyze whole workspace");
    expect(first.statusCode).toBe(202);
    expect(first.json()).toEqual({ accepted: true, mode: "turn" });
    expect(gateway.sessions.get(sessionId).summary().isBusy).toBe(true);
    const initialTitle = gateway.sessions.get(sessionId).summary().title;

    // Send two consecutive mid-turn steers
    const steer1 = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/prompt`,
      headers: headers(),
      payload: { text: "Focus only on speckit-acp", intent: "steer" },
    });
    expect(steer1.statusCode).toBe(202);
    expect(steer1.json()).toEqual({ accepted: true, mode: "steer" });

    const steer2 = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/prompt`,
      headers: headers(),
      payload: { text: "Skip docs", intent: "steer" },
    });
    expect(steer2.statusCode).toBe(202);
    expect(steer2.json()).toEqual({ accepted: true, mode: "steer" });

    // Still busy, title unchanged, no premature turn_ended
    const midEvents = gateway.sessions.get(sessionId).eventsAfter(0);
    expect(gateway.sessions.get(sessionId).summary().isBusy).toBe(true);
    expect(gateway.sessions.get(sessionId).summary().title).toBe(initialTitle);
    expect(midEvents.filter((e) => e.type === "turn_ended")).toHaveLength(0);
    expect(midEvents.filter((e) => e.type === "turn_steered").map((e) => (e.type === "turn_steered" ? e.text : ""))).toEqual([
      "Focus only on speckit-acp",
      "Skip docs",
    ]);

    // Release primary turn -> single turn_ended
    releaseTurn();
    await waitForEvent(gateway, sessionId, (e) => e.type === "turn_ended");
    const finalEvents = gateway.sessions.get(sessionId).eventsAfter(0);
    expect(finalEvents.filter((e) => e.type === "turn_ended")).toHaveLength(1);
    expect(gateway.sessions.get(sessionId).summary().isBusy).toBe(false);
    expect(gateway.sessions.get(sessionId).summary().title).toBe(initialTitle);
  });

  it("should keep turn busy when a steering RPC resolves immediately (immediate-ack mode)", async () => {
    let releaseTurn!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseTurn = resolve;
    });
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({
        capabilities: { ...ALL_CAPABILITIES, steering: true },
        steerMode: "immediate-ack",
        waitForTurnGate: () => gate,
      }),
      dispose: () => {},
    });
    const gateway = makeGateway(connector, [STEERING_SPEC]);
    const created = await createSession(gateway, { agentId: STEERING_SPEC.id, projectId: "demo" });
    const sessionId = created.json().session.id as string;

    await sendPrompt(gateway, sessionId, "Long task");
    const steer = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/prompt`,
      headers: headers(),
      payload: { text: "Quick steer", intent: "steer" },
    });
    expect(steer.statusCode).toBe(202);
    expect(steer.json()).toEqual({ accepted: true, mode: "steer" });
    // Even though the steer RPC resolved immediately, primary turn is still running.
    expect(gateway.sessions.get(sessionId).summary().isBusy).toBe(true);
    expect(gateway.sessions.get(sessionId).eventsAfter(0).filter((e) => e.type === "turn_ended")).toHaveLength(0);

    releaseTurn();
    const ended = await waitForEvent(gateway, sessionId, (e) => e.type === "turn_ended");
    expect(ended.type === "turn_ended" && ended.stopReason).toBe("end_turn");
    expect(gateway.sessions.get(sessionId).eventsAfter(0).filter((e) => e.type === "turn_ended")).toHaveLength(1);
  });

  it("should cancel a steered turn cleanly with a single cancelled turn_ended", async () => {
    let releaseTurn!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseTurn = resolve;
    });
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({
        capabilities: { ...ALL_CAPABILITIES, steering: true },
        steerMode: "shared",
        waitForTurnGate: () => gate,
      }),
      dispose: () => {},
    });
    const gateway = makeGateway(connector, [STEERING_SPEC]);
    const created = await createSession(gateway, { agentId: STEERING_SPEC.id, projectId: "demo" });
    const sessionId = created.json().session.id as string;

    await sendPrompt(gateway, sessionId, "Long running job");
    await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/prompt`,
      headers: headers(),
      payload: { text: "Adjust direction", intent: "steer" },
    });

    const cancelled = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/cancel`,
      headers: headers(),
    });
    expect(cancelled.statusCode).toBe(200);
    const ended = await waitForEvent(gateway, sessionId, (e) => e.type === "turn_ended");
    expect(ended.type === "turn_ended" && ended.stopReason).toBe("cancelled");
    expect(gateway.sessions.get(sessionId).eventsAfter(0).filter((e) => e.type === "turn_ended")).toHaveLength(1);
    expect(gateway.sessions.get(sessionId).summary().isBusy).toBe(false);
    releaseTurn();
  });

  it("should return 409 turn_awaiting_input while permission or question is pending, and re-enable steering once resolved", async () => {
    let releaseAfterPermission!: () => void;
    const postPermGate = new Promise<void>((resolve) => {
      releaseAfterPermission = resolve;
    });
    let promptCalls = 0;
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({
        capabilities: { ...ALL_CAPABILITIES, steering: true },
        steerMode: "immediate-ack",
        waitForTurnGate: (_sid: string, text: string) => {
          promptCalls += 1;
          // Hold on the second prompt (after permission is answered) isn't needed; hold permission turn via permission itself.
          return text.includes("hold-after") ? postPermGate : Promise.resolve();
        },
      }),
      dispose: () => {},
    });
    const gateway = makeGateway(connector, [STEERING_SPEC]);
    const created = await createSession(gateway, { agentId: STEERING_SPEC.id, projectId: "demo" });
    const sessionId = created.json().session.id as string;

    // 1. Permission pending blocks steering with 409 turn_awaiting_input
    await sendPrompt(gateway, sessionId, "please request permission");
    const permEvent = await waitForEvent(gateway, sessionId, (e) => e.type === "permission_request");
    const blockedPerm = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/prompt`,
      headers: headers(),
      payload: { text: "Steer while permission pending", intent: "steer" },
    });
    expect(blockedPerm.statusCode).toBe(409);
    expect(blockedPerm.json().error.code).toBe("turn_awaiting_input");
    expect(gateway.sessions.get(sessionId).eventsAfter(0).filter((e) => e.type === "turn_steered")).toHaveLength(0);

    // Resolve permission -> turn completes cleanly (not wedged)
    if (permEvent.type === "permission_request") {
      const resolved = await gateway.app.inject({
        method: "POST",
        url: `/v1/acp/sessions/${sessionId}/permissions/${permEvent.requestId}`,
        headers: headers(),
        payload: { optionId: "allow" },
      });
      expect(resolved.statusCode).toBe(200);
    }
    await waitForEvent(gateway, sessionId, (e) => e.type === "turn_ended");

    // 2. Question pending blocks steering with 409 turn_awaiting_input
    await sendPrompt(gateway, sessionId, "ask choice");
    const qEvent = await waitForEvent(gateway, sessionId, (e) => e.type === "question_request");
    const blockedQ = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/prompt`,
      headers: headers(),
      payload: { text: "Steer while question pending", intent: "steer" },
    });
    expect(blockedQ.statusCode).toBe(409);
    expect(blockedQ.json().error.code).toBe("turn_awaiting_input");
    if (qEvent.type === "question_request") {
      await gateway.app.inject({
        method: "POST",
        url: `/v1/acp/sessions/${sessionId}/questions/${qEvent.question.questionId}`,
        headers: headers(),
        payload: { action: "accept", content: { kind: "1" } },
      });
    }
    await waitForEvent(gateway, sessionId, (e) => e.type === "turn_ended" && e.seq > qEvent.seq);
    expect(promptCalls).toBeGreaterThanOrEqual(2);
    releaseAfterPermission();
  });

  it("should return 409 steer_rejected on fast agent rejection without wedging the running turn, and convert idle intent:steer into a normal turn", async () => {
    let releaseTurn!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseTurn = resolve;
    });
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({
        capabilities: { ...ALL_CAPABILITIES, steering: true },
        steerMode: "shared",
        waitForTurnGate: (_sid: string, text: string) => (text.includes("Primary work") ? gate : Promise.resolve()),
      }),
      dispose: () => {},
    });
    const gateway = makeGateway(connector, [STEERING_SPEC]);
    const created = await createSession(gateway, { agentId: STEERING_SPEC.id, projectId: "demo" });
    const sessionId = created.json().session.id as string;

    await sendPrompt(gateway, sessionId, "Primary work");
    // Fast rejection simulated via "reject-steer" trigger in fake-agent
    const rejected = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/prompt`,
      headers: headers(),
      payload: { text: "reject-steer now", intent: "steer" },
    });
    expect(rejected.statusCode).toBe(409);
    expect(rejected.json().error.code).toBe("steer_rejected");
    expect(gateway.sessions.get(sessionId).summary().isBusy).toBe(true);
    expect(gateway.sessions.get(sessionId).eventsAfter(0).filter((e) => e.type === "turn_steered")).toHaveLength(0);
    expect(gateway.sessions.get(sessionId).eventsAfter(0).filter((e) => e.type === "turn_ended")).toHaveLength(0);

    // Subsequent valid steer still works on the healthy active turn!
    const retrySteer = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/prompt`,
      headers: headers(),
      payload: { text: "Valid follow-up steer", intent: "steer" },
    });
    expect(retrySteer.statusCode).toBe(202);
    expect(retrySteer.json()).toEqual({ accepted: true, mode: "steer" });

    releaseTurn();
    const firstEnd = await waitForEvent(gateway, sessionId, (e) => e.type === "turn_ended");
    expect(gateway.sessions.get(sessionId).summary().isBusy).toBe(false);

    // Completion-instant race: `intent: "steer"` arrives when session is already idle -> starts normal turn!
    const racePrompt = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/prompt`,
      headers: headers(),
      payload: { text: "Just missed the previous turn", intent: "steer" },
    });
    expect(racePrompt.statusCode).toBe(202);
    expect(racePrompt.json()).toEqual({ accepted: true, mode: "turn" });
    await waitForEvent(gateway, sessionId, (e) => e.type === "turn_ended" && e.seq > firstEnd.seq);
  });

  it("should reject mid-turn steering with 409 turn_in_progress on non-steering agents and validate intent", async () => {
    let releaseTurn!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseTurn = resolve;
    });
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({
        capabilities: { ...ALL_CAPABILITIES },
        waitForTurnGate: () => gate,
      }),
      dispose: () => {},
    });
    const gateway = makeGateway(connector, [NON_STEERING_SPEC]);
    const created = await createSession(gateway, { agentId: NON_STEERING_SPEC.id, projectId: "demo" });
    const sessionId = created.json().session.id as string;

    const badIntent = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/prompt`,
      headers: headers(),
      payload: { text: "Hello", intent: "invalid" },
    });
    expect(badIntent.statusCode).toBe(400);
    expect(badIntent.json().error.code).toBe("invalid_input");

    await sendPrompt(gateway, sessionId, "Running turn");
    const blocked = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/prompt`,
      headers: headers(),
      payload: { text: "Try steering non-steering agent", intent: "steer" },
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.code).toBe("turn_in_progress");

    releaseTurn();
    await waitForEvent(gateway, sessionId, (e) => e.type === "turn_ended");
  });

  it("should support mid-turn image steering on vision sessions, reject on non-vision sessions, enforce image budget, and replay turn_steered on reconnect and reopen", async () => {
    // 1. Non-vision steering session rejects image steer with 409 image_not_supported
    let releaseNonVision!: () => void;
    const nonVisionGate = new Promise<void>((resolve) => {
      releaseNonVision = resolve;
    });
    const nonVisionGateway = makeGateway(
      () => ({
        kind: "in-process",
        agent: createFakeAgent({
          capabilities: { ...ALL_CAPABILITIES, image: false, steering: true },
          waitForTurnGate: () => nonVisionGate,
        }),
        dispose: () => {},
      }),
      [STEERING_SPEC],
    );
    const nvCreated = await createSession(nonVisionGateway, { agentId: STEERING_SPEC.id, projectId: "demo" });
    const nvId = nvCreated.json().session.id as string;
    await sendPrompt(nonVisionGateway, nvId, "Start");
    const nvImgSteer = await nonVisionGateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${nvId}/prompt`,
      headers: headers(),
      payload: {
        text: "See screenshot",
        images: [{ mimeType: "image/png", data: SAMPLE_PNG_BASE64, name: "bug.png" }],
        intent: "steer",
      },
    });
    expect(nvImgSteer.statusCode).toBe(409);
    expect(nvImgSteer.json().error.code).toBe("image_not_supported");
    releaseNonVision();
    await waitForEvent(nonVisionGateway, nvId, (e) => e.type === "turn_ended");

    // 2. Vision steering session accepts image-only & text+image steer, replays via SSE & session/load
    let releaseVision!: () => void;
    const visionGate = new Promise<void>((resolve) => {
      releaseVision = resolve;
    });
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "acp-steer-reopen-"));
    const visionGateway = makeGateway(
      () => ({
        kind: "in-process",
        agent: createFakeAgent({
          capabilities: { ...ALL_CAPABILITIES, image: true, steering: true },
          steerMode: "shared",
          waitForTurnGate: () => visionGate,
        }),
        dispose: () => {},
      }),
      [STEERING_SPEC],
      { stateDir },
    );
    try {
      const created = await createSession(visionGateway, { agentId: STEERING_SPEC.id, projectId: "demo" });
      const sessionId = created.json().session.id as string;
      await sendPrompt(visionGateway, sessionId, "Build layout");
      const imgSteer = await visionGateway.app.inject({
        method: "POST",
        url: `/v1/acp/sessions/${sessionId}/prompt`,
        headers: headers(),
        payload: {
          text: "",
          images: [{ mimeType: "image/png", data: SAMPLE_PNG_BASE64, name: "ui.png" }],
          intent: "steer",
        },
      });
      expect(imgSteer.statusCode).toBe(202);
      expect(imgSteer.json()).toEqual({ accepted: true, mode: "steer" });

      // Multi-tab / refresh replay via eventsAfter(0) contains turn_steered with image
      const replayedLive = visionGateway.sessions.get(sessionId).eventsAfter(0);
      const steerEvent = replayedLive.find((e) => e.type === "turn_steered");
      expect(steerEvent?.type).toBe("turn_steered");
      if (steerEvent?.type === "turn_steered") {
        expect(steerEvent.images).toHaveLength(1);
        expect(steerEvent.images?.[0]?.name).toBe("ui.png");
      }

      releaseVision();
      await waitForEvent(visionGateway, sessionId, (e) => e.type === "turn_ended");

      // Close and reopen -> session/load replays both original prompt and steered image exchange
      await visionGateway.app.inject({ method: "POST", url: `/v1/acp/sessions/${sessionId}/close`, headers: headers() });
      const reopened = await visionGateway.app.inject({
        method: "POST",
        url: `/v1/acp/sessions/${sessionId}/reopen`,
        headers: headers(),
      });
      expect(reopened.statusCode).toBe(200);
      const reopenEvents = visionGateway.sessions.get(sessionId).eventsAfter(0);
      const replayedUserChunks = reopenEvents.filter(
        (e) => e.type === "update" && e.update.sessionUpdate === "user_message_chunk",
      );
      expect(replayedUserChunks.length).toBeGreaterThanOrEqual(2);
    } finally {
      fs.rmSync(stateDir, { recursive: true, force: true });
    }
  });
});
