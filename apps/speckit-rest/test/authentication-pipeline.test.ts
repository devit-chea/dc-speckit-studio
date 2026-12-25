import "reflect-metadata";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Controller, Get, Global, Module, Post } from "@nestjs/common";
import { Public } from "@nestjs/authentication";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { COMMANDS } from "@speckit-studio/specify-cli";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildApp, createFastifyAdapter, type App } from "../src/bootstrap.js";
import { createStaticAppConfig, loadConfig } from "../src/common/config.js";
import { CoreModule } from "../src/common/core.module.js";
import { API_KEY_OPTIONS } from "../src/common/tokens.js";
import { Mutating } from "../src/modules/auth/auth.decorators.js";
import { BEARER_CHALLENGE, deriveApiKeyId, generateApiKey } from "../src/modules/auth/auth.helpers.js";
import { AuthModule } from "../src/modules/auth/auth.module.js";
import { TelemetryModule } from "../src/modules/telemetry/telemetry.module.js";

const PRIMARY_KEY = generateApiKey();
const PRIMARY_ID = deriveApiKeyId(PRIMARY_KEY);
const SECOND_KEY = "cloud-worker-api-key-1234567890";
const SECOND_ID = deriveApiKeyId(SECOND_KEY);
const FAKE_SPECIFY = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");

const apps: App[] = [];
let tmp: string;

@Controller("test-probe")
class AuthProbeController {
  @Get("undecorated")
  undecorated() {
    return { ok: true };
  }

  @Post("mutate")
  @Mutating()
  mutate() {
    return { ok: true, mutated: true };
  }

  @Get("public")
  @Public()
  publicRoute() {
    return { ok: true, public: true };
  }
}

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-apikey-pipe-")));
  fs.mkdirSync(path.join(tmp, "proj-a", ".specify"), { recursive: true });
});

