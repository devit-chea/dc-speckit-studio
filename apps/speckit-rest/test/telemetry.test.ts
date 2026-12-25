import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SbxCli } from "@speckit-studio/sandbox-sdk";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildApp, type App } from "../src/bootstrap.js";
import { loadConfig } from "../src/common/config.js";
import { TelemetryService } from "../src/modules/telemetry/telemetry.service.js";

const ADMIN = "a".repeat(48);
const FAKE_SPECIFY = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");
const FAKE_SBX = path.resolve(import.meta.dirname, "fixtures", "fake-sbx.mjs");
const hdrs = { authorization: `Bearer ${ADMIN}`, host: "localhost" };

let tmp: string;
let root1: string;
let telemetryPath: string;
const apps: App[] = [];

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-telemetry-")));
  root1 = path.join(tmp, "root1");
  telemetryPath = path.join(tmp, "telemetry.jsonl");
  for (const name of ["demo", "plain"]) {
    const projDir = path.join(root1, name);
    fs.mkdirSync(path.join(projDir, ".specify"), { recursive: true });
    fs.writeFileSync(
      path.join(projDir, "package.json"),
      JSON.stringify({ name, scripts: { test: "node -e \"setTimeout(() => {}, 40)\"" } }),
    );
  }
});

afterEach(async () => {
  for (const a of apps.splice(0)) await a.close();
  if (fs.existsSync(telemetryPath)) fs.unlinkSync(telemetryPath);
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function readEntries(): Record<string, unknown>[] {
  return fs
    .readFileSync(telemetryPath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

describe("Telemetry logging for sandboxed jobs, concurrency, and errors", () => {
  it("should log sandboxed: true|false on job-starting requests with API-key identity", async () => {
    const sbxCli = new SbxCli({ bin: FAKE_SBX, env: { ...process.env, FAKE_SBX_STATE: path.join(tmp, "s.json") } });
    const config = loadConfig({}, { roots: [root1], specifyBin: FAKE_SPECIFY, port: 0, telemetryLog: telemetryPath });
    const app = await buildApp({ config, apiKeys: ADMIN, specifyVersion: "1.4.6", sbxCli });
    apps.push(app);

    // Unsandboxed verify job
    await app.inject({ method: "POST", url: "/v1/projects/demo/verify/test", headers: hdrs, payload: { sync: true } });

    // Enable sandbox jobs and run again
    await app.inject({
      method: "PATCH",
      url: "/v1/projects/demo/settings",
      headers: hdrs,
      payload: { sandbox: { isJobsSandboxed: true } },
    });
    await app.inject({ method: "POST", url: "/v1/projects/demo/verify/test", headers: hdrs, payload: { sync: true } });

    const entries = readEntries();
    const verifyEntries = entries.filter((e) => e.url === "/v1/projects/demo/verify/test");
    expect(verifyEntries.map((e) => e.sandboxed)).toEqual([false, true]);
    expect(verifyEntries.every((e) => e.keyName === "default" && typeof e.keyId === "string")).toBe(true);
  });

  it("should isolate dynamic telemetry metadata across concurrent overlapping requests", async () => {
    const sbxCli = new SbxCli({ bin: FAKE_SBX, env: { ...process.env, FAKE_SBX_STATE: path.join(tmp, "s-conc.json") } });
    const config = loadConfig({}, { roots: [root1], specifyBin: FAKE_SPECIFY, port: 0, telemetryLog: telemetryPath });
    const app = await buildApp({ config, apiKeys: ADMIN, specifyVersion: "1.4.6", sbxCli });
    apps.push(app);

    // Enable sandbox ONLY on "demo"; leave "plain" unsandboxed
    await app.inject({
      method: "PATCH",
      url: "/v1/projects/demo/settings",
      headers: hdrs,
      payload: { sandbox: { isJobsSandboxed: true, denyNetwork: ["blocked.example"] } },
    });

    // Fire overlapping async requests simultaneously
    const [sandboxedRes, plainRes] = await Promise.all([
      app.inject({ method: "POST", url: "/v1/projects/demo/verify/test", headers: hdrs, payload: { sync: true } }),
      app.inject({ method: "POST", url: "/v1/projects/plain/verify/test", headers: hdrs, payload: { sync: true } }),
    ]);
    expect(sandboxedRes.statusCode).toBe(200);
    expect(plainRes.statusCode).toBe(200);

    const entries = readEntries();
    const demoEntry = entries.find((e) => e.url === "/v1/projects/demo/verify/test");
    const plainEntry = entries.find((e) => e.url === "/v1/projects/plain/verify/test");
    expect(demoEntry).toMatchObject({ project: "demo", sandboxed: true, sandboxMode: "shared" });
    expect(plainEntry).toMatchObject({ project: "plain", sandboxed: false });
    expect(plainEntry?.sandboxMode).toBeUndefined();
    expect(plainEntry?.sandboxPolicy).toBeUndefined();
  });

  it("should write exactly one telemetry entry with attached metadata when a handler throws after setMeta()", async () => {
    const config = loadConfig({}, { roots: [root1], specifyBin: FAKE_SPECIFY, port: 0, telemetryLog: telemetryPath });
    const app = await buildApp({ config, apiKeys: ADMIN, specifyVersion: "1.4.6" });
    apps.push(app);

    await app.inject({
      method: "PATCH",
      url: "/v1/projects/demo/settings",
      headers: hdrs,
      payload: { sandbox: { isJobsSandboxed: true } },
    });

    // SDD dispatch sets { sandboxed: true } and then throws 409 sandbox_unavailable
    const res = await app.inject({
      method: "POST",
      url: "/v1/projects/demo/sdd/specify",
      headers: hdrs,
      payload: { args: "test" },
    });
    expect(res.statusCode).toBe(409);

    const sddEntries = readEntries().filter((e) => e.url === "/v1/projects/demo/sdd/specify");
    expect(sddEntries).toHaveLength(1);
    expect(sddEntries[0]).toMatchObject({ status: 409, project: "demo", sandboxed: true });
  });

  it("should treat TelemetryService.setMeta() outside an HTTP request context as a safe no-op", async () => {
    const config = loadConfig({}, { roots: [root1], specifyBin: FAKE_SPECIFY, port: 0, telemetryLog: telemetryPath });
    const app = await buildApp({ config, apiKeys: ADMIN, specifyVersion: "1.4.6" });
    apps.push(app);

    const telemetry = app.get(TelemetryService);
    expect(() => telemetry.setMeta({ action: "unit_test_noop", sandboxed: false })).not.toThrow();
  });
});
