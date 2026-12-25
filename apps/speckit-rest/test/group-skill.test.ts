import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildApp, type App, type AppDeps } from "../src/bootstrap.js";
import { loadConfig, type Config } from "../src/common/config.js";

const ADMIN = "a".repeat(48);
const WRITER = "w".repeat(48);
const READER = "r".repeat(48);
const FAKE = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");
const auth = (t = ADMIN) => ({ authorization: `Bearer ${t}`, host: "localhost" });

const SKILL_PATHS = [
  ".agents/skills/project-group-workspace",
  ".claude/skills/project-group-workspace",
] as const;

let tmp: string;
let reposDir: string;
let apiRepo: string;
let webRepo: string;
let spacedRepo: string;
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
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-group-skill-")));
  reposDir = path.join(tmp, "repos");
  apiRepo = path.join(reposDir, "api-service");
  webRepo = path.join(reposDir, "web-client");
  spacedRepo = path.join(reposDir, "payments sdk");

  fs.mkdirSync(path.join(apiRepo, ".specify", "memory"), { recursive: true });
  fs.writeFileSync(path.join(apiRepo, ".specify", "memory", "constitution.md"), "# API Constitution\n");
  fs.mkdirSync(path.join(apiRepo, "src"), { recursive: true });
  fs.writeFileSync(path.join(apiRepo, "src", "server.ts"), "export const API_MARKER = 'api-ok';\n");

  fs.mkdirSync(path.join(webRepo, "src"), { recursive: true });
  fs.writeFileSync(path.join(webRepo, "src", "app.tsx"), "export const WEB_MARKER = 'web-ok';\n");

  fs.mkdirSync(path.join(spacedRepo, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(spacedRepo, "data.txt"), "PAYMENTS_DATA_OK\n");
  fs.chmodSync(FAKE, 0o755);
});

