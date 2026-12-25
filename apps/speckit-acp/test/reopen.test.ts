import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentSpec } from "../src/agents.js";
import type { Principal, TokenVerifier } from "../src/auth.js";
import { loadConfig } from "../src/config.js";
import type { ProjectRef, ProjectResolver } from "../src/projects.js";
import type { GatewayEvent, SessionSummary } from "../src/protocol.js";
import { buildGateway, type Gateway } from "../src/server.js";
import type { AgentConnector } from "../src/session.js";
// @ts-expect-error - plain .mjs fixture without type declarations
import { ALL_CAPABILITIES, createFakeAgent, fakeConversations } from "./fixtures/fake-agent.mjs";

const WRITER = "w".repeat(48);
const READER = "r".repeat(48);
const FAKE_SPEC: AgentSpec = { id: "fake", label: "Fake", description: "", command: "fake", args: [] };

interface FakeCapabilities {
  loadSession: boolean;
  resume: boolean;
  delete: boolean;
}

const verifier: TokenVerifier = {
  async verify(token: string): Promise<Principal | null> {
    if (token === WRITER) return { token, scope: "write", isServerReadonly: false };
    if (token === READER) return { token, scope: "read", isServerReadonly: false };
    return null;
  },
};

const tempDirs: string[] = [];
const gateways: Gateway[] = [];

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** Projects backed by real folders, so a reopen can check the folder still exists. */
function makeProjects(projects: ProjectRef[]): ProjectResolver {
  return {
    async listVisible() {
      return projects;
    },
    async resolve(_token, projectId) {
      return projects.find((p) => p.id === projectId) ?? null;
    },
  };
}

interface FakeAgentOptions {
  capabilities?: FakeCapabilities;
  rawCapabilities?: object;
  hangOnDelete?: boolean;
}

/** Counts agent starts, so tests can check that listing and restarts start no agents. */
function makeConnector(options: FakeAgentOptions = {}): AgentConnector & { starts: number } {
  const connector = Object.assign(
    (() => {
      connector.starts += 1;
      return { kind: "in-process", agent: createFakeAgent({ capabilities: ALL_CAPABILITIES, ...options }), dispose: () => {} };
    }) as AgentConnector,
    { starts: 0 },
  );
  return connector;
}

interface GatewayOptions {
  stateDir?: string | null;
  projects?: ProjectRef[];
  connector?: AgentConnector;
  maxSessions?: number;
  agentDeleteTimeoutMs?: number;
}

function makeGateway(options: GatewayOptions = {}): Gateway {
  const config = loadConfig(
    {},
    { port: 0, mcpCliPath: "/opt/speckit-mcp/cli.js", maxSessions: options.maxSessions ?? 3, stateDir: options.stateDir ?? null },
  );
  const gateway = buildGateway({
    config,
    agents: [FAKE_SPEC],
    verifier,
    projects: makeProjects(options.projects ?? [{ id: "demo", path: tempDir("speckit-acp-demo-") }]),
    connector: options.connector ?? makeConnector(),
    isAgentAvailable: () => true,
    ...(options.agentDeleteTimeoutMs ? { agentDeleteTimeoutMs: options.agentDeleteTimeoutMs } : {}),
  });
  gateways.push(gateway);
  return gateway;
}

const headers = (token = WRITER) => ({ authorization: `Bearer ${token}`, host: "127.0.0.1:8766" });

async function createSession(gateway: Gateway, projectId = "demo", withSpeckitTools = true): Promise<SessionSummary> {
  const res = await gateway.app.inject({
    method: "POST",
    url: "/v1/acp/sessions",
    headers: headers(),
    payload: { agentId: "fake", projectId, withSpeckitTools },
  });
  expect(res.statusCode).toBe(201);
  return res.json().session as SessionSummary;
}

async function waitForEvent(gateway: Gateway, sessionId: string, match: (e: GatewayEvent) => boolean): Promise<GatewayEvent> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const found = gateway.sessions.findLive(sessionId)?.eventsAfter(0).find(match);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("Timed out waiting for gateway event");
}

