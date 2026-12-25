import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadConfig, type Config } from "../src/common/config.js";
import { buildTransientWorkflowYaml, parseTasksMarkdown, SDD_COMMANDS } from "@speckit-studio/specify-cli";
import { buildApp, type App } from "../src/bootstrap.js";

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
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-daily-")));
  const alpha = path.join(tmp, "alpha");
  fs.mkdirSync(path.join(alpha, ".specify", "memory"), { recursive: true });
  fs.mkdirSync(path.join(alpha, ".specify", "scripts", "bash"), { recursive: true });
  fs.mkdirSync(path.join(alpha, "specs", "001-user-auth", "contracts"), { recursive: true });
  fs.writeFileSync(path.join(alpha, ".specify", "feature.json"), JSON.stringify({ feature_directory: "specs/001-user-auth" }));
  fs.writeFileSync(path.join(alpha, ".specify", "memory", "constitution.md"), "# Constitution\n\n- TDD first\n");
  fs.writeFileSync(path.join(alpha, "specs", "001-user-auth", "spec.md"), "# User Auth Spec\n");
  fs.writeFileSync(
    path.join(alpha, "specs", "001-user-auth", "tasks.md"),
    "# Tasks\n- [x] T001 Create schema\n- [ ] T002 Implement login\n- [X] T003 Add tests\n",
  );
  fs.writeFileSync(path.join(alpha, "specs", "001-user-auth", "contracts", "api.md"), "# Auth API\n");

  // Fake helper scripts for deterministic script routes
  const mkScript = (name: string, body: string) => {
    const p = path.join(alpha, ".specify", "scripts", "bash", name);
    fs.writeFileSync(p, `#!/usr/bin/env bash\nset -e\n${body}\n`, { mode: 0o755 });
  };
  mkScript(
    "create-new-feature.sh",
    `echo '# To persist: export SPECIFY_FEATURE=002-billing'\nprintf '{"BRANCH_NAME":"002-billing","ARGS":"%s"}\\n' "$*"`,
  );
  mkScript(
    "setup-plan.sh",
    `echo 'Copied plan template'\nprintf '{"FEATURE_DIR":"%s","NO_PERSIST":"%s"}\\n' "$SPECIFY_FEATURE_DIRECTORY" "\${SPECIFY_FEATURE_NO_PERSIST:-}"`,
  );
  mkScript(
    "setup-tasks.sh",
    `printf '{"FEATURE_DIR":"%s","OK":true}\\n' "$SPECIFY_FEATURE_DIRECTORY"`,
  );
  mkScript(
    "check-prerequisites.sh",
    `printf '{"FEATURE_DIR":"%s","NO_PERSIST":"%s","ARGS":"%s"}\\n' "$SPECIFY_FEATURE_DIRECTORY" "\${SPECIFY_FEATURE_NO_PERSIST:-}" "$*"`,
  );

  // Uninitialized project
  fs.mkdirSync(path.join(tmp, "beta"), { recursive: true });


  fs.chmodSync(FAKE, 0o755);
});

