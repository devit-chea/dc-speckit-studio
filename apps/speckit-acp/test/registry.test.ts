import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openRegistryDatabase, REGISTRY_FILE, type RegistryDatabase } from "../src/registry/database.js";
import type { NewSessionRow } from "../src/registry/schema.js";
import { normalizeTitleSource, SessionRegistry } from "../src/registry/session-registry.js";
import { HarnessUsageStore } from "../src/usage/store.js";
import type { HarnessUsageSnapshot } from "../src/usage/types.js";

const opened: RegistryDatabase[] = [];
const tempDirs: string[] = [];

function openMemory(): SessionRegistry {
  const database = openRegistryDatabase(null);
  opened.push(database);
  return new SessionRegistry(database.db);
}

function tempStateDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "speckit-acp-registry-"));
  tempDirs.push(dir);
  return path.join(dir, "state");
}

function row(overrides: Partial<NewSessionRow> = {}): NewSessionRow {
  const at = "2026-11-28T10:00:00.000Z";
  return {
    id: crypto.randomUUID(),
    projectId: "demo",
    agentId: "claude",
    agentSessionId: crypto.randomUUID(),
    cwd: "/tmp/demo",
    canLoad: true,
    canResume: true,
    canDelete: false,
    createdAt: at,
    updatedAt: at,
    lastActivityAt: at,
    ...overrides,
  };
}

