import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildSystemDesignApp, type SystemDesignApp } from "../../../bootstrap.js";
import { SD_DATABASE } from "../../../common/tokens.js";
import type { SdDatabase } from "../../../db/database.js";
import { sdCanvasShares } from "../../../db/schema.js";
import { eq } from "drizzle-orm";
import { SdShareRateLimiter } from "../sd-share-rate-limiter.js";

const KEY = "sk_sd_test_shares_key";
const AUTH = { authorization: `Bearer ${KEY}` };

async function createSampleProject(app: SystemDesignApp, name = "Payments Platform") {
  const fastify = app.getHttpAdapter().getInstance();
  const res = await fastify.inject({
    method: "POST",
    url: "/v1/system-design/projects",
    headers: AUTH,
    payload: { name, description: "Core payment orchestration" },
  });
  expect(res.statusCode).toBe(201);
  const body = res.json();
  const projectId = body.project.id as string;
  const views = body.views as Array<{ id: string; name: string }>;

  const batchRes = await fastify.inject({
    method: "POST",
    url: `/v1/system-design/projects/${projectId}/model/batch`,
    headers: AUTH,
    payload: {
      expectedRevision: 1,
      operations: [
        { op: "create_element", key: "api_gw", name: "API Gateway", kind: "container", subtype: "api_gateway", owner: "Platform" },
        { op: "create_element", key: "ledger_svc", name: "Ledger Service", kind: "container", subtype: "service", owner: "Core" },
        { op: "create_relationship", key: "gw_to_ledger", sourceKeyOrId: "api_gw", targetKeyOrId: "ledger_svc", label: "Posts entries", protocol: "gRPC" },
      ],
    },
  });
  expect(batchRes.statusCode).toBe(200);
  return { projectId, views };
}

