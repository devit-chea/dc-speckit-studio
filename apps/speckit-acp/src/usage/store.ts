import { eq } from "drizzle-orm";
import type { RegistryDb } from "../registry/database.js";
import { harnessUsageSnapshots } from "../registry/schema.js";
import { scrubSecrets } from "./scrub.js";
import { sanitizeSnapshot, SNAPSHOT_LIMITS, type HarnessUsageSnapshot } from "./types.js";

export interface StoredHarnessUsageRecord {
  snapshot: HarnessUsageSnapshot;
  retryAfterUntil: string | null;
}

const VALID_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

function scrubSnapshotText(snapshot: HarnessUsageSnapshot): HarnessUsageSnapshot {
  return {
    ...snapshot,
    statusMessage: snapshot.statusMessage ? scrubSecrets(snapshot.statusMessage) : null,
    guidance: snapshot.guidance ? scrubSecrets(snapshot.guidance) : null,
    extra: snapshot.extra
      ? {
          ...snapshot.extra,
          value: scrubSecrets(snapshot.extra.value),
          detail: scrubSecrets(snapshot.extra.detail),
        }
      : null,
  };
}

/**
 * Explicit-column repository for `harness_usage_snapshots`.
 * Persists non-secret snapshot JSON (<= 64 KiB) and hydrates rows as `isStale: true` on reopen.
 */
export class HarnessUsageStore {
  constructor(
    private readonly db: RegistryDb,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  get(harnessId: string): StoredHarnessUsageRecord | null {
    if (!VALID_ID_PATTERN.test(harnessId)) return null;
    const row = this.db
      .select({
        id: harnessUsageSnapshots.id,
        status: harnessUsageSnapshots.status,
        fetchedAt: harnessUsageSnapshots.fetchedAt,
        retryAfterUntil: harnessUsageSnapshots.retryAfterUntil,
        snapshotJson: harnessUsageSnapshots.snapshotJson,
      })
      .from(harnessUsageSnapshots)
      .where(eq(harnessUsageSnapshots.id, harnessId))
      .get();
    if (!row) return null;
    return this.parseRow(row);
  }

  listAll(): Map<string, StoredHarnessUsageRecord> {
    const rows = this.db
      .select({
        id: harnessUsageSnapshots.id,
        status: harnessUsageSnapshots.status,
        fetchedAt: harnessUsageSnapshots.fetchedAt,
        retryAfterUntil: harnessUsageSnapshots.retryAfterUntil,
        snapshotJson: harnessUsageSnapshots.snapshotJson,
      })
      .from(harnessUsageSnapshots)
      .all();
    const out = new Map<string, StoredHarnessUsageRecord>();
    for (const row of rows) {
      const parsed = this.parseRow(row);
      if (parsed) out.set(row.id, parsed);
    }
    return out;
  }

  upsert(snapshot: HarnessUsageSnapshot, options: { retryAfterUntil?: string | null } = {}): void {
    if (!VALID_ID_PATTERN.test(snapshot.harnessId)) {
      throw new Error(`Invalid harnessId: ${snapshot.harnessId}`);
    }
    const clean = sanitizeSnapshot(scrubSnapshotText(snapshot));
    const json = JSON.stringify(clean);
    if (Buffer.byteLength(json, "utf8") > SNAPSHOT_LIMITS.maxSnapshotJsonBytes) {
      throw new Error(`Snapshot for ${snapshot.harnessId} exceeds ${SNAPSHOT_LIMITS.maxSnapshotJsonBytes} byte cap`);
    }
    const timestamp = this.now();
    const retryAfterUntil = options.retryAfterUntil ?? null;
    this.db
      .insert(harnessUsageSnapshots)
      .values({
        id: clean.harnessId,
        status: clean.status,
        fetchedAt: clean.fetchedAt,
        retryAfterUntil,
        snapshotJson: json,
        createdAt: timestamp,
        updatedAt: timestamp,
      })
      .onConflictDoUpdate({
        target: harnessUsageSnapshots.id,
        set: {
          status: clean.status,
          fetchedAt: clean.fetchedAt,
          retryAfterUntil,
          snapshotJson: json,
          updatedAt: timestamp,
        },
      })
      .run();
  }

  private parseRow(row: {
    id: string;
    status: string;
    fetchedAt: string | null;
    retryAfterUntil: string | null;
    snapshotJson: string;
  }): StoredHarnessUsageRecord | null {
    if (Buffer.byteLength(row.snapshotJson, "utf8") > SNAPSHOT_LIMITS.maxSnapshotJsonBytes) return null;
    try {
      const parsed = JSON.parse(row.snapshotJson) as HarnessUsageSnapshot;
      if (!parsed || typeof parsed !== "object" || parsed.harnessId !== row.id) return null;
      const sanitized = sanitizeSnapshot({ ...parsed, isStale: true });
      return {
        snapshot: sanitized,
        retryAfterUntil: row.retryAfterUntil,
      };
    } catch {
      return null;
    }
  }
}
