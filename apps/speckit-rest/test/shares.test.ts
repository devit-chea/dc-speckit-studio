import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadConfig, type Config } from "../src/common/config.js";
import { buildApp, type App, type AppDeps } from "../src/bootstrap.js";

const ADMIN = "a".repeat(48);
const FAKE = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");
const auth = (t = ADMIN) => ({ authorization: `Bearer ${t}`, host: "localhost" });

let tmp: string;
let repoDir: string;
const apps: App[] = [];

async function makeApp(overrides: Partial<Config> = {}, extra: Partial<AppDeps> = {}): Promise<App> {
  const stateDir = overrides.stateDir ?? path.join(tmp, `state-${Math.random().toString(36).slice(2, 8)}`);
  const config = loadConfig({}, { roots: [repoDir], specifyBin: FAKE, port: 0, stateDir, ...overrides });
  const app = await buildApp({
    config,
    apiKeys: [{ name: "default", key: ADMIN }],
    specifyVersion: "1.4.6",
    folderPicker: null,
    ...extra,
  });
  apps.push(app);
  return app;
}

const call = (app: App, method: string, url: string, payload?: unknown, token = ADMIN) =>
  app.inject({
    method: method as "GET",
    url,
    headers: auth(token),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-shares-")));
  repoDir = path.join(tmp, "demo-project");
  fs.mkdirSync(path.join(repoDir, ".specify", "memory"), { recursive: true });
  fs.mkdirSync(path.join(repoDir, ".specify", "bugs", "login-bug"), { recursive: true });
  fs.mkdirSync(path.join(repoDir, ".specify", "assessments", "new-idea"), { recursive: true });
  fs.mkdirSync(path.join(repoDir, "specs", "001-alpha", "contracts"), { recursive: true });
  fs.mkdirSync(path.join(repoDir, "specs", "002-beta"), { recursive: true });
  fs.mkdirSync(path.join(repoDir, "specs", "003-empty"), { recursive: true });

  fs.writeFileSync(path.join(repoDir, ".specify", "memory", "constitution.md"), "# Secret Constitution\n");
  fs.writeFileSync(path.join(repoDir, ".specify", "extensions.yml"), "hooks: {}\n");
  fs.writeFileSync(path.join(repoDir, ".specify", "bugs", "login-bug", "assessment.md"), "# Bug\n");
  fs.writeFileSync(path.join(repoDir, ".specify", "assessments", "new-idea", "intake.md"), "# Idea\n");
  fs.writeFileSync(path.join(repoDir, "specs", "001-alpha", "spec.md"), "# Alpha Spec\n\n## Overview\nAlpha details.\n");
  fs.writeFileSync(path.join(repoDir, "specs", "001-alpha", "plan.md"), "# Alpha Plan\n");
  fs.writeFileSync(
    path.join(repoDir, "specs", "001-alpha", "tasks.md"),
    "# Tasks\n- [x] T001 First done\n- [ ] T002 Second open\n",
  );
  fs.writeFileSync(path.join(repoDir, "specs", "001-alpha", "contracts", "api.yaml"), "openapi: 3.1.0\n");
  fs.writeFileSync(path.join(repoDir, "specs", "002-beta", "spec.md"), "# Beta Secret Spec\n");
});