describe("System Design Canvas Share Links (US1, US2, US3, US4)", () => {
  const apps: SystemDesignApp[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (apps.length > 0) await apps.pop()!.close();
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("US1: creates unprotected, expiring, and password-protected share links with validation and audit logging", async () => {
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "sd-shares-audit-"));
    tempDirs.push(stateDir);
    const app = await buildSystemDesignApp({ stateDir, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();
    const { projectId, views } = await createSampleProject(app);

    // 1. Default unprotected share link
    const createdDefault = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
      payload: { label: "Stakeholder Review", defaultViewId: views[1]!.id },
    });
    expect(createdDefault.statusCode).toBe(201);
    const share1 = createdDefault.json().share;
    expect(share1.id).toMatch(/^sdsh_[a-f0-9]{16}$/);
    expect(share1.projectId).toBe(projectId);
    expect(share1.defaultViewId).toBe(views[1]!.id);
    expect(share1.defaultViewName).toBe(views[1]!.name);
    expect(share1.label).toBe("Stakeholder Review");
    expect(share1.status).toBe("active");
    expect(share1.isPasswordProtected).toBe(false);
    expect(share1.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(share1.expiresAt).toBeNull();

    // 2. Password-protected + expiring share link
    const futureIso = new Date(Date.now() + 48 * 3_600_000).toISOString();
    const createdProtected = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
      payload: {
        label: "Secret Audit Review",
        expiresAt: futureIso,
        password: "secret-canvas-pass",
      },
    });
    expect(createdProtected.statusCode).toBe(201);
    const share2 = createdProtected.json().share;
    expect(share2.isPasswordProtected).toBe(true);
    expect(share2.expiresAt).toBe(futureIso);
    expect(share2.token).not.toBe(share1.token);
    expect(JSON.stringify(share2)).not.toContain("secret-canvas-pass");

    // 3. Validation failures: short password, past expiry, conflicting expiry, foreign view
    const shortPass = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
      payload: { password: "12345" },
    });
    expect(shortPass.statusCode).toBe(400);

    const pastExpiry = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
      payload: { expiresAt: new Date(Date.now() - 60_000).toISOString() },
    });
    expect(pastExpiry.statusCode).toBe(400);

    const conflictingExpiry = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
      payload: { expiresInHours: 24, expiresAt: futureIso },
    });
    expect(conflictingExpiry.statusCode).toBe(400);

    const badView = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
      payload: { defaultViewId: "sdv_nonexistent" },
    });
    expect(badView.statusCode).toBe(400);

    // 4. Audit log contains created events and NEVER leaks raw tokens or plaintext passwords
    const auditText = fs.readFileSync(path.join(stateDir, "audit.jsonl"), "utf8");
    expect(auditText).toContain("sd.share.created");
    expect(auditText).not.toContain(share1.token);
    expect(auditText).not.toContain(share2.token);
    expect(auditText).not.toContain("secret-canvas-pass");
  });

  it("US1: enforces 50 active share limit per project and rejects creation in global read-only mode", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();
    const { projectId } = await createSampleProject(app);

    for (let i = 0; i < 50; i += 1) {
      const res = await fastify.inject({
        method: "POST",
        url: `/v1/system-design/projects/${projectId}/shares`,
        headers: AUTH,
        payload: { label: `Share ${i + 1}` },
      });
      expect(res.statusCode).toBe(201);
    }

    const overCap = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
      payload: { label: "Share 51" },
    });
    expect(overCap.statusCode).toBe(409);
    expect(overCap.json().error.code).toBe("share_limit_exceeded");

    // Global read-only mode rejects POST /shares with 403
    const readonlyApp = await buildSystemDesignApp({ stateDir: null, apiKey: KEY, readonly: true });
    apps.push(readonlyApp);
    const readonlyRes = await readonlyApp.getHttpAdapter().getInstance().inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
      payload: {},
    });
    expect(readonlyRes.statusCode).toBe(403);
    expect(readonlyRes.json().error.code).toBe("readonly_mode");
  });

  it("US2: serves unprotected active share as sanitized read-only canvas and denies invalid/expired tokens uniformly", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();
    const { projectId, views } = await createSampleProject(app);

    const created = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
      payload: { label: "Public Review", defaultViewId: views[0]!.id, expiresInHours: 24 },
    });
    const share = created.json().share;

    // Unauthenticated public read succeeds with sanitized model and diagnostics
    const publicRead = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/shared/${share.token}`,
    });
    expect(publicRead.statusCode).toBe(200);
    const body = publicRead.json();
    expect(body.ok).toBe(true);
    expect(body.access).toBe("granted");
    expect(body.share.id).toBe(share.id);
    expect(body.share.defaultViewId).toBe(views[0]!.id);
    expect(body.model.projectId).toBe(projectId);
    expect(body.model.name).toBe("Payments Platform");
    expect(body.model.elements).toHaveLength(2);
    expect(body.model.views).toHaveLength(views.length);
    expect("workspacePath" in body.model).toBe(false);
    expect(Array.isArray(body.diagnostics)).toBe(true);

    // Unauthenticated mutation attempts remain blocked (401)
    const mutationAttempt = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/model/batch`,
      payload: { expectedRevision: 2, operations: [] },
    });
    expect(mutationAttempt.statusCode).toBe(401);

    // Malformed & unknown tokens return identical uniform 404 share_unavailable
    const badToken = await fastify.inject({ method: "GET", url: "/v1/system-design/shared/not-a-valid-token" });
    const unknownToken = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/shared/${"a".repeat(43)}`,
    });
    expect(badToken.statusCode).toBe(404);
    expect(unknownToken.statusCode).toBe(404);
    expect(badToken.json()).toEqual(unknownToken.json());
    expect(badToken.json().error.code).toBe("share_unavailable");

    // Force-expire the share in SQLite and verify uniform 404
    const database = app.get<SdDatabase>(SD_DATABASE);
    database.db
      .update(sdCanvasShares)
      .set({ expiresAt: new Date(Date.now() - 1000).toISOString() })
      .where(eq(sdCanvasShares.id, share.id))
      .run();

    const expiredRead = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/shared/${share.token}`,
    });
    expect(expiredRead.statusCode).toBe(404);
    expect(expiredRead.json()).toEqual(unknownToken.json());
  });

  it("US2: enforces public read rate limiting with 429 and Retry-After", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const limiter = app.get<SdShareRateLimiter>(SdShareRateLimiter);
    limiter.configure({ publicReadMax: 2, publicReadWindowMs: 60_000 });
    const fastify = app.getHttpAdapter().getInstance();
    const { projectId } = await createSampleProject(app);

    const created = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
      payload: {},
    });
    const token = created.json().share.token as string;

    expect((await fastify.inject({ method: "GET", url: `/v1/system-design/shared/${token}` })).statusCode).toBe(200);
    expect((await fastify.inject({ method: "GET", url: `/v1/system-design/shared/${token}` })).statusCode).toBe(200);
    const third = await fastify.inject({ method: "GET", url: `/v1/system-design/shared/${token}` });
    expect(third.statusCode).toBe(429);
    expect(third.headers["retry-after"]).toBeDefined();
    expect(third.json().error.code).toBe("rate_limit_exceeded");
  });

  it("US3: gates password-protected shares with zero leakage, throttles failed attempts, and unlocks via viewer session", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();
    const { projectId } = await createSampleProject(app);

    const created = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
      payload: { label: "Confidential Design", password: "correct-horse-battery" },
    });
    const share = created.json().share;

    // 1. Initial GET without session returns password_required with ZERO metadata leakage
    const lockedRes = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/shared/${share.token}`,
    });
    expect(lockedRes.statusCode).toBe(200);
    expect(lockedRes.json()).toEqual({
      ok: true,
      access: "password_required",
      share: { isPasswordProtected: true },
    });
    expect(lockedRes.body).not.toContain("Payments Platform");
    expect(lockedRes.body).not.toContain("Confidential Design");

    // 2. Wrong password returns 401 and throttles after 5 failures
    for (let i = 0; i < 5; i += 1) {
      const wrong = await fastify.inject({
        method: "POST",
        url: `/v1/system-design/shared/${share.token}/unlock`,
        payload: { password: `wrong-pass-${i}` },
      });
      expect(wrong.statusCode).toBe(401);
      expect(wrong.json().error.code).toBe("invalid_share_password");
    }

    const throttled = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/shared/${share.token}/unlock`,
      payload: { password: "correct-horse-battery" },
    });
    expect(throttled.statusCode).toBe(429);
    expect(throttled.headers["retry-after"]).toBeDefined();
    expect(throttled.json().error.code).toBe("rate_limit_exceeded");

    // 3. Different IP (or reset limiter) unlocks with valid password and grants access via X-SD-Share-Session
    const limiter = app.get<SdShareRateLimiter>(SdShareRateLimiter);
    limiter.reset();

    const unlocked = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/shared/${share.token}/unlock`,
      payload: { password: "correct-horse-battery" },
    });
    expect(unlocked.statusCode).toBe(200);
    const { sessionToken, expiresAt } = unlocked.json();
    expect(sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Date.parse(expiresAt)).toBeGreaterThan(Date.now());

    const granted = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/shared/${share.token}`,
      headers: { "x-sd-share-session": sessionToken },
    });
    expect(granted.statusCode).toBe(200);
    expect(granted.json().access).toBe("granted");
    expect(granted.json().model.name).toBe("Payments Platform");

    // Invalid session token stays locked (password_required)
    const badSession = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/shared/${share.token}`,
      headers: { "x-sd-share-session": "b".repeat(43) },
    });
    expect(badSession.statusCode).toBe(200);
    expect(badSession.json().access).toBe("password_required");

    // Expired password-protected share returns uniform 404 immediately (no password prompt)
    const database = app.get<SdDatabase>(SD_DATABASE);
    database.db
      .update(sdCanvasShares)
      .set({ expiresAt: new Date(Date.now() - 1000).toISOString() })
      .where(eq(sdCanvasShares.id, share.id))
      .run();

    const expiredProtected = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/shared/${share.token}`,
      headers: { "x-sd-share-session": sessionToken },
    });
    expect(expiredProtected.statusCode).toBe(404);
    expect(expiredProtected.json().error.code).toBe("share_unavailable");
  });

  it("US4: lists project shares and immediately invalidates active links and unlocked viewer sessions on revoke", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();
    const { projectId } = await createSampleProject(app);

    const created = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
      payload: { label: "Revocable Protected Link", password: "revoke-me-123" },
    });
    const share = created.json().share;

    // Unlock to obtain active viewer session
    const unlockRes = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/shared/${share.token}/unlock`,
      payload: { password: "revoke-me-123" },
    });
    const sessionToken = unlockRes.json().sessionToken as string;

    // Verify list returns active share with token
    const listBefore = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
    });
    expect(listBefore.statusCode).toBe(200);
    expect(listBefore.json().shares).toHaveLength(1);
    expect(listBefore.json().shares[0].status).toBe("active");
    expect(listBefore.json().shares[0].token).toBe(share.token);

    // Revoke without confirm=true fails with 400
    const unconfirmed = await fastify.inject({
      method: "DELETE",
      url: `/v1/system-design/projects/${projectId}/shares/${share.id}`,
      headers: AUTH,
    });
    expect(unconfirmed.statusCode).toBe(400);
    expect(unconfirmed.json().error.code).toBe("confirmation_required");

    // Revoke with confirm=true succeeds, clears token, and invalidates unlocked session immediately
    const revoked = await fastify.inject({
      method: "DELETE",
      url: `/v1/system-design/projects/${projectId}/shares/${share.id}?confirm=true`,
      headers: AUTH,
    });
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json().share.status).toBe("revoked");
    expect(revoked.json().share.token).toBeNull();
    expect(revoked.json().share.revokedAt).not.toBeNull();

    // Unlocked session immediately fails closed with uniform 404
    const readAfterRevoke = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/shared/${share.token}`,
      headers: { "x-sd-share-session": sessionToken },
    });
    expect(readAfterRevoke.statusCode).toBe(404);
    expect(readAfterRevoke.json().error.code).toBe("share_unavailable");

    // Unlock attempt after revoke also returns uniform 404
    const unlockAfterRevoke = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/shared/${share.token}/unlock`,
      payload: { password: "revoke-me-123" },
    });
    expect(unlockAfterRevoke.statusCode).toBe(404);
    expect(unlockAfterRevoke.json().error.code).toBe("share_unavailable");

    // List now shows revoked status with token: null
    const listAfter = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${projectId}/shares`,
      headers: AUTH,
    });
    expect(listAfter.json().shares[0].status).toBe("revoked");
    expect(listAfter.json().shares[0].token).toBeNull();
  });
});
