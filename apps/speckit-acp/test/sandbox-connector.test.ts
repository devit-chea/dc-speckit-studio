import {
  SandboxRuntimeProbe,
  SbxCli,
  type HarnessFileTransfer,
  type PreparedHarness,
  type SandboxEnvFile,
} from "@speckit-studio/sandbox-sdk";
import { execFileSync, spawn, type ChildProcessByStdio } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentSandboxSpec, AgentSpec } from "../src/agents.js";
import { canWrite, RestTokenVerifier, type Principal, type TokenVerifier } from "../src/auth.js";
import { loadConfig } from "../src/config.js";
import type { ProjectResolver } from "../src/projects.js";
import type { SandboxMode, SandboxPolicyPreset } from "../src/protocol.js";
import {
  AbstractSandboxConnector,
  DockerSandboxConnector,
  LaunchDeadline,
  SandboxFileStager,
} from "../src/sandbox/sandbox-connector.js";
import { buildGateway, type Gateway } from "../src/server.js";
import type { SandboxLaunch } from "../src/session.js";
import { GatewayError } from "../src/sessions.js";
import { TitleGenerator } from "../src/title-generator.js";

const FAKE_SBX = path.resolve(import.meta.dirname, "fixtures", "fake-sbx.mjs");
const FAKE_AGENT = path.resolve(import.meta.dirname, "fixtures", "fake-agent.mjs");
const CALLER_TOKEN = "caller-super-secret-admin-token-1234567890";

const tmpDirs: string[] = [];
const gateways: Gateway[] = [];

function makeTmp(): { dir: string; projectDir: string; bundleDir: string; logPath: string; statePath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sbx-conn-test-"));
  const projectDir = path.join(dir, "proj");
  const bundleDir = path.join(dir, "bundle");
  fs.mkdirSync(projectDir, { recursive: true });
  fs.mkdirSync(bundleDir, { recursive: true });
  tmpDirs.push(dir);
  return {
    dir,
    projectDir,
    bundleDir,
    logPath: path.join(dir, "sbx.jsonl"),
    statePath: path.join(dir, "sbx-state.json"),
  };
}

function readLog(logPath: string): { args: string[] }[] {
  if (!fs.existsSync(logPath)) return [];
  return fs
    .readFileSync(logPath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { args: string[] });
}