afterEach(() => {
  for (const database of opened.splice(0)) database.close();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("session registry", () => {
  it("should store a session and read it back with defaults applied", () => {
    const registry = openMemory();
    const session = row({ agentInfo: { name: "Claude Agent", version: "0.113.0" } });
    registry.insert(session);
    expect(registry.get(session.id)).toMatchObject({
      id: session.id,
      agentSessionId: session.agentSessionId,
      status: "starting",
      isArchived: false,
      isTitleCustom: false,
      turnCount: 0,
      agentInfo: { name: "Claude Agent", version: "0.113.0" },
    });
  });

  it("should list only one project's sessions, newest activity first", () => {
    const registry = openMemory();
    registry.insert(row({ id: crypto.randomUUID(), lastActivityAt: "2026-11-28T08:00:00.000Z" }));
    const newest = row({ lastActivityAt: "2026-11-28T12:00:00.000Z" });
    registry.insert(newest);
    registry.insert(row({ projectId: "other" }));
    const listed = registry.listForProject("demo");
    expect(listed).toHaveLength(2);
    expect(listed[0]?.id).toBe(newest.id);
    expect(listed.every((s) => s.projectId === "demo")).toBe(true);
  });

  it("should batch-list sessions across multiple projects, newest activity first, and return empty for no projects", () => {
    const registry = openMemory();
    const oldest = row({ projectId: "alpha", lastActivityAt: "2026-11-28T08:00:00.000Z" });
    const middle = row({ projectId: "beta", lastActivityAt: "2026-11-28T10:00:00.000Z" });
    const newest = row({ projectId: "erd:schema", lastActivityAt: "2026-11-28T12:00:00.000Z" });
    const hidden = row({ projectId: "secret", lastActivityAt: "2026-11-28T13:00:00.000Z" });
    for (const s of [oldest, middle, newest, hidden]) registry.insert(s);

    expect(registry.listForProjects([])).toEqual([]);
    const listed = registry.listForProjects(["alpha", "beta", "erd:schema", "alpha"]);
    expect(listed.map((s) => s.id)).toEqual([newest.id, middle.id, oldest.id]);
  });

  it("should reject a second Studio session for the same agent conversation", () => {
    const registry = openMemory();
    const first = row();
    registry.insert(first);
    expect(() => registry.insert(row({ agentSessionId: first.agentSessionId }))).toThrow(/UNIQUE/);
  });

  it("should store malformed agent info as null", () => {
    const registry = openMemory();
    for (const agentInfo of [{ name: 42 }, { name: "x".repeat(201) }, { name: "ok", version: 7 }, "Claude"]) {
      const session = row({ agentInfo: agentInfo as never });
      registry.insert(session);
      expect(registry.get(session.id)?.agentInfo).toBeNull();
    }
  });

  it("should update a session and stamp updated_at", () => {
    const database = openRegistryDatabase(null);
    opened.push(database);
    const registry = new SessionRegistry(database.db, () => "2026-11-28T11:00:00.000Z");
    const session = row();
    registry.insert(session);
    expect(registry.update(session.id, { title: "Spec review", isTitleCustom: true })).toBe(true);
    expect(registry.get(session.id)).toMatchObject({ title: "Spec review", isTitleCustom: true, updatedAt: "2026-11-28T11:00:00.000Z" });
  });

  it("should delete a session in one step", () => {
    const registry = openMemory();
    const session = row();
    registry.insert(session);
    expect(registry.delete(session.id)).toBe(true);
    expect(registry.get(session.id)).toBeNull();
    expect(registry.delete(session.id)).toBe(false);
  });

  it("should treat ids that are not UUIDs as unknown instead of querying", () => {
    const registry = openMemory();
    expect(registry.get("../etc/passwd")).toBeNull();
    expect(registry.delete("not-a-uuid")).toBe(false);
  });

  it("should mark sessions that were running at a restart as ended by the restart, keeping their activity time", () => {
    const registry = openMemory();
    const running = row({ status: "ready" });
    const starting = row({ status: "starting" });
    const ended = row({ status: "closed", endReason: "user" });
    for (const session of [running, starting, ended]) registry.insert(session);

    expect(registry.recoverAtStartup()).toBe(2);
    expect(registry.get(running.id)).toMatchObject({ status: "closed", endReason: "gateway_restart", lastActivityAt: running.lastActivityAt });
    expect(registry.get(starting.id)).toMatchObject({ status: "closed", endReason: "gateway_restart" });
    expect(registry.get(ended.id)).toMatchObject({ status: "closed", endReason: "user" });
  });
});

describe("registry database file", () => {
  it("should create the database owner-only inside an owner-only directory", () => {
    const stateDir = tempStateDir();
    opened.push(openRegistryDatabase(stateDir));
    expect(fs.statSync(stateDir).mode & 0o777).toBe(0o700);
    expect(fs.statSync(path.join(stateDir, REGISTRY_FILE)).mode & 0o777).toBe(0o600);
  });

  it("should keep sessions across reopening the same file", () => {
    const stateDir = tempStateDir();
    const first = openRegistryDatabase(stateDir);
    const session = row();
    new SessionRegistry(first.db).insert(session);
    first.close();

    const second = openRegistryDatabase(stateDir);
    opened.push(second);
    expect(new SessionRegistry(second.db).get(session.id)?.agentSessionId).toBe(session.agentSessionId);
  });

  it("should refuse a database migrated by a newer gateway", () => {
    const stateDir = tempStateDir();
    openRegistryDatabase(stateDir).close();
    const raw = new Database(path.join(stateDir, REGISTRY_FILE));
    raw.prepare("insert into __drizzle_migrations (hash, created_at) values (?, ?)").run("future", Number.MAX_SAFE_INTEGER);
    raw.close();
    expect(() => openRegistryDatabase(stateDir)).toThrow(/newer speckit-acp/);
  });

  it("should refuse to start on a file that is not a database instead of starting empty", () => {
    const stateDir = tempStateDir();
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(stateDir, REGISTRY_FILE), "this is not sqlite".repeat(200));
    expect(() => openRegistryDatabase(stateDir)).toThrow(/session registry .*sessions\.db/i);
  });
});

describe("registry performance (spec SC-003, SC-004)", () => {
  const SESSIONS = 1_000;
  const PROJECTS = 10;
  const LIST_BUDGET_MS = 200;
  const OPEN_BUDGET_MS = 2_000;

  it("should open a registry of 1,000 sessions and list one project's sessions within budget", () => {
    const stateDir = tempStateDir();
    const seeded = openRegistryDatabase(stateDir);
    const registry = new SessionRegistry(seeded.db);
    for (let i = 0; i < SESSIONS; i += 1) {
      const at = new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString();
      registry.insert(row({ projectId: `project-${i % PROJECTS}`, createdAt: at, updatedAt: at, lastActivityAt: at, turnCount: 3 }));
    }
    seeded.close();

    const openStarted = performance.now();
    const reopened = openRegistryDatabase(stateDir);
    opened.push(reopened);
    const openMs = performance.now() - openStarted;

    const listStarted = performance.now();
    const listed = new SessionRegistry(reopened.db).listForProject("project-3");
    const listMs = performance.now() - listStarted;

    expect(listed).toHaveLength(SESSIONS / PROJECTS);
    expect(openMs).toBeLessThan(OPEN_BUDGET_MS);
    expect(listMs).toBeLessThan(LIST_BUDGET_MS);
  });
});

describe("migration 0001_session_sandbox (up and down)", () => {
  it("should migrate a 0000 database to 0001 keeping rows with null sandbox columns, and reverse cleanly via down.sql", () => {
    const stateDir = tempStateDir();
    fs.mkdirSync(stateDir, { recursive: true });
    const dbFile = path.join(stateDir, REGISTRY_FILE);
    const drizzleDir = path.resolve(import.meta.dirname, "..", "drizzle");
    const up0000 = fs.readFileSync(path.join(drizzleDir, "0000_agent_sessions.sql"), "utf8");
    const down0001 = fs.readFileSync(path.join(drizzleDir, "0001_session_sandbox.down.sql"), "utf8");

    // Seed a database at schema 0000 only, with one existing row.
    const raw = new Database(dbFile);
    for (const stmt of up0000.split("--> statement-breakpoint")) {
      if (stmt.trim()) raw.exec(stmt);
    }
    raw.exec(`
      CREATE TABLE __drizzle_migrations (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at numeric
      );
    `);
    const journal = JSON.parse(fs.readFileSync(path.join(drizzleDir, "meta", "_journal.json"), "utf8")) as {
      entries: { tag: string; when: number }[];
    };
    const m0 = journal.entries.find((e) => e.tag === "0000_agent_sessions")!;
    raw.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)").run("seed-0000", m0.when);
    const existingId = crypto.randomUUID();
    raw
      .prepare(
        `INSERT INTO agent_sessions (id, project_id, agent_id, agent_session_id, cwd, has_speckit_tools, is_title_custom, is_archived, status, turn_count, can_load, can_resume, can_delete, created_at, updated_at, last_activity_at)
         VALUES (?, 'demo', 'claude', 'conv-1', '/tmp/demo', 1, 0, 0, 'closed', 2, 1, 1, 0, '2026-11-28T10:00:00.000Z', '2026-11-28T10:00:00.000Z', '2026-11-28T10:00:00.000Z')`,
      )
      .run(existingId);
    raw.close();

    // Opening applies 0001_session_sandbox.sql
    const migrated = openRegistryDatabase(stateDir);
    const registry = new SessionRegistry(migrated.db);
    const preserved = registry.get(existingId);
    expect(preserved).toMatchObject({
      id: existingId,
      sandboxName: null,
      sandboxMode: null,
      sandboxStatus: null,
      sandboxPolicy: null,
      exportBranch: null,
      exportCommit: null,
      exportedAt: null,
    });

    // Verify listSandboxed returns only rows with sandboxName
    const sbRow = row({
      sandboxName: "speckit-acp-111122223333",
      sandboxMode: "clone",
      sandboxStatus: "running",
      sandboxPolicy: { globalPreset: "allow-all", denyNetwork: ["example.com"] },
    });
    registry.insert(sbRow);
    expect(registry.listSandboxed().map((r) => r.id)).toEqual([sbRow.id]);
    migrated.close();

    // Applying down.sql restores schema 0000 columns
    const raw2 = new Database(dbFile);
    raw2.exec(down0001);
    const cols = (raw2.prepare("PRAGMA table_info(agent_sessions)").all() as { name: string }[]).map((c) => c.name);
    raw2.close();
    expect(cols).not.toContain("sandbox_name");
    expect(cols).not.toContain("sandbox_mode");
    expect(cols).not.toContain("exported_at");
    expect(cols).toContain("agent_session_id");
  });
});