/** Send a prompt and wait until its turn ends. */
async function chat(gateway: Gateway, sessionId: string, text: string): Promise<void> {
  const res = await gateway.app.inject({ method: "POST", url: `/v1/acp/sessions/${sessionId}/prompt`, headers: headers(), payload: { text } });
  expect(res.statusCode).toBe(202);
  await waitForEvent(gateway, sessionId, (e) => e.type === "turn_started" && e.text === text);
  const started = gateway.sessions.findLive(sessionId)!.eventsAfter(0).filter((e) => e.type === "turn_started").length;
  await waitForEvent(gateway, sessionId, () => gateway.sessions.findLive(sessionId)!.eventsAfter(0).filter((e) => e.type === "turn_ended").length >= started);
}

function reopen(gateway: Gateway, sessionId: string, token = WRITER) {
  return gateway.app.inject({ method: "POST", url: `/v1/acp/sessions/${sessionId}/reopen`, headers: headers(token) });
}

function endSession(gateway: Gateway, sessionId: string) {
  return gateway.app.inject({ method: "POST", url: `/v1/acp/sessions/${sessionId}/close`, headers: headers() });
}

function messages(gateway: Gateway, sessionId: string, kind: "user_message_chunk" | "agent_message_chunk"): string[] {
  return gateway.sessions
    .findLive(sessionId)!
    .eventsAfter(0)
    .flatMap((e) => (e.type === "update" && e.update.sessionUpdate === kind && e.update.content.type === "text" ? [e.update.content.text] : []));
}

afterEach(async () => {
  await Promise.all(gateways.splice(0).map((g) => g.app.close()));
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  fakeConversations.clear();
});

