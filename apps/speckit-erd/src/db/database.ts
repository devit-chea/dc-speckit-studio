import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as schema from "./schema.js";

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
export const ERD_DB_FILE = "erd.db";
const BUSY_TIMEOUT_MS = 5_000;
const MIGRATIONS_DIR = fileURLToPath(new URL("../../drizzle", import.meta.url));

export type ErdDb = BetterSQLite3Database<typeof schema>;

export interface ErdDatabase {
  db: ErdDb;
  sqlite: Database.Database;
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

function newestKnownMigration(migrationsDir: string): number {
  const journal = JSON.parse(fs.readFileSync(path.join(migrationsDir, "meta", "_journal.json"), "utf8")) as {
    entries: JournalEntry[];
  };
  return Math.max(0, ...journal.entries.map((entry) => entry.when));
}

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
      `ERD database ${location} was created by a newer speckit-erd. Upgrade speckit-erd, or point SPECKIT_ERD_STATE_DIR at another directory.`,
    );
  }
}

function prepareFile(stateDir: string): string {
  fs.mkdirSync(stateDir, { recursive: true, mode: DIR_MODE });
  fs.chmodSync(stateDir, DIR_MODE);
  const file = path.join(stateDir, ERD_DB_FILE);
  if (!fs.existsSync(file)) fs.writeFileSync(file, "", { mode: FILE_MODE });
  return file;
}

function restrictSidecarFiles(file: string): void {
  for (const candidate of [file, `${file}-wal`, `${file}-shm`]) {
    if (fs.existsSync(candidate)) fs.chmodSync(candidate, FILE_MODE);
  }
}

export function openErdDatabase(stateDir: string | null, migrationsDir: string = MIGRATIONS_DIR): ErdDatabase {
  const location = stateDir ? path.join(stateDir, ERD_DB_FILE) : ":memory:";
  let sqlite: Database.Database;
  try {
    sqlite = new Database(stateDir ? prepareFile(stateDir) : ":memory:");
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("synchronous = NORMAL");
    sqlite.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
  } catch (error) {
    throw new Error(`Cannot open ERD database ${location}: ${describe(error)}`);
  }

  try {
    assertNotNewer(sqlite, location, migrationsDir);
    const db = drizzle(sqlite, { schema });
    // Keep foreign_keys OFF during table-rebuild migrations (SQLite ignores PRAGMA foreign_keys inside transactions),
    // then enable foreign_keys and run foreign_key_check immediately after migration commits.
    sqlite.pragma("foreign_keys = OFF");
    migrate(db, { migrationsFolder: migrationsDir });
    sqlite.pragma("foreign_keys = ON");
    const fkViolations = sqlite.pragma("foreign_key_check") as unknown[];
    if (fkViolations.length > 0) {
      throw new Error(`Foreign key integrity check failed after migration (${fkViolations.length} violation(s))`);
    }
    if (stateDir) restrictSidecarFiles(location);
    return {
      db,
      sqlite,
      location,
      close: () => {
        if (sqlite.open) sqlite.close();
      },
    };
  } catch (error) {
    if (sqlite.open) sqlite.close();
    if (error instanceof Error && error.message.startsWith("ERD database")) throw error;
    throw new Error(`Cannot prepare ERD database ${location}: ${describe(error)}`);
  }
}
