import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadConfig, type Config } from "../src/common/config.js";
import { buildApp, type App, type AppDeps } from "../src/bootstrap.js";

const ADMIN = "a".repeat(48);
const WRITER = "w".repeat(48);
const READER = "r".repeat(48);
const FAKE = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");
const auth = (t = ADMIN) => ({ authorization: `Bearer ${t}`, host: "localhost" });

let tmp: string;
let reposDir: string;
let specifyRepo: string;
let plainRepo: string;
let extraSpecifyRepo: string;
const apps: App[] = [];

async function makeApp(overrides: Partial<Config> = {}, extra: Partial<AppDeps> = {}): Promise<App> {
  const stateDir = overrides.stateDir ?? path.join(tmp, `state-${Math.random().toString(36).slice(2, 8)}`);
  const config = loadConfig({}, { roots: [], specifyBin: FAKE, port: 0, stateDir, ...overrides });
  const app = await buildApp({
    config,
    apiKeys: [
      { name: "default", key: ADMIN },
      { name: "writer", key: WRITER },
      { name: "reader", key: READER },
    ],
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
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-groups-")));
  reposDir = path.join(tmp, "repos");
  specifyRepo = path.join(reposDir, "api-service");
  plainRepo = path.join(reposDir, "shared-ui");
  extraSpecifyRepo = path.join(reposDir, "billing-service");

  fs.mkdirSync(path.join(specifyRepo, ".specify", "memory"), { recursive: true });
  fs.writeFileSync(path.join(specifyRepo, ".specify", "memory", "constitution.md"), "# API Constitution\n");
  fs.writeFileSync(path.join(specifyRepo, "README.md"), "# API\n");

  fs.mkdirSync(path.join(plainRepo, "src"), { recursive: true });
  fs.writeFileSync(path.join(plainRepo, "src", "index.ts"), "export const ok = true;\n");

  fs.mkdirSync(path.join(extraSpecifyRepo, ".specify", "memory"), { recursive: true });
  fs.writeFileSync(path.join(extraSpecifyRepo, ".specify", "memory", "constitution.md"), "# Billing Constitution\n");
});

afterEach(async () => {
  while (apps.length) await apps.pop()!.close();
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("Project Groups — US1: Create, Link, Persist & Safety Boundaries", () => {
  it("T1: should create a managed group directory (0700), persist groups.json (0600), and reload across restarts", async () => {
    const stateDir = path.join(tmp, "state-t1");
    const app1 = await makeApp({ stateDir });

    const created = await call(app1, "POST", "/v1/groups", {
      name: "Commerce Platform",
      description: "API + shared UI",
    });
    expect(created.statusCode).toBe(201);
    const body = created.json();
    expect(body.ok).toBe(true);
    expect(body.group.id).toBe("Commerce-Platform");
    expect(body.group.name).toBe("Commerce Platform");
    expect(body.group.description).toBe("API + shared UI");
    expect(body.group.initialized).toBe(false);
    expect(body.group.members).toEqual([]);
    expect(body.group.skill.status).toBe("synced");
    expect(body.group.path).toBe(path.join(stateDir, "groups", "Commerce-Platform"));

    expect(fs.statSync(body.group.path).isDirectory()).toBe(true);
    expect(fs.statSync(body.group.path).mode & 0o777).toBe(0o700);
    expect(fs.statSync(path.join(stateDir, "groups.json")).mode & 0o777).toBe(0o600);

    await app1.close();
    apps.pop();

    const app2 = await makeApp({ stateDir });
    const listed = await call(app2, "GET", "/v1/groups");
    expect(listed.statusCode).toBe(200);
    expect(listed.json().groupsDir).toBe(path.join(stateDir, "groups"));
    expect(listed.json().groups).toHaveLength(1);
    expect(listed.json().groups[0].id).toBe("Commerce-Platform");
  });

  it("T2: should link a registered .specify project and a plain non-.specify folder via symlinks and enrich ProjectInfo.groupIds", async () => {
    const stateDir = path.join(tmp, "state-t2");
    const app = await makeApp({ stateDir });

    const reg = await call(app, "POST", "/v1/projects/register", { path: specifyRepo, id: "api-service" });
    expect(reg.statusCode).toBe(201);

    const grp = await call(app, "POST", "/v1/groups", { name: "Stack", id: "stack" });
    expect(grp.statusCode).toBe(201);

    const link1 = await call(app, "POST", "/v1/groups/stack/members", { path: specifyRepo, alias: "api" });
    expect(link1.statusCode).toBe(201);
    expect(link1.json().member).toMatchObject({
      alias: "api",
      path: specifyRepo,
      projectId: "api-service",
      isStandaloneRegistered: true,
      hasSpecify: true,
      health: "healthy",
    });

    const link2 = await call(app, "POST", "/v1/groups/stack/members", { path: plainRepo, alias: "ui" });
    expect(link2.statusCode).toBe(201);
    expect(link2.json().member).toMatchObject({
      alias: "ui",
      path: plainRepo,
      projectId: null,
      isStandaloneRegistered: false,
      hasSpecify: false,
      health: "healthy",
    });

    // Symlinks exist on disk and point to real targets
    const apiLink = path.join(stateDir, "groups", "stack", "api");
    const uiLink = path.join(stateDir, "groups", "stack", "ui");
    expect(fs.lstatSync(apiLink).isSymbolicLink()).toBe(true);
    expect(fs.realpathSync(apiLink)).toBe(specifyRepo);
    expect(fs.lstatSync(uiLink).isSymbolicLink()).toBe(true);
    expect(fs.realpathSync(uiLink)).toBe(plainRepo);

    // GET /v1/projects includes additive groupIds for standalone registered project and does NOT include plainRepo
    const projectsRes = await call(app, "GET", "/v1/projects");
    expect(projectsRes.statusCode).toBe(200);
    const projects = projectsRes.json().projects as Array<{ id: string; groupIds?: string[] }>;
    expect(projects.map((p) => p.id)).toEqual(["api-service"]);
    expect(projects[0]!.groupIds).toEqual(["stack"]);

    // Unlink removes only symlink and leaves real target untouched; groupIds becomes empty
    const unlink = await call(app, "DELETE", "/v1/groups/stack/members/api");
    expect(unlink.statusCode).toBe(200);
    expect(unlink.json().unlinked).toBe(true);
    expect(fs.existsSync(apiLink)).toBe(false);
    expect(fs.existsSync(path.join(specifyRepo, "README.md"))).toBe(true);

    const projectsAfter = await call(app, "GET", "/v1/projects");
    expect(projectsAfter.json().projects[0].groupIds).toEqual([]);
  });

  it("T4: should allow linking the same project into multiple groups independently", async () => {
    const stateDir = path.join(tmp, "state-t4");
    const app = await makeApp({ stateDir });

    await call(app, "POST", "/v1/groups", { name: "Group A", id: "group-a" });
    await call(app, "POST", "/v1/groups", { name: "Group B", id: "group-b" });

    expect((await call(app, "POST", "/v1/groups/group-a/members", { path: plainRepo, alias: "shared" })).statusCode).toBe(201);
    expect((await call(app, "POST", "/v1/groups/group-b/members", { path: plainRepo, alias: "shared" })).statusCode).toBe(201);

    expect((await call(app, "DELETE", "/v1/groups/group-a/members/shared")).statusCode).toBe(200);

    // Group B symlink and real target remain intact
    expect(fs.lstatSync(path.join(stateDir, "groups", "group-b", "shared")).isSymbolicLink()).toBe(true);
    expect(fs.existsSync(path.join(plainRepo, "src", "index.ts"))).toBe(true);
  });

  it("T5: should reject cycles, ancestors, nested groups, duplicates, reserved/unsafe aliases, and ID collisions", async () => {
    const stateDir = path.join(tmp, "state-t5");
    const app = await makeApp({ stateDir });

    await call(app, "POST", "/v1/projects/register", { path: specifyRepo, id: "api-service" });

    // Group ID colliding with registered project
    expect((await call(app, "POST", "/v1/groups", { name: "Dup", id: "api-service" })).statusCode).toBe(409);

    await call(app, "POST", "/v1/groups", { name: "Alpha", id: "alpha" });
    await call(app, "POST", "/v1/groups", { name: "Beta", id: "beta" });

    const alphaRoot = path.join(stateDir, "groups", "alpha");
    const betaRoot = path.join(stateDir, "groups", "beta");

    // Self-link
    const selfRes = await call(app, "POST", "/v1/groups/alpha/members", { path: alphaRoot, alias: "self" });
    expect(selfRes.statusCode).toBe(400);
    expect(selfRes.json().error.code).toBe("cyclic_member_target");

    // Ancestor link (stateDir / tmp)
    const ancRes = await call(app, "POST", "/v1/groups/alpha/members", { path: stateDir, alias: "ancestor" });
    expect(ancRes.statusCode).toBe(400);
    expect(ancRes.json().error.code).toBe("cyclic_member_target");

    // Nested group link
    const nestRes = await call(app, "POST", "/v1/groups/alpha/members", { path: betaRoot, alias: "nested" });
    expect(nestRes.statusCode).toBe(400);
    expect(nestRes.json().error.code).toBe("cyclic_member_target");

    // Reserved/unsafe aliases
    for (const badAlias of [".specify", "specs", "..", ".hidden", "a/b", ".git"]) {
      const badRes = await call(app, "POST", "/v1/groups/alpha/members", { path: plainRepo, alias: badAlias });
      expect(badRes.statusCode).toBe(400);
      expect(badRes.json().error.code).toBe("invalid_alias");
    }

    // Valid link then duplicate target & duplicate alias
    expect((await call(app, "POST", "/v1/groups/alpha/members", { path: plainRepo, alias: "ui" })).statusCode).toBe(201);
    const dupTarget = await call(app, "POST", "/v1/groups/alpha/members", { path: plainRepo, alias: "ui2" });
    expect(dupTarget.statusCode).toBe(409);
    expect(dupTarget.json().error.code).toBe("duplicate_member_target");

    const dupAlias = await call(app, "POST", "/v1/groups/alpha/members", { path: specifyRepo, alias: "ui" });
    expect(dupAlias.statusCode).toBe(409);
    expect(dupAlias.json().error.code).toBe("alias_conflict");

    // Disk collision with non-symlink entry
    fs.writeFileSync(path.join(alphaRoot, "notes"), "local file");
    const diskCol = await call(app, "POST", "/v1/groups/alpha/members", { path: specifyRepo, alias: "notes" });
    expect(diskCol.statusCode).toBe(409);
    expect(diskCol.json().error.code).toBe("alias_conflict");
  });

  it("T9 & T10: should enforce readonly mode and emit structured telemetry entries for group actions", async () => {
    const stateDir = path.join(tmp, "state-t9");
    const telemetryLog = path.join(stateDir, "telemetry.jsonl");
    const app = await makeApp({ stateDir, telemetryLog });

    expect((await call(app, "GET", "/v1/groups", undefined, READER)).statusCode).toBe(200);

    // Any valid API key can create, link, unlink when not readonly
    expect((await call(app, "POST", "/v1/groups", { name: "Audited", id: "audited" }, WRITER)).statusCode).toBe(201);
    expect((await call(app, "POST", "/v1/groups/audited/members", { path: plainRepo, alias: "ui" }, WRITER)).statusCode).toBe(201);
    expect((await call(app, "DELETE", "/v1/groups/audited/members/ui", undefined, WRITER)).statusCode).toBe(200);

    // Check telemetry log entries
    const lines = fs
      .readFileSync(telemetryLog, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    const actions = lines.filter((e) => e.group === "audited").map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["group_create", "group_member_link", "group_member_unlink"]));

    // Readonly app blocks mutations
    const roApp = await makeApp({ stateDir, readonly: true });
    expect((await call(roApp, "GET", "/v1/groups")).statusCode).toBe(200);
    const roCreate = await call(roApp, "POST", "/v1/groups", { name: "Blocked", id: "blocked" });
    expect(roCreate.statusCode).toBe(403);
    expect(roCreate.json().error.code).toBe("read_only_mode");
  });

  it("US2-settings: should reject enabling sandbox settings for a Project Group (422 sandbox_unsupported_for_group)", async () => {
    const stateDir = path.join(tmp, "state-us2-settings");
    const app = await makeApp({ stateDir });
    await call(app, "POST", "/v1/groups", { name: "Host Only", id: "host-only" });

    const getRes = await call(app, "GET", "/v1/projects/host-only/settings");
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().settings.sandbox.isDefaultEnabled).toBe(false);

    const patchRes = await call(app, "PATCH", "/v1/projects/host-only/settings", {
      sandbox: { isDefaultEnabled: true },
    });
    expect(patchRes.statusCode).toBe(422);
    expect(patchRes.json().error.code).toBe("sandbox_unsupported_for_group");
  });
});

describe("Project Groups — US3: Optional .specify Initialization & Member Isolation", () => {
  it("T3: should resolve unregistered .specify-bearing group members via SDD without leaking them to standalone GET /v1/projects", async () => {
    const stateDir = path.join(tmp, "state-t3");
    const app = await makeApp({ stateDir });

    await call(app, "POST", "/v1/groups", { name: "Finance", id: "finance" });
    const linked = await call(app, "POST", "/v1/groups/finance/members", {
      path: extraSpecifyRepo,
      alias: "billing",
    });
    expect(linked.statusCode).toBe(201);
    const member = linked.json().member;
    expect(member.hasSpecify).toBe(true);
    expect(member.isStandaloneRegistered).toBe(false);
    expect(member.projectId).toBeTruthy();

    // Must NOT leak into standalone GET /v1/projects
    const standalone = (await call(app, "GET", "/v1/projects")).json().projects as Array<{ id: string }>;
    expect(standalone.find((p) => p.id === member.projectId)).toBeUndefined();

    // Member's own constitution is readable via SDD routes
    const constRes = await call(app, "GET", `/v1/projects/${encodeURIComponent(member.projectId)}/sdd/constitution`);
    expect(constRes.statusCode).toBe(200);
    expect(constRes.json().content).toContain("Billing Constitution");
  });

  it("T8: should initialize .specify in group root via specify init, isolate from member specs, and handle 409/502/504 cleanly", async () => {
    const stateDir = path.join(tmp, "state-t8");
    const telemetryLog = path.join(stateDir, "telemetry.jsonl");
    const app = await makeApp({ stateDir, telemetryLog, timeoutMs: 250 });

    await call(app, "POST", "/v1/groups", { name: "Platform", id: "platform" });
    await call(app, "POST", "/v1/groups/platform/members", { path: extraSpecifyRepo, alias: "billing" });
    await call(app, "POST", "/v1/groups/platform/members", { path: plainRepo, alias: "ui" });

    // Before init, group SDD is not available (404)
    expect((await call(app, "GET", "/v1/projects/platform/sdd/status")).statusCode).toBe(404);

    // Failed init leaves group & member symlinks intact
    const failRes = await call(app, "POST", "/v1/groups/platform/init", { integration: "fail-init" });
    expect(failRes.statusCode).toBe(502);
    expect(failRes.json().error.code).toBe("init_failed");
    expect((await call(app, "GET", "/v1/groups/platform")).json().group.initialized).toBe(false);
    expect((await call(app, "GET", "/v1/groups/platform")).json().group.members).toHaveLength(2);

    // Timeout init returns 504 cleanly
    const hangRes = await call(app, "POST", "/v1/groups/platform/init", { integration: "hang-init" });
    expect(hangRes.statusCode).toBe(504);
    expect(hangRes.json().error.code).toBe("init_timeout");

    // Successful init enables group SDD independently from member SDD
    const okRes = await call(app, "POST", "/v1/groups/platform/init", { integration: "agy", script: "sh" });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().group.initialized).toBe(true);

    const groupConst = await call(app, "GET", "/v1/projects/platform/sdd/constitution");
    expect(groupConst.statusCode).toBe(200);
    expect(groupConst.json().content).toContain("Group Constitution");

    // Member constitution remains distinct
    const memberId = okRes.json().group.members.find((m: { alias: string }) => m.alias === "billing").projectId;
    const memberConst = await call(app, "GET", `/v1/projects/${encodeURIComponent(memberId)}/sdd/constitution`);
    expect(memberConst.statusCode).toBe(200);
    expect(memberConst.json().content).toContain("Billing Constitution");

    // Re-init returns 409 already_initialized
    const dupInit = await call(app, "POST", "/v1/groups/platform/init", {});
    expect(dupInit.statusCode).toBe(409);
    expect(dupInit.json().error.code).toBe("already_initialized");

    // Telemetry records group_init
    const lines = fs
      .readFileSync(telemetryLog, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines.some((e) => e.group === "platform" && e.action === "group_init" && e.status === 200)).toBe(true);
  });

  it("regression: should accept comma-separated integration string (e.g. 'claude, agy') and integrations array during group init", async () => {
    const stateDir = path.join(tmp, "state-multi-init");
    const app = await makeApp({ stateDir });

    await call(app, "POST", "/v1/groups", { name: "Connect Agent", id: "connect-agent" });
    const res = await call(app, "POST", "/v1/groups/connect-agent/init", { integration: "claude, agy" });
    expect(res.statusCode).toBe(200);
    expect(res.json().group.initialized).toBe(true);

    const groupRoot = path.join(stateDir, "groups", "connect-agent");
    const initOpts = JSON.parse(fs.readFileSync(path.join(groupRoot, ".specify", "init-options.json"), "utf8")) as {
      integration: string;
    };
    expect(initOpts.integration).toBe("claude");
    expect(fs.existsSync(path.join(groupRoot, ".specify", "integrations", "agy.json"))).toBe(true);

    // Also supports explicit integrations[] array
    await call(app, "POST", "/v1/groups", { name: "Multi Array", id: "multi-array" });
    const arrRes = await call(app, "POST", "/v1/groups/multi-array/init", { integrations: ["agy", "opencode"] });
    expect(arrRes.statusCode).toBe(200);
    expect(arrRes.json().group.initialized).toBe(true);
    expect(fs.existsSync(path.join(stateDir, "groups", "multi-array", ".specify", "integrations", "opencode.json"))).toBe(true);
  });
});

