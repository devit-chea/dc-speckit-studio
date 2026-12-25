import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  AntigravityHarness,
  ClaudeCodeHarness,
  OpencodeHarness,
  SandboxEnvFile,
  SandboxHarness,
  SandboxHarnessRegistry,
  SandboxSdk,
} from "../src/index.js";

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sdk-harness-test-"));
  tmpDirs.push(dir);
  return dir;
}

function makeSettingsFile(content: string): string {
  const dir = makeTmpDir();
  const filePath = path.join(dir, "settings.json");
  fs.writeFileSync(filePath, content, "utf8");
  return filePath;
}

class CodexHarness extends SandboxHarness {
  readonly id = "codex";
  readonly kit = "codex";
  readonly description = "Future Codex harness";

  protected override readonly envKeys = new Set(["OPENAI_API_KEY"]);
  protected override readonly loopbackUrlEnvKeys = ["OPENAI_BASE_URL"];
  protected override readonly envPrefixes = ["OPENAI_"];
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("SandboxHarnessRegistry & SandboxHarness subclasses", () => {
  it("should register claude-code, opencode, and agy by default and support custom SandboxHarness subclasses", () => {
    const registry = SandboxHarnessRegistry.createDefault();
    expect(registry.list().map((h) => h.id)).toEqual(["claude-code", "opencode", "agy"]);
    expect(registry.get("claude-code")).toBeInstanceOf(ClaudeCodeHarness);
    expect(registry.get("claude")?.id).toBe("claude-code");
    expect(registry.get("opencode")).toBeInstanceOf(OpencodeHarness);
    expect(registry.get("agy")).toBeInstanceOf(AntigravityHarness);
    expect(registry.get(AntigravityHarness.KIT)?.id).toBe("agy");
    expect(registry.has("unknown-harness")).toBe(false);
    expect(registry.prepare("unknown-harness", { env: {} })).toEqual({ env: {}, loopbackPorts: [], files: [] });

    const sdk = new SandboxSdk({ harnesses: [new CodexHarness()] });
    expect(sdk.harnesses.list().map((h) => h.id)).toEqual(["claude-code", "opencode", "agy", "codex"]);
    expect(
      sdk.harnesses.prepare("codex", {
        env: { OPENAI_API_KEY: "test-key", OPENAI_BASE_URL: "http://127.0.0.1:4100/v1", PATH: "/evil" },
      }),
    ).toEqual({
      env: { OPENAI_API_KEY: "test-key", OPENAI_BASE_URL: "http://host.docker.internal:4100/v1" },
      loopbackPorts: [4100],
      files: [],
    });
  });

  it("should evict stale id/kit mappings when replacing a registered harness", () => {
    class CustomClaudeHarness extends SandboxHarness {
      readonly id = "claude-code";
      readonly kit = "claude-enterprise";
      readonly description = "Enterprise Claude";
    }
    const registry = SandboxHarnessRegistry.createDefault();
    registry.register(new CustomClaudeHarness());
    expect(registry.get("claude")).toBeUndefined();
    expect(registry.get("claude-enterprise")?.id).toBe("claude-code");
    expect(registry.get("claude-code")?.kit).toBe("claude-enterprise");
  });

  it("should prepare ClaudeCodeHarness env from ~/.claude/settings.json, overlay host env, rewrite loopback URLs, and block unsafe keys", () => {
    const settingsPath = makeSettingsFile(
      JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: "http://127.0.0.1:8317/v1",
          ANTHROPIC_AUTH_TOKEN: "proxy-token",
          API_TIMEOUT_MS: "600000",
          PATH: "/evil",
          HTTP_PROXY: "http://evil:1234",
          SBX_AGENT: "evil",
          SPECKIT_REST_API_KEY: "evil",
          SPECKIT_REST_TOKEN: "evil",
        },
      }),
    );

    const prepared = new ClaudeCodeHarness().prepare({
      env: { CLAUDE_CODE_MAX_CONTEXT_TOKENS: "200000", AWS_SECRET_ACCESS_KEY: "nope" },
      settingsPath,
    });
    expect(prepared).toEqual({
      env: {
        ANTHROPIC_BASE_URL: "http://host.docker.internal:8317/v1",
        ANTHROPIC_AUTH_TOKEN: "proxy-token",
        API_TIMEOUT_MS: "600000",
        CLAUDE_CODE_MAX_CONTEXT_TOKENS: "200000",
      },
      loopbackPorts: [8317],
      files: [],
    });
  });

  it("should prepare OpencodeHarness config with loopback rewriting, omit host mcp paths, forward provider API keys, and collect auth.json", () => {
    const homeDir = makeTmpDir();
    const configDir = path.join(homeDir, ".config", "opencode");
    const dataDir = path.join(homeDir, ".local", "share", "opencode");
    fs.mkdirSync(configDir, { recursive: true });
    fs.mkdirSync(dataDir, { recursive: true });
    const configPath = path.join(configDir, "opencode.json");
    const authPath = path.join(dataDir, "auth.json");

    fs.writeFileSync(
      configPath,
      JSON.stringify({
        $schema: "https://opencode.ai/config.json",
        mcp: { localOnly: { command: ["/host/only/bin"] } },
        disabled_providers: ["unused"],
        provider: {
          fireworks: { options: { baseURL: "https://api.fireworks.ai/inference/v1", apiKey: "fw-key" } },
          lmstudio: { options: { baseURL: "http://localhost:1234/v1" } },
        },
      }),
      "utf8",
    );
    fs.writeFileSync(authPath, JSON.stringify({ google: { type: "oauth" } }), "utf8");

    const harness = new OpencodeHarness();
    const prepared = harness.prepare({
      env: {
        HOME: homeDir,
        OPENROUTER_API_KEY: "or-key",
        OPENAI_BASE_URL: "http://127.0.0.1:4000/v1",
        AWS_SECRET_ACCESS_KEY: "must-not-forward",
        SPECKIT_REST_API_KEY: "must-not-forward",
        SPECKIT_REST_TOKEN: "must-not-forward",
      },
    });

    expect([...prepared.loopbackPorts].sort((a, b) => a - b)).toEqual([1234, 4000]);
    expect(prepared.env.OPENROUTER_API_KEY).toBe("or-key");
    expect(prepared.env.OPENAI_BASE_URL).toBe("http://host.docker.internal:4000/v1");
    expect(prepared.env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
    expect(prepared.env.SPECKIT_REST_API_KEY).toBeUndefined();
    expect(prepared.env.SPECKIT_REST_TOKEN).toBeUndefined();

    const parsedConfig = JSON.parse(prepared.env.OPENCODE_CONFIG_CONTENT!) as Record<string, unknown>;
    expect(parsedConfig.mcp).toBeUndefined();
    expect(parsedConfig.disabled_providers).toEqual(["unused"]);
    expect(parsedConfig.provider).toEqual({
      fireworks: { options: { baseURL: "https://api.fireworks.ai/inference/v1", apiKey: "fw-key" } },
      lmstudio: { options: { baseURL: "http://host.docker.internal:1234/v1" } },
    });

    expect(prepared.files).toEqual([{ hostPath: authPath, sandboxPath: "~/.local/share/opencode/auth.json" }]);
    expect(harness.prepare({ env: { HOME: homeDir }, settingsPath: null }).files).toEqual([]);
  });

  it("should prepare AntigravityHarness env, detect customModelsConfig loopback ports, and collect settings & OAuth credentials", () => {
    const homeDir = makeTmpDir();
    const geminiDir = path.join(homeDir, ".gemini");
    const cliDir = path.join(geminiDir, "antigravity-cli");
    fs.mkdirSync(cliDir, { recursive: true });
    const settingsPath = path.join(cliDir, "settings.json");
    const agyOauthPath = path.join(cliDir, "antigravity-oauth-token");
    const oauthPath = path.join(geminiDir, "oauth_creds.json");
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({
        modelProvider: "gemini",
        customModelsConfig: {
          customModels: {
            "local-proxy": { modelName: "gemini-api://http://127.0.0.1:8317/models/gemini-2.5-pro" },
          },
        },
      }),
      "utf8",
    );
    fs.writeFileSync(agyOauthPath, "oauth-token-payload", "utf8");
    fs.writeFileSync(oauthPath, JSON.stringify({ access_token: "tok" }), "utf8");

    const harness = new AntigravityHarness();
    const prepared = harness.prepare({
      env: {
        HOME: homeDir,
        GEMINI_API_KEY: "gem-key",
        GOOGLE_CLOUD_PROJECT: "my-proj",
        ANTIGRAVITY_BASE_URL: "http://127.0.0.1:9001/v1",
        AWS_SECRET_ACCESS_KEY: "must-not-forward",
        SPECKIT_REST_API_KEY: "must-not-forward",
        SPECKIT_REST_TOKEN: "must-not-forward",
      },
    });
    expect(prepared.env).toEqual({
      GEMINI_API_KEY: "gem-key",
      GOOGLE_CLOUD_PROJECT: "my-proj",
      ANTIGRAVITY_BASE_URL: "http://host.docker.internal:9001/v1",
    });
    expect([...prepared.loopbackPorts].sort((a, b) => a - b)).toEqual([8317, 9001]);
    expect(prepared.files).toEqual([
      { hostPath: settingsPath, sandboxPath: "~/.gemini/antigravity-cli/settings.json" },
      { hostPath: agyOauthPath, sandboxPath: "~/.gemini/antigravity-cli/antigravity-oauth-token" },
      { hostPath: oauthPath, sandboxPath: "~/.gemini/oauth_creds.json" },
    ]);

    expect(harness.prepare({ env: { HOME: homeDir }, settingsPath: null }).files).toEqual([]);

    // Explicit settingsPath forwards only that settings file and skips host OAuth discovery
    expect(harness.prepare({ env: { HOME: homeDir }, settingsPath }).files).toEqual([
      { hostPath: settingsPath, sandboxPath: "~/.gemini/antigravity-cli/settings.json" },
    ]);

    // Host settings without modelProvider/customModelsConfig must NOT overwrite sbx/antigravity's kit config
    fs.writeFileSync(settingsPath, JSON.stringify({ theme: "dark" }), "utf8");
    expect(harness.prepare({ env: { HOME: homeDir } }).files).toEqual([
      { hostPath: agyOauthPath, sandboxPath: "~/.gemini/antigravity-cli/antigravity-oauth-token" },
      { hostPath: oauthPath, sandboxPath: "~/.gemini/oauth_creds.json" },
    ]);
  });

  it("should write 0600 temp env files via SandboxEnvFile and remove them idempotently on cleanup", () => {
    expect(SandboxEnvFile.write({})).toBeNull();
    const envFile = SandboxEnvFile.write({ ANTHROPIC_AUTH_TOKEN: "tok" });
    expect(envFile).not.toBeNull();
    expect(fs.statSync(envFile!.filePath).mode & 0o777).toBe(0o600);
    envFile!.cleanup();
    expect(fs.existsSync(envFile!.filePath)).toBe(false);
    expect(() => envFile!.cleanup()).not.toThrow();
  });
});