afterEach(async () => {
  for (const g of gateways.splice(0)) await g.app.close();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function buildEnvGateway(opts: {
  projectDir: string;
  bundleDir: string;
  logPath: string;
  statePath: string;
  failMode?: string;
  policy?: string;
  denyNetwork?: string[];
  sbxBin?: string;
  startTimeoutMs?: number;
  claudeSettingsPath?: string | null;
}) {
  const env = {
    ...process.env,
    FAKE_SBX_LOG: opts.logPath,
    FAKE_SBX_STATE: opts.statePath,
    FAKE_AGENT_STATE_FILE: path.join(path.dirname(opts.statePath), "fake-agent-state.json"),
    ...(opts.failMode ? { FAKE_SBX_FAIL: opts.failMode } : {}),
    ...(opts.policy ? { FAKE_SBX_POLICY: opts.policy } : {}),
  };
  const sbxCli = new SbxCli({ bin: opts.sbxBin ?? FAKE_SBX, env, runtimeCacheTtlMs: 0 });
  const runtimeStatus = new SandboxRuntimeProbe(sbxCli.sdk.sandboxes, sbxCli.sdk.policy, 0);
  const fallbackConnector = vi.fn(() => {
    throw new Error("UNSANDBOXED FALLBACK MUST NOT BE CALLED");
  });
  const config = loadConfig(
    {},
    {
      port: 0,
      restUrl: "http://127.0.0.1:8765",
      mcpCliPath: "/opt/mcp/cli.js",
      mcpSandboxDir: opts.bundleDir,
      stateDir: null,
      sandboxStartTimeoutMs: opts.startTimeoutMs ?? 15_000,
    },
  );
  const spec: AgentSpec = {
    id: "claude",
    label: "Claude Code",
    description: "",
    command: process.execPath,
    args: [FAKE_AGENT],
    sandbox: {
      kit: "claude",
      command: process.execPath,
      args: [FAKE_AGENT],
    },
  };
  const verifier: TokenVerifier = {
    async verify(token): Promise<Principal | null> {
      return token === CALLER_TOKEN ? { token, scope: "write", isServerReadonly: false } : null;
    },
  };
  const projects: ProjectResolver = {
    async listVisible() {
      return [{ id: "demo", path: opts.projectDir }];
    },
    async resolve(_t, id) {
      return id === "demo" ? { id: "demo", path: opts.projectDir } : null;
    },
    async getSettings() {
      return {
        isDefaultEnabled: false,
        defaultMode: "shared",
        denyNetwork: opts.denyNetwork ?? ["example.com", "evil.org:443"],
        isJobsSandboxed: false,
      };
    },
  };
  const connector = new DockerSandboxConnector({
    cli: sbxCli,
    runtimeStatus,
    restUrl: config.restUrl,
    mcpSandboxDir: opts.bundleDir,
    startTimeoutMs: config.sandboxStartTimeoutMs,
    fallbackConnector,
    env,
    harnessSettingsPath: opts.claudeSettingsPath === undefined ? null : opts.claudeSettingsPath,
  });
  const gateway = buildGateway({
    config,
    agents: [spec],
    verifier,
    projects,
    connector,
    isAgentAvailable: () => true,
    sbxCli,
    sandboxRuntime: runtimeStatus,
  });
  gateways.push(gateway);
  return { gateway, fallbackConnector };
}

const hdrs = { authorization: `Bearer ${CALLER_TOKEN}`, host: "127.0.0.1:8766" };

describe("DockerSandboxConnector & AbstractSandboxConnector (T045, T046)", () => {
  it("should execute preflight -> create (with denyNetwork & :ro bundle) -> policy allow -> exec -i, never leak caller key in sbx argv, and clean up on close", async () => {
    const tmp = makeTmp();
    const { gateway, fallbackConnector } = buildEnvGateway(tmp);

    const res = await gateway.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: hdrs,
      payload: { agentId: "claude", projectId: "demo", withSpeckitTools: true, sandbox: { mode: "shared" } },
    });
    expect(res.statusCode).toBe(201);
    const session = res.json().session;
    expect(session.sandbox).toMatchObject({
      mode: "shared",
      status: "running",
      policy: { globalPreset: "allow-all", denyNetwork: ["example.com", "evil.org:443"] },
    });
    expect(fallbackConnector).not.toHaveBeenCalled();

    const calls = readLog(tmp.logPath);
    const verbs = calls.map((c) => c.args.filter((a) => a !== "--no-input")[0]);
    expect(verbs.indexOf("create")).toBeGreaterThan(-1);
    expect(verbs.indexOf("policy")).toBeGreaterThan(-1);
    expect(verbs.indexOf("exec")).toBeGreaterThan(verbs.indexOf("create"));

    const createCall = calls.find((c) => c.args.includes("create"))!;
    expect(createCall.args).toContain("--deny-network");
    expect(createCall.args).toContain("example.com");
    expect(createCall.args).toContain("evil.org:443");
    expect(createCall.args).toContain(`${tmp.bundleDir}:ro`);

    const allowCall = calls.find((c) => c.args.includes("allow"))!;
    expect(allowCall.args).toContain("localhost:8765");

    const execCall = calls.find((c) => c.args.includes("exec"))!;
    expect(execCall.args).toContain("-i");
    expect(execCall.args).not.toContain("-t");

    // Caller API key NEVER appears anywhere in the fake-sbx call log
    const rawLog = fs.readFileSync(tmp.logPath, "utf8");
    expect(rawLog).not.toContain(CALLER_TOKEN);

    // Close stops shared sandbox (keeping history for resume)
    const closeRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/close`,
      headers: hdrs,
    });
    expect(closeRes.statusCode).toBe(200);
    expect(closeRes.json().session.sandbox.status).toBe("stopped");
    const afterCloseCalls = readLog(tmp.logPath);
    expect(afterCloseCalls.some((c) => c.args.includes("stop"))).toBe(true);
    expect(afterCloseCalls.some((c) => c.args.includes("rm") && c.args.includes("--force"))).toBe(false);

    // Reopen resumes the stopped shared sandbox without re-creating it
    const reopenRes = await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/reopen`,
      headers: hdrs,
    });
    expect(reopenRes.statusCode).toBe(200);
    expect(reopenRes.json().session.isLive).toBe(true);
    expect(reopenRes.json().session.sandbox.status).toBe("running");

    // Deleting the session removes the sandbox
    const deleteRes = await gateway.app.inject({
      method: "DELETE",
      url: `/v1/acp/sessions/${session.id}`,
      headers: hdrs,
    });
    expect(deleteRes.statusCode).toBe(200);
    const afterDeleteCalls = readLog(tmp.logPath);
    expect(afterDeleteCalls.some((c) => c.args.includes("rm") && c.args.includes("--force"))).toBe(true);
  });

  it("should forward ~/.claude/settings.json env via --env-file, allow loopback proxy ports, keep tokens out of argv, and clean up temp env file", async () => {
    const tmp = makeTmp();
    const proxyToken = "proxy-secret-token-never-in-argv-99999";
    const claudeSettingsPath = path.join(tmp.dir, "claude-settings.json");
    fs.writeFileSync(
      claudeSettingsPath,
      JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: "http://127.0.0.1:8317",
          ANTHROPIC_AUTH_TOKEN: proxyToken,
        },
      }),
      "utf8",
    );
    const { gateway } = buildEnvGateway({ ...tmp, claudeSettingsPath });

    const res = await gateway.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: hdrs,
      payload: { agentId: "claude", projectId: "demo", sandbox: { mode: "shared" } },
    });
    expect(res.statusCode).toBe(201);
    const session = res.json().session;

    const calls = readLog(tmp.logPath);
    const allowTargets = calls
      .filter((c) => c.args.includes("policy") && c.args.includes("allow"))
      .map((c) => c.args[c.args.length - 1]);
    expect(allowTargets).toContain("localhost:8765");
    expect(allowTargets).toContain("localhost:8317");

    const execCall = calls.find((c) => c.args.includes("exec"))!;
    const envFileFlagIdx = execCall.args.indexOf("--env-file");
    expect(envFileFlagIdx).toBeGreaterThan(-1);
    const envFilePath = execCall.args[envFileFlagIdx + 1];
    expect(envFilePath).toBeTruthy();

    // Proxy token must never appear in CLI arguments
    const rawLog = fs.readFileSync(tmp.logPath, "utf8");
    expect(rawLog).not.toContain(proxyToken);

    // Temp env file is cleaned up once the agent starts responding
    expect(fs.existsSync(envFilePath!)).toBe(false);

    await gateway.app.inject({
      method: "POST",
      url: `/v1/acp/sessions/${session.id}/close`,
      headers: hdrs,
    });
  });

  const failureCases: Array<{
    label: string;
    failMode?: string;
    sbxBin?: string;
    expectedStatus: number;
    expectedCode: string;
  }> = [
    { label: "create failure", failMode: "create", expectedStatus: 502, expectedCode: "sandbox_start_failed" },
    { label: "exec failure", failMode: "exec", expectedStatus: 502, expectedCode: "sandbox_start_failed" },
    { label: "login failure", failMode: "login", expectedStatus: 409, expectedCode: "sandbox_not_signed_in" },
    { label: "policy failure", failMode: "policy", expectedStatus: 502, expectedCode: "sandbox_start_failed" },
    {
      label: "missing binary (ENOENT)",
      sbxBin: "/nonexistent/sbx-missing",
      expectedStatus: 409,
      expectedCode: "sandbox_unavailable",
    },
  ];

  for (const fc of failureCases) {
    it(`FR-010: should fail with ${fc.expectedCode} on ${fc.label} and NEVER fall back to unsandboxed`, async () => {
      const tmp = makeTmp();
      const { gateway, fallbackConnector } = buildEnvGateway({
        ...tmp,
        failMode: fc.failMode,
        sbxBin: fc.sbxBin,
      });

      const res = await gateway.app.inject({
        method: "POST",
        url: "/v1/acp/sessions",
        headers: hdrs,
        payload: { agentId: "claude", projectId: "demo", sandbox: { mode: "shared" } },
      });
      expect(res.statusCode).toBe(fc.expectedStatus);
      expect(res.json().error.code).toBe(fc.expectedCode);
      expect(fallbackConnector).not.toHaveBeenCalled();
    });
  }

  it("should expand ~/ harness file paths against the sandbox user's $HOME with fallback", () => {
    expect(SandboxFileStager.expandHome("~/.local/share/opencode/auth.json", "/root/")).toBe(
      "/root/.local/share/opencode/auth.json",
    );
    expect(SandboxFileStager.expandHome("~/.gemini/antigravity-cli/settings.json", "/home/sandbox")).toBe(
      "/home/sandbox/.gemini/antigravity-cli/settings.json",
    );
    expect(SandboxFileStager.expandHome("~/.local/share/opencode/auth.json", "")).toBe(
      "/home/agent/.local/share/opencode/auth.json",
    );
    expect(SandboxFileStager.expandHome("/etc/custom.json", "/root")).toBe("/etc/custom.json");
  });

  it("should unset unconfigured proxy-managed placeholder API keys while preserving configured or real keys", () => {
    const [bin, ...args] = DockerSandboxConnector.wrapExecCommand(process.execPath, [
      "-e",
      "process.stdout.write(JSON.stringify({ argv: process.argv.slice(1), env: { OPENAI_API_KEY: process.env.OPENAI_API_KEY, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY, GROQ_API_KEY: process.env.GROQ_API_KEY, XAI_API_KEY: process.env.XAI_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY: process.env.GOOGLE_GENERATIVE_AI_API_KEY } }))",
      "arg with spaces",
    ]);
    const out = execFileSync(bin!, args, {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        // Unconfigured proxy placeholders -> must be unset
        OPENAI_API_KEY: "proxy-managed",
        SBX_CRED_OPENAI_MODE: "none",
        GROQ_API_KEY: "proxy-managed",
        SBX_CRED_GROQ_MODE: "none",
        XAI_API_KEY: "proxy-managed",
        SBX_CRED_XAI_MODE: "none",
        GOOGLE_GENERATIVE_AI_API_KEY: "proxy-managed",
        SBX_CRED_GOOGLE_MODE: "none",
        // Configured sbx proxy secret -> must be preserved
        ANTHROPIC_API_KEY: "proxy-managed",
        SBX_CRED_ANTHROPIC_MODE: "proxy",
        // Real host key forwarded via --env-file -> must be preserved even if SBX_CRED_*_MODE=none
        OPENROUTER_API_KEY: "sk-or-real-key",
        SBX_CRED_OPENROUTER_MODE: "none",
      },
    });
    const parsed = JSON.parse(out) as { argv: string[]; env: Record<string, string | undefined> };
    expect(parsed.argv).toEqual(["arg with spaces"]);
    expect(parsed.env.OPENAI_API_KEY).toBeUndefined();
    expect(parsed.env.GROQ_API_KEY).toBeUndefined();
    expect(parsed.env.XAI_API_KEY).toBeUndefined();
    expect(parsed.env.GOOGLE_GENERATIVE_AI_API_KEY).toBeUndefined();
    expect(parsed.env.ANTHROPIC_API_KEY).toBe("proxy-managed");
    expect(parsed.env.OPENROUTER_API_KEY).toBe("sk-or-real-key");
  });

  it("should chown copied harness credential files to the sandbox user via root exec", async () => {
    const tmp = makeTmp();
    const authDir = path.join(tmp.dir, ".local", "share", "opencode");
    fs.mkdirSync(authDir, { recursive: true });
    const authPath = path.join(authDir, "auth.json");
    fs.writeFileSync(authPath, JSON.stringify({ opencode: { type: "api", key: "test" } }), { mode: 0o600 });

    const env = {
      ...process.env,
      HOME: tmp.dir,
      XDG_DATA_HOME: path.join(tmp.dir, ".local", "share"),
      XDG_CONFIG_HOME: path.join(tmp.dir, ".config"),
      FAKE_SBX_LOG: tmp.logPath,
      FAKE_SBX_STATE: tmp.statePath,
      FAKE_AGENT_STATE_FILE: path.join(tmp.dir, "fake-agent-state.json"),
    };
    const sbxCli = new SbxCli({ bin: FAKE_SBX, env, runtimeCacheTtlMs: 0 });
    const runtimeStatus = new SandboxRuntimeProbe(sbxCli.sdk.sandboxes, sbxCli.sdk.policy, 0);
    const connector = new DockerSandboxConnector({
      cli: sbxCli,
      runtimeStatus,
      restUrl: "http://127.0.0.1:8765",
      mcpSandboxDir: tmp.bundleDir,
      startTimeoutMs: 15_000,
      fallbackConnector: vi.fn(() => {
        throw new Error("UNSANDBOXED FALLBACK MUST NOT BE CALLED");
      }),
      env,
    });
    const opencodeSpec: AgentSpec = {
      id: "opencode",
      label: "opencode",
      description: "",
      command: process.execPath,
      args: [FAKE_AGENT],
      sandbox: {
        kit: "opencode",
        command: process.execPath,
        args: [FAKE_AGENT],
      },
    };

    const link = await connector.connect(opencodeSpec, tmp.projectDir, {
      sandbox: {
        sessionId: "aabbccdd-eeff-0011-2233-445566778899",
        sandboxName: "speckit-acp-aabbccddeeff",
        mode: "shared",
        isReopen: false,
        callerToken: CALLER_TOKEN,
        projectId: "demo",
        policy: { globalPreset: "allow-all", denyNetwork: [] },
      },
    });
    link.dispose();

    const calls = readLog(tmp.logPath);
    const cpIdx = calls.findIndex((c) => c.args.includes("cp") && c.args.includes(authPath));
    expect(cpIdx).toBeGreaterThan(-1);

    const chownIdx = calls.findIndex(
      (c) => c.args.includes("exec") && c.args.includes("-u") && c.args.includes("root") && c.args.includes("chown"),
    );
    expect(chownIdx).toBeGreaterThan(cpIdx);
    const chownArgs = calls[chownIdx]!.args;
    expect(chownArgs).toContain(authPath);
  });

  it("should enforce template lifecycle ordering and rollback newly created (but not reopened) sandboxes in AbstractSandboxConnector", async () => {
    const events: string[] = [];
    let shouldFailNetwork = false;

    class RecordingSandboxConnector extends AbstractSandboxConnector {
      constructor() {
        super({
          startTimeoutMs: 5_000,
          fallbackConnector: () => {
            throw new Error("fallback should not be called");
          },
        });
      }

      protected override async checkRuntime(_cwd: string, _mode: SandboxMode): Promise<{ globalPreset: SandboxPolicyPreset }> {
        events.push("checkRuntime");
        return { globalPreset: "allow-all" };
      }

      protected override prepareHarness(): PreparedHarness {
        events.push("prepareHarness");
        return { env: { TEST_TOKEN: "secret" }, loopbackPorts: [9000], files: [{ hostPath: "/a", sandboxPath: "~/a" }] };
      }

      protected override async provisionSandbox(_launch: SandboxLaunch, _spec: AgentSandboxSpec, _cwd: string, _deadline: LaunchDeadline) {
        events.push("provisionSandbox");
      }

      protected override async stageFiles(_launch: SandboxLaunch, _files: readonly HarnessFileTransfer[], _deadline: LaunchDeadline) {
        events.push("stageFiles");
      }

      protected override async configureNetwork(_launch: SandboxLaunch, _ports: readonly number[], _deadline: LaunchDeadline) {
        events.push("configureNetwork");
        if (shouldFailNetwork) throw new Error("network failed");
      }

      protected override spawnAgentProcess(
        _launch: SandboxLaunch,
        _spec: AgentSandboxSpec,
        _cwd: string,
        _envFile: SandboxEnvFile | null,
      ): ChildProcessByStdio<Writable, Readable, Readable> {
        events.push("spawnAgentProcess");
        return spawn(process.execPath, [FAKE_AGENT], { stdio: ["pipe", "pipe", "pipe"] });
      }

      protected override async destroySandbox(name: string) {
        events.push(`destroySandbox:${name}`);
      }

      protected override createStartupError(message: string): Error {
        return new Error(message);
      }

      protected override translateError(error: unknown): GatewayError {
        return error instanceof GatewayError
          ? error
          : new GatewayError(502, "sandbox_start_failed", error instanceof Error ? error.message : String(error));
      }
    }

    const spec: AgentSpec = {
      id: "custom",
      label: "Custom",
      description: "",
      command: process.execPath,
      args: [FAKE_AGENT],
      sandbox: { kit: "custom", command: process.execPath, args: [FAKE_AGENT] },
    };
    const connector = new RecordingSandboxConnector();

    // New launch failing during configureNetwork rolls back the created sandbox
    shouldFailNetwork = true;
    await expect(
      connector.connect(spec, process.cwd(), {
        sandbox: {
          sessionId: "s1",
          sandboxName: "sbx-new",
          mode: "shared",
          callerToken: "tok",
          projectId: "demo",
          policy: { globalPreset: "allow-all", denyNetwork: [] },
        },
      }),
    ).rejects.toThrow("network failed");
    expect(events).toEqual([
      "prepareHarness",
      "provisionSandbox",
      "stageFiles",
      "configureNetwork",
      "destroySandbox:sbx-new",
    ]);

    // Reopen launch failing during configureNetwork does NOT destroy existing sandbox
    events.length = 0;
    await expect(
      connector.connect(spec, process.cwd(), {
        sandbox: {
          sessionId: "s1",
          sandboxName: "sbx-reopen",
          mode: "shared",
          isReopen: true,
          callerToken: "tok",
          projectId: "demo",
          policy: { globalPreset: "allow-all", denyNetwork: [] },
        },
      }),
    ).rejects.toThrow("network failed");
    expect(events).toEqual(["prepareHarness", "stageFiles", "configureNetwork"]);
  });

  it("US2: should execute ephemeral processes inside an existing running sandbox via execInExistingSandbox and fail closed when stopped", async () => {
    const tmp = makeTmp();
    const env = {
      ...process.env,
      FAKE_SBX_LOG: tmp.logPath,
      FAKE_SBX_STATE: tmp.statePath,
      FAKE_AGENT_TITLE_RESPONSE: "Sandboxed title summary",
    };
    const sbxCli = new SbxCli({ bin: FAKE_SBX, env, runtimeCacheTtlMs: 0 });
    const runtimeStatus = new SandboxRuntimeProbe(sbxCli.sdk.sandboxes, sbxCli.sdk.policy, 0);
    const fallbackConnector = vi.fn(() => {
      throw new Error("UNSANDBOXED FALLBACK MUST NOT BE CALLED");
    });
    const connector = new DockerSandboxConnector({
      cli: sbxCli,
      runtimeStatus,
      restUrl: "http://127.0.0.1:8765",
      mcpSandboxDir: tmp.bundleDir,
      startTimeoutMs: 15_000,
      fallbackConnector,
      env,
      harnessSettingsPath: null,
    });
    const spec: AgentSpec = {
      id: "claude",
      label: "Claude Code",
      description: "",
      command: process.execPath,
      args: [FAKE_AGENT],
      sandbox: { kit: "claude", command: process.execPath, args: [FAKE_AGENT] },
    };

    // Provision a running sandbox first
    const sandboxName = "speckit-acp-112233445566";
    const mainLink = await connector.connect(spec, tmp.projectDir, {
      sandbox: {
        sessionId: "11223344-5566-7788-99aa-bbccddeeff00",
        sandboxName,
        mode: "shared",
        callerToken: CALLER_TOKEN,
        projectId: "demo",
        policy: { globalPreset: "allow-all", denyNetwork: [] },
      },
    });
    const createCountBefore = readLog(tmp.logPath).filter((c) => c.args.includes("create")).length;

    // Running sandbox: execInExistingSandbox attaches via `sbx exec -i` without creating a new sandbox
    const generator = new TitleGenerator({
      connector,
      sandboxExec: (s, c, name) => connector.execInExistingSandbox(s, c, name),
      defaultDelayMs: 0,
      defaultTimeoutMs: 5_000,
    });
    const outcome = await generator.generateNow({
      sessionId: "11223344-5566-7788-99aa-bbccddeeff00",
      spec,
      cwd: tmp.projectDir,
      turns: [{ text: "Audit sandbox firewall rules" }],
      reason: "initial",
      sandboxName,
    });
    mainLink.dispose();

    expect(outcome).toMatchObject({ ok: true, title: "Sandboxed title summary" });
    const calls = readLog(tmp.logPath);
    expect(calls.filter((c) => c.args.includes("create"))).toHaveLength(createCountBefore);
    expect(calls.filter((c) => c.args.includes("exec") && c.args.includes(sandboxName)).length).toBeGreaterThanOrEqual(2);
    expect(fallbackConnector).not.toHaveBeenCalled();

    // Stopped sandbox: execInExistingSandbox fails closed with sandbox_not_running and never falls back to host
    await sbxCli.stop(sandboxName);
    await expect(connector.execInExistingSandbox(spec, tmp.projectDir, sandboxName)).rejects.toMatchObject({
      code: "sandbox_not_running",
    });
    expect(fallbackConnector).not.toHaveBeenCalled();
  });

  it("should verify API keys via GET /v1/server { keyId, name } and forward SPECKIT_REST_API_KEY to MCP servers", async () => {
    const rwVerifier = new RestTokenVerifier("http://127.0.0.1:8765", async () =>
      new Response(JSON.stringify({ readonly: false, auth: { keyId: "abcd1234", name: "default" } }), { status: 200 }),
    );
    const rwPrincipal = await rwVerifier.verify(CALLER_TOKEN);
    expect(rwPrincipal).toMatchObject({ token: CALLER_TOKEN, isServerReadonly: false });
    expect(canWrite(rwPrincipal!)).toBe(true);

    const roVerifier = new RestTokenVerifier("http://127.0.0.1:8765", async () =>
      new Response(JSON.stringify({ readonly: true, auth: { keyId: "abcd1234", name: "default" } }), { status: 200 }),
    );
    const roPrincipal = await roVerifier.verify(CALLER_TOKEN);
    expect(roPrincipal).toMatchObject({ token: CALLER_TOKEN, isServerReadonly: true });
    expect(canWrite(roPrincipal!)).toBe(false);

    const tmp = makeTmp();
    const { gateway } = buildEnvGateway(tmp);
    const mcpServers = (
      gateway.sessions as unknown as {
        sandboxMcpServers(apiKey: string): Array<{ env?: Array<{ name: string; value: string }> }>;
        speckitMcpServers(apiKey: string): Array<{ env?: Array<{ name: string; value: string }> }>;
      }
    );
    const sandboxEnv = mcpServers.sandboxMcpServers(CALLER_TOKEN)[0]?.env ?? [];
    expect(sandboxEnv).toContainEqual({ name: "SPECKIT_REST_API_KEY", value: CALLER_TOKEN });
    expect(sandboxEnv.find((e) => e.name === "SPECKIT_REST_TOKEN")).toBeUndefined();

    const hostEnv = mcpServers.speckitMcpServers(CALLER_TOKEN)[0]?.env ?? [];
    expect(hostEnv).toContainEqual({ name: "SPECKIT_REST_API_KEY", value: CALLER_TOKEN });
    expect(hostEnv.find((e) => e.name === "SPECKIT_REST_TOKEN")).toBeUndefined();
  });
});
