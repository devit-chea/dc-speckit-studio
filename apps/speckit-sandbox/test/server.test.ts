import { SandboxSdk } from "@speckit-studio/sandbox-sdk";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Principal, TokenVerifier } from "../src/auth.js";
import { loadConfig } from "../src/config.js";
import { buildSandboxServer, type SandboxServer } from "../src/server.js";

const FAKE_SBX = path.resolve(import.meta.dirname, "../../../packages/sandbox-sdk/test/fixtures/fake-sbx.mjs");
const READ_TOKEN = "read-token";
const WRITE_TOKEN = "write-token";
const ADMIN_TOKEN = "admin-token";

const tmpDirs: string[] = [];
const servers: SandboxServer[] = [];

function makeServer(opts: { readonly?: boolean; failMode?: string; bin?: string } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "speckit-sandbox-test-"));
  tmpDirs.push(dir);
  const logPath = path.join(dir, "sbx.jsonl");
  const statePath = path.join(dir, "sbx.state.json");
  const sdk = new SandboxSdk({
    bin: opts.bin ?? FAKE_SBX,
    env: {
      ...process.env,
      FAKE_SBX_LOG: logPath,
      FAKE_SBX_STATE: statePath,
      ...(opts.failMode ? { FAKE_SBX_FAIL: opts.failMode } : {}),
    },
    runtimeCacheTtlMs: 0,
  });
  const verifier: TokenVerifier = {
    async verify(token): Promise<Principal | null> {
      const ro = Boolean(opts.readonly);
      if (token === READ_TOKEN) return { token, scope: "read", isServerReadonly: ro };
      if (token === WRITE_TOKEN) return { token, scope: "write", isServerReadonly: ro };
      if (token === ADMIN_TOKEN) return { token, scope: "admin", isServerReadonly: ro };
      return null;
    },
  };
  const srv = buildSandboxServer({
    config: loadConfig({}, { port: 0 }),
    verifier,
    sdk,
  });
  servers.push(srv);
  return { app: srv.app, logPath };
}

const hdrs = (token: string) => ({ authorization: `Bearer ${token}`, host: "127.0.0.1:8767" });

