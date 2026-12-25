import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  checkSpecifyVersion,
  isVersionAtLeast,
  parseKeyValueBlocks,
  parseRichTable,
  parseTextOutput,
} from "@speckit-studio/specify-cli";
import { loadConfig, type Config } from "../src/common/config.js";
import { deriveApiKeyId } from "../src/modules/auth/auth.helpers.js";
import { JobStore } from "../src/modules/jobs/job-store.service.js";
import { buildApp, type App } from "../src/bootstrap.js";

const ADMIN = "a".repeat(48);
const WRITER = "w".repeat(48);
const READER = "r".repeat(48);
const FAKE = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");
const auth = (t = ADMIN) => ({ authorization: `Bearer ${t}`, host: "localhost" });

let tmp: string;
let root1: string;
let root2: string;
let stateDir: string;
let telemetryPath: string;
const apps: App[] = [];

async function makeApp(overrides: Partial<Config> = {}, extra: Partial<Parameters<typeof buildApp>[0]> = {}): Promise<App> {
  const config = loadConfig({}, { roots: [root1, root2], specifyBin: FAKE, port: 0, ...overrides });
  const app = await buildApp({
    config,
    apiKeys: [
      { name: "default", key: ADMIN },
      { name: "reader", key: READER },
      { name: "writer", key: WRITER },
    ],
    specifyVersion: "1.4.6",
    ...extra,
  });
  apps.push(app);
  return app;
}

const call = (app: App, method: string, url: string, payload?: unknown, token = ADMIN) =>
  app.inject({ method: method as "GET", url, headers: auth(token), ...(payload !== undefined ? { payload: payload as object } : {}) });

async function waitJob(app: App, id: string, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const job = (await call(app, "GET", `/v1/jobs/${id}`)).json().job;
    if (["succeeded", "failed", "cancelled", "timeout", "interrupted"].includes(job.status)) return job;
    if (Date.now() > end) throw new Error(`job ${id} stuck in ${job.status}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-adv-")));
  root1 = path.join(tmp, "root1");
  root2 = path.join(tmp, "root2");
  stateDir = path.join(tmp, "state");
  telemetryPath = path.join(tmp, "telemetry.jsonl");
  fs.mkdirSync(root1, { recursive: true });
  fs.mkdirSync(root2, { recursive: true });

  const proj = path.join(root1, "app");
  fs.mkdirSync(path.join(proj, ".specify", "extensions", "jira"), { recursive: true });
  fs.mkdirSync(path.join(proj, ".specify", "scripts", "bash"), { recursive: true });
  fs.mkdirSync(path.join(proj, "specs", "001-auth"), { recursive: true });
  fs.writeFileSync(path.join(proj, ".specify", "init-options.json"), JSON.stringify({ integration: "claude" }));
  fs.writeFileSync(path.join(proj, ".specify", "extensions.yml"), "hooks:\n  after_tasks: []\n");
  fs.writeFileSync(path.join(proj, ".specify", "extensions", "jira", "jira-config.template.yml"), "project: DEMO\n");
  fs.writeFileSync(
    path.join(proj, ".specify", "scripts", "bash", "resolve-template.sh"),
    `#!/usr/bin/env bash\nprintf '{"template":"%s","path":".specify/templates/%s.md"}\\n' "$1" "$1"\n`,
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(proj, "package.json"),
    JSON.stringify({ name: "app", scripts: { test: "node -e \"console.log('tests-ok')\"", lint: "node -e \"console.log('lint-ok')\"" } }),
  );

  fs.chmodSync(FAKE, 0o755);
});