afterEach(async () => {
  for (const app of apps.splice(0)) {
    await app.close();
  }
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("Simple unscoped API-keys pipeline (US1)", () => {
  it("protects undecorated routes fail-closed (401 without key, 200 with key), honors @Public(), and enforces @Mutating() in readonly mode", async () => {
    const config = loadConfig({}, { port: 0, rateLimit: 0, readonly: true });

    @Global()
    @Module({
      providers: [{ provide: API_KEY_OPTIONS, useValue: { keys: [{ name: "default", key: PRIMARY_KEY }] } }],
      exports: [API_KEY_OPTIONS],
    })
    class TestApiKeyOptionsModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          skipProcessEnv: true,
          load: [createStaticAppConfig(config)],
        }),
        TestApiKeyOptionsModule,
        CoreModule,
        TelemetryModule,
        AuthModule,
      ],
      controllers: [AuthProbeController],
    }).compile();

    const app = moduleRef.createNestApplication<App>(createFastifyAdapter());
    await app.init();
    apps.push(app);

    const unauth = await app.inject({ method: "GET", url: "/test-probe/undecorated", headers: { host: "localhost" } });
    expect(unauth.statusCode).toBe(401);
    expect(unauth.headers["www-authenticate"]).toBe(BEARER_CHALLENGE);
    expect(unauth.json()).toEqual({
      ok: false,
      error: { code: "unauthorized", message: "Missing or invalid API key" },
    });

    const authed = await app.inject({
      method: "GET",
      url: "/test-probe/undecorated",
      headers: { host: "localhost", authorization: `Bearer ${PRIMARY_KEY}` },
    });
    expect(authed.statusCode).toBe(200);
    expect(authed.json()).toEqual({ ok: true });

    const readonlyMutate = await app.inject({
      method: "POST",
      url: "/test-probe/mutate",
      headers: { host: "localhost", authorization: `Bearer ${PRIMARY_KEY}` },
    });
    expect(readonlyMutate.statusCode).toBe(403);
    expect(readonlyMutate.json().error.code).toBe("read_only_mode");

    const pub = await app.inject({ method: "GET", url: "/test-probe/public", headers: { host: "localhost" } });
    expect(pub.statusCode).toBe(200);
    expect(pub.json()).toEqual({ ok: true, public: true });
  });

  it("authenticates all 93 dynamic CLI routes, removes /v1/session-tokens, and keeps GET /healthz & GET /docs* public", async () => {
    const config = loadConfig({}, { roots: [tmp], specifyBin: FAKE_SPECIFY, port: 0, rateLimit: 0 });
    const app = await buildApp({ config, apiKeys: PRIMARY_KEY, specifyVersion: "1.4.6" });
    apps.push(app);

    expect(COMMANDS.length).toBeGreaterThanOrEqual(93);
    for (const spec of COMMANDS) {
      const base = (spec.scope === "project" ? "/v1/projects/proj-a" : "/v1") + spec.route;
      const url = base.replace(/:([a-zA-Z0-9_]+)/g, "sample");
      const unauth = await app.inject({ method: spec.method, url, headers: { host: "api.example.com" } });
      expect(unauth.statusCode, `${spec.method} ${url}`).toBe(401);
      expect(unauth.headers["www-authenticate"]).toBe(BEARER_CHALLENGE);
    }

    const authedCheck = await app.inject({
      method: "GET",
      url: "/v1/check",
      headers: { host: "api.example.com", authorization: `bearer ${PRIMARY_KEY}` },
    });
    expect(authedCheck.statusCode).toBe(200);

    // Removed legacy session-token endpoint returns 404 when authenticated
    const legacySessionRoute = await app.inject({
      method: "POST",
      url: "/v1/session-tokens",
      headers: { host: "api.example.com", authorization: `Bearer ${PRIMARY_KEY}` },
      payload: { projectId: "proj-a", label: "removed" },
    });
    expect(legacySessionRoute.statusCode).toBe(404);
    expect(legacySessionRoute.json().error.code).toBe("not_found");

    // Public endpoints work without key; non-GET fails closed with 401; bad Origin fails with 403
    for (const url of ["/healthz", "/docs/"]) {
      expect((await app.inject({ method: "GET", url, headers: { host: "api.example.com" } })).statusCode).toBe(200);
      expect((await app.inject({ method: "POST", url, headers: { host: "api.example.com" } })).statusCode).toBe(401);
      const badOrigin = await app.inject({
        method: "GET",
        url,
        headers: { host: "api.example.com", origin: "https://evil.example" },
      });
      expect(badOrigin.statusCode).toBe(403);
      expect(badOrigin.json().error.code).toBe("bad_origin");
    }
  });

  it("returns 401 before 400/413 on unauthenticated malformed or oversized POST while authenticated malformed POST returns 400", async () => {
    const config = loadConfig({}, { roots: [tmp], port: 0, rateLimit: 0 });
    const app = await buildApp({ config, apiKeys: PRIMARY_KEY, specifyVersion: "1.4.6" });
    apps.push(app);

    const unauthMalformed = await app.inject({
      method: "POST",
      url: "/v1/projects/register",
      headers: { host: "api.example.com", "content-type": "application/json" },
      payload: "{not-valid-json",
    });
    expect(unauthMalformed.statusCode).toBe(401);
    expect(unauthMalformed.headers["www-authenticate"]).toBe(BEARER_CHALLENGE);

    const oversized = JSON.stringify({ path: "x".repeat(2 * 1024 * 1024 + 1024) });
    const unauthOversized = await app.inject({
      method: "POST",
      url: "/v1/projects/register",
      headers: { host: "api.example.com", "content-type": "application/json" },
      payload: oversized,
    });
    expect(unauthOversized.statusCode).toBe(401);

    const authedMalformed = await app.inject({
      method: "POST",
      url: "/v1/projects/register",
      headers: {
        host: "api.example.com",
        authorization: `Bearer ${PRIMARY_KEY}`,
        "content-type": "application/json",
      },
      payload: "{not-valid-json",
    });
    expect(authedMalformed.statusCode).toBe(400);
    expect(authedMalformed.json().error.code).toBe("invalid_request");
  });

  it("emits identical 401 envelope and single secret-free telemetry across surfaces, throttles per keyId, and isolates concurrent keys", async () => {
    const telemetryLog = path.join(tmp, "apikey-telemetry.jsonl");
    const config = loadConfig({}, { roots: [tmp], port: 0, rateLimit: 2, telemetryLog });
    const app = await buildApp({
      config,
      apiKeys: [
        { name: "default", key: PRIMARY_KEY },
        { name: "worker", key: SECOND_KEY },
      ],
      specifyVersion: "1.4.6",
    });
    apps.push(app);

    const badSecret = "unrecognized-api-key-secret-value";
    for (const url of ["/v1/projects", "/v1/check", "/v1/does-not-exist"]) {
      const res = await app.inject({
        method: "GET",
        url,
        headers: { host: "localhost", authorization: `Bearer ${badSecret}` },
      });
      expect(res.statusCode).toBe(401);
      expect(res.headers["www-authenticate"]).toBe(BEARER_CHALLENGE);
      expect(res.json()).toEqual({
        ok: false,
        error: { code: "unauthorized", message: "Missing or invalid API key" },
      });
    }

    // Concurrent calls with two distinct API keys stay strictly isolated
    const [r1, r2] = await Promise.all([
      app.inject({ method: "GET", url: "/v1/server", headers: { host: "localhost", authorization: `Bearer ${PRIMARY_KEY}` } }),
      app.inject({ method: "GET", url: "/v1/server", headers: { host: "localhost", authorization: `Bearer ${SECOND_KEY}` } }),
    ]);
    expect(r1.statusCode).toBe(200);
    expect(r1.json().auth).toEqual({ keyId: PRIMARY_ID, name: "default" });
    expect(r2.statusCode).toBe(200);
    expect(r2.json().auth).toEqual({ keyId: SECOND_ID, name: "worker" });

    // Primary hits rate limit (2/min) on 3rd call, while worker still has quota remaining
    expect(
      (await app.inject({ method: "GET", url: "/v1/server", headers: { host: "localhost", authorization: `Bearer ${PRIMARY_KEY}` } }))
        .statusCode,
    ).toBe(200);
    const limited = await app.inject({
      method: "GET",
      url: "/v1/server",
      headers: { host: "localhost", authorization: `Bearer ${PRIMARY_KEY}` },
    });
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    expect(limited.json().error.code).toBe("rate_limited");

    const workerStillOk = await app.inject({
      method: "GET",
      url: "/v1/server",
      headers: { host: "localhost", authorization: `Bearer ${SECOND_KEY}` },
    });
    expect(workerStillOk.statusCode).toBe(200);

    const raw = fs.readFileSync(telemetryLog, "utf8");
    expect(raw).not.toContain(badSecret);
    expect(raw).not.toContain(PRIMARY_KEY);
    expect(raw).not.toContain(SECOND_KEY);
    const lines = raw.trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines).toHaveLength(8);
    expect(lines.slice(0, 3).map((l) => [l["url"], l["status"], l["keyId"], l["keyName"]])).toEqual([
      ["/v1/projects", 401, "anonymous", "anonymous"],
      ["/v1/check", 401, "anonymous", "anonymous"],
      ["/v1/does-not-exist", 401, "anonymous", "anonymous"],
    ]);
    expect(lines.filter((l) => l["keyId"] === PRIMARY_ID && l["status"] === 429)).toHaveLength(1);
    expect(lines.filter((l) => l["keyId"] === SECOND_ID && l["keyName"] === "worker" && l["status"] === 200)).toHaveLength(2);
  });
});

