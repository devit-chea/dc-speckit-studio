import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { AgentSpec } from "../src/agents.js";
import type { Principal, TokenVerifier } from "../src/auth.js";
import { loadConfig } from "../src/config.js";
import { RestProjectResolver, type ProjectResolver } from "../src/projects.js";
import { openRegistryDatabase } from "../src/registry/database.js";
import { buildGateway, type Gateway } from "../src/server.js";
import type { AgentConnector } from "../src/session.js";
// @ts-expect-error - plain .mjs fixture without type declarations
import { ALL_CAPABILITIES, createFakeAgent } from "./fixtures/fake-agent.mjs";

const WRITER = "w".repeat(48);
const FAKE_SPEC: AgentSpec = { id: "fake", label: "Fake", description: "", command: "fake", args: [] };

const verifier: TokenVerifier = {
  async verify(token: string): Promise<Principal | null> {
    if (token === WRITER) return { token, scope: "write", isServerReadonly: false };
    return null;
  },
};

let tmp: string;
let groupRoot: string;
let repoA: string;
let repoB: string;
const gateways: Gateway[] = [];

const headers = () => ({ authorization: `Bearer ${WRITER}`, host: "127.0.0.1:8766" });

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ska-groups-")));
  repoA = path.join(tmp, "repo-a");
  repoB = path.join(tmp, "repo-b");
  groupRoot = path.join(tmp, "groups", "commerce-stack");
  fs.mkdirSync(repoA, { recursive: true });
  fs.mkdirSync(repoB, { recursive: true });
  fs.mkdirSync(groupRoot, { recursive: true });
  fs.writeFileSync(path.join(repoA, "hello.txt"), "from-a\n");
  fs.writeFileSync(path.join(repoB, "hello.txt"), "from-b\n");
  fs.symlinkSync(repoA, path.join(groupRoot, "api"), "dir");
  fs.symlinkSync(repoB, path.join(groupRoot, "web"), "dir");
});