describe("reopening a session (User Story 1)", () => {
  it("should reopen an ended session with its conversation replayed, under a new run", async () => {
    const gateway = makeGateway();
    const created = await createSession(gateway);
    await chat(gateway, created.id, "Remember the word PERSIMMON.");
    await endSession(gateway, created.id);

    const res = await reopen(gateway, created.id);
    expect(res.statusCode).toBe(200);
    const reopened = res.json().session as SessionSummary;
    expect(reopened).toMatchObject({ id: created.id, isLive: true, reopen: "replay" });
    expect(reopened.runId).not.toBeNull();
    expect(reopened.runId).not.toBe(created.runId);

    const events = gateway.sessions.findLive(created.id)!.eventsAfter(0);
    const reopenedAt = events.findIndex((e) => e.type === "reopened");
    expect(events[reopenedAt]).toMatchObject({ type: "reopened", mode: "replay" });
    expect(messages(gateway, created.id, "user_message_chunk")).toEqual(["Remember the word PERSIMMON."]);
    expect(messages(gateway, created.id, "agent_message_chunk")[0]).toContain("PERSIMMON");
  });

  it("should continue the same agent conversation after reopening", async () => {
    const gateway = makeGateway();
    const created = await createSession(gateway);
    await chat(gateway, created.id, "first");
    await endSession(gateway, created.id);
    await reopen(gateway, created.id);

    await chat(gateway, created.id, "second");
    const agentSessionIds = [...(fakeConversations as Map<string, { exchanges: { prompt: string }[] }>).entries()];
    expect(agentSessionIds).toHaveLength(1);
    const wirePrompts = agentSessionIds[0]![1].exchanges.map((x) => x.prompt);
    expect(wirePrompts).toHaveLength(2);
    expect(wirePrompts[0]).toContain("first");
    expect(wirePrompts[0]).toContain("<speckit_orchestration_instructions>");
    expect(wirePrompts[1]).toBe("second");
    expect(gateway.sessions.summary(created.id).turnCount).toBe(2);
  });

  it("should return the running run instead of starting a second agent when reopened twice", async () => {
    const connector = makeConnector();
    const gateway = makeGateway({ connector });
    const created = await createSession(gateway);
    await chat(gateway, created.id, "hello");
    await endSession(gateway, created.id);

    const [first, second] = await Promise.all([reopen(gateway, created.id), reopen(gateway, created.id)]);
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(second.json().session.runId).toBe(first.json().session.runId);
    expect(connector.starts).toBe(2); // one for create, one shared reopen
    expect((await reopen(gateway, created.id)).json().session.runId).toBe(first.json().session.runId);
  });

  it("should forbid read-only tokens from reopening, without starting an agent", async () => {
    const connector = makeConnector();
    const gateway = makeGateway({ connector });
    const created = await createSession(gateway);
    await endSession(gateway, created.id);
    const res = await reopen(gateway, created.id, READER);
    expect(res.statusCode).toBe(403);
    expect(connector.starts).toBe(1);
  });

  it("should count reopened sessions toward the running-sessions limit when all slots are active", async () => {
    const gateway = makeGateway({ maxSessions: 1 });
    const first = await createSession(gateway);
    await chat(gateway, first.id, "hello");
    await endSession(gateway, first.id);
    const active = await createSession(gateway);
    const promptRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${active.id}/prompt`,
      headers: headers(),
      payload: { text: "needs permission" },
    });
    expect(promptRes.statusCode).toBe(202);
    await waitForEvent(gateway, active.id, (e) => e.type === "permission_request");

    const res = await reopen(gateway, first.id);
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe("too_many_sessions");
  });

  it("should return 404 when reopening an unknown session", async () => {
    const gateway = makeGateway();
    const res = await reopen(gateway, "00000000-0000-4000-8000-000000000000");
    expect(res.statusCode).toBe(404);
  });

  it("should continue a conversation after the gateway restarts, starting no agent until it is opened", async () => {
    const stateDir = path.join(tempDir("speckit-acp-state-"), "state");
    const projects = [{ id: "demo", path: tempDir("speckit-acp-demo-") }];
    const first = makeGateway({ stateDir, projects });
    const created = await createSession(first);
    await chat(first, created.id, "Remember the word PERSIMMON.");
    await first.app.close();

    const connector = makeConnector();
    const second = makeGateway({ stateDir, projects, connector });
    const list = await second.app.inject({ method: "GET", url: "/v1/acp/sessions?projectId=demo", headers: headers() });
    expect(list.json().sessions).toMatchObject([
      { id: created.id, isLive: false, status: "closed", endReason: "gateway_restart", reopen: "replay", title: "Remember the word PERSIMMON." },
    ]);
    expect(connector.starts).toBe(0);

    expect((await reopen(second, created.id)).statusCode).toBe(200);
    expect(messages(second, created.id, "user_message_chunk")).toEqual(["Remember the word PERSIMMON."]);
    await chat(second, created.id, "What word did I ask you to remember?");
    expect(messages(second, created.id, "agent_message_chunk").at(-1)).toContain("What word");
  });
});

describe("sessions stay tied to their project (User Story 2)", () => {
  it("should keep each project's sessions apart across a restart", async () => {
    const stateDir = path.join(tempDir("speckit-acp-state-"), "state");
    const projects = [
      { id: "alpha", path: tempDir("speckit-acp-alpha-") },
      { id: "beta", path: tempDir("speckit-acp-beta-") },
    ];
    const first = makeGateway({ stateDir, projects });
    const alpha = await createSession(first, "alpha");
    const beta = await createSession(first, "beta");
    await chat(first, alpha.id, "in alpha");
    await chat(first, beta.id, "in beta");
    await first.app.close();

    const second = makeGateway({ stateDir, projects });
    for (const [projectId, expected] of [["alpha", alpha.id], ["beta", beta.id]] as const) {
      const res = await second.app.inject({ method: "GET", url: `/v1/acp/sessions?projectId=${projectId}`, headers: headers() });
      expect(res.json().sessions.map((s: SessionSummary) => s.id)).toEqual([expected]);
    }
  });

  it("should return live and ended sessions across all visible projects when includeHistory=true without leaking hidden projects", async () => {
    const stateDir = path.join(tempDir("speckit-acp-state-"), "state");
    const alphaProject = { id: "alpha", path: tempDir("speckit-acp-alpha-") };
    const betaProject = { id: "beta", path: tempDir("speckit-acp-beta-") };
    const hiddenProject = { id: "secret", path: tempDir("speckit-acp-secret-") };
    const first = makeGateway({ stateDir, projects: [alphaProject, betaProject, hiddenProject] });
    const alphaEnded = await createSession(first, "alpha");
    await chat(first, alphaEnded.id, "in alpha");
    const unusedEnded = await createSession(first, "alpha");
    const hiddenEnded = await createSession(first, "secret");
    await chat(first, hiddenEnded.id, "in secret");
    await first.app.close();

    // After restart, alphaEnded and hiddenEnded are closed history; unusedEnded had 0 turns.
    // Only alpha and beta are visible to this caller; start one live session in beta.
    const second = makeGateway({ stateDir, projects: [alphaProject, betaProject] });
    const betaLive = await createSession(second, "beta");

    // Default project-less endpoint remains live-only for backwards compatibility.
    const liveOnly = await second.app.inject({ method: "GET", url: "/v1/acp/sessions", headers: headers() });
    expect(liveOnly.statusCode).toBe(200);
    expect(liveOnly.json().sessions.map((s: SessionSummary) => s.id)).toEqual([betaLive.id]);

    // includeHistory=true returns both live and ended sessions across all visible projects in one call.
    const withHistory = await second.app.inject({
      method: "GET",
      url: "/v1/acp/sessions?includeHistory=true",
      headers: headers(),
    });
    expect(withHistory.statusCode).toBe(200);
    const ids = withHistory.json().sessions.map((s: SessionSummary) => s.id);
    expect(ids).toContain(betaLive.id);
    expect(ids).toContain(alphaEnded.id);
    expect(ids).not.toContain(unusedEnded.id);
    expect(ids).not.toContain(hiddenEnded.id);
  });

  it("should reopen the agent in the session's own folder with its original Spec Kit tools setting", async () => {
    const projects = [{ id: "demo", path: tempDir("speckit-acp-demo-") }];
    const gateway = makeGateway({ projects });
    const withTools = await createSession(gateway, "demo", true);
    const withoutTools = await createSession(gateway, "demo", false);
    for (const session of [withTools, withoutTools]) {
      await chat(gateway, session.id, "hello");
      await endSession(gateway, session.id);
      expect((await reopen(gateway, session.id)).statusCode).toBe(200);
    }
    const conversations = [...(fakeConversations as Map<string, { cwd: string; mcpServerCount: number }>).values()];
    expect(conversations.map((c) => c.mcpServerCount).sort()).toEqual([0, 1]);
    expect(messages(gateway, withTools.id, "agent_message_chunk")[0]).toContain(`cwd ${projects[0]!.path}`);
  });

  it("should not reopen a session whose project the caller can no longer see", async () => {
    const stateDir = path.join(tempDir("speckit-acp-state-"), "state");
    const demo = { id: "demo", path: tempDir("speckit-acp-demo-") };
    const first = makeGateway({ stateDir, projects: [demo] });
    const created = await createSession(first);
    await chat(first, created.id, "hello");
    await first.app.close();

    const connector = makeConnector();
    const second = makeGateway({ stateDir, projects: [], connector });
    const res = await reopen(second, created.id);
    expect(res.statusCode).toBe(404);
    expect(connector.starts).toBe(0);
  });

  it("should refuse to reopen when the project's folder is gone, without starting the agent", async () => {
    const stateDir = path.join(tempDir("speckit-acp-state-"), "state");
    const demo = { id: "demo", path: tempDir("speckit-acp-demo-") };
    const first = makeGateway({ stateDir, projects: [demo] });
    const created = await createSession(first);
    await chat(first, created.id, "hello");
    await first.app.close();
    fs.rmSync(demo.path, { recursive: true, force: true });

    const connector = makeConnector();
    const second = makeGateway({ stateDir, projects: [demo], connector });
    const res = await reopen(second, created.id);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("project_folder_missing");
    expect(connector.starts).toBe(0);
    expect(second.sessions.summary(created.id).isLive).toBe(false);
  });
});

describe("managing sessions across restarts (User Story 3)", () => {
  const patch = (gateway: Gateway, id: string, payload: object) =>
    gateway.app.inject({ method: "PATCH", url: `/v1/acp/sessions/${id}`, headers: headers(), payload });
  const remove = (gateway: Gateway, id: string) =>
    gateway.app.inject({ method: "DELETE", url: `/v1/acp/sessions/${id}`, headers: headers() });

  it("should keep renames, archive flags, and ended sessions across a restart, and reopen an ended one", async () => {
    const stateDir = path.join(tempDir("speckit-acp-state-"), "state");
    const projects = [{ id: "demo", path: tempDir("speckit-acp-demo-") }];
    const first = makeGateway({ stateDir, projects });
    const renamed = await createSession(first);
    const archived = await createSession(first);
    const ended = await createSession(first);
    for (const session of [renamed, archived, ended]) await chat(first, session.id, "hello");
    await patch(first, renamed.id, { title: "Spec review" });
    await patch(first, archived.id, { isArchived: true });
    await endSession(first, ended.id);
    await first.app.close();

    const second = makeGateway({ stateDir, projects });
    expect(second.sessions.summary(renamed.id)).toMatchObject({ title: "Spec review" });
    expect(second.sessions.summary(archived.id)).toMatchObject({ isArchived: true });
    expect(second.sessions.summary(ended.id)).toMatchObject({ status: "closed", endReason: "user", reopen: "replay" });
    expect((await reopen(second, ended.id)).json().session).toMatchObject({ isLive: true });
  });

  it("should delete the agent's own conversation when the agent can", async () => {
    const gateway = makeGateway();
    const created = await createSession(gateway);
    await chat(gateway, created.id, "secret");
    await endSession(gateway, created.id);

    const res = await remove(gateway, created.id);
    expect(res.json()).toEqual({ ok: true, agentHistoryDeleted: true });
    expect((fakeConversations as Map<string, unknown>).size).toBe(0);
    expect((await gateway.app.inject({ method: "GET", url: `/v1/acp/sessions/${created.id}`, headers: headers() })).statusCode).toBe(404);
  });

  it("should report that the agent kept its history when it can't delete it", async () => {
    const gateway = makeGateway({ connector: makeConnector({ capabilities: { loadSession: true, resume: true, delete: false } }) });
    const created = await createSession(gateway);
    await chat(gateway, created.id, "hello");

    const res = await remove(gateway, created.id);
    expect(res.json()).toEqual({ ok: true, agentHistoryDeleted: false });
    expect((fakeConversations as Map<string, unknown>).size).toBe(1);
  });

  it("should remove the session even when the agent never answers the delete", async () => {
    const gateway = makeGateway({ connector: makeConnector({ hangOnDelete: true }), agentDeleteTimeoutMs: 50 });
    const created = await createSession(gateway);
    await chat(gateway, created.id, "hello");

    const res = await remove(gateway, created.id);
    expect(res.json()).toEqual({ ok: true, agentHistoryDeleted: false });
    expect((await gateway.app.inject({ method: "GET", url: `/v1/acp/sessions/${created.id}`, headers: headers() })).statusCode).toBe(404);
  });

  it("should stop a running session's agent before deleting it", async () => {
    const gateway = makeGateway();
    const created = await createSession(gateway);
    await chat(gateway, created.id, "hello");
    const run = gateway.sessions.findLive(created.id)!;

    await remove(gateway, created.id);
    expect(run.isLive()).toBe(false);
    expect(gateway.sessions.findLive(created.id)).toBeNull();
  });
});

describe("agents that can't reopen conversations (User Story 4)", () => {
  it("should mark a session that can't be reopened and refuse without starting an agent", async () => {
    const connector = makeConnector({ capabilities: { loadSession: false, resume: false, delete: false } });
    const gateway = makeGateway({ connector });
    const created = await createSession(gateway);
    expect(created.reopen).toBe("none");
    await chat(gateway, created.id, "hello");
    await endSession(gateway, created.id);

    const res = await reopen(gateway, created.id);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("cannot_reopen");
    expect(connector.starts).toBe(1);
  });

  it("should resume without replaying history when the agent only declares resume", async () => {
    const gateway = makeGateway({ connector: makeConnector({ capabilities: { loadSession: false, resume: true, delete: false } }) });
    const created = await createSession(gateway);
    expect(created.reopen).toBe("resume");
    await chat(gateway, created.id, "hello");
    await endSession(gateway, created.id);

    expect((await reopen(gateway, created.id)).statusCode).toBe(200);
    const events = gateway.sessions.findLive(created.id)!.eventsAfter(0);
    expect(events.find((e) => e.type === "reopened")).toMatchObject({ mode: "resume" });
    expect(messages(gateway, created.id, "user_message_chunk")).toEqual([]);
  });

  it("should treat a capability that isn't declared properly as not declared", async () => {
    const connector = makeConnector({ rawCapabilities: { loadSession: "yes", sessionCapabilities: { resume: "yes", delete: 1 } } });
    const gateway = makeGateway({ connector });
    const created = await createSession(gateway);
    expect(created.reopen).toBe("none");
    await chat(gateway, created.id, "hello");
    expect((await gateway.app.inject({ method: "DELETE", url: `/v1/acp/sessions/${created.id}`, headers: headers() })).json()).toEqual({
      ok: true,
      agentHistoryDeleted: false,
    });
  });
});

describe("persisted question and permission rehydration across reopen", () => {
  it("should persist answered questions and resolved permissions across gateway restart and replay them on reopen", async () => {
    const stateDir = tempDir("speckit-acp-interactions-");
    const projectDir = tempDir("speckit-acp-proj-");
    const project = { id: "demo", path: projectDir };

    const first = makeGateway({ stateDir, projects: [project] });
    const created = await createSession(first);

    // Turn 1: answer an elicitation question
    const qPrompt = first.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${created.id}/prompt`,
      headers: headers(),
      payload: { text: "ask choice" },
    });
    const qReq = await waitForEvent(first, created.id, (e) => e.type === "question_request");
    if (qReq.type !== "question_request") throw new Error("unreachable");
    const qAns = await first.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${created.id}/questions/${qReq.question.questionId}`,
      headers: headers(),
      payload: { action: "accept", content: { kind: "1" } },
    });
    expect(qAns.statusCode).toBe(200);
    await qPrompt;
    await waitForEvent(first, created.id, (e) => e.type === "turn_ended");

    // Turn 2: approve a permission prompt
    const pPrompt = first.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${created.id}/prompt`,
      headers: headers(),
      payload: { text: "needs permission" },
    });
    const pReq = await waitForEvent(first, created.id, (e) => e.type === "permission_request");
    if (pReq.type !== "permission_request") throw new Error("unreachable");
    const pAns = await first.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${created.id}/permissions/${pReq.requestId}`,
      headers: headers(),
      payload: { optionId: "allow" },
    });
    expect(pAns.statusCode).toBe(200);
    await pPrompt;
    await waitForEvent(first, created.id, (e) => e.type === "turn_ended" && e.seq > pReq.seq);

    await first.app.close();

    // Restart gateway on the same stateDir and reopen the saved session
    const second = makeGateway({ stateDir, projects: [project] });
    const reopened = await reopen(second, created.id);
    expect(reopened.statusCode).toBe(200);

    const events = second.sessions.findLive(created.id)!.eventsAfter(0);
    const replayedQuestionReq = events.find((e) => e.type === "question_request");
    const replayedQuestionRes = events.find((e) => e.type === "question_resolved");
    const replayedPermReq = events.find((e) => e.type === "permission_request");
    const replayedPermRes = events.find((e) => e.type === "permission_resolved");

    expect(replayedQuestionReq).toMatchObject({
      type: "question_request",
      question: { questionId: qReq.question.questionId, toolCallId: "tool-ask" },
    });
    expect(replayedQuestionRes).toMatchObject({
      type: "question_resolved",
      questionId: qReq.question.questionId,
      outcome: "accepted",
      content: { kind: "1" },
    });
    expect(replayedPermReq).toMatchObject({
      type: "permission_request",
      requestId: pReq.requestId,
      toolCall: { toolCallId: "tool-1", title: "Write spec.md" },
    });
    expect(replayedPermRes).toMatchObject({
      type: "permission_resolved",
      requestId: pReq.requestId,
      optionId: "allow",
    });

    // Replayed interactions are already resolved, so neither pending counter should be raised.
    expect(second.sessions.summary(created.id)).toMatchObject({
      pendingQuestions: 0,
      pendingPermissions: 0,
    });
  });

  it("should anchor a replayed question right after its matching tool_call even when elicitation omitted toolCallId", async () => {
    const { agent, methods, PROTOCOL_VERSION } = await import("@agentclientprotocol/sdk");
    const stateDir = tempDir("speckit-acp-anchor-");
    const projectDir = tempDir("speckit-acp-anchor-proj-");
    const project = { id: "demo", path: projectDir };

    let savedSessionId: string | null = null;
    const connector: AgentConnector = () => ({
      kind: "in-process",
      dispose: () => {},
      agent: agent({ name: "anchor-agent" })
        .onRequest(methods.agent.initialize, () => ({
          protocolVersion: PROTOCOL_VERSION,
          agentCapabilities: { loadSession: true },
          agentInfo: { name: "anchor-agent", version: "1.0.0" },
        }))
        .onRequest(methods.agent.session.new, () => {
          savedSessionId = "acp-anchor-1";
          return { sessionId: savedSessionId };
        })
        .onRequest(methods.agent.session.prompt, async (ctx) => {
          await ctx.client.notify(methods.client.session.update, {
            sessionId: ctx.params.sessionId,
            update: {
              sessionUpdate: "tool_call",
              toolCallId: "tc-ask-1",
              title: "Run ask_question",
              kind: "other",
              status: "in_progress",
            },
          });
          // Simulate a harness that omits toolCallId on elicitation/create while ask_question is in_progress
          await ctx.client.request(methods.client.elicitation.create, {
            sessionId: ctx.params.sessionId,
            mode: "form",
            message: "Pick folder structure",
            requestedSchema: {
              type: "object",
              properties: { layout: { type: "string", title: "Layout" } },
              required: ["layout"],
            },
          });
          await ctx.client.notify(methods.client.session.update, {
            sessionId: ctx.params.sessionId,
            update: { sessionUpdate: "tool_call_update", toolCallId: "tc-ask-1", status: "completed" },
          });
          await ctx.client.notify(methods.client.session.update, {
            sessionId: ctx.params.sessionId,
            update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Using sibling folder." } },
          });
          return { stopReason: "end_turn" };
        })
        .onRequest(methods.agent.session.load, async (ctx) => {
          await ctx.client.notify(methods.client.session.update, {
            sessionId: ctx.params.sessionId,
            update: { sessionUpdate: "user_message_chunk", content: { type: "text", text: "configure build" } },
          });
          await ctx.client.notify(methods.client.session.update, {
            sessionId: ctx.params.sessionId,
            update: {
              sessionUpdate: "tool_call",
              toolCallId: "tc-ask-1",
              title: "Run ask_question",
              kind: "other",
              status: "completed",
            },
          });
          await ctx.client.notify(methods.client.session.update, {
            sessionId: ctx.params.sessionId,
            update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Using sibling folder." } },
          });
          return {};
        }),
    });

    const first = makeGateway({ stateDir, projects: [project], connector });
    const created = await createSession(first);

    const promptTask = first.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${created.id}/prompt`,
      headers: headers(),
      payload: { text: "configure build" },
    });
    const qReq = await waitForEvent(first, created.id, (e) => e.type === "question_request");
    if (qReq.type !== "question_request") throw new Error("unreachable");
    expect(qReq.question.toolCallId).toBeNull();
    await first.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${created.id}/questions/${qReq.question.questionId}`,
      headers: headers(),
      payload: { action: "accept", content: { layout: "sibling" } },
    });
    await promptTask;
    await waitForEvent(first, created.id, (e) => e.type === "turn_ended");
    await first.app.close();

    const second = makeGateway({ stateDir, projects: [project], connector });
    expect((await reopen(second, created.id)).statusCode).toBe(200);

    const events = second.sessions.findLive(created.id)!.eventsAfter(0);
    const toolIdx = events.findIndex(
      (e) => e.type === "update" && e.update.sessionUpdate === "tool_call" && e.update.toolCallId === "tc-ask-1",
    );
    const qReqIdx = events.findIndex((e) => e.type === "question_request");
    const qResIdx = events.findIndex((e) => e.type === "question_resolved");
    const thoughtIdx = events.findIndex(
      (e) => e.type === "update" && e.update.sessionUpdate === "agent_thought_chunk",
    );

    expect(toolIdx).toBeGreaterThan(-1);
    expect(qReqIdx).toBeGreaterThan(toolIdx);
    expect(qResIdx).toBe(qReqIdx + 1);
    expect(thoughtIdx).toBeGreaterThan(qResIdx);
  });
});
