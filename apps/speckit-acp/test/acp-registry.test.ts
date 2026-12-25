import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AcpRegistryClient,
  parseAcpRegistryIndex,
  resolveDistributions,
  type PreparedRegistryAgent,
  type RegistryAgentManifest,
} from "../src/acp-registry.js";
import type { AgentListing, AgentSpec } from "../src/agents.js";
import type { Principal, TokenVerifier } from "../src/auth.js";
import { loadConfig } from "../src/config.js";
import type { ProjectResolver } from "../src/projects.js";
import { buildGateway, type Gateway } from "../src/server.js";
import type { AgentConnector } from "../src/session.js";
// @ts-expect-error - plain .mjs fixture without type declarations
import { ALL_CAPABILITIES, createFakeAgent } from "./fixtures/fake-agent.mjs";

const WRITER = "w".repeat(48);
const READER = "r".repeat(48);
const PROJECT_DIR = "/tmp/speckit-acp-registry-test-project";

const verifier: TokenVerifier = {
  async verify(token: string): Promise<Principal | null> {
    if (token === WRITER) return { token, scope: "write", isServerReadonly: false };
    if (token === READER) return { token, scope: "read", isServerReadonly: false };
    return null;
  },
};

const projects: ProjectResolver = {
  async listVisible() {
    return [{ id: "demo", path: PROJECT_DIR }];
  },
  async resolve(_token, projectId) {
    return projectId === "demo" ? { id: "demo", path: PROJECT_DIR } : null;
  },
};

const connector: AgentConnector = () => ({
  kind: "in-process",
  agent: createFakeAgent({ capabilities: ALL_CAPABILITIES }),
  dispose: () => {},
});

const headers = (token = WRITER) => ({
  authorization: `Bearer ${token}`,
  host: "127.0.0.1:8766",
});

const BUILTIN_CLAUDE: AgentSpec = {
  id: "claude",
  label: "Claude Code",
  description: "Built-in Claude Code harness",
  command: "claude-agent-acp",
  args: [],
  installHint: "npm i -g @agentclientprotocol/claude-agent-acp",
  sandbox: { kit: "claude", command: "claude-agent-acp", args: [] },
};

const BUILTIN_OPENCODE: AgentSpec = {
  id: "opencode",
  label: "opencode",
  description: "Built-in opencode harness",
  command: "opencode",
  args: ["acp"],
};

const SAMPLE_REGISTRY_DOC = {
  version: "1.0.0",
  agents: [
    {
      id: "codex-acp",
      name: "Codex ACP",
      version: "0.4.2",
      description: "OpenAI Codex via ACP adapter",
      icon: "https://cdn.agentclientprotocol.com/registry/v1/latest/codex-acp.svg",
      website: "https://openai.com",
      repository: "https://github.com/zed-industries/codex-acp",
      authors: ["Zed"],
      distribution: {
        binary: {
          "linux-x86_64": {
            archive: "https://example.com/releases/codex-acp-0.4.2-linux-x86_64.tar.gz",
            cmd: "codex-acp",
            args: ["--stdio"],
            env: { CODEX_MODE: "acp" },
          },
        },
        npx: {
          package: "@zed-industries/codex-acp@0.4.2",
          args: ["--stdio"],
        },
      },
    },
    {
      id: "gemini-cli",
      name: "Gemini CLI",
      version: "1.2.0",
      description: "Google Gemini CLI over ACP",
      website: "https://ai.google.dev",
      authors: ["Google"],
      distribution: {
        npx: {
          package: "@google/gemini-cli@1.2.0",
          args: ["--experimental-acp"],
        },
      },
    },
    {
      id: "python-agent",
      name: "Python Agent",
      version: "0.1.0",
      description: "UV-distributed ACP agent",
      authors: ["Community"],
      distribution: {
        uvx: {
          package: "python-acp-agent==0.1.0",
          args: ["serve"],
        },
      },
    },
  ],
};

function makeMockFetch(payload: unknown, status = 200): typeof fetch {
  return (async () =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { "content-type": "application/json" },
    })) as typeof fetch;
}

