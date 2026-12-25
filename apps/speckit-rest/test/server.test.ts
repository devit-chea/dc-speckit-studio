import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadConfig, type Config } from "../src/common/config.js";
import { COMMANDS } from "@speckit-studio/specify-cli";
import { buildApp, type App } from "../src/bootstrap.js";
import { KeyedMutex } from "../src/common/mutex.js";

const TOKEN = "t".repeat(48);
const FAKE = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");
const AUTH = { authorization: `Bearer ${TOKEN}`, host: "localhost" };

let tmp: string;
const apps: App[] = [];

async function makeApp(overrides: Partial<Config> = {}): Promise<App> {
  const config = loadConfig({}, { roots: [tmp], specifyBin: FAKE, port: 0, ...overrides });
  const app = await buildApp({ config, apiKeys: TOKEN });
  apps.push(app);
  return app;
}

const call = (app: App, method: string, url: string, payload?: unknown, headers: Record<string, string> = AUTH) =>
  app.inject({ method: method as "GET", url, headers, ...(payload !== undefined ? { payload: payload as object } : {}) });

async function waitJob(app: App, id: string, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const res = await call(app, "GET", `/v1/jobs/${id}`);
    const job = res.json().job;
    if (["succeeded", "failed", "cancelled", "timeout"].includes(job.status)) return job;
    if (Date.now() > end) throw new Error(`job ${id} stuck in ${job.status}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-srv-")));
  fs.mkdirSync(path.join(tmp, "alpha", ".specify"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "beta"), { recursive: true });
  fs.chmodSync(FAKE, 0o755);
});
afterEach(async () => {
  while (apps.length) await apps.pop()!.close();
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("security guard", () => {
  it("serves /healthz without a token but nothing else", async () => {
    const app = await makeApp();
    expect((await call(app, "GET", "/healthz", undefined, { host: "localhost" })).statusCode).toBe(200);
    const res = await call(app, "GET", "/v1/projects", undefined, { host: "localhost" });
    expect(res.statusCode).toBe(401);
    expect(res.headers["www-authenticate"]).toMatch(/Bearer/);
  });

  it("rejects a wrong token", async () => {
    const app = await makeApp();
    const res = await call(app, "GET", "/v1/projects", undefined, { host: "localhost", authorization: "Bearer nope" });
    expect(res.statusCode).toBe(401);
  });

  it("accepts non-localhost Host headers (cloud deployments) and rejects disallowed cross-origin requests", async () => {
    const app = await makeApp();
    expect((await call(app, "GET", "/healthz", undefined, { host: "api.example.com" })).statusCode).toBe(200);
    expect(
      (
        await call(app, "GET", "/v1/projects", undefined, {
          host: "api.example.com",
          authorization: `Bearer ${TOKEN}`,
          origin: "https://api.example.com",
        })
      ).statusCode,
    ).toBe(200);
    expect((await call(app, "GET", "/v1/projects", undefined, { ...AUTH, origin: "http://evil.example.com" })).statusCode).toBe(403);
  });

  it("allows an explicitly configured origin", async () => {
    const app = await makeApp({ allowedOrigins: ["http://localhost:5173"] });
    expect((await call(app, "GET", "/v1/projects", undefined, { ...AUTH, origin: "http://localhost:5173" })).statusCode).toBe(200);
  });

  it("allows binding to non-loopback addresses for cloud deployments", () => {
    const cfg = loadConfig({ SPECKIT_REST_HOST: "0.0.0.0" }, { roots: [tmp] });
    expect(cfg.host).toBe("0.0.0.0");
  });
});

describe("projects and routing", () => {
  it("defaults to zero roots and only lists directories containing a root .specify folder", async () => {
    const defaultCfg = loadConfig({});
    expect(defaultCfg.roots).toEqual([]);
    const emptyApp = await makeApp({ roots: [] });
    const emptyRes = await call(emptyApp, "GET", "/v1/projects");
    expect(emptyRes.statusCode).toBe(200);
    expect(emptyRes.json().projects).toEqual([]);

    const app = await makeApp();
    const res = await call(app, "GET", "/v1/projects");
    expect(res.statusCode).toBe(200);
    const list = res.json().projects as { id: string; initialized: boolean }[];
    expect(list.map((p) => [p.id, p.initialized])).toEqual([["alpha", true]]);
  });

  it("registers one route per registry command and a matching OpenAPI path", async () => {
    const app = await makeApp();
    const cmds = (await call(app, "GET", "/v1/commands")).json().commands as unknown[];
    expect(cmds).toHaveLength(COMMANDS.length);
    const doc = (await call(app, "GET", "/v1/openapi.json")).json();
    expect(doc.openapi).toBe("3.1.0");
    const ops = Object.values(doc.paths as Record<string, Record<string, unknown>>).flatMap((p) =>
      Object.keys(p).filter((m) => ["get", "post", "put", "delete"].includes(m)),
    );
    expect(ops.length).toBeGreaterThanOrEqual(COMMANDS.length);
  });

  it("404s unknown projects and traversal-looking ids", async () => {
    const app = await makeApp();
    expect((await call(app, "GET", "/v1/projects/nope/extensions")).statusCode).toBe(404);
    expect((await call(app, "GET", "/v1/projects/..%2F..%2Fetc/extensions")).statusCode).toBe(404);
    expect((await call(app, "GET", "/v1/projects/.git/extensions")).statusCode).toBe(404);
  });

  it("returns a JSON 404 for unknown routes", async () => {
    const app = await makeApp();
    const res = await call(app, "GET", "/v1/nothing");
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("not_found");
  });
});

describe("running commands", () => {
  it("runs in the project directory and wraps JSON output in the envelope", async () => {
    const app = await makeApp();
    const res = await call(app, "GET", "/v1/projects/alpha/extensions?all=true");
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ ok: true, format: "json", command: "extension list", exitCode: 0 });
    expect(body.argv).toEqual(["extension", "list", "--all", "--json"]);
    expect(body.data.cwd).toBe(path.join(tmp, "alpha"));
    expect(body.data.env.NO_COLOR).toBe("1");
  });

  it("returns text output (ANSI stripped) for commands without --json", async () => {
    const app = await makeApp();
    const res = await call(app, "GET", "/v1/projects/alpha/workflows/ansi");
    const body = res.json();
    expect(body.format).toBe("text");
    expect(body.stdout).toBe("red text");
    expect(body.stdout).not.toContain("\u001b");
  });

  it("maps CLI failures to 422 with the CLI's error message", async () => {
    const app = await makeApp();
    const res = await call(app, "GET", "/v1/projects/alpha/extensions/fail");
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ ok: false, exitCode: 1, error: { code: "command_failed", message: "boom" } });
  });

  it("maps 'not a project' to 409", async () => {
    const app = await makeApp();
    const res = await call(app, "GET", "/v1/projects/alpha/extensions/notproject");
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("not_a_project");
  });

  it("kills commands that exceed the timeout", async () => {
    const app = await makeApp({ timeoutMs: 300 });
    const res = await call(app, "GET", "/v1/projects/alpha/extensions/hang");
    expect(res.statusCode).toBe(504);
    expect(res.json().error.code).toBe("timeout");
    expect(res.json().stdout).toContain("started");
  });

  it("does not leak the server's own secrets to the child", async () => {
    process.env.SPECKIT_REST_TOKEN = "super-secret";
    try {
      const app = await makeApp();
      const res = await call(app, "GET", "/v1/projects/alpha/extensions/leakcheck");
      expect(res.json().data.env.hasRestToken).toBe(false);
    } finally {
      delete process.env.SPECKIT_REST_TOKEN;
    }
  });

  it("returns 400 for validation errors and malformed bodies", async () => {
    const app = await makeApp();
    expect((await call(app, "GET", "/v1/projects/alpha/extensions/--force")).statusCode).toBe(400);
    expect((await call(app, "POST", "/v1/projects/alpha/extensions/update", { nope: 1 })).statusCode).toBe(400);
    const bad = await app.inject({
      method: "POST",
      url: "/v1/projects/alpha/extensions/catalogs",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: "{not json",
    });
    expect(bad.statusCode).toBe(400);
  });
});

describe("safety switches", () => {
  it("requires confirm for destructive operations", async () => {
    const app = await makeApp();
    const no = await call(app, "DELETE", "/v1/projects/alpha/extensions/jira");
    expect(no.statusCode).toBe(428);
    expect(no.json().error.code).toBe("confirmation_required");
    const yes = await call(app, "DELETE", "/v1/projects/alpha/extensions/jira?confirm=true&keep_config=true");
    expect(yes.statusCode).toBe(200);
    expect(yes.json().argv).toEqual(["extension", "remove", "--keep-config", "--force", "--", "jira"]);
  });

  it("does not require confirm for a self-upgrade dry run, but does for a real one", async () => {
    const app = await makeApp();
    expect((await call(app, "POST", "/v1/self/upgrade", {})).statusCode).toBe(428);
    const dry = await call(app, "POST", "/v1/self/upgrade", { dry_run: true });
    expect(dry.statusCode).toBe(202);
    const job = await waitJob(app, dry.json().job.id);
    expect(job.status).toBe("succeeded");
    expect(job.result.argv).toContain("--dry-run");
  });

  it("read-only mode blocks everything that is not a read", async () => {
    const app = await makeApp({ readonly: true });
    expect((await call(app, "GET", "/v1/projects/alpha/extensions")).statusCode).toBe(200);
    const res = await call(app, "POST", "/v1/projects/alpha/extensions/update", {});
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("read_only_mode");
    expect((await call(app, "DELETE", "/v1/projects/alpha/extensions/x?confirm=true")).statusCode).toBe(403);
  });

  it("blocks trust options unless the server opts in", async () => {
    const app = await makeApp();
    const res = await call(app, "POST", "/v1/projects/alpha/integrations", { key: "claude", trust_integration: true });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("trust_disabled");
  });

  it("confines local paths to the roots", async () => {
    const app = await makeApp();
    const res = await call(app, "POST", "/v1/projects/alpha/extensions", { extension: "/etc", dev: true });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("path_not_allowed");
  });
});

describe("jobs", () => {
  it("runs long commands as jobs and exposes logs and results", async () => {
    const app = await makeApp();
    const res = await call(app, "POST", "/v1/projects/alpha/workflows/runs", { source: "wf", input: { a: 1 } });
    expect(res.statusCode).toBe(202);
    expect(res.headers.location).toMatch(/^\/v1\/jobs\//);
    const job = await waitJob(app, res.json().job.id);
    expect(job.status).toBe("succeeded");
    expect(job.result.data.argv).toContain("--input=a=1");
    expect(job.log).toContain("step 1");
  });

  it("allows forcing any command to run async", async () => {
    const app = await makeApp();
    const res = await call(app, "GET", "/v1/projects/alpha/extensions?async=true");
    expect(res.statusCode).toBe(202);
    expect((await waitJob(app, res.json().job.id)).status).toBe("succeeded");
  });

  it("cancels a running job and kills the process", async () => {
    const app = await makeApp();
    const res = await call(app, "POST", "/v1/projects/alpha/extensions/update", { extension: "hang" });
    const id = res.json().job.id as string;
    await new Promise((r) => setTimeout(r, 300));
    expect((await call(app, "DELETE", `/v1/jobs/${id}`)).statusCode).toBe(202);
    const job = await waitJob(app, id);
    expect(job.status).toBe("cancelled");
  });

  it("serialises mutating commands per project", async () => {
    const app = await makeApp();
    const mk = () => call(app, "POST", "/v1/projects/alpha/extensions/update", { extension: "slow" });
    const [a, b] = await Promise.all([mk(), mk()]);
    const [ja, jb] = [await waitJob(app, a.json().job.id), await waitJob(app, b.json().job.id)];
    const t = (j: { result: { stdout: string } }, w: string) => Number(new RegExp(`${w} (\\d+)`).exec(j.result.stdout)![1]);
    const [first, second] = t(ja, "start") <= t(jb, "start") ? [ja, jb] : [jb, ja];
    expect(t(second, "start")).toBeGreaterThanOrEqual(t(first, "end"));
  });

  it("404s unknown jobs and streams events for a finished job", async () => {
    const app = await makeApp();
    expect((await call(app, "GET", "/v1/jobs/nope")).statusCode).toBe(404);
    const res = await call(app, "POST", "/v1/projects/alpha/workflows/runs", { source: "wf" });
    const id = res.json().job.id as string;
    await waitJob(app, id);
    const sse = await call(app, "GET", `/v1/jobs/${id}/events`);
    expect(sse.headers["content-type"]).toBe("text/event-stream");
    expect(sse.body).toContain("event: done");
  });
});

describe("live event stream", () => {
  it("streams status, log and done events while a job runs", async () => {
    const app = await makeApp();
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const headers = { authorization: `Bearer ${TOKEN}` };

    const start = await fetch(`${base}/v1/projects/alpha/extensions/update`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ extension: "slow" }),
    });
    expect(start.status).toBe(202);
    const id = ((await start.json()) as { job: { id: string } }).job.id;

    const res = await fetch(`${base}/v1/jobs/${id}/events`, { headers });
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    const text = await res.text(); // the server ends the stream after "done"
    const events = [...text.matchAll(/^event: (\w+)$/gm)].map((m) => m[1]);
    expect(events).toContain("log");
    expect(events.at(-1)).toBe("done");
    expect(text).toContain("start ");
    expect(text).toContain('"status":"succeeded"');
  });
});

describe("no default init / validated path registration only", () => {
  it("disables POST /v1/projects (init) and requires adding an existing .specify path", async () => {
    const app = await makeApp({ roots: [] });
    expect((await call(app, "POST", "/v1/projects", { name: "newproj" })).statusCode).toBe(404);
    expect((await call(app, "GET", "/v1/projects")).json().projects).toEqual([]);

    // Rejects directory without .specify at root
    const bad = await call(app, "POST", "/v1/projects/register", { path: path.join(tmp, "beta") });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.code).toBe("missing_specify_dir");

    // Accepts directory with .specify at root
    const ok = await call(app, "POST", "/v1/projects/register", { path: path.join(tmp, "alpha") });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().project.id).toBe("alpha");
    expect((await call(app, "GET", "/v1/projects/alpha/extensions")).statusCode).toBe(200);
  });
});

describe("KeyedMutex", () => {
  it("runs same-key tasks in order and different keys in parallel", async () => {
    const m = new KeyedMutex();
    const order: string[] = [];
    const task = (label: string, ms: number) => async () => {
      order.push(`${label}:start`);
      await new Promise((r) => setTimeout(r, ms));
      order.push(`${label}:end`);
    };
    await Promise.all([m.run("a", task("a1", 40)), m.run("a", task("a2", 5)), m.run("b", task("b1", 5))]);
    expect(order.indexOf("a1:end")).toBeLessThan(order.indexOf("a2:start"));
    expect(order.indexOf("b1:start")).toBeLessThan(order.indexOf("a1:end"));
    expect(m.activeKeys).toBe(0);
  });

  it("keeps running after a failed task", async () => {
    const m = new KeyedMutex();
    await expect(m.run("k", async () => Promise.reject(new Error("x")))).rejects.toThrow("x");
    await expect(m.run("k", async () => 42)).resolves.toBe(42);
  });
});