afterEach(async () => {
  while (apps.length) {
    const app = apps.pop()!;
    await app.close();
  }
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("Feature Shares — US1 (Create & List)", () => {
  it("should create unique CSPRNG feature share links, persist with 0600 mode across restarts, and omit raw token from telemetry", async () => {
    const stateDir = path.join(tmp, "us1-state");
    const telemetryLog = path.join(stateDir, "telemetry.jsonl");
    const app1 = await makeApp({ stateDir, telemetryLog });

    const r1 = await call(app1, "POST", "/v1/projects/demo-project/sdd/features/001-alpha/shares", {
      label: "PM design review",
      expiresInHours: 168,
    });
    expect(r1.statusCode).toBe(201);
    const body1 = r1.json();
    expect(body1.ok).toBe(true);
    expect(body1.share.id).toMatch(/^shr_[0-9a-f]{16}$/);
    expect(body1.share.token).toMatch(/^fs_[A-Za-z0-9_-]{43}$/);
    expect(body1.share.projectId).toBe("demo-project");
    expect(body1.share.feature).toBe("001-alpha");
    expect(body1.share.label).toBe("PM design review");
    expect(body1.share.status).toBe("active");
    expect(body1.share.expiresAt).toBeTruthy();
    expect(body1.share.revokedAt).toBeNull();

    const r2 = await call(app1, "POST", "/v1/projects/demo-project/sdd/features/001-alpha/shares", {});
    expect(r2.statusCode).toBe(201);
    const body2 = r2.json();
    expect(body2.share.token).not.toBe(body1.share.token);
    expect(body2.share.id).not.toBe(body1.share.id);
    expect(body2.share.expiresAt).toBeNull();
    expect(body2.share.label).toBeNull();

    // Verify 0600 file permissions on shares.json
    const sharesFile = path.join(stateDir, "shares.json");
    expect(fs.existsSync(sharesFile)).toBe(true);
    expect(fs.statSync(sharesFile).mode & 0o777).toBe(0o600);

    // Restart server and verify shares persist and list newest first
    await app1.close();
    apps.pop();
    const app2 = await makeApp({ stateDir, telemetryLog });

    const listRes = await call(app2, "GET", "/v1/projects/demo-project/sdd/features/001-alpha/shares");
    expect(listRes.statusCode).toBe(200);
    const listBody = listRes.json();
    expect(listBody.ok).toBe(true);
    expect(listBody.project).toBe("demo-project");
    expect(listBody.feature).toBe("001-alpha");
    expect(listBody.shares).toHaveLength(2);
    expect(listBody.shares.map((s: { id: string }) => s.id)).toContain(body1.share.id);
    expect(listBody.shares.map((s: { id: string }) => s.id)).toContain(body2.share.id);

    // Telemetry records share.create & share.list with shareId/feature and zero raw token leakage
    const logText = fs.readFileSync(telemetryLog, "utf8");
    expect(logText).not.toContain(body1.share.token);
    expect(logText).not.toContain(body2.share.token);
    const entries = logText
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(entries.some((e) => e.action === "share.create" && e.feature === "001-alpha" && e.shareId === body1.share.id)).toBe(true);
    expect(entries.some((e) => e.action === "share.list" && e.feature === "001-alpha")).toBe(true);
  });

  it("should reject share creation in readonly mode (403) while still allowing list (200)", async () => {
    const stateDir = path.join(tmp, "us1-ro-state");
    const app = await makeApp({ stateDir, readonly: true });

    const postRes = await call(app, "POST", "/v1/projects/demo-project/sdd/features/001-alpha/shares", {});
    expect(postRes.statusCode).toBe(403);
    expect(postRes.json().error.code).toBe("read_only_mode");

    const getRes = await call(app, "GET", "/v1/projects/demo-project/sdd/features/001-alpha/shares");
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().shares).toEqual([]);
  });

  it("should enforce the 50 active share limit per feature with 409 share_limit_exceeded", async () => {
    const app = await makeApp();
    for (let i = 0; i < 50; i += 1) {
      const res = await call(app, "POST", "/v1/projects/demo-project/sdd/features/002-beta/shares", {});
      expect(res.statusCode).toBe(201);
    }
    const over = await call(app, "POST", "/v1/projects/demo-project/sdd/features/002-beta/shares", {});
    expect(over.statusCode).toBe(409);
    expect(over.json().error.code).toBe("share_limit_exceeded");
  });

  it("should validate label, expiresInHours, and unknown feature/project", async () => {
    const app = await makeApp();
    const badLabel = await call(app, "POST", "/v1/projects/demo-project/sdd/features/001-alpha/shares", {
      label: "bad\ncontrol",
    });
    expect(badLabel.statusCode).toBe(400);

    const badExpiry = await call(app, "POST", "/v1/projects/demo-project/sdd/features/001-alpha/shares", {
      expiresInHours: 99999,
    });
    expect(badExpiry.statusCode).toBe(400);

    const unknownFeature = await call(app, "POST", "/v1/projects/demo-project/sdd/features/999-missing/shares", {});
    expect(unknownFeature.statusCode).toBe(404);
  });
});

describe("Feature Shares — US2 (Public Read-Only Shared Access & Security)", () => {
  it("should serve live feature context, tasks, and nested files via X-Share-Token without API key, including under --readonly", async () => {
    const stateDir = path.join(tmp, "us2-live-state");
    const telemetryLog = path.join(stateDir, "telemetry.jsonl");
    const app = await makeApp({ stateDir, telemetryLog });

    const created = await call(app, "POST", "/v1/projects/demo-project/sdd/features/001-alpha/shares", {
      label: "External review",
    });
    const shareToken = created.json().share.token as string;
    const shareId = created.json().share.id as string;

    // Fetch shared feature context with X-Share-Token only (no Authorization header)
    const ctxRes = await app.inject({
      method: "GET",
      url: "/v1/shared/feature",
      headers: { host: "localhost", "x-share-token": shareToken },
    });
    expect(ctxRes.statusCode).toBe(200);
    const ctx = ctxRes.json();
    expect(ctx.ok).toBe(true);
    expect(ctx.shared.projectName).toBe("demo-project");
    expect(ctx.shared.feature).toBe("001-alpha");
    expect(ctx.shared.label).toBe("External review");
    expect(ctx.shared.defaultFile).toBe("spec.md");
    expect(ctx.shared.files).toEqual(["contracts/api.yaml", "plan.md", "spec.md", "tasks.md"]);
    expect(ctx.shared.tasks).toMatchObject({ total: 2, completed: 1, remaining: 1 });
    expect(JSON.stringify(ctx)).not.toContain(repoDir); // never leak host filesystem paths

    // Read nested file
    const nestedRes = await app.inject({
      method: "GET",
      url: "/v1/shared/feature/files/contracts/api.yaml",
      headers: { host: "localhost", "x-share-token": shareToken },
    });
    expect(nestedRes.statusCode).toBe(200);
    expect(nestedRes.json()).toEqual({
      ok: true,
      feature: "001-alpha",
      path: "contracts/api.yaml",
      content: "openapi: 3.1.0\n",
    });

    // Live edit reflection (FR-004)
    const specPath = path.join(repoDir, "specs", "001-alpha", "spec.md");
    const original = fs.readFileSync(specPath, "utf8");
    try {
      fs.writeFileSync(specPath, "# Alpha Spec v2\nUpdated live.\n");
      const liveRes = await app.inject({
        method: "GET",
        url: "/v1/shared/feature/files/spec.md",
        headers: { host: "localhost", "x-share-token": shareToken },
      });
      expect(liveRes.statusCode).toBe(200);
      expect(liveRes.json().content).toContain("Alpha Spec v2");
    } finally {
      fs.writeFileSync(specPath, original);
    }

    // Verify share still works under global --readonly
    await app.close();
    apps.pop();
    const roApp = await makeApp({ stateDir, telemetryLog, readonly: true });
    const roCtx = await roApp.inject({
      method: "GET",
      url: "/v1/shared/feature",
      headers: { host: "localhost", "x-share-token": shareToken },
    });
    expect(roCtx.statusCode).toBe(200);

    // Telemetry logs share.read & share.read_file with zero raw token leakage
    const logText = fs.readFileSync(telemetryLog, "utf8");
    expect(logText).not.toContain(shareToken);
    const entries = logText
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(entries.some((e) => e.action === "share.read" && e.shareId === shareId && e.feature === "001-alpha")).toBe(true);
    expect(entries.some((e) => e.action === "share.read_file" && e.shareId === shareId)).toBe(true);
  });

  it("should strictly enforce single-feature isolation, traversal/symlink defense, size limit, and reject share token on API-key routes", async () => {
    const app = await makeApp();
    const created = await call(app, "POST", "/v1/projects/demo-project/sdd/features/001-alpha/shares", {});
    const shareToken = created.json().share.token as string;

    // Share token cannot authenticate regular workspace routes
    const projectsRes = await app.inject({
      method: "GET",
      url: "/v1/projects",
      headers: { host: "localhost", authorization: `Bearer ${shareToken}` },
    });
    expect(projectsRes.statusCode).toBe(401);

    // Traversal to constitution.md, extensions.yml, and other feature must fail closed
    for (const badPath of [
      "..%2F..%2F.specify%2Fmemory%2Fconstitution.md",
      "..%2F..%2F.specify%2Fextensions.yml",
      "..%2F002-beta%2Fspec.md",
      ".hidden",
    ]) {
      const res = await app.inject({
        method: "GET",
        url: `/v1/shared/feature/files/${badPath}`,
        headers: { host: "localhost", "x-share-token": shareToken },
      });
      expect(res.statusCode).toBe(400);
      expect(res.body).not.toContain("Secret Constitution");
      expect(res.body).not.toContain("Beta Secret Spec");
      expect(res.body).not.toContain(repoDir);
    }

    // Symlink escaping feature directory is rejected
    const escapeLink = path.join(repoDir, "specs", "001-alpha", "escape.md");
    fs.symlinkSync(path.join(repoDir, "specs", "002-beta", "spec.md"), escapeLink);
    try {
      const symRes = await app.inject({
        method: "GET",
        url: "/v1/shared/feature/files/escape.md",
        headers: { host: "localhost", "x-share-token": shareToken },
      });
      expect([400, 403]).toContain(symRes.statusCode);
      expect(symRes.body).not.toContain("Beta Secret Spec");
    } finally {
      fs.rmSync(escapeLink, { force: true });
    }

    // File > 1 MiB returns 413 file_too_large
    const bigFile = path.join(repoDir, "specs", "001-alpha", "huge.txt");
    fs.writeFileSync(bigFile, "x".repeat(1024 * 1024 + 32));
    try {
      const bigRes = await app.inject({
        method: "GET",
        url: "/v1/shared/feature/files/huge.txt",
        headers: { host: "localhost", "x-share-token": shareToken },
      });
      expect(bigRes.statusCode).toBe(413);
      expect(bigRes.json().error.code).toBe("file_too_large");
    } finally {
      fs.rmSync(bigFile, { force: true });
    }

    // Missing file inside valid shared feature returns 404 not_found
    const missingRes = await app.inject({
      method: "GET",
      url: "/v1/shared/feature/files/does-not-exist.md",
      headers: { host: "localhost", "x-share-token": shareToken },
    });
    expect(missingRes.statusCode).toBe(404);
    expect(missingRes.json().error.code).toBe("not_found");
  });

  it("should return uniform 404 share_unavailable for missing, malformed, unknown, expired, and orphaned shares and enforce IP rate limiting", async () => {
    const stateDir = path.join(tmp, "us2-uniform-state");
    const telemetryLog = path.join(stateDir, "telemetry.jsonl");
    const app = await makeApp({ stateDir, telemetryLog, rateLimit: 0 });

    // Missing header
    const noHeader = await app.inject({ method: "GET", url: "/v1/shared/feature", headers: { host: "localhost" } });
    // Malformed header
    const malformed = await app.inject({
      method: "GET",
      url: "/v1/shared/feature",
      headers: { host: "localhost", "x-share-token": "not-a-token" },
    });
    // Unknown well-formed header
    const unknown = await app.inject({
      method: "GET",
      url: "/v1/shared/feature",
      headers: { host: "localhost", "x-share-token": `fs_${"b".repeat(43)}` },
    });

    for (const r of [noHeader, malformed, unknown]) {
      expect(r.statusCode).toBe(404);
      expect(r.json()).toEqual({
        ok: false,
        error: { code: "share_unavailable", message: "This shared view is unavailable or has expired" },
      });
    }

    // Expired share persisted on disk returns exact same uniform 404 share_unavailable
    const expiredToken = `fs_${"e".repeat(43)}`;
    const cryptoMod = await import("node:crypto");
    const expiredHash = cryptoMod.createHash("sha256").update(expiredToken).digest("hex");
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      path.join(stateDir, "shares.json"),
      JSON.stringify({
        version: 1,
        shares: [
          {
            id: "shr_eeeeeeeeeeeeeeee",
            projectId: "demo-project",
            feature: "001-alpha",
            tokenHash: expiredHash,
            createdByKeyId: "k1",
            createdByKeyName: "default",
            createdAt: "2025-01-01T00:00:00.000Z",
            updatedAt: "2025-01-01T00:00:00.000Z",
            expiresAt: "2025-01-02T00:00:00.000Z",
            revokedAt: null,
          },
        ],
      }),
      { mode: 0o600 },
    );

    const expApp = await makeApp({ stateDir, telemetryLog, rateLimit: 2 });
    const expRes = await expApp.inject({
      method: "GET",
      url: "/v1/shared/feature",
      headers: { host: "localhost", "x-share-token": expiredToken },
    });
    expect(expRes.statusCode).toBe(404);
    expect(expRes.json()).toEqual(unknown.json());

    // Rate limit (limit: 2) triggers 429 on 3rd request from same IP
    await expApp.inject({ method: "GET", url: "/v1/shared/feature", headers: { host: "localhost" } });
    const limited = await expApp.inject({ method: "GET", url: "/v1/shared/feature", headers: { host: "localhost" } });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers["retry-after"]).toBeTruthy();

    // Audit denied event logged without raw token
    const logText = fs.readFileSync(telemetryLog, "utf8");
    expect(logText).not.toContain(expiredToken);
    expect(logText).toContain('"action":"share.denied"');

    // Empty feature returns defaultFile: null and files: []
    const emptyCreated = await call(app, "POST", "/v1/projects/demo-project/sdd/features/003-empty/shares", {});
    const emptyToken = emptyCreated.json().share.token as string;
    const emptyCtx = await app.inject({
      method: "GET",
      url: "/v1/shared/feature",
      headers: { host: "localhost", "x-share-token": emptyToken },
    });
    expect(emptyCtx.statusCode).toBe(200);
    expect(emptyCtx.json().shared.files).toEqual([]);
    expect(emptyCtx.json().shared.defaultFile).toBeNull();
  });

  it("should configure Fastify logger redaction for x-share-token in main.ts", () => {
    const mainSource = fs.readFileSync(path.resolve(import.meta.dirname, "../src/main.ts"), "utf8");
    expect(mainSource).toContain('req.headers["x-share-token"]');
  });
});