describe("migration 0002_session_title_source (up, down, and legacy normalization)", () => {
  it("should migrate a 0001 database to 0002 preserving existing rows with null title_source, persist titleSource, and reverse cleanly via down.sql", () => {
    const stateDir = tempStateDir();
    fs.mkdirSync(stateDir, { recursive: true });
    const dbFile = path.join(stateDir, REGISTRY_FILE);
    const drizzleDir = path.resolve(import.meta.dirname, "..", "drizzle");
    const up0000 = fs.readFileSync(path.join(drizzleDir, "0000_agent_sessions.sql"), "utf8");
    const up0001 = fs.readFileSync(path.join(drizzleDir, "0001_session_sandbox.sql"), "utf8");
    const down0002 = fs.readFileSync(path.join(drizzleDir, "0002_session_title_source.down.sql"), "utf8");

    // Seed a database at schema 0001 only, with three legacy rows covering custom, provisional, and untitled states.
    const raw = new Database(dbFile);
    for (const sql of [up0000, up0001]) {
      for (const stmt of sql.split("--> statement-breakpoint")) {
        if (stmt.trim()) raw.exec(stmt);
      }
    }
    raw.exec(`
      CREATE TABLE __drizzle_migrations (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at numeric
      );
    `);
    const journal = JSON.parse(fs.readFileSync(path.join(drizzleDir, "meta", "_journal.json"), "utf8")) as {
      entries: { tag: string; when: number }[];
    };
    const m0 = journal.entries.find((e) => e.tag === "0000_agent_sessions")!;
    const m1 = journal.entries.find((e) => e.tag === "0001_session_sandbox")!;
    const insertMig = raw.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
    insertMig.run("seed-0000", m0.when);
    insertMig.run("seed-0001", m1.when);

    const legacyCustomId = crypto.randomUUID();
    const legacyProvisionalId = crypto.randomUUID();
    const legacyUntitledId = crypto.randomUUID();
    const insertRow = raw.prepare(
      `INSERT INTO agent_sessions (id, project_id, agent_id, agent_session_id, cwd, has_speckit_tools, title, is_title_custom, is_archived, status, turn_count, can_load, can_resume, can_delete, created_at, updated_at, last_activity_at)
       VALUES (?, 'demo', 'claude', ?, '/tmp/demo', 1, ?, ?, 0, 'closed', 1, 1, 1, 0, '2026-11-29T10:00:00.000Z', '2026-11-29T10:00:00.000Z', '2026-11-29T10:00:00.000Z')`,
    );
    insertRow.run(legacyCustomId, "conv-custom", "My manual name", 1);
    insertRow.run(legacyProvisionalId, "conv-prov", "Old prompt snippet", 0);
    insertRow.run(legacyUntitledId, "conv-untitled", null, 0);
    raw.close();

    // Opening applies 0002_session_title_source.sql
    const migrated = openRegistryDatabase(stateDir);
    const registry = new SessionRegistry(migrated.db);

    const customRow = registry.get(legacyCustomId)!;
    const provRow = registry.get(legacyProvisionalId)!;
    const untitledRow = registry.get(legacyUntitledId)!;
    expect(customRow.titleSource).toBeNull();
    expect(provRow.titleSource).toBeNull();
    expect(untitledRow.titleSource).toBeNull();

    // Legacy NULL title_source normalizes consistently on the read path (data-model.md §2)
    expect(normalizeTitleSource(customRow)).toBe("custom");
    expect(normalizeTitleSource(provRow)).toBe("provisional");
    expect(normalizeTitleSource(untitledRow)).toBeNull();

    // Explicit titleSource values persist and round-trip cleanly
    const generatedRow = row({ title: "Fix OAuth refresh race", titleSource: "generated" });
    registry.insert(generatedRow);
    expect(registry.get(generatedRow.id)?.titleSource).toBe("generated");
    expect(normalizeTitleSource(registry.get(generatedRow.id)!)).toBe("generated");

    expect(registry.update(generatedRow.id, { title: "Native agent title", titleSource: "native" })).toBe(true);
    expect(registry.get(generatedRow.id)?.titleSource).toBe("native");
    migrated.close();

    // Applying down.sql drops title_source while keeping existing columns intact
    const raw2 = new Database(dbFile);
    raw2.exec(down0002);
    const cols = (raw2.prepare("PRAGMA table_info(agent_sessions)").all() as { name: string }[]).map((c) => c.name);
    raw2.close();
    expect(cols).not.toContain("title_source");
    expect(cols).toContain("is_title_custom");
    expect(cols).toContain("title");
  });

  it("should fall back cleanly when normalizeTitleSource encounters an unknown string", () => {
    expect(normalizeTitleSource({ title: "A", isTitleCustom: false, titleSource: "native" })).toBe("native");
    expect(normalizeTitleSource({ title: "A", isTitleCustom: false, titleSource: "generated" })).toBe("generated");
    expect(normalizeTitleSource({ title: "A", isTitleCustom: true, titleSource: "bogus" as never })).toBe("custom");
    expect(normalizeTitleSource({ title: "A", isTitleCustom: false, titleSource: "bogus" as never })).toBe("provisional");
    expect(normalizeTitleSource({ title: null, isTitleCustom: false, titleSource: null })).toBeNull();
  });
});