describe("Project Groups — US4: Health Detection, Repair, Rename & Safe Deletion", () => {
  it("T6: should preview owned files vs linked members, require confirm=true, and never touch external target repos on delete", async () => {
    const stateDir = path.join(tmp, "state-t6");
    const telemetryLog = path.join(stateDir, "telemetry.jsonl");
    const app = await makeApp({ stateDir, telemetryLog });

    await call(app, "POST", "/v1/groups", { name: "Delete Me", id: "delete-me" });
    await call(app, "POST", "/v1/groups/delete-me/members", { path: specifyRepo, alias: "api" });
    await call(app, "POST", "/v1/groups/delete-me/init", {});
    const groupRoot = path.join(stateDir, "groups", "delete-me");
    fs.writeFileSync(path.join(groupRoot, "NOTES.md"), "group owned note\n");

    const previewRes = await call(app, "GET", "/v1/groups/delete-me/deletion-preview");
    expect(previewRes.statusCode).toBe(200);
    const preview = previewRes.json().preview;
    expect(preview.hasSpecify).toBe(true);
    expect(preview.ownedEntries).toEqual([
      { name: ".specify", kind: "directory" },
      { name: "NOTES.md", kind: "file" },
    ]);
    expect(preview.managedEntries).toEqual([
      { name: ".agents/skills/project-group-workspace", kind: "directory" },
      { name: ".claude/skills/project-group-workspace", kind: "directory" },
    ]);
    expect(preview.linkedMembers).toEqual([{ alias: "api", path: specifyRepo }]);

    // Without confirm: true -> 400 confirmation_required
    const noConfirm = await call(app, "DELETE", "/v1/groups/delete-me", { confirm: false });
    expect(noConfirm.statusCode).toBe(400);
    expect(noConfirm.json().error.code).toBe("confirmation_required");
    expect(fs.existsSync(groupRoot)).toBe(true);

    // With confirm: true -> removes group root & symlinks; external target 100% intact
    const delRes = await call(app, "DELETE", "/v1/groups/delete-me", { confirm: true });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().deleted).toBe(true);
    expect(delRes.json().unlinkedMembers).toEqual(["api"]);
    expect(fs.existsSync(groupRoot)).toBe(false);
    expect(fs.existsSync(path.join(specifyRepo, "README.md"))).toBe(true);
    expect(fs.existsSync(path.join(specifyRepo, ".specify", "memory", "constitution.md"))).toBe(true);
  });

  it("T7: should detect broken_target, missing_link (with repair), unexpected_entry (refusing delete), and support rename/relink", async () => {
    const stateDir = path.join(tmp, "state-t7");
    const app = await makeApp({ stateDir });
    const tempTarget = path.join(tmp, "ephemeral-repo");
    const movedTarget = path.join(tmp, "moved-repo");
    fs.mkdirSync(tempTarget, { recursive: true });
    fs.mkdirSync(movedTarget, { recursive: true });

    await call(app, "POST", "/v1/groups", { name: "Health Group", id: "health-group" });
    await call(app, "POST", "/v1/groups/health-group/members", { path: tempTarget, alias: "svc" });

    // Rename group
    const patchGrp = await call(app, "PATCH", "/v1/groups/health-group", { name: "Renamed Health", description: "Updated" });
    expect(patchGrp.statusCode).toBe(200);
    expect(patchGrp.json().group.name).toBe("Renamed Health");
    expect(patchGrp.json().group.description).toBe("Updated");

    const groupRoot = path.join(stateDir, "groups", "health-group");
    const svcLink = path.join(groupRoot, "svc");

    // Missing symlink -> missing_link -> repair -> healthy
    fs.unlinkSync(svcLink);
    let grp = (await call(app, "GET", "/v1/groups/health-group")).json().group;
    expect(grp.members[0].health).toBe("missing_link");

    const repaired = await call(app, "POST", "/v1/groups/health-group/members/svc/repair");
    expect(repaired.statusCode).toBe(200);
    expect(repaired.json().member.health).toBe("healthy");
    expect(fs.lstatSync(svcLink).isSymbolicLink()).toBe(true);

    // Broken target -> broken_target -> PATCH relink + rename alias -> healthy
    fs.rmSync(tempTarget, { recursive: true, force: true });
    grp = (await call(app, "GET", "/v1/groups/health-group")).json().group;
    expect(grp.members[0].health).toBe("broken_target");

    const relinked = await call(app, "PATCH", "/v1/groups/health-group/members/svc", {
      alias: "svc-moved",
      path: movedTarget,
    });
    expect(relinked.statusCode).toBe(200);
    expect(relinked.json().member.alias).toBe("svc-moved");
    expect(relinked.json().member.path).toBe(movedTarget);
    expect(relinked.json().member.health).toBe("healthy");

    // Replace symlink with real directory -> unexpected_entry & DELETE refuses with 409
    const movedLink = path.join(groupRoot, "svc-moved");
    fs.unlinkSync(movedLink);
    fs.mkdirSync(movedLink);
    fs.writeFileSync(path.join(movedLink, "important.txt"), "do not delete");

    grp = (await call(app, "GET", "/v1/groups/health-group")).json().group;
    expect(grp.members[0].health).toBe("unexpected_entry");

    const unsafeUnlink = await call(app, "DELETE", "/v1/groups/health-group/members/svc-moved");
    expect(unsafeUnlink.statusCode).toBe(409);
    expect(unsafeUnlink.json().error.code).toBe("unexpected_non_symlink");
    expect(fs.existsSync(path.join(movedLink, "important.txt"))).toBe(true);
  });
});
