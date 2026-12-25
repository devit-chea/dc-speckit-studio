import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { openErdDatabase } from "../src/db/database.js";
import {
  erdColumns,
  erdConversations,
  erdDiagramFrames,
  erdDiagrams,
  erdDomains,
  erdNamespaces,
  erdProjects,
  erdTables,
} from "../src/db/schema.js";

const INITIAL_UP_SQL_PATH = fileURLToPath(new URL("../drizzle/0000_erd_initial.sql", import.meta.url));
const DOWN_SQL_PATH = fileURLToPath(new URL("../drizzle/0000_erd_initial.down.sql", import.meta.url));
const MIGRATION_0001_DOWN_SQL_PATH = fileURLToPath(
  new URL("../drizzle/0001_project_scoped_entity_keys.down.sql", import.meta.url),
);
const tmpDirs: string[] = [];

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("ERD SQLite database engine & migrations", () => {
  it("should apply initial migration, enforce FK cascade delete, and roll back cleanly with down.sql", () => {
    const handle = openErdDatabase(null);
    const now = new Date().toISOString();

    handle.db
      .insert(erdProjects)
      .values({
        id: "demo",
        name: "Demo",
        description: "",
        revision: 1,
        workspacePath: "/tmp/demo",
        createdAt: now,
        updatedAt: now,
      })
      .run();

    handle.db
      .insert(erdNamespaces)
      .values({ id: "ns_1", projectId: "demo", name: "public", description: "", createdAt: now, updatedAt: now })
      .run();

    handle.db
      .insert(erdConversations)
      .values({
        id: "conv_1",
        projectId: "demo",
        gatewaySessionId: "gw_1",
        harnessSessionId: "oc_1",
        agentId: "opencode",
        agentLabel: "OpenCode",
        title: "Auth",
        defaultScope: "active_diagram",
        status: "ready",
        isArchived: false,
        lastActivityAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    handle.db.delete(erdProjects).where(eq(erdProjects.id, "demo")).run();
    const remainingNs = handle.db.select({ id: erdNamespaces.id }).from(erdNamespaces).all();
    const remainingConv = handle.db.select({ id: erdConversations.id }).from(erdConversations).all();
    expect(remainingNs).toHaveLength(0);
    expect(remainingConv).toHaveLength(0);

    // Execute paired rollback script and verify all 16 ERD tables are dropped
    const downSql = fs.readFileSync(DOWN_SQL_PATH, "utf8");
    handle.sqlite.exec(downSql);
    const tables = handle.sqlite
      .prepare("select name from sqlite_master where type = 'table' and name like 'erd_%'")
      .all();
    expect(tables).toHaveLength(0);
    handle.close();
  });

  it("should refuse to open a database migrated by a newer speckit-erd version", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "speckit-erd-db-"));
    tmpDirs.push(dir);
    const handle = openErdDatabase(dir);
    handle.sqlite
      .prepare("insert into __drizzle_migrations (hash, created_at) values ('future_hash', ?)")
      .run(Date.now() + 999_999_999);
    handle.close();

    expect(() => openErdDatabase(dir)).toThrow(/created by a newer speckit-erd/);
  });

  it("should upgrade an existing 0000_erd_initial database to 0001_project_scoped_entity_keys cleanly and support rollback", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "speckit-erd-mig-"));
    tmpDirs.push(dir);
    const dbFile = path.join(dir, "erd.db");
    const now = new Date().toISOString();

    // Seed a database at migration 0000_erd_initial
    const raw = new Database(dbFile);
    const initialSql = fs.readFileSync(INITIAL_UP_SQL_PATH, "utf8");
    raw.exec(initialSql);
    raw.exec(`
      CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric);
      INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('0000_initial', 1796542554298);
    `);
    raw
      .prepare(
        "INSERT INTO erd_projects (id, name, description, revision, workspace_path, created_at, updated_at) VALUES (?, ?, '', 1, '/tmp/p1', ?, ?)",
      )
      .run("proj-a", "Proj A", now, now);
    raw
      .prepare(
        "INSERT INTO erd_namespaces (id, project_id, name, description, created_at, updated_at) VALUES ('ns_public', 'proj-a', 'public', '', ?, ?)",
      )
      .run(now, now);
    raw
      .prepare(
        "INSERT INTO erd_domains (id, project_id, name, description, color_token, created_at, updated_at) VALUES ('dom_identity', 'proj-a', 'Identity', '', 'blue', ?, ?)",
      )
      .run(now, now);
    raw
      .prepare(
        "INSERT INTO erd_tables (id, project_id, namespace_id, domain_id, name, note, tags_json, created_at, updated_at) VALUES ('tbl_users', 'proj-a', 'ns_public', 'dom_identity', 'users', '', '[]', ?, ?)",
      )
      .run(now, now);
    raw
      .prepare(
        "INSERT INTO erd_columns (id, project_id, table_id, name, data_type, is_primary_key, is_nullable, sort_order, created_at, updated_at) VALUES ('col_users_id', 'proj-a', 'tbl_users', 'id', 'uuid', 1, 0, 0, ?, ?)",
      )
      .run(now, now);
    raw
      .prepare(
        "INSERT INTO erd_diagrams (id, project_id, name, mode, created_at, updated_at) VALUES ('diag_1', 'proj-a', 'Overview', 'all', ?, ?)",
      )
      .run(now, now);
    raw
      .prepare(
        "INSERT INTO erd_diagram_frames (id, diagram_id, project_id, domain_id, label, created_at, updated_at) VALUES ('frm_1', 'diag_1', 'proj-a', 'dom_identity', 'Identity', ?, ?)",
      )
      .run(now, now);
    raw.close();

    // Open with openErdDatabase -> triggers 0001 migration automatically
    const handle = openErdDatabase(dir);

    // Existing data preserved
    expect(handle.db.select({ id: erdTables.id }).from(erdTables).all()).toHaveLength(1);
    expect(handle.db.select({ id: erdColumns.id }).from(erdColumns).all()).toHaveLength(1);
    expect(handle.db.select({ id: erdDiagramFrames.id }).from(erdDiagramFrames).all()).toHaveLength(1);

    // Second project can now insert identical entity IDs without collision
    handle.db
      .insert(erdProjects)
      .values({ id: "proj-b", name: "Proj B", description: "", revision: 1, workspacePath: "/tmp/p2", createdAt: now, updatedAt: now })
      .run();
    handle.db
      .insert(erdNamespaces)
      .values({ id: "ns_public", projectId: "proj-b", name: "public", description: "", createdAt: now, updatedAt: now })
      .run();
    handle.db
      .insert(erdDomains)
      .values({ id: "dom_identity", projectId: "proj-b", name: "Identity", description: "", colorToken: "blue", createdAt: now, updatedAt: now })
      .run();
    handle.db
      .insert(erdTables)
      .values({ id: "tbl_users", projectId: "proj-b", namespaceId: "ns_public", domainId: "dom_identity", name: "users", note: "", tagsJson: "[]", createdAt: now, updatedAt: now })
      .run();
    handle.db
      .insert(erdColumns)
      .values({ id: "col_users_id", projectId: "proj-b", tableId: "tbl_users", name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false, sortOrder: 0, createdAt: now, updatedAt: now })
      .run();
    handle.db
      .insert(erdDiagrams)
      .values({ id: "diag_2", projectId: "proj-b", name: "Overview", mode: "all", createdAt: now, updatedAt: now })
      .run();
    handle.db
      .insert(erdDiagramFrames)
      .values({ id: "frm_2", diagramId: "diag_2", projectId: "proj-b", domainId: "dom_identity", label: "Identity", createdAt: now, updatedAt: now })
      .run();

    // Cascade delete of proj-b works cleanly (even with non-null domain_id on tables & frames) and preserves proj-a
    handle.db.delete(erdProjects).where(eq(erdProjects.id, "proj-b")).run();
    expect(handle.db.select({ id: erdTables.id }).from(erdTables).all()).toHaveLength(1);
    expect(handle.db.select({ id: erdColumns.id }).from(erdColumns).all()).toHaveLength(1);
    expect(handle.sqlite.pragma("foreign_key_check")).toEqual([]);

    // Paired down migration restores 0000 schema cleanly when IDs are globally unique
    const down0001 = fs.readFileSync(MIGRATION_0001_DOWN_SQL_PATH, "utf8");
    handle.sqlite.exec(down0001);
    expect(handle.sqlite.pragma("foreign_key_check")).toEqual([]);
    expect(handle.db.select({ id: erdTables.id }).from(erdTables).all()).toHaveLength(1);
    handle.close();
  });
});
