import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Reflector } from "@nestjs/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildSystemDesignApp, type SystemDesignApp } from "../../bootstrap.js";
import { openSdDatabase } from "../../db/database.js";
import { AuditLogService } from "../audit-log.service.js";
import { SdAuthGuard } from "../auth.guard.js";
import { ApiError } from "../errors.js";
import { SD_API_KEYS, SD_CONFIG } from "../tokens.js";

const DOWN_0002_PATH = fileURLToPath(new URL("../../../drizzle/0002_canvas_shares.down.sql", import.meta.url));
const DOWN_0001_PATH = fileURLToPath(new URL("../../../drizzle/0001_universal_system_design.down.sql", import.meta.url));
const DOWN_SQL_PATH = fileURLToPath(new URL("../../../drizzle/0000_initial.down.sql", import.meta.url));
const TEST_KEY = "sk_sd_test_key_0123456789";

describe("Foundational DB reversibility, Auth, Origin & Readonly boundaries", () => {
  const apps: SystemDesignApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      await apps.pop()!.close();
    }
  });

  it("should apply all 24 tables on startup and cleanly roll back via 0002, 0001 and 0000 down migrations", () => {
    const database = openSdDatabase(null);
    try {
      const tablesBefore = database.sqlite
        .prepare("select name from sqlite_master where type = 'table' and name like 'sd_%' order by name")
        .all() as Array<{ name: string }>;
      expect(tablesBefore.map((t) => t.name)).toHaveLength(24);

      database.sqlite.exec(fs.readFileSync(DOWN_0002_PATH, "utf8"));
      const tablesAfter0002 = database.sqlite
        .prepare("select name from sqlite_master where type = 'table' and name like 'sd_%'")
        .all();
      expect(tablesAfter0002).toHaveLength(22);

      database.sqlite.exec(fs.readFileSync(DOWN_0001_PATH, "utf8"));
      const tablesAfter0001 = database.sqlite
        .prepare("select name from sqlite_master where type = 'table' and name like 'sd_%'")
        .all();
      expect(tablesAfter0001).toHaveLength(21);

      const downSql = fs.readFileSync(DOWN_SQL_PATH, "utf8");
      database.sqlite.exec(downSql);

      const tablesAfter = database.sqlite
        .prepare("select name from sqlite_master where type = 'table' and name like 'sd_%'")
        .all();
      expect(tablesAfter).toHaveLength(0);
    } finally {
      database.close();
    }
  });

  it("should allow unauthenticated /healthz while failing closed on protected routes", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: TEST_KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();

    const healthRes = await fastify.inject({ method: "GET", url: "/healthz" });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json()).toMatchObject({ ok: true, service: "speckit-system-design" });

    const unauthRes = await fastify.inject({ method: "GET", url: "/v1/system-design/info" });
    expect(unauthRes.statusCode).toBe(401);
    expect(unauthRes.json()).toMatchObject({ ok: false, error: { code: "unauthorized" } });

    const okRes = await fastify.inject({
      method: "GET",
      url: "/v1/system-design/info",
      headers: { authorization: `Bearer ${TEST_KEY}` },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json()).toMatchObject({ ok: true, service: "speckit-system-design", readonly: false });
  });

  it("should reject disallowed browser origins with 403 bad_origin and enforce readonly mode on writes", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: TEST_KEY, readonly: true });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();

    const badOriginRes = await fastify.inject({
      method: "GET",
      url: "/v1/system-design/info",
      headers: {
        authorization: `Bearer ${TEST_KEY}`,
        origin: "https://evil.example.com",
      },
    });
    expect(badOriginRes.statusCode).toBe(403);
    expect(badOriginRes.json()).toMatchObject({ ok: false, error: { code: "bad_origin" } });

    const guard = new SdAuthGuard(
      app.get(Reflector),
      app.get(SD_CONFIG),
      app.get(SD_API_KEYS),
      app.get(AuditLogService),
    );
    const fakeCtx = {
      getHandler: () => () => undefined,
      getClass: () => Object,
      switchToHttp: () => ({
        getRequest: () => ({
          method: "POST",
          url: "/v1/system-design/projects",
          headers: { authorization: `Bearer ${TEST_KEY}` },
        }),
      }),
    };
    let caught: unknown;
    try {
      guard.canActivate(fakeCtx as never);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).statusCode).toBe(403);
    expect((caught as ApiError).code).toBe("readonly_mode");

    expect(path.basename(DOWN_SQL_PATH)).toBe("0000_initial.down.sql");
  });

  it("should configure tsconfig.build.json with rootDir ./src so nest build emits dist/main.js", () => {
    const buildConfigPath = fileURLToPath(new URL("../../../tsconfig.build.json", import.meta.url));
    const parsed = JSON.parse(fs.readFileSync(buildConfigPath, "utf8")) as {
      compilerOptions?: { rootDir?: string; outDir?: string };
    };
    expect(parsed.compilerOptions?.rootDir).toBe("./src");
    expect(parsed.compilerOptions?.outDir).toBe("./dist");
  });
});
