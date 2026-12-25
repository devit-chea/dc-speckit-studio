import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as schema from "./schema.js";

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
export const REGISTRY_FILE = "sessions.db";
/** A second gateway on the same file waits this long for a lock instead of failing at once. */
const BUSY_TIMEOUT_MS = 5_000;
/** `drizzle/` sits beside `src/` and `dist/`, so the same relative path works from both. */
const MIGRATIONS_DIR = fileURLToPath(new URL("../../drizzle", import.meta.url));

export type RegistryDb = BetterSQLite3Database<typeof schema>;

export interface RegistryDatabase {
  db: RegistryDb;
  /** File path, or ":memory:". */
  location: string;
  close(): void;
}

interface JournalEntry {
  when: number;
  tag: string;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Newest migration this build knows, from drizzle-kit's journal. */
function newestKnownMigration(migrationsDir: string): number {
  const journal = JSON.parse(fs.readFileSync(path.join(migrationsDir, "meta", "_journal.json"), "utf8")) as {
    entries: JournalEntry[];
  };
  return Math.max(0, ...journal.entries.map((entry) => entry.when));
}

/** Refuse a database migrated by a newer gateway: an older build must never touch its schema. */
function assertNotNewer(sqlite: Database.Database, location: string, migrationsDir: string): void {
  const hasTable = sqlite
    .prepare("select 1 from sqlite_master where type = 'table' and name = '__drizzle_migrations'")
    .get();
  if (!hasTable) return;
  const row = sqlite.prepare("select max(created_at) as newest from __drizzle_migrations").get() as {
    newest: number | null;
  };
  if (row.newest !== null && row.newest > newestKnownMigration(migrationsDir)) {
    throw new Error(
      `Session registry ${location} was created by a newer speckit-acp. Upgrade speckit-acp, or point --state-dir at another directory.`,
    );
  }
}

/** Create the state directory and database files owner-only (0700 / 0600), like the rest of the gateway's state. */
function prepareFile(stateDir: string): string {
  fs.mkdirSync(stateDir, { recursive: true, mode: DIR_MODE });
  fs.chmodSync(stateDir, DIR_MODE);
  const file = path.join(stateDir, REGISTRY_FILE);
  if (!fs.existsSync(file)) fs.writeFileSync(file, "", { mode: FILE_MODE });
  return file;
}

function restrictSidecarFiles(file: string): void {
  for (const candidate of [file, `${file}-wal`, `${file}-shm`]) {
    if (fs.existsSync(candidate)) fs.chmodSync(candidate, FILE_MODE);
  }
}

/**
 * Open the session registry: `<stateDir>/sessions.db`, or an in-memory database when
 * `stateDir` is null (tests, no state directory configured). Applies pending migrations
 * before returning. Throws, naming the file and the reason, when it cannot be opened,
 * so the gateway never starts with an empty list in place of real history.
 */
export function openRegistryDatabase(stateDir: string | null, migrationsDir: string = MIGRATIONS_DIR): RegistryDatabase {
  const location = stateDir ? path.join(stateDir, REGISTRY_FILE) : ":memory:";
  let sqlite: Database.Database;
  try {
    sqlite = new Database(stateDir ? prepareFile(stateDir) : ":memory:");
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("synchronous = NORMAL");
    sqlite.pragma("foreign_keys = ON");
    sqlite.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
  } catch (error) {
    throw new Error(`Cannot open session registry ${location}: ${describe(error)}`);
  }
  try {
    assertNotNewer(sqlite, location, migrationsDir);
    const db = drizzle(sqlite, { schema });
    migrate(db, { migrationsFolder: migrationsDir });
    if (stateDir) restrictSidecarFiles(location);
    return { db, location, close: () => sqlite.close() };
  } catch (error) {
    sqlite.close();
    if (error instanceof Error && error.message.startsWith("Session registry")) throw error;
    throw new Error(`Cannot prepare session registry ${location}: ${describe(error)}`);
  }
}
