import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/common/config.js";
import { SbxCli } from "@speckit-studio/sandbox-sdk";
import { buildApp, type App } from "../src/bootstrap.js";

const ADMIN = "a".repeat(48);
const FAKE_SPECIFY = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");
const FAKE_SBX = path.resolve(import.meta.dirname, "fixtures", "fake-sbx.mjs");
const hdrs = { authorization: `Bearer ${ADMIN}`, host: "localhost" };

let tmp: string;
let root1: string;
let projDir: string;
let telemetryPath: string;
let sbxLog: string;
let sbxState: string;
const apps: App[] = [];

async function makeApp(sbxOpts: { bin?: string; fail?: string; policy?: string } = {}): Promise<App> {
  const env = {
    ...process.env,
    FAKE_SBX_LOG: sbxLog,
    FAKE_SBX_STATE: sbxState,
    ...(sbxOpts.fail ? { FAKE_SBX_FAIL: sbxOpts.fail } : {}),
    ...(sbxOpts.policy ? { FAKE_SBX_POLICY: sbxOpts.policy } : {}),
  };
  const sbxCli = new SbxCli({ bin: sbxOpts.bin ?? FAKE_SBX, env });
  const config = loadConfig({}, { roots: [root1], specifyBin: FAKE_SPECIFY, port: 0, telemetryLog: telemetryPath });
  const app = await buildApp({ config, apiKeys: ADMIN, specifyVersion: "1.4.6", sbxCli });
  apps.push(app);
  return app;
}

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-sbx-jobs-")));
  root1 = path.join(tmp, "root1");
  projDir = path.join(root1, "demo");
  telemetryPath = path.join(tmp, "telemetry.jsonl");
  sbxLog = path.join(tmp, "sbx.jsonl");
  sbxState = path.join(tmp, "sbx-state.json");
  fs.mkdirSync(path.join(projDir, ".specify"), { recursive: true });
  // Create a package.json with a quick node test script so detectVerifyTargets finds `test`
  fs.writeFileSync(
    path.join(projDir, "package.json"),
    JSON.stringify({ name: "demo", scripts: { test: "node -e \"console.log('verify-ok')\"" } }),
  );
});

afterEach(async () => {
  for (const a of apps.splice(0)) await a.close();
  for (const f of [telemetryPath, sbxLog, sbxState]) if (fs.existsSync(f)) fs.unlinkSync(f);
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("Sandboxed verify & workflow jobs + telemetry log (US5, T076, T077)", () => {
  it("should run verify unsandboxed by default and record sandboxed: false in job and telemetry log", async () => {
    const app = await makeApp();
    const res = await app.inject({
      method: "POST",
      url: "/v1/projects/demo/verify/test",
      headers: hdrs,
      payload: { sync: true },
    });
    expect(res.statusCode).toBe(200);
    expect(fs.existsSync(sbxLog)).toBe(false);

    const entries = fs
      .readFileSync(telemetryPath, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    const verifyEntry = entries.find((e) => e.url === "/v1/projects/demo/verify/test");
    expect(verifyEntry?.sandboxed).toBe(false);
  });

  it("should run verify inside SandboxExecutor when isJobsSandboxed is on, recording Job.sandboxed/sandboxName and telemetry entry", async () => {
    const app = await makeApp();
    await app.inject({
      method: "PATCH",
      url: "/v1/projects/demo/settings",
      headers: hdrs,
      payload: { sandbox: { isJobsSandboxed: true, denyNetwork: ["evil.example"] } },
    });

    const asyncRes = await app.inject({
      method: "POST",
      url: "/v1/projects/demo/verify/test",
      headers: hdrs,
      payload: {},
    });
    expect(asyncRes.statusCode).toBe(202);
    const job = asyncRes.json().job;
    expect(job.sandboxed).toBe(true);
    expect(job.sandboxName).toMatch(/^speckit-job-[0-9a-f]{12}$/);

    // Wait for job completion
    const deadline = Date.now() + 5_000;
    let finalJob = job;
    while (Date.now() < deadline && !["succeeded", "failed"].includes(finalJob.status)) {
      await new Promise((r) => setTimeout(r, 30));
      finalJob = (await app.inject({ method: "GET", url: `/v1/jobs/${job.id}`, headers: hdrs })).json().job;
    }
    expect(finalJob.status).toBe("succeeded");
    expect(fs.existsSync(sbxLog)).toBe(true);
    expect(fs.readFileSync(sbxLog, "utf8")).toContain("evil.example");

    const entries = fs
      .readFileSync(telemetryPath, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    const verifyEntry = entries.find((e) => e.url === "/v1/projects/demo/verify/test");
    expect(verifyEntry).toMatchObject({
      sandboxed: true,
      sandboxMode: "shared",
      sandboxPolicy: { globalPreset: "allow-all", denyNetwork: ["evil.example"] },
    });
  });

  it("FR-022: should fail with 409 sandbox_unavailable when sbx is missing, logged out, or policy uninitialized, and fail workflow runs per Spike S9", async () => {
    for (const bad of [
      { bin: "/nonexistent/sbx-missing" },
      { fail: "login" },
      { policy: "uninitialized" },
    ]) {
      const app = await makeApp(bad);
      await app.inject({
        method: "PATCH",
        url: "/v1/projects/demo/settings",
        headers: hdrs,
        payload: { sandbox: { isJobsSandboxed: true } },
      });
      const res = await app.inject({
        method: "POST",
        url: "/v1/projects/demo/verify/test",
        headers: hdrs,
        payload: { sync: true },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe("sandbox_unavailable");
    }

    // SDD workflow dispatch with isJobsSandboxed=true fails with 409 sandbox_unavailable (Spike S9)
    const app = await makeApp();
    await app.inject({
      method: "PATCH",
      url: "/v1/projects/demo/settings",
      headers: hdrs,
      payload: { sandbox: { isJobsSandboxed: true } },
    });
    const wf = await app.inject({
      method: "POST",
      url: "/v1/projects/demo/sdd/specify",
      headers: hdrs,
      payload: { args: "add healthz" },
    });
    expect(wf.statusCode).toBe(409);
    expect(wf.json().error.code).toBe("sandbox_unavailable");
  });
});