describe("Feature Shares — US3 (Confirmation-Gated Revocation)", () => {
  it("should require confirm=true, wipe token on revoke, invalidate /v1/shared/* immediately, support idempotent repeat revoke, and audit share.revoke", async () => {
    const stateDir = path.join(tmp, "us3-revoke-state");
    const telemetryLog = path.join(stateDir, "telemetry.jsonl");
    const app = await makeApp({ stateDir, telemetryLog });

    const created = await call(app, "POST", "/v1/projects/demo-project/sdd/features/001-alpha/shares", {
      label: "Temp link",
    });
    const shareId = created.json().share.id as string;
    const shareToken = created.json().share.token as string;

    // Works before revoke
    const before = await app.inject({
      method: "GET",
      url: "/v1/shared/feature",
      headers: { host: "localhost", "x-share-token": shareToken },
    });
    expect(before.statusCode).toBe(200);

    // Missing confirm=true fails closed with 400 confirmation_required
    const unconfirmed = await call(
      app,
      "DELETE",
      `/v1/projects/demo-project/sdd/features/001-alpha/shares/${shareId}`,
    );
    expect(unconfirmed.statusCode).toBe(400);
    expect(unconfirmed.json().error.code).toBe("confirmation_required");

    // Confirmed revoke succeeds and wipes token
    const revoked = await call(
      app,
      "DELETE",
      `/v1/projects/demo-project/sdd/features/001-alpha/shares/${shareId}?confirm=true`,
    );
    expect(revoked.statusCode).toBe(200);
    const revokedShare = revoked.json().share;
    expect(revokedShare.status).toBe("revoked");
    expect(revokedShare.token).toBeNull();
    expect(revokedShare.revokedAt).toBeTruthy();

    // Immediately invalid on /v1/shared/*
    const after = await app.inject({
      method: "GET",
      url: "/v1/shared/feature",
      headers: { host: "localhost", "x-share-token": shareToken },
    });
    expect(after.statusCode).toBe(404);
    expect(after.json().error.code).toBe("share_unavailable");

    // Verify token wiped on disk in shares.json
    const diskText = fs.readFileSync(path.join(stateDir, "shares.json"), "utf8");
    expect(diskText).not.toContain(shareToken);

    // Idempotent repeat revoke preserves original revokedAt
    const repeat = await call(
      app,
      "DELETE",
      `/v1/projects/demo-project/sdd/features/001-alpha/shares/${shareId}?confirm=true`,
    );
    expect(repeat.statusCode).toBe(200);
    expect(repeat.json().share.revokedAt).toBe(revokedShare.revokedAt);

    // Telemetry records share.revoke without raw token
    const logText = fs.readFileSync(telemetryLog, "utf8");
    expect(logText).not.toContain(shareToken);
    expect(logText).toContain('"action":"share.revoke"');

    // Readonly mode blocks DELETE
    await app.close();
    apps.pop();
    const roApp = await makeApp({ stateDir, telemetryLog, readonly: true });
    const roRevoke = await call(
      roApp,
      "DELETE",
      `/v1/projects/demo-project/sdd/features/001-alpha/shares/${shareId}?confirm=true`,
    );
    expect(roRevoke.statusCode).toBe(403);
    expect(roRevoke.json().error.code).toBe("read_only_mode");
  });
});