afterEach(async () => {
  while (apps.length) await apps.pop()!.close();
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("Project Group Workspace Agent Skill — US1: Provisioning, Live Sync, Upgrade & Safety", () => {
  it("should automatically provision project-group-workspace in .agents and .claude with 0700/0600 permissions on group create", async () => {
    const stateDir = path.join(tmp, "state-us1-create");
    const app = await makeApp({ stateDir });

    const created = await call(app, "POST", "/v1/groups", {
      name: "Commerce Platform",
      id: "commerce-platform",
      description: "API | Web workspace",
    });
    expect(created.statusCode).toBe(201);
    const group = created.json().group;
    expect(group.skill).toMatchObject({
      name: "project-group-workspace",
      version: "1.0.0",
      status: "synced",
      paths: [...SKILL_PATHS],
      catalogUri: "skill://project-group-workspace/SKILL.md",
    });
    expect(typeof group.skill.lastSyncedAt).toBe("string");

    for (const relSkillDir of SKILL_PATHS) {
      const skillDir = path.join(group.path, relSkillDir);
      const refsDir = path.join(skillDir, "references");
      expect(fs.lstatSync(skillDir).isDirectory()).toBe(true);
      expect(fs.lstatSync(skillDir).isSymbolicLink()).toBe(false);
      expect(fs.statSync(skillDir).mode & 0o777).toBe(0o700);
      expect(fs.statSync(refsDir).mode & 0o777).toBe(0o700);

      for (const relFile of ["SKILL.md", "references/symlink-playbook.md", "references/members.md"]) {
        const filePath = path.join(skillDir, relFile);
        expect(fs.lstatSync(filePath).isFile()).toBe(true);
        expect(fs.lstatSync(filePath).isSymbolicLink()).toBe(false);
        expect(fs.statSync(filePath).mode & 0o777).toBe(0o600);
      }

      const membersMd = fs.readFileSync(path.join(skillDir, "references/members.md"), "utf8");
      expect(membersMd).toContain("Commerce Platform");
      expect(membersMd).toContain("`commerce-platform`");
      expect(membersMd).toContain("No member projects are currently linked");
      expect(membersMd).not.toContain(ADMIN);
      expect(membersMd).not.toContain(WRITER);
      expect(membersMd).not.toContain(READER);
    }

    // Persisted groups.json records skillProvisionedVersion & skillSyncedAt
    const persisted = JSON.parse(fs.readFileSync(path.join(stateDir, "groups.json"), "utf8")) as {
      groups: Array<{ id: string; skillProvisionedVersion?: string; skillSyncedAt?: string }>;
    };
    expect(persisted.groups[0]).toMatchObject({
      id: "commerce-platform",
      skillProvisionedVersion: "1.0.0",
    });
    expect(typeof persisted.groups[0]!.skillSyncedAt).toBe("string");
  });

  it("should synchronize references/members.md on update, link, rename, relink, repair, and unlink", async () => {
    const stateDir = path.join(tmp, "state-us1-mutations");
    const app = await makeApp({ stateDir });

    const created = await call(app, "POST", "/v1/groups", { name: "Stack", id: "stack" });
    const groupPath = created.json().group.path as string;

    const readMembersMd = () => {
      const a = fs.readFileSync(path.join(groupPath, SKILL_PATHS[0], "references/members.md"), "utf8");
      const b = fs.readFileSync(path.join(groupPath, SKILL_PATHS[1], "references/members.md"), "utf8");
      expect(a).toBe(b);
      return a;
    };

    // Update group name & description
    const updated = await call(app, "PATCH", "/v1/groups/stack", {
      name: "Core Stack",
      description: "Core | Shared",
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().group.skill.status).toBe("synced");
    expect(readMembersMd()).toContain("Core Stack");
    expect(readMembersMd()).toContain("Core \\| Shared");

    // Link two members (one with .specify, one with space in path)
    const link1 = await call(app, "POST", "/v1/groups/stack/members", { path: apiRepo, alias: "api" });
    expect(link1.statusCode).toBe(201);
    expect(link1.json().group.skill.status).toBe("synced");

    const link2 = await call(app, "POST", "/v1/groups/stack/members", { path: spacedRepo, alias: "payments" });
    expect(link2.statusCode).toBe(201);
    expect(link2.json().group.skill.status).toBe("synced");

    let md = readMembersMd();
    expect(md).toContain("| `api` |");
    expect(md).toContain(`\`${apiRepo}\``);
    expect(md).toContain("| `Yes` |");
    expect(md).toContain("| `payments` |");
    expect(md).toContain(`\`${spacedRepo}\``);
    expect(md).toContain("| `No` |");
    expect(md.indexOf("`api`")).toBeLessThan(md.indexOf("`payments`"));

    // Rename & relink member
    const renamed = await call(app, "PATCH", "/v1/groups/stack/members/payments", {
      alias: "web",
      path: webRepo,
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().group.skill.status).toBe("synced");
    md = readMembersMd();
    expect(md).not.toContain("| `payments` |");
    expect(md).toContain("| `web` |");
    expect(md).toContain(`\`${webRepo}\``);

    // Externally delete symlink -> GET detects outdated without mutating -> repair restores synced
    fs.unlinkSync(path.join(groupPath, "web"));
    const drifted = await call(app, "GET", "/v1/groups/stack");
    expect(drifted.statusCode).toBe(200);
    expect(drifted.json().group.skill.status).toBe("outdated");
    expect(readMembersMd()).toContain("`healthy`"); // pure read did NOT rewrite disk

    const repaired = await call(app, "POST", "/v1/groups/stack/members/web/repair");
    expect(repaired.statusCode).toBe(200);
    expect(repaired.json().group.skill.status).toBe("synced");

    // Unlink member
    const unlinked = await call(app, "DELETE", "/v1/groups/stack/members/web");
    expect(unlinked.statusCode).toBe(200);
    expect(unlinked.json().group.skill.status).toBe("synced");
    expect(readMembersMd()).not.toContain("| `web` |");
    expect(readMembersMd()).toContain("| `api` |");
  });

  it("should automatically upgrade legacy groups on startup without disturbing symlinks or user files", async () => {
    const stateDir = path.join(tmp, "state-us1-legacy");
    const legacyGroupPath = path.join(stateDir, "groups", "legacy-team");
    fs.mkdirSync(legacyGroupPath, { recursive: true, mode: 0o700 });
    fs.symlinkSync(apiRepo, path.join(legacyGroupPath, "api"), "dir");
    fs.writeFileSync(path.join(legacyGroupPath, "USER_NOTES.md"), "keep me intact\n");
    fs.writeFileSync(
      path.join(stateDir, "groups.json"),
      JSON.stringify(
        {
          version: 1,
          groups: [
            {
              id: "legacy-team",
              name: "Legacy Team",
              members: [
                {
                  alias: "api",
                  targetPath: apiRepo,
                  memberWorkspaceId: "legacy-team--api",
                  addedAt: "2026-12-01T00:00:00.000Z",
                },
              ],
              createdAt: "2026-12-01T00:00:00.000Z",
              updatedAt: "2026-12-01T00:00:00.000Z",
            },
          ],
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );

    const app = await makeApp({ stateDir });
    const res = await call(app, "GET", "/v1/groups/legacy-team");
    expect(res.statusCode).toBe(200);
    expect(res.json().group.skill.status).toBe("synced");

    expect(fs.readFileSync(path.join(legacyGroupPath, "USER_NOTES.md"), "utf8")).toBe("keep me intact\n");
    expect(fs.lstatSync(path.join(legacyGroupPath, "api")).isSymbolicLink()).toBe(true);
    expect(fs.realpathSync(path.join(legacyGroupPath, "api"))).toBe(apiRepo);

    const membersMd = fs.readFileSync(path.join(legacyGroupPath, SKILL_PATHS[0], "references/members.md"), "utf8");
    expect(membersMd).toContain("Legacy Team");
    expect(membersMd).toContain("| `api` |");
  });

  it("should never write skill files on startup or GET in read-only mode", async () => {
    const stateDir = path.join(tmp, "state-us1-readonly");
    const legacyGroupPath = path.join(stateDir, "groups", "ro-team");
    fs.mkdirSync(legacyGroupPath, { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      path.join(stateDir, "groups.json"),
      JSON.stringify({
        version: 1,
        groups: [
          {
            id: "ro-team",
            name: "RO Team",
            members: [],
            createdAt: "2026-12-01T00:00:00.000Z",
            updatedAt: "2026-12-01T00:00:00.000Z",
          },
        ],
      }),
      { mode: 0o600 },
    );

    const app = await makeApp({ stateDir, readonly: true });
    const res = await call(app, "GET", "/v1/groups/ro-team");
    expect(res.statusCode).toBe(200);
    expect(res.json().group.skill.status).toBe("missing");
    expect(res.json().group.skill.message).toBeTruthy();
    expect(fs.existsSync(path.join(legacyGroupPath, ".agents"))).toBe(false);
    expect(fs.existsSync(path.join(legacyGroupPath, ".claude"))).toBe(false);
  });

  it("should fail closed on planted symlinks at managed skill paths without writing outside the group root", async () => {
    const stateDir = path.join(tmp, "state-us1-symlink-guard");
    const outsideTrap = path.join(tmp, "outside-trap");
    fs.mkdirSync(outsideTrap, { recursive: true });

    const app = await makeApp({ stateDir });
    const created = await call(app, "POST", "/v1/groups", { name: "Guard Test", id: "guard-test" });
    const groupPath = created.json().group.path as string;

    // Replace .agents with a symlink pointing outside the group root
    fs.rmSync(path.join(groupPath, ".agents"), { recursive: true, force: true });
    fs.symlinkSync(outsideTrap, path.join(groupPath, ".agents"), "dir");

    const inspected = await call(app, "GET", "/v1/groups/guard-test");
    expect(inspected.statusCode).toBe(200);
    expect(inspected.json().group.skill.status).toBe("error");
    expect(inspected.json().group.skill.message).toMatch(/symlink|unexpected/i);

    // Linking a member still succeeds for member metadata, records degraded skill status, and never writes into outsideTrap
    const linked = await call(app, "POST", "/v1/groups/guard-test/members", { path: apiRepo, alias: "api" });
    expect(linked.statusCode).toBe(201);
    expect(linked.json().member.alias).toBe("api");
    expect(linked.json().group.skill.status).toBe("error");
    expect(fs.readdirSync(outsideTrap)).toEqual([]);
  });
});

describe("Project Group Workspace Agent Skill — US2: Reliable File Browsing & Searching Across Symlinks", () => {
  it("should teach symlink-aware file browsing, searching, spec separation, broken link handling, and traversal boundaries", async () => {
    const stateDir = path.join(tmp, "state-us2-content");
    const app = await makeApp({ stateDir });

    const created = await call(app, "POST", "/v1/groups", { name: "Browse Skill", id: "browse-skill" });
    const groupPath = created.json().group.path as string;

    const skillMd = fs.readFileSync(path.join(groupPath, SKILL_PATHS[0], "SKILL.md"), "utf8");
    const playbookMd = fs.readFileSync(
      path.join(groupPath, SKILL_PATHS[0], "references/symlink-playbook.md"),
      "utf8",
    );

    // SKILL.md must explicitly cover every US2 / FR-003 pedagogical requirement
    expect(skillMd).toMatch(/skip symbolic links|skip symlinks/i);
    expect(skillMd).toContain("rg");
    expect(skillMd).toContain("find");
    expect(skillMd).toContain("references/members.md");
    expect(skillMd).toMatch(/\.specify\//);
    expect(skillMd).toContain("broken_target");
    expect(skillMd).toContain("missing_link");
    expect(skillMd).toContain("inaccessible");
    expect(skillMd).toMatch(/node_modules/);
    expect(skillMd).toMatch(/unregistered symlinks|registered member/i);

    // Playbook must include concrete bounded browsing/searching commands
    expect(playbookMd).toContain("find -H");
    expect(playbookMd).toContain("ls -la");
    expect(playbookMd).toContain("readlink");
    expect(playbookMd).toMatch(/grep|rg/);
    expect(playbookMd).toMatch(/\.specify/);
    expect(playbookMd).toMatch(/node_modules/);
  });

  it("should locate files across 3 symlinked member repos, isolate group vs member .specify, report broken links, and block nested symlink escapes", async () => {
    const stateDir = path.join(tmp, "state-us2-fixture");
    const app = await makeApp({ stateDir });

    // Create an external secret outside all registered members and link it inside a member repo
    const outsideBoundary = path.join(tmp, "outside-secret-repo");
    fs.mkdirSync(outsideBoundary, { recursive: true });
    fs.writeFileSync(path.join(outsideBoundary, "leak.ts"), "export const SECRET_OUTSIDE = 'escape';\n");

    const nestedMemberRepo = path.join(tmp, "nested-member-repo");
    fs.mkdirSync(path.join(nestedMemberRepo, "src"), { recursive: true });
    fs.writeFileSync(path.join(nestedMemberRepo, "src", "feature.ts"), "export const NESTED_MARKER = 'ok';\n");
    fs.symlinkSync(outsideBoundary, path.join(nestedMemberRepo, "external-escape-link"), "dir");

    const ephemeralRepo = path.join(tmp, "broken-member-repo");
    fs.mkdirSync(ephemeralRepo, { recursive: true });

    const created = await call(app, "POST", "/v1/groups", { name: "Search Fixture", id: "search-fixture" });
    const groupPath = created.json().group.path as string;

    await call(app, "POST", "/v1/groups/search-fixture/members", { path: apiRepo, alias: "api" });
    await call(app, "POST", "/v1/groups/search-fixture/members", { path: webRepo, alias: "web" });
    await call(app, "POST", "/v1/groups/search-fixture/members", { path: nestedMemberRepo, alias: "nested" });
    await call(app, "POST", "/v1/groups/search-fixture/members", { path: ephemeralRepo, alias: "stale" });

    // Seed group-level .specify distinct from api/.specify
    fs.mkdirSync(path.join(groupPath, ".specify", "memory"), { recursive: true });
    fs.writeFileSync(path.join(groupPath, ".specify", "memory", "constitution.md"), "# Group Root Constitution\n");

    // Break the 4th member target externally
    fs.rmSync(ephemeralRepo, { recursive: true, force: true });

    // Verify naive `find . -name "*.ts"` from group root misses symlinked member files
    const naiveOut = execFileSync("find", [".", "-name", "*.ts"], { cwd: groupPath, encoding: "utf8" }).trim();
    expect(naiveOut).toBe("");

    // Execute the playbook's bounded `find -H <healthy-member>` pattern from groupRoot (follows ONLY top-level member symlink)
    const grp = (await call(app, "GET", "/v1/groups/search-fixture")).json().group as {
      members: Array<{ alias: string; health: string }>;
    };
    const healthyAliases = grp.members.filter((m) => m.health === "healthy").map((m) => m.alias);
    const brokenAliases = grp.members.filter((m) => m.health === "broken_target").map((m) => m.alias);
    expect(healthyAliases.sort()).toEqual(["api", "nested", "web"]);
    expect(brokenAliases).toEqual(["stale"]);

    const foundFiles = execFileSync(
      "find",
      ["-H", ...healthyAliases, "-type", "f", "(", "-name", "*.ts", "-o", "-name", "*.tsx", ")"],
      { cwd: groupPath, encoding: "utf8" },
    )
      .trim()
      .split("\n")
      .filter(Boolean)
      .sort();

    expect(foundFiles).toEqual(["api/src/server.ts", "nested/src/feature.ts", "web/src/app.tsx"]);
    // Nested internal symlink pointing outside member boundary was NOT traversed
    expect(foundFiles.some((f) => f.includes("leak.ts"))).toBe(false);

    // Group-level and member-level .specify remain clearly separated
    const groupConstitution = fs.readFileSync(path.join(groupPath, ".specify/memory/constitution.md"), "utf8");
    const memberConstitution = fs.readFileSync(path.join(groupPath, "api/.specify/memory/constitution.md"), "utf8");
    expect(groupConstitution).toContain("Group Root Constitution");
    expect(memberConstitution).toContain("API Constitution");
  });
});

describe("Project Group Workspace Agent Skill — US3: Safe Shell Script Inspection & Resolved-Directory Execution", () => {
  it("should teach shell script inspection, resolved-directory execution, safe quoting, isolation, and destructive confirmation", async () => {
    const stateDir = path.join(tmp, "state-us3-content");
    const app = await makeApp({ stateDir });

    const created = await call(app, "POST", "/v1/groups", { name: "Exec Skill", id: "exec-skill" });
    const groupPath = created.json().group.path as string;

    const skillMd = fs.readFileSync(path.join(groupPath, SKILL_PATHS[0], "SKILL.md"), "utf8");
    const playbookMd = fs.readFileSync(
      path.join(groupPath, SKILL_PATHS[0], "references/symlink-playbook.md"),
      "utf8",
    );

    // SKILL.md must explicitly cover every US3 / FR-004 requirement
    expect(skillMd).toMatch(/read.*shell script.*before|inspect before executing/i);
    expect(skillMd).toMatch(/shebang|interpreter/i);
    expect(skillMd).toContain("cd -P");
    expect(skillMd).toMatch(/canonical/i);
    expect(skillMd).toMatch(/double-quote|quote/i);
    expect(skillMd).toMatch(/subshell|isolat/i);
    expect(skillMd).toMatch(/confirm.*before|confirmation before/i);

    // Playbook must include concrete inspect-then-run-in-resolved-directory examples
    expect(playbookMd).toContain("cd -P");
    expect(playbookMd).toMatch(/dirname "\$0"|BASH_SOURCE/);
    expect(playbookMd).toMatch(/spaces/i);
    expect(playbookMd).toMatch(/destructive|confirm/i);
  });

  it("should execute a member shell script relying on physical directory & relative paths inside a spaced target without polluting groupRoot or siblings", async () => {
    const stateDir = path.join(tmp, "state-us3-fixture");
    const app = await makeApp({ stateDir });

    const scriptPath = path.join(spacedRepo, "scripts", "verify.sh");
    fs.writeFileSync(
      scriptPath,
      [
        "#!/bin/sh",
        "set -eu",
        'SCRIPT_DIR="$(CDPATH="" cd -P -- "$(dirname "$0")/.." && pwd -P)"',
        'CURRENT_PHYS="$(pwd -P)"',
        'if [ "$CURRENT_PHYS" != "$SCRIPT_DIR" ]; then',
        '  echo "WRONG_CWD:$CURRENT_PHYS!=$SCRIPT_DIR" >&2',
        "  exit 2",
        "fi",
        'DATA="$(cat ./data.txt)"',
        'printf "%s\\n" "$DATA" > ./.verify-ran',
        'printf "OK:%s\\n" "$DATA"',
      ].join("\n") + "\n",
      { mode: 0o755 },
    );

    const created = await call(app, "POST", "/v1/groups", { name: "Script Fixture", id: "script-fixture" });
    const groupPath = created.json().group.path as string;
    await call(app, "POST", "/v1/groups/script-fixture/members", { path: spacedRepo, alias: "payments" });
    await call(app, "POST", "/v1/groups/script-fixture/members", { path: webRepo, alias: "web" });

    // 1. Inspect script contents first (must be readable via symlink)
    const inspectedScript = fs.readFileSync(path.join(groupPath, "payments", "scripts", "verify.sh"), "utf8");
    expect(inspectedScript).toContain("cat ./data.txt");

    // 2. Naive execution from groupRoot fails (demonstrating why resolved-directory execution is required)
    let naiveFailed = false;
    try {
      execFileSync("sh", ["payments/scripts/verify.sh"], { cwd: groupPath, encoding: "utf8", stdio: "pipe" });
    } catch {
      naiveFailed = true;
    }
    expect(naiveFailed).toBe(true);

    // 3. Playbook pattern: isolated subshell entering canonical physical directory via `cd -P` with safe quoting
    const out = execFileSync(
      "sh",
      ["-c", '( cd -P -- "payments" && sh "./scripts/verify.sh" ) && ( cd -P -- "web" && pwd -P )'],
      { cwd: groupPath, encoding: "utf8" },
    );
    expect(out).toContain("OK:PAYMENTS_DATA_OK");
    expect(out).toContain(webRepo);

    // Marker exists ONLY inside spacedRepo; groupRoot and sibling webRepo remain completely untouched
    expect(fs.readFileSync(path.join(spacedRepo, ".verify-ran"), "utf8").trim()).toBe("PAYMENTS_DATA_OK");
    expect(fs.existsSync(path.join(groupPath, ".verify-ran"))).toBe(false);
    expect(fs.existsSync(path.join(webRepo, ".verify-ran"))).toBe(false);
  });
});

describe("Project Group Workspace Agent Skill — US4: Lifecycle Coexistence, Sync Endpoint & Deletion Safety", () => {
  it("should preserve project-group-workspace and user custom skills/notes during specify init --here and refresh Group .specify status", async () => {
    const stateDir = path.join(tmp, "state-us4-init");
    const app = await makeApp({ stateDir });

    const created = await call(app, "POST", "/v1/groups", { name: "Init Coexist", id: "init-coexist" });
    const groupPath = created.json().group.path as string;

    // Seed user-owned files & a custom user skill inside .agents/skills/
    fs.writeFileSync(path.join(groupPath, "USER_NOTES.md"), "important user note\n");
    const customSkillDir = path.join(groupPath, ".agents", "skills", "team-rules");
    fs.mkdirSync(customSkillDir, { recursive: true });
    fs.writeFileSync(path.join(customSkillDir, "SKILL.md"), "---\nname: team-rules\ndescription: Custom.\n---\n");

    const membersBefore = fs.readFileSync(path.join(groupPath, SKILL_PATHS[0], "references/members.md"), "utf8");
    expect(membersBefore).toContain("`Not initialized`");

    const initRes = await call(app, "POST", "/v1/groups/init-coexist/init", {
      integrations: ["claude", "agy"],
      script: "sh",
    });
    expect(initRes.statusCode).toBe(200);
    expect(initRes.json().group.initialized).toBe(true);
    expect(initRes.json().group.skill.status).toBe("synced");

    const membersAfter = fs.readFileSync(path.join(groupPath, SKILL_PATHS[0], "references/members.md"), "utf8");
    expect(membersAfter).toContain("`Initialized`");
    expect(fs.readFileSync(path.join(groupPath, "USER_NOTES.md"), "utf8")).toBe("important user note\n");
    expect(fs.readFileSync(path.join(customSkillDir, "SKILL.md"), "utf8")).toContain("team-rules");
  });

  it("should support pure-read drift detection and POST /v1/groups/:groupId/skill/sync with telemetry, readonly 403, and symlink 409", async () => {
    const stateDir = path.join(tmp, "state-us4-sync");
    const telemetryLog = path.join(stateDir, "telemetry.jsonl");
    const app = await makeApp({ stateDir, telemetryLog });

    const created = await call(app, "POST", "/v1/groups", { name: "Sync Group", id: "sync-group" });
    const groupPath = created.json().group.path as string;

    // 1. Missing managed file -> GET reports missing without mutating -> POST /skill/sync restores & logs telemetry
    const skillMdPath = path.join(groupPath, SKILL_PATHS[0], "SKILL.md");
    fs.unlinkSync(skillMdPath);

    const missingRes = await call(app, "GET", "/v1/groups/sync-group");
    expect(missingRes.statusCode).toBe(200);
    expect(missingRes.json().group.skill.status).toBe("missing");
    expect(fs.existsSync(skillMdPath)).toBe(false);

    const syncedRes = await call(app, "POST", "/v1/groups/sync-group/skill/sync");
    expect(syncedRes.statusCode).toBe(200);
    expect(syncedRes.json().ok).toBe(true);
    expect(syncedRes.json().group.skill.status).toBe("synced");
    expect(fs.existsSync(skillMdPath)).toBe(true);
    expect(fs.statSync(skillMdPath).mode & 0o777).toBe(0o600);

    const lines = fs
      .readFileSync(telemetryLog, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines.some((e) => e.group === "sync-group" && e.action === "group_skill_sync" && e.status === 200)).toBe(
      true,
    );

    // 2. Outdated file -> GET reports outdated -> POST /skill/sync restores
    fs.writeFileSync(path.join(groupPath, SKILL_PATHS[1], "references/members.md"), "# hand tampered\n");
    expect((await call(app, "GET", "/v1/groups/sync-group")).json().group.skill.status).toBe("outdated");
    expect((await call(app, "POST", "/v1/groups/sync-group/skill/sync")).json().group.skill.status).toBe("synced");

    // 3. Planted symlink -> POST /skill/sync fails closed with 409 unexpected_skill_entry
    const outsideDir = path.join(tmp, "sync-outside-trap");
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.rmSync(path.join(groupPath, SKILL_PATHS[1]), { recursive: true, force: true });
    fs.symlinkSync(outsideDir, path.join(groupPath, SKILL_PATHS[1]), "dir");

    const conflictRes = await call(app, "POST", "/v1/groups/sync-group/skill/sync");
    expect(conflictRes.statusCode).toBe(409);
    expect(conflictRes.json().error.code).toBe("unexpected_skill_entry");
    expect(fs.readdirSync(outsideDir)).toEqual([]);

    // 4. Read-only mode blocks POST /skill/sync with 403
    const roApp = await makeApp({ stateDir, readonly: true });
    const roSync = await call(roApp, "POST", "/v1/groups/sync-group/skill/sync");
    expect(roSync.statusCode).toBe(403);
    expect(roSync.json().error.code).toBe("read_only_mode");
  });

  it("should separate Studio-managed skill entries (managedEntries) from user-owned files (ownedEntries) in deletion preview", async () => {
    const stateDir = path.join(tmp, "state-us4-deletion-preview");
    const app = await makeApp({ stateDir });

    const created = await call(app, "POST", "/v1/groups", { name: "Preview Clean", id: "preview-clean" });
    const groupPath = created.json().group.path as string;
    await call(app, "POST", "/v1/groups/preview-clean/members", { path: apiRepo, alias: "api" });

    // Clean group: ownedEntries must be empty; managedEntries lists both managed skill directories
    const cleanPreview = (await call(app, "GET", "/v1/groups/preview-clean/deletion-preview")).json().preview;
    expect(cleanPreview.hasSpecify).toBe(false);
    expect(cleanPreview.ownedEntries).toEqual([]);
    expect(cleanPreview.managedEntries).toEqual([
      { name: ".agents/skills/project-group-workspace", kind: "directory" },
      { name: ".claude/skills/project-group-workspace", kind: "directory" },
    ]);
    expect(cleanPreview.linkedMembers).toEqual([{ alias: "api", path: apiRepo }]);

    // Add real user-owned entries (NOTES.md, .specify, custom skill under .agents/skills/, custom file under .claude/)
    fs.writeFileSync(path.join(groupPath, "NOTES.md"), "user notes\n");
    fs.mkdirSync(path.join(groupPath, ".specify"), { recursive: true });
    fs.mkdirSync(path.join(groupPath, ".agents", "skills", "team-notes"), { recursive: true });
    fs.writeFileSync(path.join(groupPath, ".agents", "skills", "team-notes", "SKILL.md"), "# Team\n");
    fs.writeFileSync(path.join(groupPath, ".claude", "CLAUDE.md"), "# User Claude Rules\n");

    const dirtyPreview = (await call(app, "GET", "/v1/groups/preview-clean/deletion-preview")).json().preview;
    expect(dirtyPreview.hasSpecify).toBe(true);
    expect(dirtyPreview.ownedEntries).toEqual([
      { name: ".agents/skills/team-notes", kind: "directory" },
      { name: ".claude/CLAUDE.md", kind: "file" },
      { name: ".specify", kind: "directory" },
      { name: "NOTES.md", kind: "file" },
    ]);
    expect(dirtyPreview.managedEntries).toEqual([
      { name: ".agents/skills/project-group-workspace", kind: "directory" },
      { name: ".claude/skills/project-group-workspace", kind: "directory" },
    ]);
  });
});