describe("parseAcpRegistryIndex", () => {
  it("validates HTTPS URLs, requires pinned semver on npx/uvx, and drops malformed entries", () => {
    const parsed = parseAcpRegistryIndex({
      agents: [
        // Valid entry with binary + npx + uvx + non-CDN icon fallback
        {
          id: "valid-agent",
          name: "Valid Agent",
          version: "1.2.3",
          description: "A valid entry",
          icon: "https://untrusted.example.com/icon.svg",
          website: "https://example.com/agent",
          repository: "http://insecure.example.com/repo",
          authors: ["Alice", "  ", 42],
          distribution: {
            binary: {
              "linux-x86_64": {
                archive: "https://downloads.example.com/valid.tar.gz",
                cmd: "valid-bin",
                args: ["--acp"],
                env: { FOO: "bar" },
              },
              "darwin-aarch64": {
                // Non-HTTPS archive must be rejected
                archive: "http://downloads.example.com/insecure.tar.gz",
                cmd: "valid-bin",
              },
            },
            npx: { package: "@scope/valid@1.2.3", args: ["--stdio"] },
            uvx: { package: "valid-py==1.2.3" },
          },
        },
        // Duplicate ID must be dropped
        {
          id: "valid-agent",
          name: "Duplicate",
          version: "2.0.0",
          distribution: { npx: { package: "dup@2.0.0" } },
        },
        // Unpinned npx semver (latest / caret / missing version) must be dropped
        {
          id: "unpinned-npx",
          name: "Unpinned NPX",
          version: "1.0.0",
          distribution: {
            npx: { package: "@scope/pkg@latest" },
          },
        },
        {
          id: "caret-npx",
          name: "Caret NPX",
          version: "1.0.0",
          distribution: {
            npx: { package: "pkg@^1.0.0" },
          },
        },
        // Unpinned uvx must be dropped
        {
          id: "unpinned-uvx",
          name: "Unpinned UVX",
          version: "1.0.0",
          distribution: {
            uvx: { package: "pypkg>=1.0.0" },
          },
        },
        // Non-HTTPS binary only -> dropped because no valid distributions remain
        {
          id: "http-only",
          name: "HTTP Only",
          version: "1.0.0",
          distribution: {
            binary: {
              "linux-x86_64": { archive: "http://example.com/a.tar.gz", cmd: "a" },
            },
          },
        },
        // Invalid ID (uppercase / spaces) -> dropped
        {
          id: "Bad ID!",
          name: "Bad",
          version: "1.0.0",
          distribution: { npx: { package: "bad@1.0.0" } },
        },
        // Null / primitive entries -> ignored safely
        null,
        "not-an-object",
      ],
    });

    expect(parsed).toHaveLength(1);
    const agent = parsed[0]!;
    expect(agent.id).toBe("valid-agent");
    expect(agent.iconUrl).toBe("https://cdn.agentclientprotocol.com/registry/v1/latest/valid-agent.svg");
    expect(agent.website).toBe("https://example.com/agent");
    expect(agent.repository).toBeNull();
    expect(agent.authors).toEqual(["Alice"]);
    expect(Object.keys(agent.distribution.binary ?? {})).toEqual(["linux-x86_64"]);
    expect(agent.distribution.npx?.package).toBe("@scope/valid@1.2.3");
    expect(agent.distribution.uvx?.package).toBe("valid-py==1.2.3");
  });
});

describe("resolveDistributions", () => {
  const fullManifest: RegistryAgentManifest = {
    id: "multi",
    name: "Multi Dist",
    version: "1.0.0",
    description: "",
    iconUrl: null,
    website: null,
    repository: null,
    authors: [],
    distribution: {
      binary: {
        "linux-x86_64": { archive: "https://example.com/multi.tar.gz", cmd: "multi" },
      },
      npx: { package: "multi@1.0.0" },
      uvx: { package: "multi==1.0.0" },
    },
  };

  it("prefers binary > npx > uvx when all are available", () => {
    const res = resolveDistributions(fullManifest, {
      platform: "linux",
      arch: "x64",
      hasCommand: () => true,
    });
    expect(res.available).toEqual(["binary", "npx", "uvx"]);
    expect(res.preferred).toBe("binary");
    expect(res.binaryTargetKey).toBe("linux-x86_64");
  });

  it("falls back to npx then uvx when no host binary matches, and filters missing npm/uv", () => {
    const npxFirst = resolveDistributions(fullManifest, {
      platform: "darwin",
      arch: "arm64",
      hasCommand: (cmd) => cmd === "npm" || cmd === "uv",
    });
    expect(npxFirst.available).toEqual(["npx", "uvx"]);
    expect(npxFirst.preferred).toBe("npx");

    const uvxOnly = resolveDistributions(fullManifest, {
      platform: "darwin",
      arch: "arm64",
      hasCommand: (cmd) => cmd === "uv",
    });
    expect(uvxOnly.available).toEqual(["uvx"]);
    expect(uvxOnly.preferred).toBe("uvx");

    const none = resolveDistributions(fullManifest, {
      platform: "darwin",
      arch: "arm64",
      hasCommand: () => false,
    });
    expect(none.available).toEqual([]);
    expect(none.preferred).toBeNull();
  });

  it("honors explicit distribution preference and returns null when unavailable", () => {
    const forcedNpx = resolveDistributions(fullManifest, {
      preference: "npx",
      platform: "linux",
      arch: "x64",
      hasCommand: (cmd) => cmd === "npm",
    });
    expect(forcedNpx.preferred).toBe("npx");

    const missingUvx = resolveDistributions(fullManifest, {
      preference: "uvx",
      platform: "linux",
      arch: "x64",
      hasCommand: (cmd) => cmd === "npm",
    });
    expect(missingUvx.preferred).toBeNull();
  });
});

