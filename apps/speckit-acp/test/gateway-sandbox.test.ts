import { SandboxRuntimeProbe, SbxCli } from "@speckit-studio/sandbox-sdk";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentSpec } from "../src/agents.js";
import type { Principal, TokenVerifier } from "../src/auth.js";
import { loadConfig } from "../src/config.js";
import type { ProjectResolver } from "../src/projects.js";
import { DockerSandboxConnector } from "../src/sandbox/sandbox-connector.js";
import { buildGateway, type Gateway } from "../src/server.js";

const FAKE_SBX = path.resolve(import.meta.dirname, "fixtures", "fake-sbx.mjs");
const FAKE_AGENT = path.resolve(import.meta.dirname, "fixtures", "fake-agent.mjs");
const WRITER = "w".repeat(48);
const hdrs = { authorization: `Bearer ${WRITER}`, host: "127.0.0.1:8766" };

const gateways: Gateway[] = [];
const tmpDirs: string[] = [];

function makeRepo(isGit = true): { dir: string; repoDir: string; bundleDir: string; logPath: string; statePath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gw-sbx-test-"));
  const repoDir = path.join(dir, "repo");
  const bundleDir = path.join(dir, "bundle");
  fs.mkdirSync(repoDir, { recursive: true });
  fs.mkdirSync(bundleDir, { recursive: true });
  if (isGit) {
    execFileSync("git", ["-C", repoDir, "init", "-b", "main"], { stdio: "pipe" });
    execFileSync("git", ["-C", repoDir, "config", "user.email", "dev@example.com"], { stdio: "pipe" });
    execFileSync("git", ["-C", repoDir, "config", "user.name", "Dev"], { stdio: "pipe" });
    fs.writeFileSync(path.join(repoDir, "README.md"), "base\n");
    execFileSync("git", ["-C", repoDir, "add", "README.md"], { stdio: "pipe" });
    execFileSync("git", ["-C", repoDir, "commit", "-m", "init"], { stdio: "pipe" });
  }
  tmpDirs.push(dir);
  return { dir, repoDir, bundleDir, logPath: path.join(dir, "sbx.jsonl"), statePath: path.join(dir, "state.json") };
}

function makeSandboxGateway(opts: {
  repoDir: string;
  bundleDir: string;
  logPath: string;
  statePath: string;
  policy?: string;
  extraAgents?: AgentSpec[];
  extraEnv?: Record<string, string>;
  config?: Partial<ReturnType<typeof loadConfig>>;
}) {
  const env = {
    ...process.env,
    FAKE_SBX_LOG: opts.logPath,
    FAKE_SBX_STATE: opts.statePath,
    ...(opts.policy ? { FAKE_SBX_POLICY: opts.policy } : {}),
    ...(opts.extraEnv ?? {}),
  };
  const sbxCli = new SbxCli({ bin: FAKE_SBX, env, runtimeCacheTtlMs: 0 });
  const runtimeStatus = new SandboxRuntimeProbe(sbxCli.sdk.sandboxes, sbxCli.sdk.policy, 0);
  const config = loadConfig(
    {},
    { port: 0, mcpSandboxDir: opts.bundleDir, stateDir: null, maxSessions: 4, ...opts.config },
  );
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
    ...(opts.extraAgents ?? []),
  ];
  const verifier: TokenVerifier = {
    async verify(token): Promise<Principal | null> {
      return token === WRITER ? { token, scope: "write", isServerReadonly: false } : null;
    },
  };
  const projects: ProjectResolver = {
    async listVisible() {
      return [{ id: "demo", path: opts.repoDir }];
    },
    async resolve(_t, id) {
      return id === "demo" ? { id: "demo", path: opts.repoDir } : null;
    },
    async getSettings() {
      return { isDefaultEnabled: false, defaultMode: "shared", denyNetwork: [], isJobsSandboxed: false };
    },
  };
  const connector = new DockerSandboxConnector({
    cli: sbxCli,
    runtimeStatus,
    restUrl: config.restUrl,
    mcpSandboxDir: opts.bundleDir,
    startTimeoutMs: 15_000,
    fallbackConnector: () => {
      throw new Error("unexpected unsandboxed start");
    },
    env,
  });
  const gateway = buildGateway({
    config,
    agents,
    verifier,
    projects,
    connector,
    isAgentAvailable: () => true,
    sbxCli,
    sandboxRuntime: runtimeStatus,
  });
  gateways.push(gateway);
  return { gateway, sbxCli };
}