afterEach(async () => {
  while (apps.length) await apps.pop()!.close();
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("live streaming & multi-turn SDD sessions", () => {
  it("streams live output when stream=true (omits capture and --json)", async () => {
    const app = await makeApp();
    const res = await call(app, "POST", "/v1/projects/app/sdd/specify", {
      args: "Stream this",
      stream: true,
    });
    expect(res.statusCode).toBe(202);
    const job = await waitJob(app, res.json().job.id);
    expect(job.status).toBe("succeeded");
    expect(job.result.argv).not.toContain("--json");
    expect(job.log).toContain("step 1");
  });

  it("creates, replies to, persists, and deletes multi-turn SDD sessions", async () => {
    const app1 = await makeApp({ stateDir });
    const created = await call(app1, "POST", "/v1/projects/app/sdd/sessions", {
      command: "speckit.clarify",
      message: "Clarify auth requirements",
      feature: "001-auth",
      sync: true,
    });
    expect(created.statusCode).toBe(201);
    const sessionId = created.json().session.id as string;
    expect(created.json().session.turns).toHaveLength(2);

    const replied = await call(app1, "POST", `/v1/projects/app/sdd/sessions/${sessionId}/reply`, {
      message: "Use OAuth2 with PKCE",
      sync: true,
    });
    expect(replied.statusCode).toBe(200);
    expect(replied.json().session.turns).toHaveLength(4);
    expect(replied.json().data.argv.join(" ")).toContain("Use OAuth2 with PKCE");
    await app1.close();
    apps.pop();

    // New app instance loads persisted session from stateDir
    const app2 = await makeApp({ stateDir });
    const fetched = await call(app2, "GET", `/v1/projects/app/sdd/sessions/${sessionId}`);
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json().session.turns).toHaveLength(4);

    const del = await call(app2, "DELETE", `/v1/projects/app/sdd/sessions/${sessionId}`);
    expect(del.statusCode).toBe(200);
    expect((await call(app2, "GET", `/v1/projects/app/sdd/sessions/${sessionId}`)).statusCode).toBe(404);
  });

  it("resolves templates via resolve-template helper script", async () => {
    const app = await makeApp();
    const res = await call(app, "GET", "/v1/projects/app/sdd/templates/spec-template");
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({ template: "spec-template", path: ".specify/templates/spec-template.md" });
  });
});

describe("bugs, assessments, and project/extension/hook config workspaces", () => {
  it("manages bug and assessment files, enforces no-symlink safety, and dispatches stage commands", async () => {
    const app = await makeApp();
    const putBug = await call(app, "PUT", "/v1/projects/app/bugs/login-500/files/assessment.md", {
      content: "# Bug: login 500\n",
    });
    expect(putBug.statusCode).toBe(200);
    const bugs = (await call(app, "GET", "/v1/projects/app/bugs")).json().bugs;
    expect(bugs[0]).toMatchObject({ slug: "login-500", stages: { assessed: true, fixed: false, tested: false } });

    const dispBug = await call(app, "POST", "/v1/projects/app/bugs/login-500/fix", { args: "add null check", sync: true });
    expect(dispBug.statusCode).toBe(200);
    expect(dispBug.json().data.workflowYaml).toContain('command: "speckit.bug.fix"');
    expect(dispBug.json().data.argv).toContain("--input=args=slug=login-500 add null check");

    const putAssess = await call(app, "PUT", "/v1/projects/app/assessments/ai-search/files/intake.md", {
      content: "# Idea: AI Search\n",
    });
    expect(putAssess.statusCode).toBe(200);
    const listA = (await call(app, "GET", "/v1/projects/app/assessments")).json().assessments;
    expect(listA[0]).toMatchObject({ slug: "ai-search", stages: { intake: true, decided: false } });

    const dispAssess = await call(app, "POST", "/v1/projects/app/assessments/ai-search/define", { sync: true });
    expect(dispAssess.statusCode).toBe(200);
    expect(dispAssess.json().data.workflowYaml).toContain('command: "speckit.assess.define"');

    // Symlink escape inside .specify/bugs is rejected
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "skr-sym-"));
    fs.symlinkSync(outside, path.join(root1, "app", ".specify", "bugs", "evil"));
    try {
      const esc = await call(app, "GET", "/v1/projects/app/bugs/evil/files/secret.txt");
      expect(esc.statusCode).toBe(403);
    } finally {
      fs.rmSync(path.join(root1, "app", ".specify", "bugs", "evil"), { force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it("reads and updates project, hooks, and extension configs", async () => {
    const app = await makeApp();
    const p = (await call(app, "GET", "/v1/projects/app/config/project")).json();
    expect(p.initOptions).toEqual({ integration: "claude" });

    expect((await call(app, "PUT", "/v1/projects/app/config/hooks", { content: "hooks:\n  after_plan: []\n" })).statusCode).toBe(200);
    expect((await call(app, "GET", "/v1/projects/app/config/hooks")).json().content).toContain("after_plan");

    const extBefore = (await call(app, "GET", "/v1/projects/app/config/extensions/jira")).json();
    expect(extBefore.template).toContain("DEMO");
    expect((await call(app, "PUT", "/v1/projects/app/config/extensions/jira", { content: "project: PROD\n" })).statusCode).toBe(200);
    expect((await call(app, "GET", "/v1/projects/app/config/extensions/jira")).json().content).toContain("PROD");
  });
});

describe("project verification runner", () => {
  it("auto-detects and runs safe verification targets", async () => {
    const app = await makeApp();
    const list = (await call(app, "GET", "/v1/projects/app/verify/targets")).json().targets;
    expect(list.map((t: { name: string }) => t.name)).toEqual(["test", "lint"]);

    const run = await call(app, "POST", "/v1/projects/app/verify/test", { sync: true });
    expect(run.statusCode).toBe(200);
    expect(run.json().stdout).toContain("tests-ok");

    expect((await call(app, "POST", "/v1/projects/app/verify/nope", { sync: true })).statusCode).toBe(404);
  });
});

describe("API keys, telemetry log, rate limit, persistent jobs, multi-root init, docs, MCP & version check", () => {
  it("authenticates multiple configured API keys uniformly without scopes", async () => {
    const app = await makeApp();
    expect((await call(app, "GET", "/v1/server", undefined, READER)).json().auth).toEqual({
      keyId: deriveApiKeyId(READER),
      name: "reader",
    });
    expect((await call(app, "GET", "/v1/projects", undefined, READER)).statusCode).toBe(200);
    expect((await call(app, "PUT", "/v1/projects/app/config/hooks", { content: "hooks: {}\n" }, WRITER)).statusCode).toBe(200);
    expect((await call(app, "DELETE", "/v1/projects/app/extensions/x?confirm=true", undefined, ADMIN)).statusCode).toBe(200);
  });

  it("writes JSONL telemetry log entries without leaking tokens and enforces rate limits", async () => {
    const app = await makeApp({ telemetryLog: telemetryPath, rateLimit: 2 });
    expect((await call(app, "GET", "/v1/projects")).statusCode).toBe(200);
    expect((await call(app, "GET", "/v1/projects")).statusCode).toBe(200);
    const limited = await call(app, "GET", "/v1/projects");
    expect(limited.statusCode).toBe(429);
    expect(limited.headers["retry-after"]).toBeDefined();

    const raw = fs.readFileSync(telemetryPath, "utf8");
    expect(raw).not.toContain(ADMIN);
    const lines = raw.trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.some((e: { url: string; status: number }) => e.url === "/v1/projects" && e.status === 200)).toBe(true);
  });

  it("persists jobs on disk and marks incomplete jobs as interrupted on restart", async () => {
    const jobsFile = path.join(tmp, "jobs-test.json");
    fs.writeFileSync(
      jobsFile,
      JSON.stringify([
        { view: { id: "j-old", command: "init", status: "running", createdAt: "2026-01-01T00:00:00Z" }, log: "hi" },
      ]),
    );
    const store = new JobStore(50, 1024, jobsFile);
    expect(store.get("j-old")?.status).toBe("interrupted");
  });

  it("starts cleanly with zero roots, has no default projects, and runs global commands", async () => {
    const app = await makeApp({ roots: [] });
    expect((await call(app, "GET", "/v1/projects")).json().projects).toEqual([]);
    expect((await call(app, "GET", "/v1/server")).json().roots).toEqual([]);
    expect((await call(app, "GET", "/v1/version")).statusCode).toBe(200);
    expect((await call(app, "POST", "/v1/projects", { name: "nope" })).statusCode).toBe(404);
  });

  it("serves Scalar API Reference + Client at /docs/ without auth, allows same-origin calls, and bridges POST /v1/mcp", async () => {
    const app = await makeApp();
    const docsRedirect = await app.inject({ method: "GET", url: "/docs", headers: { host: "localhost" } });
    expect(docsRedirect.statusCode).toBe(301);
    expect(docsRedirect.headers.location).toBe("/docs/");

    const docs = await app.inject({ method: "GET", url: "/docs/", headers: { host: "localhost" } });
    expect(docs.statusCode).toBe(200);
    expect(docs.headers["content-type"]).toContain("text/html");
    expect(docs.body).toContain("Spec Kit REST");
    expect(docs.body).toContain('src="js/scalar.js"');
    expect(docs.body).toContain("Scalar.createApiReference");

    const js = await app.inject({ method: "GET", url: "/docs/js/scalar.js", headers: { host: "localhost" } });
    expect(js.statusCode).toBe(200);
    expect(js.body.length).toBeGreaterThan(1000);

    const specJson = await app.inject({ method: "GET", url: "/docs/openapi.json", headers: { host: "localhost" } });
    expect(specJson.statusCode).toBe(200);
    expect(specJson.json().openapi).toBe("3.1.0");

    const specYaml = await app.inject({ method: "GET", url: "/docs/openapi.yaml", headers: { host: "localhost" } });
    expect(specYaml.statusCode).toBe(200);
    expect(specYaml.body).toContain("openapi: 3.1.0");

    // Same-origin browser call from Scalar API Client (Origin matches verified loopback Host) succeeds with token
    const sameOriginRes = await app.inject({
      method: "GET",
      url: "/v1/projects",
      headers: { host: "localhost", origin: "http://localhost", authorization: `Bearer ${ADMIN}` },
    });
    expect(sameOriginRes.statusCode).toBe(200);

    const rpc = await call(app, "POST", "/v1/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }, READER);
    expect(rpc.statusCode).toBe(200);
    expect(rpc.json()).toEqual({ jsonrpc: "2.0", id: 1, result: { echoMethod: "tools/list" } });
  });

  it("parses Rich tables and key-value blocks from text-only CLI outputs", () => {
    const table = [
      "╭──────────┬─────────╮",
      "│ Name     │ Status  │",
      "├──────────┼─────────┤",
      "│ claude   │ ready   │",
      "│ copilot  │ ready   │",
      "╰──────────┴─────────╯",
    ].join("\n");
    expect(parseRichTable(table)).toEqual([
      { name: "claude", status: "ready" },
      { name: "copilot", status: "ready" },
    ]);
    expect(parseTextOutput("integration list", table)).toMatchObject({ kind: "table" });

    const blocks = "• default\n  URL: https://example.com/cat.json\n  Priority: 1\n\n• community\n  URL: https://example.com/c.json\n";
    expect(parseKeyValueBlocks(blocks)).toHaveLength(2);
  });

  it("checks specify CLI version compatibility", async () => {
    expect(isVersionAtLeast("1.4.6.dev0", "1.0.0")).toBe(true);
    expect(isVersionAtLeast("0.9.9", "1.0.0")).toBe(false);
    await expect(checkSpecifyVersion(FAKE, "1.0.0", root1)).resolves.toBe("1.4.6");
    await expect(checkSpecifyVersion(FAKE, "9.0.0", root1)).rejects.toThrow(/Unsupported specify CLI version/);
  });

  it("registers existing projects by full path only when .specify exists at root, persists, and unregisters cleanly", async () => {
    const extRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-extproj-")));
    const validProj = path.join(extRoot, "my-external-app");
    const noSpecifyProj = path.join(extRoot, "not-speckit");
    const nestedOnlyProj = path.join(extRoot, "nested-only");
    fs.mkdirSync(path.join(validProj, ".specify", "memory"), { recursive: true });
    fs.writeFileSync(path.join(validProj, ".specify", "memory", "constitution.md"), "# Ext\n");
    fs.mkdirSync(noSpecifyProj, { recursive: true });
    fs.mkdirSync(path.join(nestedOnlyProj, "sub", ".specify"), { recursive: true });

    try {
      const app1 = await makeApp({ stateDir });

      // Relative path rejected
      expect((await call(app1, "POST", "/v1/projects/register", { path: "relative/path" })).statusCode).toBe(400);
      // Missing directory rejected
      expect((await call(app1, "POST", "/v1/projects/register", { path: path.join(extRoot, "nope") })).statusCode).toBe(404);
      // Directory without .specify at root rejected (even if a nested child has .specify)
      const noSp = await call(app1, "POST", "/v1/projects/register", { path: noSpecifyProj });
      expect(noSp.statusCode).toBe(422);
      expect(noSp.json().error.code).toBe("missing_specify_dir");
      const nested = await call(app1, "POST", "/v1/projects/register", { path: nestedOnlyProj });
      expect(nested.statusCode).toBe(422);
      expect(nested.json().error.code).toBe("missing_specify_dir");

      // Valid project with .specify at root succeeds
      const added = await call(app1, "POST", "/v1/projects/register", { path: validProj });
      expect(added.statusCode).toBe(201);
      expect(added.json().project).toMatchObject({ id: "my-external-app", path: validProj, initialized: true, source: "registered" });

      // Idempotent re-register returns 200
      expect((await call(app1, "POST", "/v1/projects/register", { path: validProj })).statusCode).toBe(200);

      // Registered project works seamlessly with SDD endpoints
      const cons = await call(app1, "GET", "/v1/projects/my-external-app/sdd/constitution");
      expect(cons.statusCode).toBe(200);
      expect(cons.json().content).toBe("# Ext\n");

      await app1.close();
      apps.pop();

      // Persisted across restarts when stateDir is set
      const app2 = await makeApp({ stateDir });
      const list = (await call(app2, "GET", "/v1/projects")).json().projects as { id: string; source?: string }[];
      expect(list.some((p) => p.id === "my-external-app" && p.source === "registered")).toBe(true);

      // Unregister removes from list without deleting disk files
      const unreg = await call(app2, "DELETE", "/v1/projects/my-external-app/registration");
      expect(unreg.statusCode).toBe(200);
      expect(fs.existsSync(validProj)).toBe(true);
      expect((await call(app2, "GET", "/v1/projects/my-external-app/sdd/constitution")).statusCode).toBe(404);
    } finally {
      fs.rmSync(extRoot, { recursive: true, force: true });
    }
  });
});
