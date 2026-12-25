import "reflect-metadata";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Controller, Get, Logger } from "@nestjs/common";
import { AuthenticationRegistry } from "@nestjs/authentication";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import type { SbxCli } from "@speckit-studio/sandbox-sdk";
import { SpecifyCliError } from "@speckit-studio/specify-cli";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module.js";
import { APP_CONFIG_NAMESPACE, envSchema, loadConfig, type Config } from "../src/common/config.js";
import { formatErrorResponse } from "../src/common/errors.js";
import { buildApp, createFastifyAdapter, type App } from "../src/bootstrap.js";
import { JobStore } from "../src/modules/jobs/job-store.service.js";
import { deriveApiKeyId } from "../src/modules/auth/auth.helpers.js";
import { ProjectRegistry } from "../src/modules/projects/project-registry.service.js";
import { GroupRegistry } from "../src/modules/groups/group-registry.service.js";
import { CommandExecutorService } from "../src/modules/commands/command-executor.service.js";
import { FoldersService } from "../src/modules/folders/folders.service.js";
import { SddFilesService } from "../src/modules/sdd/sdd-files.service.js";
import { WorkspacesService } from "../src/modules/workspaces/workspaces.service.js";
import { VerifyService } from "../src/modules/verify/verify.service.js";
import { McpBridgeService } from "../src/modules/mcp/mcp-bridge.service.js";

const ADMIN = "n".repeat(48);
const READER = "r".repeat(48);
const AUTH = { authorization: `Bearer ${ADMIN}`, host: "localhost" };

let tmp: string;
const apps: App[] = [];

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-nest-")));
});