describe("migration 0003_harness_usage_snapshots (up, down, and restart hydration — T12)", () => {
  it("should migrate 0002 to 0003, persist snapshots across reopen as isStale: true, and reverse cleanly via down.sql", () => {
    const stateDir = tempStateDir();
    fs.mkdirSync(stateDir, { recursive: true });
    const dbFile = path.join(stateDir, REGISTRY_FILE);
    const drizzleDir = path.resolve(import.meta.dirname, "..", "drizzle");
    const up0000 = fs.readFileSync(path.join(drizzleDir, "0000_agent_sessions.sql"), "utf8");
    const up0001 = fs.readFileSync(path.join(drizzleDir, "0001_session_sandbox.sql"), "utf8");
    const up0002 = fs.readFileSync(path.join(drizzleDir, "0002_session_title_source.sql"), "utf8");
    const down0003 = fs.readFileSync(path.join(drizzleDir, "0003_harness_usage_snapshots.down.sql"), "utf8");

    const raw = new Database(dbFile);
    for (const sql of [up0000, up0001, up0002]) {
      for (const stmt of sql.split("--> statement-breakpoint")) {
        if (stmt.trim()) raw.exec(stmt);
      }
    }
    raw.exec(`
      CREATE TABLE __drizzle_migrations (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at numeric
      );
    `);
    const journal = JSON.parse(fs.readFileSync(path.join(drizzleDir, "meta", "_journal.json"), "utf8")) as {
      entries: { tag: string; when: number }[];
    };
    const insertMig = raw.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
    for (const tag of ["0000_agent_sessions", "0001_session_sandbox", "0002_session_title_source"]) {
      insertMig.run(`seed-${tag}`, journal.entries.find((e) => e.tag === tag)!.when);
    }
    raw.close();

    const first = openRegistryDatabase(stateDir);
    const store = new HarnessUsageStore(first.db);
    const snapshot: HarnessUsageSnapshot = {
      harnessId: "claude",
      label: "Claude Code",
      shortLabel: "Claude",
      status: "ok",
      planLabel: "Max 5x",
      sourceLabel: "/usage",
      fetchedAt: "2026-12-02T14:00:00.000Z",
      isStale: false,
      retryAfterSeconds: null,
      statusMessage: null,
      guidance: null,
      pools: [
        {
          id: "claude-shared",
          windows: [
            {
              id: "claude-5h",
              label: "Current session (5h)",
              kind: "5h",
              usedPercent: 38,
              displayMode: "used",
              resetsAt: "2026-12-02T16:44:00.000Z",
            },
          ],
        },
      ],
      extra: null,
      localStats: null,
    };
    store.upsert(snapshot, { retryAfterUntil: "2026-12-02T14:05:00.000Z" });
    first.close();

    const reopened = openRegistryDatabase(stateDir);
    const reopenedStore = new HarnessUsageStore(reopened.db);
    const hydrated = reopenedStore.get("claude");
    expect(hydrated?.snapshot.isStale).toBe(true);
    expect(hydrated?.snapshot.pools[0]?.windows[0]?.usedPercent).toBe(38);
    expect(hydrated?.retryAfterUntil).toBe("2026-12-02T14:05:00.000Z");
    reopened.close();

    const raw2 = new Database(dbFile);
    raw2.exec(down0003);
    const tables = (
      raw2.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'harness_usage_snapshots'").all() as {
        name: string;
      }[]
    ).map((t) => t.name);
    raw2.close();
    expect(tables).toEqual([]);
  });

  it("should persist, update, list in order, and cascade-delete resolved session interactions", () => {
    const registry = openMemory();
    const session = row();
    registry.insert(session);

    registry.upsertInteraction(session.id, {
      id: "q-1",
      kind: "question",
      toolCallId: "tc-ask",
      turnIndex: 1,
      seqOrder: 1,
      question: {
        questionId: "q-1",
        mode: "form",
        message: "Choose layout",
        toolCallId: "tc-ask",
        title: null,
        description: null,
        fields: [],
        url: null,
        urlHost: null,
        isUrlSafe: false,
        elicitationId: null,
        unsupportedReason: null,
      },
      resolution: { outcome: "accepted", content: { layout: "sibling" } },
    });

    registry.upsertInteraction(session.id, {
      id: "p-1",
      kind: "permission",
      toolCallId: "tc-bash",
      turnIndex: 1,
      seqOrder: 2,
      requestId: "p-1",
      toolCall: { toolCallId: "tc-bash", title: "Run build", kind: "execute" },
      options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
      resolution: { optionId: "allow" },
    });

    // Updating an existing interaction (e.g. URL question accepted -> completed) preserves seqOrder.
    registry.upsertInteraction(session.id, {
      id: "q-1",
      kind: "question",
      toolCallId: "tc-ask",
      turnIndex: 1,
      seqOrder: 99,
      question: {
        questionId: "q-1",
        mode: "form",
        message: "Choose layout",
        toolCallId: "tc-ask",
        title: null,
        description: null,
        fields: [],
        url: null,
        urlHost: null,
        isUrlSafe: false,
        elicitationId: null,
        unsupportedReason: null,
      },
      resolution: { outcome: "completed" },
    });

    const listed = registry.listInteractions(session.id);
    expect(listed).toHaveLength(2);
    expect(listed[0]).toMatchObject({
      id: "q-1",
      kind: "question",
      toolCallId: "tc-ask",
      seqOrder: 1,
      resolution: { outcome: "completed" },
    });
    expect(listed[1]).toMatchObject({
      id: "p-1",
      kind: "permission",
      toolCallId: "tc-bash",
      seqOrder: 2,
      resolution: { optionId: "allow" },
    });

    expect(registry.delete(session.id)).toBe(true);
    expect(registry.listInteractions(session.id)).toEqual([]);
  });
});
