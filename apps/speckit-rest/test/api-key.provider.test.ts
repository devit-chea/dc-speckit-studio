import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ExecutionContext } from "@nestjs/common";
import { AuthenticationError, AuthenticationRegistry } from "@nestjs/authentication";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  BEARER_CHALLENGE,
  deriveApiKeyId,
  generateApiKey,
  parseApiKeysEnv,
  resolveApiKeys,
} from "../src/modules/auth/auth.helpers.js";
import { ApiKeyAuthProvider } from "../src/modules/auth/providers/api-key.provider.js";
import { TelemetryContext } from "../src/modules/telemetry/telemetry-context.service.js";

let tmp: string;

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-apikey-unit-")));
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function makeHttpContext(authorization?: string): { ctx: ExecutionContext; req: Record<string, unknown> } {
  const headers: Record<string, string> = {};
  if (authorization !== undefined) {
    headers["authorization"] = authorization;
  }
  const req: Record<string, unknown> = { headers };
  const ctx = {
    getType: () => "http",
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => ({}),
      getNext: () => undefined,
    }),
  } as unknown as ExecutionContext;
  return { ctx, req };
}

describe("API key helpers (generateApiKey, deriveApiKeyId, parseApiKeysEnv, resolveApiKeys)", () => {
  it("should generate sk_<16hex>_<43base64url> keys and derive deterministic opaque key IDs", () => {
    const generated = generateApiKey();
    expect(generated).toMatch(/^sk_[0-9a-f]{16}_[A-Za-z0-9_-]{43}$/);
    const expectedPrefixId = generated.split("_")[1]!;
    expect(deriveApiKeyId(generated)).toBe(expectedPrefixId);

    const customKey = "cloud-secret-key-without-sk-prefix";
    const derived = deriveApiKeyId(customKey);
    expect(derived).toMatch(/^ak_[0-9a-f]{16}$/);
    expect(derived).toBe(deriveApiKeyId(customKey));
    expect(derived).not.toContain("cloud-secret");
  });

  it("should parse SPECKIT_REST_API_KEYS supporting unnamed entries and first-colon splitting", () => {
    const key1 = generateApiKey();
    const keyWithColon = "secret:with:colons:123456";
    const parsed = parseApiKeysEnv(`${key1}, ci-bot:${keyWithColon}`);
    expect(parsed).toEqual([
      { name: "key-1", key: key1 },
      { name: "ci-bot", key: keyWithColon },
    ]);
  });

  it("should resolve keys from env, plain file, JSON file, or auto-create 0600 file and warn on permissive mode", () => {
    const k1 = generateApiKey();
    const k2 = "custom-cloud-key-1234567890";

    // Single + multi env combined without touching disk
    const envOnly = resolveApiKeys({
      apiKey: k1,
      apiKeys: `worker:${k2}`,
      apiKeyFile: path.join(tmp, "should-not-be-created"),
    });
    expect(envOnly).toEqual([
      { name: "default", key: k1 },
      { name: "worker", key: k2 },
    ]);
    expect(fs.existsSync(path.join(tmp, "should-not-be-created"))).toBe(false);

    // Auto-create 0600 file in 0700 dir when missing
    const autoFile = path.join(tmp, "nested", "api-key");
    const created = resolveApiKeys({ apiKeyFile: autoFile });
    expect(created).toHaveLength(1);
    expect(created[0]!.name).toBe("default");
    expect(created[0]!.key).toMatch(/^sk_[0-9a-f]{16}_[A-Za-z0-9_-]{43}$/);
    expect(fs.statSync(autoFile).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(autoFile, "utf8").trim()).toBe(created[0]!.key);

    // Re-reading plain file warns if permissions are too open
    fs.chmodSync(autoFile, 0o644);
    const stderrSpy = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    try {
      const reloaded = resolveApiKeys({ apiKeyFile: autoFile });
      expect(reloaded).toEqual(created);
      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("accessible by other users"));
    } finally {
      stderrSpy.mockRestore();
      fs.chmodSync(autoFile, 0o600);
    }

    // JSON array file
    const jsonFile = path.join(tmp, "keys.json");
    fs.writeFileSync(jsonFile, JSON.stringify([{ name: "ci", key: k1 }, { name: "web", key: k2 }]), { mode: 0o600 });
    expect(resolveApiKeys({ apiKeyFile: jsonFile })).toEqual([
      { name: "ci", key: k1 },
      { name: "web", key: k2 },
    ]);
  });

  it("should fail fast on invalid key length, whitespace, invalid names, malformed JSON, or duplicate keys", () => {
    const valid = generateApiKey();
    expect(() => resolveApiKeys({ apiKey: "short", apiKeyFile: path.join(tmp, "x") })).toThrow(/at least 16/);
    expect(() => resolveApiKeys({ apiKey: "has spaces inside key value", apiKeyFile: path.join(tmp, "x") })).toThrow(
      /no whitespace/,
    );
    expect(() => parseApiKeysEnv(`:${valid}`)).toThrow(/name must be non-empty/);
    expect(() => parseApiKeysEnv(`${"x".repeat(101)}:${valid}`)).toThrow(/<= 100/);
    expect(() => parseApiKeysEnv(`bad\nname:${valid}`)).toThrow(/control characters/);
    expect(() =>
      resolveApiKeys({ apiKey: valid, apiKeys: `dup:${valid}`, apiKeyFile: path.join(tmp, "x") }),
    ).toThrow(/Duplicate API key/);

    const badJsonFile = path.join(tmp, "bad.json");
    fs.writeFileSync(badJsonFile, "[{invalid", { mode: 0o600 });
    expect(() => resolveApiKeys({ apiKeyFile: badJsonFile })).toThrow(/Invalid JSON/);
  });
});