afterEach(async () => {
  for (const app of apps.splice(0)) {
    await app.close();
  }
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("NestJS v12 native ESM bootstrap & US1 runtime parity", () => {
  it("boots NestFastifyApplication via buildApp() and exposes DI singletons", async () => {
    const config = loadConfig({}, { port: 0, telemetryLog: path.join(tmp, "telemetry.jsonl") });
    const app = await buildApp({
      config,
      apiKeys: [
        { name: "default", key: ADMIN },
        { name: "reader", key: READER },
      ],
      specifyVersion: "1.4.6",
    });
    apps.push(app);

    expect("nestApp" in app).toBe(false);
    expect(app.get(JobStore)).toBeInstanceOf(JobStore);
    expect(app.get(AuthenticationRegistry)).toBeInstanceOf(AuthenticationRegistry);

    const health = await app.inject({ method: "GET", url: "/healthz", headers: { host: "localhost" } });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ ok: true });

    const serverInfo = await app.inject({ method: "GET", url: "/v1/server", headers: AUTH });
    expect(serverInfo.statusCode).toBe(200);
    expect(serverInfo.json().specifyVersion).toBe("1.4.6");
    expect(serverInfo.json().telemetryLog).toBe(true);
    expect(Object.keys(serverInfo.json()).some((k) => k.toLowerCase().includes("audit"))).toBe(false);
    expect(serverInfo.json().auth).toEqual({ keyId: deriveApiKeyId(ADMIN), name: "default" });

    const commands = await app.inject({ method: "GET", url: "/v1/commands", headers: AUTH });
    expect(commands.statusCode).toBe(200);
    expect(commands.json().commands.length).toBeGreaterThanOrEqual(90);

    const openapi = await app.inject({ method: "GET", url: "/v1/openapi.json", headers: AUTH });
    expect(openapi.statusCode).toBe(200);
    expect(openapi.json().openapi).toBe("3.1.0");
  });

  it("enforces Origin and Bearer auth BEFORE 404 on unknown routes (including cloud Host headers) and logs telemetry entries", async () => {
    const telemetryLog = path.join(tmp, "perimeter-telemetry.jsonl");
    const config = loadConfig({}, { port: 0, telemetryLog });
    const app = await buildApp({ config, apiKeys: ADMIN });
    apps.push(app);

    const cloudUnauth = await app.inject({ method: "GET", url: "/v1/does-not-exist", headers: { host: "api.example.com" } });
    expect(cloudUnauth.statusCode).toBe(401);
    expect(cloudUnauth.headers["www-authenticate"]).toContain("Bearer");

    const badOrigin = await app.inject({
      method: "GET",
      url: "/v1/does-not-exist",
      headers: { host: "api.example.com", origin: "https://evil.example" },
    });
    expect(badOrigin.statusCode).toBe(403);
    expect(badOrigin.json().error.code).toBe("bad_origin");

    const unauth = await app.inject({ method: "GET", url: "/v1/does-not-exist", headers: { host: "localhost" } });
    expect(unauth.statusCode).toBe(401);
    expect(unauth.headers["www-authenticate"]).toContain("Bearer");

    const notFound = await app.inject({ method: "GET", url: "/v1/does-not-exist", headers: AUTH });
    expect(notFound.statusCode).toBe(404);
    expect(notFound.json()).toEqual({ ok: false, error: { code: "not_found", message: "Route not found" } });

    const lines = fs.readFileSync(telemetryLog, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(lines)).not.toContain(ADMIN);
  });

  it("serves offline Scalar docs at /docs/ without auth while protecting /v1/openapi.json", async () => {
    const config = loadConfig({}, { port: 0 });
    const app = await buildApp({ config, apiKeys: ADMIN });
    apps.push(app);

    const unauthV1OpenApi = await app.inject({ method: "GET", url: "/v1/openapi.json", headers: { host: "localhost" } });
    expect(unauthV1OpenApi.statusCode).toBe(401);

    const docsHtml = await app.inject({ method: "GET", url: "/docs/", headers: { host: "localhost" } });
    expect(docsHtml.statusCode).toBe(200);
    expect(docsHtml.body).toContain("js/scalar.js");

    const docsJs = await app.inject({ method: "GET", url: "/docs/js/scalar.js", headers: { host: "localhost" } });
    expect(docsJs.statusCode).toBe(200);

    const docsOpenApi = await app.inject({ method: "GET", url: "/docs/openapi.json", headers: { host: "localhost" } });
    expect(docsOpenApi.statusCode).toBe(200);
    expect(docsOpenApi.json().openapi).toBe("3.1.0");
  });

  it("cancels active jobs cleanly on app.close() via NestJS OnApplicationShutdown", async () => {
    const config = loadConfig({}, { port: 0 });
    const app = await buildApp({ config, apiKeys: ADMIN });
    let aborted = false;
    app.get(JobStore).create({ command: "long-sleep" }, async (ctl) => {
      ctl.markRunning();
      await new Promise<void>((resolve) => {
        ctl.signal.addEventListener("abort", () => {
          aborted = true;
          resolve();
        });
      });
      return {
        ok: false,
        command: "long-sleep",
        argv: [],
        exitCode: null,
        format: "text",
        durationMs: 0,
        error: { code: "cancelled", message: "cancelled" },
      };
    });
    await new Promise((r) => setTimeout(r, 25));
    await app.close();
    await expect(app.close()).resolves.toBeUndefined();
    expect(aborted).toBe(true);
  });

  it("wires US2 modules acyclically (Projects, Groups, Folders, Commands) into NestJS DI", async () => {
    const config = loadConfig({}, { port: 0, stateDir: path.join(tmp, "us2-state") });
    const app = await buildApp({ config, apiKeys: ADMIN, folderPicker: null });
    apps.push(app);

    expect(app.get(ProjectRegistry)).toBeInstanceOf(ProjectRegistry);
    expect(app.get(GroupRegistry)).toBeInstanceOf(GroupRegistry);
    expect(app.get(CommandExecutorService)).toBeInstanceOf(CommandExecutorService);
    expect(app.get(FoldersService)).toBeInstanceOf(FoldersService);

    const projs = await app.inject({ method: "GET", url: "/v1/projects?includeGroups=true", headers: AUTH });
    expect(projs.statusCode).toBe(200);
    expect(projs.json()).toEqual({ ok: true, projects: [], groups: [] });
  });

  it("loads pre-existing state directory (projects, groups, jobs -> interrupted, sessions) with zero data loss (SC-004)", async () => {
    const stateDir = path.join(tmp, "compat-state");
    const repoDir = path.join(tmp, "compat-repo");
    fs.mkdirSync(path.join(repoDir, ".specify"), { recursive: true });
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(path.join(stateDir, "groups", "grp-a"), { recursive: true, mode: 0o700 });

    fs.writeFileSync(
      path.join(stateDir, "projects.json"),
      JSON.stringify([{ id: "compat-repo", path: repoDir }]),
      { mode: 0o600 },
    );
    fs.writeFileSync(
      path.join(stateDir, "groups.json"),
      JSON.stringify({
        version: 1,
        groups: [
          {
            id: "grp-a",
            name: "Group A",
            members: [],
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      }),
      { mode: 0o600 },
    );
    fs.writeFileSync(
      path.join(stateDir, "jobs.json"),
      JSON.stringify([
        {
          view: {
            id: "job-prev-1",
            command: "verify test",
            project: "compat-repo",
            status: "running",
            createdAt: "2026-01-01T00:00:00.000Z",
          },
          log: "partial output\n",
        },
      ]),
      { mode: 0o600 },
    );
    fs.writeFileSync(
      path.join(stateDir, "sessions.json"),
      JSON.stringify([
        {
          id: "sess-prev-1",
          project: "compat-repo",
          command: "speckit.clarify",
          integration: "auto",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
          turns: [{ role: "user", text: "hi", at: "2026-01-01T00:00:00.000Z" }],
        },
      ]),
      { mode: 0o600 },
    );

    const config = loadConfig({}, { port: 0, stateDir });
    const app = await buildApp({ config, apiKeys: ADMIN });
    apps.push(app);

    expect(app.get(SddFilesService)).toBeInstanceOf(SddFilesService);
    expect(app.get(WorkspacesService)).toBeInstanceOf(WorkspacesService);
    expect(app.get(VerifyService)).toBeInstanceOf(VerifyService);

    const projs = await app.inject({ method: "GET", url: "/v1/projects?includeGroups=true", headers: AUTH });
    expect(projs.statusCode).toBe(200);
    expect(projs.json().projects.map((p: { id: string }) => p.id)).toContain("compat-repo");
    expect(projs.json().groups.map((g: { id: string }) => g.id)).toContain("grp-a");

    const job = await app.inject({ method: "GET", url: "/v1/jobs/job-prev-1", headers: AUTH });
    expect(job.statusCode).toBe(200);
    expect(job.json().job.status).toBe("interrupted");
    expect(job.json().job.log).toContain("partial output");

    const sessions = await app.inject({ method: "GET", url: "/v1/projects/compat-repo/sdd/sessions", headers: AUTH });
    expect(sessions.statusCode).toBe(200);
    expect(sessions.json().sessions).toHaveLength(1);
    expect(sessions.json().sessions[0].id).toBe("sess-prev-1");
  });

  it("validates JSON-RPC 2.0 on POST /v1/mcp and terminates bridge on NestJS shutdown", async () => {
    const fakeSpecify = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");
    const config = loadConfig({}, { port: 0, specifyBin: fakeSpecify });
    const app = await buildApp({ config, apiKeys: ADMIN });
    apps.push(app);

    expect(app.get(McpBridgeService)).toBeInstanceOf(McpBridgeService);

    const invalid = await app.inject({ method: "POST", url: "/v1/mcp", headers: AUTH, payload: { bad: true } });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().ok).toBe(false);

    const ok = await app.inject({
      method: "POST",
      url: "/v1/mcp",
      headers: AUTH,
      payload: { jsonrpc: "2.0", id: 7, method: "tools/list" },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().id).toBe(7);

    const notif = await app.inject({
      method: "POST",
      url: "/v1/mcp",
      headers: AUTH,
      payload: { jsonrpc: "2.0", method: "notifications/initialized" },
    });
    expect(notif.statusCode).toBe(200);
    expect(notif.json()).toEqual({ ok: true, notification: true });

    await app.close();
    apps.pop();
  });

  it("exposes typed ConfigService via @nestjs/config, validates env via Zod, enforces @nestjs/throttler 429, and validates requests via StandardSchemaValidationPipe", async () => {
    // Zod envSchema rejects out-of-range port
    expect(envSchema.safeParse({ SPECKIT_REST_PORT: "99999" }).success).toBe(false);
    expect(() => loadConfig({ SPECKIT_REST_RATE_LIMIT: "-5" })).toThrow(/non-negative integer/);

    const config = loadConfig({}, { port: 0, rateLimit: 3, stateDir: path.join(tmp, "std-nest") });
    const app = await buildApp({ config, apiKeys: ADMIN, folderPicker: null });
    apps.push(app);

    // @nestjs/config ConfigService resolves typed "app" namespace
    const cfgService = app.get(ConfigService);
    const resolved = cfgService.getOrThrow<Config>(APP_CONFIG_NAMESPACE);
    expect(resolved.rateLimit).toBe(3);
    expect(resolved.host).toBe("127.0.0.1");

    // NestJS v12 StandardSchemaValidationPipe + Zod rejects unknown keys with canonical error envelope
    const badFolder = await app.inject({
      method: "POST",
      url: "/v1/folders/pick",
      headers: AUTH,
      payload: { unknownKey: true },
    });
    expect(badFolder.statusCode).toBe(400);
    expect(badFolder.json().ok).toBe(false);
    expect(badFolder.json().error.code).toBe("invalid_request");

    // Tagged schema preserves custom error code ("invalid_input")
    const badSettings = await app.inject({
      method: "PATCH",
      url: "/v1/projects/proj-a/settings",
      headers: AUTH,
      payload: { badKey: true },
    });
    expect(badSettings.statusCode).toBe(400);
    expect(badSettings.json().error.code).toBe("invalid_input");

    // 3rd request allowed, 4th request throttled by @nestjs/throttler with 429 + Retry-After
    const third = await app.inject({ method: "GET", url: "/v1/projects", headers: AUTH });
    expect(third.statusCode).toBe(200);
    const fourth = await app.inject({ method: "GET", url: "/v1/projects", headers: AUTH });
    expect(fourth.statusCode).toBe(429);
    expect(fourth.headers["retry-after"]).toBeDefined();
    expect(fourth.json().error.code).toBe("rate_limited");
  });

  it("maps SpecifyCliError to canonical HTTP envelopes", () => {
    expect(formatErrorResponse(new SpecifyCliError("trust_disabled", "trust blocked", 403))).toEqual({
      status: 403,
      body: { ok: false, error: { code: "trust_disabled", message: "trust blocked" } },
      shouldLog: false,
    });
    expect(
      formatErrorResponse(new SpecifyCliError("invalid_request", "bad param", 400, { allowed: ["a"] })),
    ).toEqual({
      status: 400,
      body: { ok: false, error: { code: "invalid_request", message: "bad param", details: { allowed: ["a"] } } },
      shouldLog: false,
    });
  });

  it("enforces fail-closed API-key authentication on undecorated routes via @nestjs/authentication", async () => {
    @Controller("v1/undecorated-test")
    class UndecoratedTestController {
      @Get()
      secret() {
        return { ok: true };
      }
    }

    const config = loadConfig({}, { port: 0 });
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot({ config, apiKeys: ADMIN })],
      controllers: [UndecoratedTestController],
    }).compile();

    const nestApp = moduleRef.createNestApplication<App>(createFastifyAdapter(), {
      logger: false,
    });
    await nestApp.init();
    try {
      expect(nestApp.get(AuthenticationRegistry)).toBeInstanceOf(AuthenticationRegistry);
      const unauth = await nestApp.inject({
        method: "GET",
        url: "/v1/undecorated-test",
        headers: { host: "localhost" },
      });
      expect(unauth.statusCode).toBe(401);
      expect(unauth.json()).toEqual({ ok: false, error: { code: "unauthorized", message: "Missing or invalid API key" } });

      const authed = await nestApp.inject({
        method: "GET",
        url: "/v1/undecorated-test",
        headers: AUTH,
      });
      expect(authed.statusCode).toBe(200);
      expect(authed.json()).toEqual({ ok: true });
    } finally {
      await nestApp.close();
    }
  });

  it("gates StartupLifecycleService behind standaloneBoot (warns on missing roots and sweeps orphan sandboxes)", async () => {
    const missingRoot = path.join(tmp, "definitely-missing-root");
    const reap = vi.fn().mockResolvedValue({ removed: ["speckit-job-orphan1"] });
    const fakeSbxCli = { sdk: { reap } } as unknown as SbxCli;
    const warnSpy = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
    const logSpy = vi.spyOn(Logger.prototype, "log").mockImplementation(() => {});

    try {
      // Default buildApp() leaves standaloneBoot=false: no root warnings, no sbx reap
      const testConfig = loadConfig({}, { port: 0, roots: [missingRoot] });
      const testApp = await buildApp({ config: testConfig, apiKeys: ADMIN, sbxCli: fakeSbxCli });
      apps.push(testApp);
      expect(reap).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalledWith(`Configured root does not exist: ${missingRoot}`);

      // standaloneBoot=true triggers missing-root warning and non-blocking orphan sweep
      const standaloneApp = await buildApp({
        config: testConfig,
        apiKeys: ADMIN,
        sbxCli: fakeSbxCli,
        standaloneBoot: true,
      });
      apps.push(standaloneApp);
      await new Promise((r) => setTimeout(r, 15));

      expect(warnSpy).toHaveBeenCalledWith(`Configured root does not exist: ${missingRoot}`);
      expect(reap).toHaveBeenCalledWith({ prefix: "speckit-job-", removeRegistered: true });
      expect(logSpy).toHaveBeenCalledWith("Removed orphaned sandbox job containers: speckit-job-orphan1");
    } finally {
      warnSpy.mockRestore();
      logSpy.mockRestore();
    }
  });

  it("binds ephemeral port 0, resolves URL via app.getUrl(), and allows requests to the assigned Host port", async () => {
    const config = loadConfig({}, { port: 0 });
    const app = await buildApp({ config, apiKeys: ADMIN });
    apps.push(app);

    await app.listen(0, "127.0.0.1");
    const url = await app.getUrl();
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(Number(new URL(url).port)).toBeGreaterThan(0);

    const health = await fetch(`${url}/healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true });
  });
});