describe("Dynamic ACP Registry & AgentCatalogService Gateway E2E", () => {
  const gateways: Gateway[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (gateways.length > 0) {
      await gateways.pop()!.app.close();
    }
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  function makeTempStateDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "speckit-acp-catalog-"));
    tempDirs.push(dir);
    return dir;
  }

  function makeRegistryClient(stateDir: string | null, opts: { fetchFn?: typeof fetch } = {}): AcpRegistryClient {
    return new AcpRegistryClient({
      stateDir,
      fetchFn: opts.fetchFn ?? makeMockFetch(SAMPLE_REGISTRY_DOC),
      platform: "linux",
      arch: "x64",
      hasCommand: (cmd) => cmd === "npm" || cmd === "uv",
      prepareOverride: async (manifest, distribution, installRoot): Promise<PreparedRegistryAgent> => {
        const managedDir = path.join(installRoot, distribution);
        fs.mkdirSync(managedDir, { recursive: true });
        const binPath = path.join(managedDir, manifest.id);
        fs.writeFileSync(binPath, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
        return {
          registryAgentId: manifest.id,
          name: manifest.name,
          version: manifest.version,
          description: manifest.description,
          iconUrl: manifest.iconUrl,
          distribution,
          command: binPath,
          args: manifest.distribution.binary?.["linux-x86_64"]?.args ?? manifest.distribution.npx?.args ?? [],
          env: manifest.distribution.binary?.["linux-x86_64"]?.env,
          managedInstallPath: managedDir,
        };
      },
    });
  }

  function startGateway(opts: { stateDir?: string | null; registryClient?: AcpRegistryClient; agents?: AgentSpec[] } = {}): Gateway {
    const stateDir = opts.stateDir ?? null;
    const config = loadConfig({}, { port: 0, mcpCliPath: "/opt/speckit-mcp/cli.js", stateDir });
    const gw = buildGateway({
      config,
      agents: opts.agents ?? [BUILTIN_CLAUDE, BUILTIN_OPENCODE],
      verifier,
      projects,
      connector,
      isAgentAvailable: () => true,
      acpRegistryClient: opts.registryClient ?? makeRegistryClient(stateDir),
    });
    gateways.push(gw);
    return gw;
  }

  it("supports searching, installing from registry, creating local agents, disabling/re-enabling built-ins, delegation guards, and removing agents", async () => {
    const stateDir = makeTempStateDir();
    const gw = startGateway({ stateDir });

    // 1. Search ACP Registry (read-only token allowed)
    const searchRes = await gw.app.inject({
      method: "GET",
      url: "/v1/acp/registry/search?q=codex",
      headers: headers(READER),
    });
    expect(searchRes.statusCode).toBe(200);
    const searchBody = searchRes.json() as { agents: Array<{ id: string; installed: boolean; preferredDistribution: string }> };
    expect(searchBody.agents).toHaveLength(1);
    expect(searchBody.agents[0]).toMatchObject({
      id: "codex-acp",
      installed: false,
      preferredDistribution: "binary",
    });

    // Read-only token rejected on write operations
    const roInstall = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/registry/install",
      headers: headers(READER),
      payload: { registryAgentId: "codex-acp" },
    });
    expect(roInstall.statusCode).toBe(403);

    // 2. Install from ACP Registry
    const installRes = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/registry/install",
      headers: headers(WRITER),
      payload: {
        registryAgentId: "codex-acp",
        env: { OPENAI_API_KEY: "test-key" },
      },
    });
    expect(installRes.statusCode).toBe(201);
    const installedAgent = (installRes.json() as { agent: AgentListing }).agent;
    expect(installedAgent).toMatchObject({
      id: "codex-acp",
      source: "registry",
      registryAgentId: "codex-acp",
      distribution: "binary",
      installedVersion: "0.4.2",
      enabled: true,
      canUninstall: true,
      isAvailable: true,
      env: { CODEX_MODE: "acp", OPENAI_API_KEY: "test-key" },
    });
    expect(installedAgent.managedInstallPath).toBeTruthy();
    expect(fs.existsSync(installedAgent.managedInstallPath!)).toBe(true);

    // Search now marks codex-acp as installed & enabled
    const searchAfter = await gw.app.inject({
      method: "GET",
      url: "/v1/acp/registry/search?q=codex",
      headers: headers(READER),
    });
    expect(searchAfter.json().agents[0]).toMatchObject({
      id: "codex-acp",
      installed: true,
      installedAgentId: "codex-acp",
      enabled: true,
    });

    // Re-installing existing registry agent with same ID updates cleanly
    const reinstallRes = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/registry/install",
      headers: headers(WRITER),
      payload: { registryAgentId: "codex-acp", label: "Codex Updated" },
    });
    expect(reinstallRes.statusCode).toBe(201);
    expect(reinstallRes.json().agent.label).toBe("Codex Updated");

    // Installing with an ID owned by a built-in harness fails with 409 agent_exists
    const conflictRes = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/registry/install",
      headers: headers(WRITER),
      payload: { registryAgentId: "gemini-cli", id: "claude" },
    });
    expect(conflictRes.statusCode).toBe(409);
    expect(conflictRes.json().error.code).toBe("agent_exists");

    // 3. Create custom local agent
    const localRes = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents",
      headers: headers(WRITER),
      payload: {
        id: "my-local-acp",
        label: "My Local ACP",
        description: "Custom stdio agent",
        command: "/usr/local/bin/my-agent",
        args: ["--acp"],
        env: { DEBUG: "1" },
        supportsSteering: true,
      },
    });
    expect(localRes.statusCode).toBe(201);
    expect(localRes.json().agent).toMatchObject({
      id: "my-local-acp",
      source: "local",
      enabled: true,
      canUninstall: true,
      supportsSteering: true,
      env: { DEBUG: "1" },
    });

    // Duplicate local agent fails with 409 agent_exists
    const dupLocal = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents",
      headers: headers(WRITER),
      payload: { id: "my-local-acp", label: "Dup", command: "/bin/true" },
    });
    expect(dupLocal.statusCode).toBe(409);
    expect(dupLocal.json().error.code).toBe("agent_exists");

    // Session creation works immediately with newly installed registry agent (live catalog.map)
    const regSessionRes = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: headers(WRITER),
      payload: { agentId: "codex-acp", projectId: "demo" },
    });
    expect(regSessionRes.statusCode).toBe(201);

    // 4. Disable built-in agent -> excluded from GET /v1/acp/agents unless includeDisabled=1,
    // rejected with 409 agent_disabled on session create, options probe, and delegation
    const disableRes = await gw.app.inject({
      method: "PATCH",
      url: "/v1/acp/agents/claude",
      headers: headers(WRITER),
      payload: { enabled: false, label: "Claude (Disabled)" },
    });
    expect(disableRes.statusCode).toBe(200);
    expect(disableRes.json().agent).toMatchObject({
      id: "claude",
      label: "Claude (Disabled)",
      source: "builtin",
      enabled: false,
      canUninstall: false,
      canSandbox: true,
    });

    const enabledOnly = await gw.app.inject({
      method: "GET",
      url: "/v1/acp/agents",
      headers: headers(READER),
    });
    expect(enabledOnly.statusCode).toBe(200);
    const enabledIds = (enabledOnly.json().agents as AgentListing[]).map((a) => a.id);
    expect(enabledIds).not.toContain("claude");
    expect(enabledIds).toEqual(expect.arrayContaining(["opencode", "codex-acp", "my-local-acp"]));

    const allAgents = await gw.app.inject({
      method: "GET",
      url: "/v1/acp/agents?includeDisabled=1",
      headers: headers(READER),
    });
    expect((allAgents.json().agents as AgentListing[]).map((a) => a.id)).toContain("claude");

    const disabledSession = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: headers(WRITER),
      payload: { agentId: "claude", projectId: "demo" },
    });
    expect(disabledSession.statusCode).toBe(409);
    expect(disabledSession.json().error.code).toBe("agent_disabled");

    const disabledOptions = await gw.app.inject({
      method: "GET",
      url: "/v1/acp/agents/claude/options?projectId=demo",
      headers: headers(READER),
    });
    expect(disabledOptions.statusCode).toBe(409);
    expect(disabledOptions.json().error.code).toBe("agent_disabled");

    const disabledDelegation = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/delegations",
      headers: headers(WRITER),
      payload: {
        task: "Check disabled delegation",
        projectId: "demo",
        target: { agentId: "claude" },
        mode: "async",
      },
    });
    expect(disabledDelegation.statusCode).toBe(409);
    expect(disabledDelegation.json().error.code).toBe("agent_disabled");

    // 5. Re-enable built-in agent -> session creation succeeds again
    const reenableRes = await gw.app.inject({
      method: "PATCH",
      url: "/v1/acp/agents/claude",
      headers: headers(WRITER),
      payload: { enabled: true },
    });
    expect(reenableRes.statusCode).toBe(200);
    expect(reenableRes.json().agent.enabled).toBe(true);

    const reenabledSession = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/sessions",
      headers: headers(WRITER),
      payload: { agentId: "claude", projectId: "demo" },
    });
    expect(reenabledSession.statusCode).toBe(201);

    // 6. Reject deleting built-in agent with 409
    const deleteBuiltin = await gw.app.inject({
      method: "DELETE",
      url: "/v1/acp/agents/claude",
      headers: headers(WRITER),
    });
    expect(deleteBuiltin.statusCode).toBe(409);
    expect(deleteBuiltin.json().error.code).toBe("builtin_agent_cannot_be_removed");

    // 7. Delete local agent
    const deleteLocal = await gw.app.inject({
      method: "DELETE",
      url: "/v1/acp/agents/my-local-acp",
      headers: headers(WRITER),
    });
    expect(deleteLocal.statusCode).toBe(200);
    expect(deleteLocal.json()).toEqual({ ok: true, managedBinaryRemoved: false });
    expect(gw.catalog.get("my-local-acp")).toBeUndefined();

    // 8. Delete registry agent -> cleans up managed install directory
    const managedPath = installedAgent.managedInstallPath!;
    const deleteReg = await gw.app.inject({
      method: "DELETE",
      url: "/v1/acp/agents/codex-acp",
      headers: headers(WRITER),
    });
    expect(deleteReg.statusCode).toBe(200);
    expect(deleteReg.json()).toEqual({ ok: true, managedBinaryRemoved: true });
    expect(fs.existsSync(managedPath)).toBe(false);
    expect(gw.catalog.get("codex-acp")).toBeUndefined();
  });

  it("keeps shared managedInstallPath on disk when another alias still references it", async () => {
    const stateDir = makeTempStateDir();
    const gw = startGateway({ stateDir });

    const first = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/registry/install",
      headers: headers(WRITER),
      payload: { registryAgentId: "codex-acp", id: "codex-a" },
    });
    const second = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/registry/install",
      headers: headers(WRITER),
      payload: { registryAgentId: "codex-acp", id: "codex-b" },
    });
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    const managedPath = (first.json().agent as AgentListing).managedInstallPath!;
    expect((second.json().agent as AgentListing).managedInstallPath).toBe(managedPath);

    // Removing first alias keeps binary because second alias still references it
    const delA = await gw.app.inject({
      method: "DELETE",
      url: "/v1/acp/agents/codex-a",
      headers: headers(WRITER),
    });
    expect(delA.statusCode).toBe(200);
    expect(delA.json()).toEqual({ ok: true, managedBinaryRemoved: false });
    expect(fs.existsSync(managedPath)).toBe(true);

    // Removing second alias cleans up binary
    const delB = await gw.app.inject({
      method: "DELETE",
      url: "/v1/acp/agents/codex-b",
      headers: headers(WRITER),
    });
    expect(delB.statusCode).toBe(200);
    expect(delB.json()).toEqual({ ok: true, managedBinaryRemoved: true });
    expect(fs.existsSync(managedPath)).toBe(false);
  });

  it("returns 502 registry_unavailable when registry fetch fails with no cache", async () => {
    const failingClient = makeRegistryClient(null, {
      fetchFn: (async () => new Response("upstream down", { status: 503 })) as typeof fetch,
    });
    const gw = startGateway({ registryClient: failingClient });

    const res = await gw.app.inject({
      method: "GET",
      url: "/v1/acp/registry/search",
      headers: headers(READER),
    });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe("registry_unavailable");
  });

  it("persists registry installs, local agents, and built-in overrides across gateway restart", async () => {
    const stateDir = makeTempStateDir();
    const gw1 = startGateway({ stateDir });

    expect(
      (
        await gw1.app.inject({
          method: "POST",
          url: "/v1/acp/agents/registry/install",
          headers: headers(WRITER),
          payload: { registryAgentId: "gemini-cli", env: { GEMINI_API_KEY: "secret-1" } },
        })
      ).statusCode,
    ).toBe(201);

    expect(
      (
        await gw1.app.inject({
          method: "POST",
          url: "/v1/acp/agents",
          headers: headers(WRITER),
          payload: {
            id: "custom-dev",
            label: "Custom Dev",
            command: "/opt/custom-dev",
            args: ["--mode", "acp"],
          },
        })
      ).statusCode,
    ).toBe(201);

    expect(
      (
        await gw1.app.inject({
          method: "PATCH",
          url: "/v1/acp/agents/opencode",
          headers: headers(WRITER),
          payload: { enabled: false, label: "opencode (paused)", env: { OC_FLAG: "1" } },
        })
      ).statusCode,
    ).toBe(200);

    // Restart gateway against the same stateDir
    await gw1.app.close();
    gateways.pop();

    const gw2 = startGateway({ stateDir });
    const listRes = await gw2.app.inject({
      method: "GET",
      url: "/v1/acp/agents?includeDisabled=1",
      headers: headers(READER),
    });
    expect(listRes.statusCode).toBe(200);
    const byId = new Map((listRes.json().agents as AgentListing[]).map((a) => [a.id, a]));

    expect(byId.get("gemini-cli")).toMatchObject({
      source: "registry",
      registryAgentId: "gemini-cli",
      installedVersion: "1.2.0",
      distribution: "npx",
      enabled: true,
      canUninstall: true,
      env: { GEMINI_API_KEY: "secret-1" },
    });
    expect(byId.get("custom-dev")).toMatchObject({
      source: "local",
      label: "Custom Dev",
      command: "/opt/custom-dev",
      args: ["--mode", "acp"],
      enabled: true,
      canUninstall: true,
    });
    expect(byId.get("opencode")).toMatchObject({
      source: "builtin",
      label: "opencode (paused)",
      enabled: false,
      canUninstall: false,
      env: { OC_FLAG: "1" },
    });
    expect(byId.get("claude")).toMatchObject({
      source: "builtin",
      enabled: true,
      canSandbox: true,
      canUninstall: false,
    });
  });

  it("starts empty without built-in agents, prunes orphaned built-in DB overrides, and exposes registry installs to usage", async () => {
    const stateDir = makeTempStateDir();

    // Seed a legacy built-in override row (e.g. a previously disabled built-in claude harness)
    const legacyGw = startGateway({ stateDir });
    const disableRes = await legacyGw.app.inject({
      method: "PATCH",
      url: "/v1/acp/agents/claude",
      headers: headers(WRITER),
      payload: { enabled: false },
    });
    expect(disableRes.statusCode).toBe(200);
    await legacyGw.app.close();
    gateways.pop();

    // Restart with no built-ins (the new default) -> legacy built-in row must disappear
    const gw = startGateway({ stateDir, agents: [] });
    const initialList = await gw.app.inject({
      method: "GET",
      url: "/v1/acp/agents?includeDisabled=1",
      headers: headers(READER),
    });
    expect(initialList.statusCode).toBe(200);
    expect(initialList.json().agents).toEqual([]);

    // Install a registry harness cleanly into the empty catalog -> visible in agents & usage
    const installRes = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/registry/install",
      headers: headers(WRITER),
      payload: { registryAgentId: "codex-acp" },
    });
    expect(installRes.statusCode).toBe(201);

    const afterInstall = await gw.app.inject({
      method: "GET",
      url: "/v1/acp/agents",
      headers: headers(READER),
    });
    expect((afterInstall.json().agents as AgentListing[]).map((a) => a.id)).toEqual(["codex-acp"]);

    const usageRes = await gw.app.inject({
      method: "GET",
      url: "/v1/acp/usage",
      headers: headers(READER),
    });
    expect(usageRes.statusCode).toBe(200);
    expect((usageRes.json().harnesses as Array<{ harnessId: string }>).map((h) => h.harnessId)).toEqual(["codex-acp"]);
  });

  it("detects available updates and upgrades installed registry agents while preserving customizations and cleaning up old paths", async () => {
    const stateDir = makeTempStateDir();
    let currentRegistryDoc: unknown = structuredClone(SAMPLE_REGISTRY_DOC);
    let prepareCalls = 0;

    const client = new AcpRegistryClient({
      stateDir,
      fetchFn: (async () =>
        new Response(JSON.stringify(currentRegistryDoc), {
          status: 200,
          headers: { "content-type": "application/json" },
        })) as typeof fetch,
      platform: "linux",
      arch: "x64",
      hasCommand: (cmd) => cmd === "npm" || cmd === "uv",
      prepareOverride: async (manifest, distribution, installRoot): Promise<PreparedRegistryAgent> => {
        prepareCalls += 1;
        const managedDir = path.join(installRoot, distribution);
        fs.mkdirSync(managedDir, { recursive: true });
        const binPath = path.join(managedDir, manifest.id);
        fs.writeFileSync(binPath, `#!/bin/sh\necho ${manifest.version}\n`, { mode: 0o755 });
        return {
          registryAgentId: manifest.id,
          name: manifest.name,
          version: manifest.version,
          description: manifest.description,
          iconUrl: manifest.iconUrl,
          distribution,
          command: binPath,
          args: manifest.distribution.binary?.["linux-x86_64"]?.args ?? manifest.distribution.npx?.args ?? [],
          env: manifest.distribution.binary?.["linux-x86_64"]?.env,
          managedInstallPath: managedDir,
        };
      },
    });

    const gw = startGateway({ stateDir, registryClient: client });

    // Install v0.4.2 with custom label, custom env, and later disable it
    const installRes = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/registry/install",
      headers: headers(WRITER),
      payload: {
        registryAgentId: "codex-acp",
        label: "Codex Custom",
        env: { OPENAI_API_KEY: "my-secret-key", CODEX_MODE: "custom" },
      },
    });
    expect(installRes.statusCode).toBe(201);
    const v1Agent = installRes.json().agent as AgentListing;
    const oldManagedPath = v1Agent.managedInstallPath!;
    expect(v1Agent.installedVersion).toBe("0.4.2");
    expect(fs.existsSync(oldManagedPath)).toBe(true);

    // Customize enabled=false and supportsSteering=true
    const patchRes = await gw.app.inject({
      method: "PATCH",
      url: "/v1/acp/agents/codex-acp",
      headers: headers(WRITER),
      payload: { enabled: false, supportsSteering: true },
    });
    expect(patchRes.statusCode).toBe(200);

    // Upgrading while already on latest is an idempotent no-op (no extra prepare call)
    const beforeNoopCalls = prepareCalls;
    const noopRes = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/codex-acp/upgrade",
      headers: headers(WRITER),
      payload: {},
    });
    expect(noopRes.statusCode).toBe(200);
    expect(noopRes.json()).toMatchObject({
      previousVersion: "0.4.2",
      currentVersion: "0.4.2",
      upgraded: false,
    });
    expect(prepareCalls).toBe(beforeNoopCalls);

    // Upstream publishes v0.5.0 with new args & an additional default env var
    currentRegistryDoc = {
      ...SAMPLE_REGISTRY_DOC,
      agents: SAMPLE_REGISTRY_DOC.agents.map((agent) =>
        agent.id === "codex-acp"
          ? {
              ...agent,
              version: "0.5.0",
              description: "OpenAI Codex via ACP adapter (v0.5)",
              distribution: {
                binary: {
                  "linux-x86_64": {
                    archive: "https://example.com/releases/codex-acp-0.5.0-linux-x86_64.tar.gz",
                    cmd: "codex-acp",
                    args: ["--stdio", "--v2"],
                    env: { CODEX_MODE: "acp", NEW_DEFAULT_FLAG: "1" },
                  },
                },
                npx: {
                  package: "@zed-industries/codex-acp@0.5.0",
                  args: ["--stdio", "--v2"],
                },
              },
            }
          : agent,
      ),
    };

    // Registry search reports installedVersion and updateAvailable=true
    const searchRes = await gw.app.inject({
      method: "GET",
      url: "/v1/acp/registry/search?q=codex&refresh=1",
      headers: headers(READER),
    });
    expect(searchRes.statusCode).toBe(200);
    expect(searchRes.json().agents[0]).toMatchObject({
      id: "codex-acp",
      version: "0.5.0",
      installed: true,
      installedAgentId: "codex-acp",
      installedVersion: "0.4.2",
      updateAvailable: true,
      enabled: false,
    });

    // Agents listing also reports latestVersion & updateAvailable
    const listBeforeUpgrade = await gw.app.inject({
      method: "GET",
      url: "/v1/acp/agents?includeDisabled=1&refresh=1",
      headers: headers(READER),
    });
    expect(listBeforeUpgrade.statusCode).toBe(200);
    const codexBefore = (listBeforeUpgrade.json().agents as AgentListing[]).find((a) => a.id === "codex-acp");
    expect(codexBefore).toMatchObject({
      installedVersion: "0.4.2",
      latestVersion: "0.5.0",
      updateAvailable: true,
    });

    // Read-only token is rejected
    const roUpgrade = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/codex-acp/upgrade",
      headers: headers(READER),
      payload: {},
    });
    expect(roUpgrade.statusCode).toBe(403);

    // Upgrade codex-acp -> v0.5.0 preserving label, enabled, supportsSteering, and user env overrides
    const upgradeRes = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/codex-acp/upgrade",
      headers: headers(WRITER),
      payload: {},
    });
    expect(upgradeRes.statusCode).toBe(200);
    const upgradeBody = upgradeRes.json() as {
      agent: AgentListing;
      previousVersion: string | null;
      currentVersion: string;
      upgraded: boolean;
    };
    expect(upgradeBody).toMatchObject({
      previousVersion: "0.4.2",
      currentVersion: "0.5.0",
      upgraded: true,
      agent: {
        id: "codex-acp",
        label: "Codex Custom",
        description: "OpenAI Codex via ACP adapter (v0.5)",
        args: ["--stdio", "--v2"],
        enabled: false,
        supportsSteering: true,
        installedVersion: "0.5.0",
        latestVersion: "0.5.0",
        updateAvailable: false,
        distribution: "binary",
        env: {
          NEW_DEFAULT_FLAG: "1",
          CODEX_MODE: "custom",
          OPENAI_API_KEY: "my-secret-key",
        },
      },
    });
    expect(upgradeBody.agent.managedInstallPath).not.toBe(oldManagedPath);
    expect(fs.existsSync(upgradeBody.agent.managedInstallPath!)).toBe(true);
    expect(fs.existsSync(oldManagedPath)).toBe(false);

    // Force reinstall on same version re-runs prepare and returns upgraded=true
    const beforeForceCalls = prepareCalls;
    const forceRes = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/codex-acp/upgrade",
      headers: headers(WRITER),
      payload: { force: true },
    });
    expect(forceRes.statusCode).toBe(200);
    expect(forceRes.json()).toMatchObject({
      previousVersion: "0.5.0",
      currentVersion: "0.5.0",
      upgraded: true,
    });
    expect(prepareCalls).toBe(beforeForceCalls + 1);

    // Missing binary on disk triggers self-healing reinstall even without force
    fs.rmSync(upgradeBody.agent.command, { force: true });
    const repairRes = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/codex-acp/upgrade",
      headers: headers(WRITER),
      payload: {},
    });
    expect(repairRes.statusCode).toBe(200);
    expect(repairRes.json().upgraded).toBe(true);
    expect(fs.existsSync(repairRes.json().agent.command)).toBe(true);

    // Switching to incompatible distribution fails with 422 registry_incompatible
    const badDistRes = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/codex-acp/upgrade",
      headers: headers(WRITER),
      payload: { distribution: "uvx" },
    });
    expect(badDistRes.statusCode).toBe(422);
    expect(badDistRes.json().error.code).toBe("registry_incompatible");

    // Non-registry agents fail with 409 agent_not_registry, unknown fails with 404 agent_not_found
    const builtinUpgrade = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/claude/upgrade",
      headers: headers(WRITER),
      payload: {},
    });
    expect(builtinUpgrade.statusCode).toBe(409);
    expect(builtinUpgrade.json().error.code).toBe("agent_not_registry");

    const unknownUpgrade = await gw.app.inject({
      method: "POST",
      url: "/v1/acp/agents/does-not-exist/upgrade",
      headers: headers(WRITER),
      payload: {},
    });
    expect(unknownUpgrade.statusCode).toBe(404);
    expect(unknownUpgrade.json().error.code).toBe("agent_not_found");
  });
});