describe("Config & file-based API key provisioning and rotation (US2)", () => {
  it("supports SPECKIT_REST_API_KEY, SPECKIT_REST_API_KEYS, auto-created 0600 file, and key rotation on restart", async () => {
    const keyFile = path.join(tmp, "auto-boot", "api-key");
    const fileConfig = loadConfig({ SPECKIT_REST_API_KEY_FILE: keyFile }, { port: 0, rateLimit: 0 });
    const fileApp = await buildApp({ config: fileConfig, specifyVersion: "1.4.6" });
    apps.push(fileApp);

    const autoKey = fs.readFileSync(keyFile, "utf8").trim();
    expect(autoKey).toMatch(/^sk_[0-9a-f]{16}_[A-Za-z0-9_-]{43}$/);
    expect(fs.statSync(keyFile).mode & 0o777).toBe(0o600);

    const fileServer = await fileApp.inject({
      method: "GET",
      url: "/v1/server",
      headers: { host: "localhost", authorization: `Bearer ${autoKey}` },
    });
    expect(fileServer.statusCode).toBe(200);
    expect(fileServer.json().auth).toEqual({ keyId: deriveApiKeyId(autoKey), name: "default" });
    expect(JSON.stringify(fileServer.json())).not.toContain(autoKey);

    // Multi-key env provisioning (single + named + unnamed)
    const unnamedKey = "unnamed-env-api-key-9876543210";
    const envConfig = loadConfig(
      {
        SPECKIT_REST_API_KEY: PRIMARY_KEY,
        SPECKIT_REST_API_KEYS: `worker:${SECOND_KEY}, ${unnamedKey}`,
      },
      { port: 0, rateLimit: 0 },
    );
    const envApp = await buildApp({ config: envConfig, specifyVersion: "1.4.6" });
    apps.push(envApp);

    const workerRes = await envApp.inject({
      method: "GET",
      url: "/v1/server",
      headers: { host: "api.example.com", authorization: `Bearer ${SECOND_KEY}` },
    });
    expect(workerRes.statusCode).toBe(200);
    expect(workerRes.json().auth).toEqual({ keyId: SECOND_ID, name: "worker" });

    const unnamedRes = await envApp.inject({
      method: "GET",
      url: "/v1/server",
      headers: { host: "api.example.com", authorization: `Bearer ${unnamedKey}` },
    });
    expect(unnamedRes.statusCode).toBe(200);
    expect(unnamedRes.json().auth).toEqual({ keyId: deriveApiKeyId(unnamedKey), name: "key-2" });

    // Key rotation: restart without SECOND_KEY -> old key is rejected with 401
    const rotatedConfig = loadConfig({ SPECKIT_REST_API_KEY: PRIMARY_KEY }, { port: 0, rateLimit: 0 });
    const rotatedApp = await buildApp({ config: rotatedConfig, specifyVersion: "1.4.6" });
    apps.push(rotatedApp);

    const rejectedOld = await rotatedApp.inject({
      method: "GET",
      url: "/v1/server",
      headers: { host: "api.example.com", authorization: `Bearer ${SECOND_KEY}` },
    });
    expect(rejectedOld.statusCode).toBe(401);
    expect(
      (
        await rotatedApp.inject({
          method: "GET",
          url: "/v1/server",
          headers: { host: "api.example.com", authorization: `Bearer ${PRIMARY_KEY}` },
        })
      ).statusCode,
    ).toBe(200);
  });
});