afterEach(async () => {
  for (const g of gateways.splice(0)) await g.app.close();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("Gateway sandbox API & clone mode (T047, T063, T072)", () => {
  it("should expose GET /v1/acp/sandbox, reject non-sandboxable agents (409), reject uninitialized policy (409), and warn on balanced", async () => {
    const env1 = makeRepo(true);
    const { gateway: g1 } = makeSandboxGateway({ ...env1, policy: "uninitialized" });

    const rt = await g1.app.inject({ method: "GET", url: "/v1/acp/sandbox", headers: hdrs });
    expect(rt.statusCode).toBe(200);
    expect(rt.json().sandbox).toMatchObject({ isInstalled: true, isSignedIn: true, globalPreset: "uninitialized" });

    const agyRes = await g1.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: hdrs,
      payload: { agentId: "agy", projectId: "demo", sandbox: { mode: "shared" } },
    });
    expect(agyRes.statusCode).toBe(409);
    expect(agyRes.json().error.code).toBe("agent_not_sandboxable");

    const uninitRes = await g1.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: hdrs,
      payload: { agentId: "claude", projectId: "demo", sandbox: { mode: "shared" } },
    });
    expect(uninitRes.statusCode).toBe(409);
    expect(uninitRes.json().error.code).toBe("sandbox_policy_uninitialized");
    expect(uninitRes.json().error.details?.hint).toContain("sbx policy init allow-all");

    const env2 = makeRepo(true);
    const { gateway: g2 } = makeSandboxGateway({ ...env2, policy: "balanced" });
    const balRes = await g2.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: hdrs,
      payload: { agentId: "claude", projectId: "demo", sandbox: { mode: "shared" } },
    });
    expect(balRes.statusCode).toBe(201);
    const sid = balRes.json().session.id;
    const events = g2.sessions.get(sid).eventsAfter(0);
    expect(events.some((e) => e.type === "sandbox_status" && e.status === "running")).toBe(true);
    expect(events.some((e) => e.type === "notice" && e.level === "warning" && e.message.includes("balanced"))).toBe(true);
  });

  it("should enforce clone_requires_git, isolate two parallel clones, stop on close, guard delete with 409/discard, and export branches", async () => {
    const nonGit = makeRepo(false);
    const { gateway: gNonGit } = makeSandboxGateway(nonGit);
    const badClone = await gNonGit.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: hdrs,
      payload: { agentId: "claude", projectId: "demo", sandbox: { mode: "clone" } },
    });
    expect(badClone.statusCode).toBe(409);
    expect(badClone.json().error.code).toBe("clone_requires_git");

    const gitEnv = makeRepo(true);
    const { gateway, sbxCli } = makeSandboxGateway(gitEnv);

    const s1 = (
      await gateway.app.inject({
        method: "POST",
        url: "/v1/acp/sessions",
        headers: hdrs,
        payload: { agentId: "claude", projectId: "demo", sandbox: { mode: "clone" } },
      })
    ).json().session;
    const s2 = (
      await gateway.app.inject({
        method: "POST",
        url: "/v1/acp/sessions",
        headers: hdrs,
        payload: { agentId: "claude", projectId: "demo", sandbox: { mode: "clone" } },
      })
    ).json().session;

    const name1 = DockerSandboxConnector.nameForSession(s1.id);
    const name2 = DockerSandboxConnector.nameForSession(s2.id);
    expect(name1).not.toBe(name2);

    // Edit same file differently in each clone
    await sbxCli.exec(name1, [process.execPath, "-e", 'require("fs").writeFileSync("README.md", "from-s1\\n")']);
    await sbxCli.exec(name2, [process.execPath, "-e", 'require("fs").writeFileSync("README.md", "from-s2\\n")']);

    const read1 = (await sbxCli.exec(name1, [process.execPath, "-e", 'process.stdout.write(require("fs").readFileSync("README.md","utf8"))'])).stdout;
    const read2 = (await sbxCli.exec(name2, [process.execPath, "-e", 'process.stdout.write(require("fs").readFileSync("README.md","utf8"))'])).stdout;
    expect(read1).toBe("from-s1\n");
    expect(read2).toBe("from-s2\n");
    expect(fs.readFileSync(path.join(gitEnv.repoDir, "README.md"), "utf8")).toBe("base\n");

    // Closing clone stops it rather than removing it
    await gateway.app.inject({ method: "POST", url: `/v1/acp/sessions/${s1.id}/close`, headers: hdrs });
    const listAfterClose = await sbxCli.list();
    expect(listAfterClose.find((x) => x.name === name1)?.status).toBe("stopped");

    // GET session computes hasUnexportedChanges
    const get1 = await gateway.app.inject({ method: "GET", url: `/v1/acp/sessions/${s1.id}`, headers: hdrs });
    expect(get1.json().session.sandbox.hasUnexportedChanges).toBe(true);

    // Delete without discard gets 409 unexported_changes
    const delBlocked = await gateway.app.inject({ method: "DELETE", url: `/v1/acp/sessions/${s1.id}`, headers: hdrs });
    expect(delBlocked.statusCode).toBe(409);
    expect(delBlocked.json().error.code).toBe("unexported_changes");

    // Export branch works on stopped clone
    const exp = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${s1.id}/export`,
      headers: hdrs,
      payload: { branch: "feature/s1" },
    });
    expect(exp.statusCode).toBe(200);
    expect(exp.json().export.branch).toBe("feature/s1");

    // Delete s2 with ?discard=true succeeds and removes sandbox + remote
    const delDiscard = await gateway.app.inject({
      method: "DELETE",
      url: `/v1/acp/sessions/${s2.id}?discard=true`,
      headers: hdrs,
    });
    expect(delDiscard.statusCode).toBe(200);
    expect((await sbxCli.list()).some((x) => x.name === name2)).toBe(false);
  });

  it("US2: should generate background titles inside the running Docker sandbox without host fallback, and fail closed if stopped", async () => {
    const envDir = makeRepo(false);
    const { gateway, sbxCli } = makeSandboxGateway({
      ...envDir,
      extraEnv: { FAKE_AGENT_TITLE_RESPONSE: "Audit sandbox network rules" },
      config: { titleGenDelayMs: 25, titleGenTimeoutMs: 5_000 },
    });

    const created = await gateway.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: hdrs,
      payload: { agentId: "claude", projectId: "demo", sandbox: { mode: "shared" } },
    });
    expect(created.statusCode).toBe(201);
    const session = created.json().session;

    const promptRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/prompt`,
      headers: hdrs,
      payload: { text: "Please audit our Docker sandbox network policy rules and deny list" },
    });
    expect(promptRes.statusCode).toBe(202);

    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      if (gateway.sessions.summary(session.id).titleSource === "generated") break;
      await new Promise((r) => setTimeout(r, 20));
    }

    expect(gateway.sessions.summary(session.id)).toMatchObject({
      title: "Audit sandbox network rules",
      titleSource: "generated",
    });

    // Helper ran via `sbx exec` inside the existing sandbox (only 1 create, >=2 exec calls)
    const logLines = fs
      .readFileSync(envDir.logPath, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { args: string[] });
    const sandboxName = DockerSandboxConnector.nameForSession(session.id);
    expect(logLines.filter((c) => c.args.includes("create"))).toHaveLength(1);
    expect(logLines.filter((c) => c.args.includes("exec") && c.args.includes(sandboxName)).length).toBeGreaterThanOrEqual(2);

    // Stop the sandbox while keeping a live session test check: another session whose sandbox stopped must not fall back to host
    await sbxCli.stop(sandboxName);
    const s2 = (
      await gateway.app.inject({
        method: "POST",
        url: "/v1/acp/sessions",
        headers: hdrs,
        payload: { agentId: "claude", projectId: "demo", sandbox: { mode: "shared" } },
      })
    ).json().session;
    const s2Sandbox = DockerSandboxConnector.nameForSession(s2.id);
    await sbxCli.stop(s2Sandbox);
    await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${s2.id}/prompt`,
      headers: hdrs,
      payload: { text: "Investigate stopped sandbox fail-closed behavior" },
    });
    await new Promise((r) => setTimeout(r, 150));
    // Must retain provisional title (fail closed; fallbackConnector throws if host fallback ever happened)
    expect(gateway.sessions.summary(s2.id).titleSource).toBe("provisional");

    // Explicit POST /title/regenerate on a live session whose sandbox is stopped returns 409 sandbox_not_running
    const regenStopped = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${s2.id}/title/regenerate`,
      headers: hdrs,
    });
    expect(regenStopped.statusCode).toBe(409);
    expect(regenStopped.json().error.code).toBe("sandbox_not_running");
  });
});