describe("ApiKeyAuthProvider", () => {
  it("should authenticate generated sk_* and custom cloud API keys in constant time without retaining raw secrets", () => {
    const generatedKey = generateApiKey();
    const customKey = "prod-cloud-api-key-9876543210";
    const telemetry = new TelemetryContext();
    const setAuthSpy = vi.spyOn(telemetry, "setAuth");
    const registry = new AuthenticationRegistry();

    const provider = new ApiKeyAuthProvider(
      {
        keys: [
          { name: "default", key: generatedKey },
          { name: "cloud-bot", key: customKey },
        ],
      },
      telemetry,
      registry,
    );

    expect(registry.providers).toContain(provider);
    expect(provider.challenge()).toBe(BEARER_CHALLENGE);
    // Raw secrets must not be retained in provider state
    expect(JSON.stringify(provider)).not.toContain(generatedKey);
    expect(JSON.stringify(provider)).not.toContain(customKey);

    const { ctx: ctx1, req: req1 } = makeHttpContext(`Bearer ${generatedKey}`);
    const res1 = provider.authenticate(ctx1);
    const expectedId1 = deriveApiKeyId(generatedKey);
    expect(res1).toEqual({
      user: { keyId: expectedId1, name: "default" },
      session: { method: "api-key", keyId: expectedId1 },
    });
    expect(setAuthSpy).toHaveBeenCalledWith({ keyId: expectedId1, name: "default" }, req1);

    const { ctx: ctx2 } = makeHttpContext(`bearer   ${customKey}  `);
    const expectedId2 = deriveApiKeyId(customKey);
    expect(provider.authenticate(ctx2)).toEqual({
      user: { keyId: expectedId2, name: "cloud-bot" },
      session: { method: "api-key", keyId: expectedId2 },
    });
  });

  it("should return null for absent or non-Bearer header and throw AuthenticationError for malformed or unknown Bearer key", () => {
    const key = generateApiKey();
    const telemetry = new TelemetryContext();
    const setAuthSpy = vi.spyOn(telemetry, "setAuth");
    const registry = new AuthenticationRegistry();
    const provider = new ApiKeyAuthProvider({ keys: [{ name: "default", key }] }, telemetry, registry);

    expect(provider.authenticate(makeHttpContext(undefined).ctx)).toBeNull();
    expect(provider.authenticate(makeHttpContext("").ctx)).toBeNull();
    expect(provider.authenticate(makeHttpContext("Basic dXNlcjpwYXNz").ctx)).toBeNull();
    expect(setAuthSpy).not.toHaveBeenCalled();

    for (const bad of ["Bearer", "Bearer   ", "Bearer a b", "Bearer wrong-api-key-value-123456"]) {
      let caught: unknown;
      try {
        provider.authenticate(makeHttpContext(bad).ctx);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(AuthenticationError);
      expect((caught as AuthenticationError).challenge).toBe(BEARER_CHALLENGE);
    }
  });
});
