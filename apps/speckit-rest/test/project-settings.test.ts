import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/common/config.js";
import { ProjectRegistry } from "../src/modules/projects/project-registry.service.js";
import { buildApp, type App } from "../src/bootstrap.js";

const ADMIN = "a".repeat(48);
const WRITER = "w".repeat(48);
const READER = "r".repeat(48);
const FAKE = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");
const headers = (t = WRITER) => ({ authorization: `Bearer ${t}`, host: "localhost" });

let tmp: string;
let root1: string;
let regDir: string;
let stateDir: string;
const apps: App[] = [];

async function makeApp(): Promise<App> {
  const config = loadConfig({}, { roots: [root1], specifyBin: FAKE, port: 0, stateDir });
  const app = await buildApp({
    config,
    apiKeys: [
      { name: "default", key: ADMIN },
      { name: "reader", key: READER },
      { name: "writer", key: WRITER },
    ],
    specifyVersion: "1.4.6",
  });
  apps.push(app);
  return app;
}

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-settings-")));
  root1 = path.join(tmp, "root1");
  regDir = path.join(tmp, "external-proj");
  stateDir = path.join(tmp, "state");
  fs.mkdirSync(path.join(root1, "proj-a", ".specify"), { recursive: true });
  fs.mkdirSync(path.join(regDir, ".specify"), { recursive: true });
});

afterEach(async () => {
  for (const a of apps.splice(0)) await a.close();
  fs.rmSync(stateDir, { recursive: true, force: true });
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("Project sandbox settings (GET/PATCH /v1/projects/:projectId/settings)", () => {
  it("should return defaults when nothing is stored", async () => {
    const app = await makeApp();
    const res = await app.inject({ method: "GET", url: "/v1/projects/proj-a/settings", headers: headers(READER) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ok: true,
      settings: {
        sandbox: {
          isDefaultEnabled: false,
          defaultMode: "shared",
          denyNetwork: [],
          isJobsSandboxed: false,
        },
      },
    });
  });

  it("should persist partial PATCH updates atomically, deduplicate denyNetwork, and survive reload", async () => {
    const app = await makeApp();
    const res = await app.inject({
      method: "PATCH",
      url: "/v1/projects/proj-a/settings",
      headers: headers(WRITER),
      payload: {
        sandbox: {
          isDefaultEnabled: true,
          defaultMode: "clone",
          denyNetwork: ["example.com", "*.evil.org:443", "example.com"],
          isJobsSandboxed: true,
        },
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().settings.sandbox).toEqual({
      isDefaultEnabled: true,
      defaultMode: "clone",
      denyNetwork: ["example.com", "*.evil.org:443"],
      isJobsSandboxed: true,
    });
    await app.close();
    apps.pop();

    // Reload from stateDir and verify persistence
    const app2 = await makeApp();
    const get2 = await app2.inject({ method: "GET", url: "/v1/projects/proj-a/settings", headers: headers(READER) });
    expect(get2.json().settings.sandbox).toEqual({
      isDefaultEnabled: true,
      defaultMode: "clone",
      denyNetwork: ["example.com", "*.evil.org:443"],
      isJobsSandboxed: true,
    });
  });

  it("should reject unknown fields and invalid values with 400 invalid_input", async () => {
    const app = await makeApp();
    const bads = [
      { unknownTop: true },
      { sandbox: { extra: 1 } },
      { sandbox: { isDefaultEnabled: "yes" } },
      { sandbox: { defaultMode: "invalid" } },
      { sandbox: { isJobsSandboxed: 1 } },
      { sandbox: { denyNetwork: ["https://bad-scheme.com"] } },
      { sandbox: { denyNetwork: ["bad host with spaces"] } },
      { sandbox: { denyNetwork: Array.from({ length: 51 }, (_, i) => `h${i}.example.com`) } },
    ];
    for (const payload of bads) {
      const res = await app.inject({
        method: "PATCH",
        url: "/v1/projects/proj-a/settings",
        headers: headers(WRITER),
        payload,
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe("invalid_input");
    }
  });

  it("should allow PATCH with any valid API key and refuse PATCH in readonly mode (403)", async () => {
    const app = await makeApp();
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: "/v1/projects/proj-a/settings",
          headers: headers(READER),
          payload: { sandbox: { isDefaultEnabled: true } },
        })
      ).statusCode,
    ).toBe(200);

    const roConfig = loadConfig({}, { roots: [root1], specifyBin: FAKE, port: 0, stateDir, readonly: true });
    const roApp = await buildApp({ config: roConfig, apiKeys: WRITER, specifyVersion: "1.4.6" });
    apps.push(roApp);

    const denied = await roApp.inject({
      method: "PATCH",
      url: "/v1/projects/proj-a/settings",
      headers: headers(WRITER),
      payload: { sandbox: { isDefaultEnabled: true } },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe("read_only_mode");
  });

  it("should load older projects.json without settings field", async () => {
    fs.mkdirSync(stateDir, { recursive: true });
    const persistFile = path.join(stateDir, "projects.json");
    fs.writeFileSync(persistFile, JSON.stringify([{ id: "legacy-proj", path: regDir }]));
    const registry = new ProjectRegistry([root1], persistFile);
    const list = await registry.list();
    expect(list.some((p) => p.id === "legacy-proj")).toBe(true);
    expect(registry.getSettings("legacy-proj")).toBeUndefined();
  });
});