afterEach(async () => {
  for (const s of servers.splice(0)) await s.app.close();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("speckit-sandbox HTTP service", () => {
  it("should enforce loopback Host, Origin, bearer auth, and read/write/admin scopes", async () => {
    const { app } = makeServer();

    expect((await app.inject({ method: "GET", url: "/healthz", headers: { host: "evil.test:8767" } })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/healthz", headers: { host: "127.0.0.1:8767" } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/v1/sandbox/runtime", headers: { host: "127.0.0.1:8767" } })).statusCode).toBe(401);

    // Read token can read runtime & list, cannot create or prune
    expect((await app.inject({ method: "GET", url: "/v1/sandbox/runtime", headers: hdrs(READ_TOKEN) })).statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/sandbox/sandboxes",
          headers: hdrs(READ_TOKEN),
          payload: { name: "s1", kit: "claude", workspaces: ["/repo"] },
        })
      ).statusCode,
    ).toBe(403);

    // Write token cannot call admin-only prune or secret set
    expect(
      (await app.inject({ method: "POST", url: "/v1/sandbox/sandboxes/prune", headers: hdrs(WRITE_TOKEN), payload: { dryRun: true } }))
        .statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: "PUT", url: "/v1/sandbox/secrets/anthropic", headers: hdrs(WRITE_TOKEN), payload: { value: "x" } }))
        .statusCode,
    ).toBe(403);
  });

  it("should support sandbox CRUD, exec, ports, prune, policy, secrets (stdin-only), and settings", async () => {
    const { app, logPath } = makeServer();

    const createRes = await app.inject({
      method: "POST",
      url: "/v1/sandbox/sandboxes",
      headers: hdrs(WRITE_TOKEN),
      payload: { name: "work-1", kit: "claude", workspaces: ["/repo"], denyNetwork: ["ads.test"] },
    });
    expect(createRes.statusCode).toBe(201);

    const listRes = await app.inject({ method: "GET", url: "/v1/sandbox/sandboxes", headers: hdrs(READ_TOKEN) });
    expect(listRes.json().sandboxes).toHaveLength(1);

    const inspectRes = await app.inject({ method: "GET", url: "/v1/sandbox/sandboxes/work-1", headers: hdrs(READ_TOKEN) });
    expect(inspectRes.statusCode).toBe(200);
    expect(inspectRes.json().sandbox.raw.inspected).toBe(true);

    const execRes = await app.inject({
      method: "POST",
      url: "/v1/sandbox/sandboxes/work-1/exec",
      headers: hdrs(WRITE_TOKEN),
      payload: { command: [process.execPath, "-e", "process.stdout.write('hi-sbx')"] },
    });
    expect(execRes.statusCode).toBe(200);
    expect(execRes.json().stdout).toBe("hi-sbx");

    const pubRes = await app.inject({
      method: "POST",
      url: "/v1/sandbox/sandboxes/work-1/ports",
      headers: hdrs(WRITE_TOKEN),
      payload: { specs: ["3000:8080"] },
    });
    expect(pubRes.statusCode).toBe(200);
    expect(pubRes.json().ports[0].hostPort).toBe(3000);

    const policyRes = await app.inject({
      method: "POST",
      url: "/v1/sandbox/policy/network",
      headers: hdrs(WRITE_TOKEN),
      payload: { decision: "allow", resource: "localhost:8765", sandbox: "work-1" },
    });
    expect(policyRes.statusCode).toBe(201);

    const secretValue = "admin-super-secret-value-123";
    const setSecretRes = await app.inject({
      method: "PUT",
      url: "/v1/sandbox/secrets/anthropic",
      headers: hdrs(ADMIN_TOKEN),
      payload: { value: secretValue },
    });
    expect(setSecretRes.statusCode).toBe(200);
    expect(fs.readFileSync(logPath, "utf8")).not.toContain(secretValue);

    const patchSettingRes = await app.inject({
      method: "PATCH",
      url: "/v1/sandbox/settings/proxy",
      headers: hdrs(ADMIN_TOKEN),
      payload: { value: "http://proxy.local:3128" },
    });
    expect(patchSettingRes.statusCode).toBe(200);

    const stopRes = await app.inject({
      method: "POST",
      url: "/v1/sandbox/sandboxes/work-1/stop",
      headers: hdrs(WRITE_TOKEN),
    });
    expect(stopRes.statusCode).toBe(200);

    const pruneRes = await app.inject({
      method: "POST",
      url: "/v1/sandbox/sandboxes/prune",
      headers: hdrs(ADMIN_TOKEN),
      payload: { dryRun: false },
    });
    expect(pruneRes.statusCode).toBe(200);
    expect(pruneRes.json().removed).toEqual(["work-1"]);

    const harnessesRes = await app.inject({ method: "GET", url: "/v1/sandbox/harnesses", headers: hdrs(READ_TOKEN) });
    expect(harnessesRes.statusCode).toBe(200);
    expect(harnessesRes.json().harnesses.map((h: { id: string }) => h.id)).toEqual(
      expect.arrayContaining(["claude-code", "opencode", "agy"]),
    );

    await app.inject({
      method: "POST",
      url: "/v1/sandbox/sandboxes",
      headers: hdrs(WRITE_TOKEN),
      payload: { name: "app-registered", kit: "shell", workspaces: ["/repo"] },
    });
    await app.inject({
      method: "POST",
      url: "/v1/sandbox/sandboxes",
      headers: hdrs(WRITE_TOKEN),
      payload: { name: "app-orphan", kit: "shell", workspaces: ["/repo"] },
    });
    const reapRes = await app.inject({
      method: "POST",
      url: "/v1/sandbox/reap",
      headers: hdrs(ADMIN_TOKEN),
      payload: { prefix: "app-", registeredNames: ["app-registered"], liveNames: [] },
    });
    expect(reapRes.statusCode).toBe(200);
    expect(reapRes.json().report).toMatchObject({ removed: ["app-orphan"], stopped: ["app-registered"] });
  });

  it("should reject invalid sandbox names and map missing sbx binary to 409", async () => {
    const { app } = makeServer({ bin: "/nonexistent/sbx-bin" });

    const badName = await app.inject({
      method: "GET",
      url: "/v1/sandbox/sandboxes/--flag-injection",
      headers: hdrs(READ_TOKEN),
    });
    expect(badName.statusCode).toBe(400);

    const missingRes = await app.inject({ method: "GET", url: "/v1/sandbox/sandboxes", headers: hdrs(READ_TOKEN) });
    expect(missingRes.statusCode).toBe(409);
    expect(missingRes.json().error.code).toBe("sandbox_unavailable");
  });

  it("should allow mountless sandboxes and reject clone mode without workspaces", async () => {
    const { app } = makeServer();

    const mountlessRes = await app.inject({
      method: "POST",
      url: "/v1/sandbox/sandboxes",
      headers: hdrs(WRITE_TOKEN),
      payload: { name: "mountless-1", kit: "claude", workspaces: [] },
    });
    expect(mountlessRes.statusCode).toBe(201);

    const badCloneRes = await app.inject({
      method: "POST",
      url: "/v1/sandbox/sandboxes",
      headers: hdrs(WRITE_TOKEN),
      payload: { name: "bad-clone", kit: "claude", workspaces: [], clone: true },
    });
    expect(badCloneRes.statusCode).toBe(400);
  });
});