afterEach(async () => {
  while (gateways.length) await gateways.pop()!.app.close();
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("Project Group Agent Sessions (US2 — A1..A4)", () => {
  it("A1: should launch a host session on an uninitialized group with cwd at group root and allow reading/editing across symlinked sub-projects", async () => {
    let observedCwd: string | null = null;
    const connector: AgentConnector = (_spec, cwd) => {
      observedCwd = cwd;
      // Simulate an agent tool reading repoA and writing to repoB through the group's symlinks
      const readA = fs.readFileSync(path.join(cwd, "api", "hello.txt"), "utf8");
      fs.writeFileSync(path.join(cwd, "web", "edited.txt"), `saw:${readA.trim()}\n`);
      return { kind: "in-process", agent: createFakeAgent({ capabilities: ALL_CAPABILITIES }), dispose: () => {} };
    };

    const projects: ProjectResolver = {
      async listVisible() {
        return [{ id: "commerce-stack", path: groupRoot, kind: "group" }];
      },
      async resolve(_token, projectId) {
        return projectId === "commerce-stack" ? { id: "commerce-stack", path: groupRoot, kind: "group" } : null;
      },
    };

    const gw = buildGateway({
      config: loadConfig({}, { port: 0, stateDir: null, maxSessions: 4 }),
      agents: [FAKE_SPEC],
      verifier,
      projects,
      connector,
      isAgentAvailable: () => true,
    });
    gateways.push(gw);

    const res = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: headers(),
      payload: { agentId: "fake", projectId: "commerce-stack" },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.session.projectId).toBe("commerce-stack");
    expect(body.session.workspaceKind).toBe("group");
    expect(body.session.cwd).toBe(groupRoot);
    expect(observedCwd).toBe(groupRoot);
    expect(fs.readFileSync(path.join(repoB, "edited.txt"), "utf8")).toBe("saw:from-a\n");
  });

  it("A2: should fail closed with 422 sandbox_unsupported_for_group for both shared and clone sandbox modes without spawning any agent", async () => {
    let spawned = 0;
    const connector: AgentConnector = () => {
      spawned += 1;
      return { kind: "in-process", agent: createFakeAgent(), dispose: () => {} };
    };

    const projects: ProjectResolver = {
      async listVisible() {
        return [{ id: "commerce-stack", path: groupRoot, kind: "group" }];
      },
      async resolve(_token, projectId) {
        return projectId === "commerce-stack" ? { id: "commerce-stack", path: groupRoot, kind: "group" } : null;
      },
    };

    const gw = buildGateway({
      config: loadConfig({}, { port: 0, stateDir: null, maxSessions: 4 }),
      agents: [FAKE_SPEC],
      verifier,
      projects,
      connector,
      isAgentAvailable: () => true,
    });
    gateways.push(gw);

    for (const mode of ["shared", "clone"] as const) {
      const res = await gw.app.inject({
        method: "POST",
        url: "/v1/acp/sessions",
        headers: headers(),
        payload: { agentId: "fake", projectId: "commerce-stack", sandbox: { mode } },
      });
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe("sandbox_unsupported_for_group");
    }
    expect(spawned).toBe(0);
  });

  it("A3: should persist and reopen a group session across gateway restarts with workspaceKind === group", async () => {
    const stateDir = path.join(tmp, "acp-state-a3");
    const projects: ProjectResolver = {
      async listVisible() {
        return [{ id: "commerce-stack", path: groupRoot, kind: "group" }];
      },
      async resolve(_token, projectId) {
        return projectId === "commerce-stack" ? { id: "commerce-stack", path: groupRoot, kind: "group" } : null;
      },
    };
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createFakeAgent({ capabilities: ALL_CAPABILITIES }),
      dispose: () => {},
    });

    const gw1 = buildGateway({
      config: loadConfig({}, { port: 0, stateDir, maxSessions: 4 }),
      agents: [FAKE_SPEC],
      verifier,
      projects,
      connector,
      isAgentAvailable: () => true,
    });
    gateways.push(gw1);

    const created = await gw1.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: headers(),
      payload: { agentId: "fake", projectId: "commerce-stack" },
    });
    expect(created.statusCode).toBe(201);
    const sessionId = created.json().session.id as string;

    // Send one prompt so turnCount > 0 and session stays visible after restart
    const promptRes = await gw1.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/prompt`,
      headers: headers(),
      payload: { text: "check repos" },
    });
    expect(promptRes.statusCode).toBe(202);
    await new Promise((r) => setTimeout(r, 80));

    await gw1.app.close();
    gateways.pop();

    const gw2 = buildGateway({
      config: loadConfig({}, { port: 0, stateDir, maxSessions: 4 }),
      agents: [FAKE_SPEC],
      verifier,
      projects,
      connector,
      isAgentAvailable: () => true,
    });
    gateways.push(gw2);

    const listed = await gw2.app.inject({
      method: "GET",
      url: "/v1/acp/sessions?projectId=commerce-stack",
      headers: headers(),
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().sessions).toHaveLength(1);
    expect(listed.json().sessions[0].workspaceKind).toBe("group");

    const reopened = await gw2.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${sessionId}/reopen`,
      headers: headers(),
    });
    expect(reopened.statusCode).toBe(200);
    expect(reopened.json().session.workspaceKind).toBe("group");
  });

  it("A4: RestProjectResolver should fetch /v1/projects?includeGroups=true and classify kind accurately, and 0004 migration + down script should round-trip", async () => {
    const fakeFetch: typeof fetch = (async (url: string | URL | Request) => {
      const s = String(url);
      if (s.includes("/v1/projects")) {
        return new Response(
          JSON.stringify({
            ok: true,
            projects: [{ id: "solo", path: repoA }],
            groups: [
              {
                id: "commerce-stack",
                path: groupRoot,
                initialized: false,
                members: [
                  {
                    alias: "billing",
                    path: repoB,
                    projectId: "commerce-stack--billing",
                    isStandaloneRegistered: false,
                    hasSpecify: true,
                    health: "healthy",
                  },
                ],
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const resolver = new RestProjectResolver("http://127.0.0.1:8765", fakeFetch);
    const visible = await resolver.listVisible(WRITER);
    expect(visible).toEqual(
      expect.arrayContaining([
        { id: "solo", path: repoA },
        { id: "commerce-stack", path: groupRoot, kind: "group" },
        { id: "commerce-stack--billing", path: repoB },
      ]),
    );

    // Verify 0004 migration applies workspace_kind and .down.sql cleanly rolls back
    const migState = path.join(tmp, "mig-state");
    const regDb = openRegistryDatabase(migState);
    regDb.close();

    const rawDb = new Database(path.join(migState, "sessions.db"));
    const colsBefore = (rawDb.prepare("PRAGMA table_info(agent_sessions)").all() as Array<{ name: string }>).map((c) => c.name);
    expect(colsBefore).toContain("workspace_kind");

    const downSql = fs.readFileSync(
      path.resolve(import.meta.dirname, "..", "drizzle", "0004_group_sessions.down.sql"),
      "utf8",
    );
    rawDb.exec(downSql);
    const colsAfter = (rawDb.prepare("PRAGMA table_info(agent_sessions)").all() as Array<{ name: string }>).map((c) => c.name);
    expect(colsAfter).not.toContain("workspace_kind");
    rawDb.close();
  });
});