afterEach(async () => {
  while (apps.length) await apps.pop()!.close();
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("parsers and workflow builder", () => {
  it("parses tasks.md checkboxes and task ids", () => {
    const res = parseTasksMarkdown(
      "# Tasks\n\n- [x] T001 Setup DB\n- [ ] T002 Build endpoint\n  - [X] Plain subtask\nnot a task\n",
    );
    expect(res.total).toBe(3);
    expect(res.completed).toBe(2);
    expect(res.remaining).toBe(1);
    expect(res.items[0]).toEqual({ line: 3, done: true, id: "T001", text: "Setup DB" });
    expect(res.items[1]).toEqual({ line: 4, done: false, id: "T002", text: "Build endpoint" });
    expect(res.items[2]).toEqual({ line: 5, done: true, text: "Plain subtask" });
  });

  it("builds valid transient workflow YAML for command and prompt steps", () => {
    const cmdYaml = buildTransientWorkflowYaml({
      kind: "command",
      command: "speckit.plan",
      integration: "claude",
      model: "claude-sonnet-4",
      reasoningEffort: "high",
      capture: true,
      timeout: 300,
    });
    expect(cmdYaml).toContain('command: "speckit.plan"');
    expect(cmdYaml).toContain('integration: "claude"');
    expect(cmdYaml).toContain('model: "claude-sonnet-4"');
    expect(cmdYaml).toContain('reasoning_effort: "high"');
    expect(cmdYaml).toContain("timeout: 300");

    const promptYaml = buildTransientWorkflowYaml({
      kind: "prompt",
      integration: "auto",
      capture: true,
    });
    expect(promptYaml).toContain("type: prompt");
    expect(promptYaml).toContain('prompt: "{{ inputs.prompt }}"');
  });

  it("registers all 9 core SDD phase routes and supports sync=true", async () => {
    const app = await makeApp();
    expect(SDD_COMMANDS).toHaveLength(9);
    const res = await call(app, "POST", "/v1/projects/alpha/sdd/plan", {
      args: "Use PostgreSQL",
      sync: true,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.workflowYaml).toContain('command: "speckit.plan"');
  });

  it("dispatches arbitrary extension commands via /sdd/commands/:command", async () => {
    const app = await makeApp();
    const res = await call(app, "POST", "/v1/projects/alpha/sdd/commands/speckit.bug.assess", {
      args: "Login returns 500 on expired token",
      sync: true,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.workflowYaml).toContain('command: "speckit.bug.assess"');

    const bad = await call(app, "POST", "/v1/projects/alpha/sdd/commands/rm-rf", { args: "x" });
    expect(bad.statusCode).toBe(400);
  });

  it("dispatches ad-hoc prompts via /sdd/prompt and rejects empty prompt", async () => {
    const app = await makeApp();
    expect((await call(app, "POST", "/v1/projects/alpha/sdd/prompt", { prompt: "   " })).statusCode).toBe(400);
    expect((await call(app, "POST", "/v1/projects/alpha/sdd/prompt", { args: "wrong key" })).statusCode).toBe(400);

    const res = await call(app, "POST", "/v1/projects/alpha/sdd/prompt", {
      prompt: "Summarize auth flow",
      sync: true,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.workflowYaml).toContain("type: prompt");
    expect(res.json().data.argv).toContain("--input=prompt=Summarize auth flow");
  });

  it("blocks SDD dispatch in read-only mode and rejects uninitialized projects", async () => {
    const ro = await makeApp({ readonly: true });
    expect((await call(ro, "POST", "/v1/projects/alpha/sdd/specify", { args: "x" })).statusCode).toBe(403);
    expect((await call(ro, "POST", "/v1/projects/alpha/sdd/prompt", { prompt: "x" })).statusCode).toBe(403);

    const rw = await makeApp();
    expect((await call(rw, "POST", "/v1/projects/beta/sdd/specify", { args: "x" })).statusCode).toBe(404);
  });
});

describe("SDD workspace, feature files, and helper scripts", () => {
  it("returns project SDD status, constitution, features, and parsed task progress", async () => {
    const app = await makeApp();
    const st = (await call(app, "GET", "/v1/projects/alpha/sdd/status")).json();
    expect(st).toMatchObject({
      ok: true,
      initialized: true,
      hasConstitution: true,
      activeFeature: "001-user-auth",
    });
    expect(st.features[0]).toMatchObject({
      id: "001-user-auth",
      active: true,
      tasks: { total: 3, completed: 2, remaining: 1 },
    });

    const detail = (await call(app, "GET", "/v1/projects/alpha/sdd/features/001-user-auth")).json();
    expect(detail.feature.tasks.items).toHaveLength(3);
    expect(detail.feature.files).toEqual(["contracts/api.md", "spec.md", "tasks.md"]);
  });

  it("reads and updates constitution.md and feature files safely", async () => {
    const app = await makeApp();
    const c1 = await call(app, "GET", "/v1/projects/alpha/sdd/constitution");
    expect(c1.statusCode).toBe(200);
    expect(c1.json().content).toContain("TDD first");

    const upd = await call(app, "PUT", "/v1/projects/alpha/sdd/constitution", { content: "# Updated\n" });
    expect(upd.statusCode).toBe(200);
    expect((await call(app, "GET", "/v1/projects/alpha/sdd/constitution")).json().content).toBe("# Updated\n");

    const f1 = await call(app, "GET", "/v1/projects/alpha/sdd/features/001-user-auth/files/contracts/api.md");
    expect(f1.statusCode).toBe(200);
    expect(f1.json().content).toBe("# Auth API\n");

    const fw = await call(app, "PUT", "/v1/projects/alpha/sdd/features/001-user-auth/files/checklists/qa.md", {
      content: "- [ ] QA pass\n",
    });
    expect(fw.statusCode).toBe(200);
    const fr = await call(app, "GET", "/v1/projects/alpha/sdd/features/001-user-auth/files/checklists/qa.md");
    expect(fr.json().content).toBe("- [ ] QA pass\n");

    // Traversal and hidden files blocked
    expect((await call(app, "GET", "/v1/projects/alpha/sdd/features/001-user-auth/files/..%2F..%2Fetc%2Fpasswd")).statusCode).toBe(400);
    expect((await call(app, "GET", "/v1/projects/alpha/sdd/features/001-user-auth/files/.env")).statusCode).toBe(400);
  });

  it("switches active feature and runs deterministic helper scripts", async () => {
    const app = await makeApp();
    fs.mkdirSync(path.join(tmp, "alpha", "specs", "002-billing"), { recursive: true });

    const sw = await call(app, "PUT", "/v1/projects/alpha/sdd/active-feature", { feature: "002-billing" });
    expect(sw.statusCode).toBe(200);
    expect(sw.json().activeFeature).toBe("002-billing");

    const created = await call(app, "POST", "/v1/projects/alpha/sdd/features", {
      description: "Add billing",
      short_name: "billing",
      number: 2,
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().data.BRANCH_NAME).toBe("002-billing");

    const plan = await call(app, "POST", "/v1/projects/alpha/sdd/features/001-user-auth/setup-plan", {});
    expect(plan.statusCode).toBe(200);
    expect(plan.json().data).toEqual({ FEATURE_DIR: "specs/001-user-auth", NO_PERSIST: "1" });

    const tasks = await call(app, "POST", "/v1/projects/alpha/sdd/features/001-user-auth/setup-tasks", {});
    expect(tasks.statusCode).toBe(200);
    expect(tasks.json().data.OK).toBe(true);

    const prereq = await call(
      app,
      "GET",
      "/v1/projects/alpha/sdd/features/001-user-auth/prerequisites?include_tasks=true&require_spec=true",
    );
    expect(prereq.statusCode).toBe(200);
    expect(prereq.json().data.NO_PERSIST).toBe("1");
    expect(prereq.json().data.ARGS).toContain("--include-tasks");
    expect(prereq.json().data.ARGS).toContain("--require-spec");
  });

  it("allows dry_run feature creation and prerequisites in read-only mode, blocks mutations", async () => {
    const app = await makeApp({ readonly: true });
    expect((await call(app, "GET", "/v1/projects/alpha/sdd/status")).statusCode).toBe(200);
    expect((await call(app, "GET", "/v1/projects/alpha/sdd/features/001-user-auth/prerequisites")).statusCode).toBe(200);
    expect((await call(app, "POST", "/v1/projects/alpha/sdd/features", { description: "Dry", dry_run: true })).statusCode).toBe(200);

    expect((await call(app, "POST", "/v1/projects/alpha/sdd/features", { description: "Real" })).statusCode).toBe(403);
    expect((await call(app, "PUT", "/v1/projects/alpha/sdd/constitution", { content: "x" })).statusCode).toBe(403);
    expect((await call(app, "PUT", "/v1/projects/alpha/sdd/active-feature", { feature: "001-user-auth" })).statusCode).toBe(403);
  });
});
