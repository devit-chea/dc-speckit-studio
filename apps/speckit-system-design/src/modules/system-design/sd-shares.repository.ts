import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, lt } from "drizzle-orm";
import { SD_DATABASE } from "../../common/tokens.js";
import type { SdDatabase } from "../../db/database.js";
import { sdCanvasShareSessions, sdCanvasShares, sdViews } from "../../db/schema.js";
import {
  SHARE_TOKEN_RE,
  deriveShareStatus,
  hashTokenBuffer,
  timingSafeHexEquals,
} from "./sd-shares.schemas.js";

export interface SdCanvasShareRow {
  id: string;
  projectId: string;
  defaultViewId: string | null;
  defaultViewName: string | null;
  label: string | null;
  tokenHash: string;
  tokenValue: string | null;
  passwordHash: string | null;
  createdBy: string;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SdCanvasShareSessionRow {
  id: string;
  shareId: string;
  sessionTokenHash: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

const SHARE_SELECT_COLUMNS = {
  id: sdCanvasShares.id,
  projectId: sdCanvasShares.projectId,
  defaultViewId: sdCanvasShares.defaultViewId,
  defaultViewName: sdViews.name,
  label: sdCanvasShares.label,
  tokenHash: sdCanvasShares.tokenHash,
  tokenValue: sdCanvasShares.tokenValue,
  passwordHash: sdCanvasShares.passwordHash,
  createdBy: sdCanvasShares.createdBy,
  expiresAt: sdCanvasShares.expiresAt,
  revokedAt: sdCanvasShares.revokedAt,
  createdAt: sdCanvasShares.createdAt,
  updatedAt: sdCanvasShares.updatedAt,
};

const SESSION_SELECT_COLUMNS = {
  id: sdCanvasShareSessions.id,
  shareId: sdCanvasShareSessions.shareId,
  sessionTokenHash: sdCanvasShareSessions.sessionTokenHash,
  expiresAt: sdCanvasShareSessions.expiresAt,
  createdAt: sdCanvasShareSessions.createdAt,
  updatedAt: sdCanvasShareSessions.updatedAt,
};

@Injectable()
export class SdSharesRepository {
  constructor(@Inject(SD_DATABASE) private readonly database: SdDatabase) {}

  listByProject(projectId: string): SdCanvasShareRow[] {
    return this.database.db
      .select(SHARE_SELECT_COLUMNS)
      .from(sdCanvasShares)
      .leftJoin(sdViews, eq(sdCanvasShares.defaultViewId, sdViews.id))
      .where(eq(sdCanvasShares.projectId, projectId))
      .orderBy(desc(sdCanvasShares.createdAt))
      .all();
  }

  countActiveByProject(projectId: string, nowMs = Date.now()): number {
    const rows = this.database.db
      .select({
        revokedAt: sdCanvasShares.revokedAt,
        expiresAt: sdCanvasShares.expiresAt,
      })
      .from(sdCanvasShares)
      .where(eq(sdCanvasShares.projectId, projectId))
      .all();

    let activeCount = 0;
    for (const row of rows) {
      if (deriveShareStatus(row, nowMs) === "active") activeCount += 1;
    }
    return activeCount;
  }

  findByIdInProject(projectId: string, shareId: string): SdCanvasShareRow | null {
    const row = this.database.db
      .select(SHARE_SELECT_COLUMNS)
      .from(sdCanvasShares)
      .leftJoin(sdViews, eq(sdCanvasShares.defaultViewId, sdViews.id))
      .where(and(eq(sdCanvasShares.id, shareId), eq(sdCanvasShares.projectId, projectId)))
      .get();
    return row ?? null;
  }

  /** Constant-time SHA-256 token lookup across persisted shares without early-exit timing leaks. */
  findByTokenConstantTime(rawToken: string | undefined): SdCanvasShareRow | null {
    if (!rawToken || !SHARE_TOKEN_RE.test(rawToken)) {
      return null;
    }
    const candidateDigest = hashTokenBuffer(rawToken);
    const rows = this.database.db
      .select(SHARE_SELECT_COLUMNS)
      .from(sdCanvasShares)
      .leftJoin(sdViews, eq(sdCanvasShares.defaultViewId, sdViews.id))
      .all();

    let matched: SdCanvasShareRow | null = null;
    for (const row of rows) {
      if (timingSafeHexEquals(row.tokenHash, candidateDigest)) {
        matched = row;
      }
    }
    return matched;
  }

  insertShare(input: {
    id: string;
    projectId: string;
    defaultViewId: string | null;
    label: string | null;
    tokenHash: string;
    tokenValue: string;
    passwordHash: string | null;
    createdBy: string;
    expiresAt: string | null;
    nowIso: string;
  }): SdCanvasShareRow {
    this.database.db
      .insert(sdCanvasShares)
      .values({
        id: input.id,
        projectId: input.projectId,
        defaultViewId: input.defaultViewId,
        label: input.label,
        tokenHash: input.tokenHash,
        tokenValue: input.tokenValue,
        passwordHash: input.passwordHash,
        createdBy: input.createdBy,
        expiresAt: input.expiresAt,
        revokedAt: null,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      })
      .run();

    return this.findByIdInProject(input.projectId, input.id)!;
  }

  revokeShareTransactional(projectId: string, shareId: string, nowIso: string): SdCanvasShareRow | null {
    const tx = this.database.sqlite.transaction(() => {
      const existing = this.findByIdInProject(projectId, shareId);
      if (!existing) return null;
      if (existing.revokedAt === null) {
        this.database.db
          .update(sdCanvasShares)
          .set({
            revokedAt: nowIso,
            updatedAt: nowIso,
            tokenValue: null,
          })
          .where(and(eq(sdCanvasShares.id, shareId), eq(sdCanvasShares.projectId, projectId)))
          .run();
      }
      this.database.db.delete(sdCanvasShareSessions).where(eq(sdCanvasShareSessions.shareId, shareId)).run();
      return this.findByIdInProject(projectId, shareId);
    });
    return tx.immediate();
  }

  clearTokenValue(shareId: string, nowIso: string): void {
    this.database.db
      .update(sdCanvasShares)
      .set({ tokenValue: null, updatedAt: nowIso })
      .where(eq(sdCanvasShares.id, shareId))
      .run();
  }

  insertSession(input: {
    id: string;
    shareId: string;
    sessionTokenHash: string;
    expiresAt: string;
    nowIso: string;
  }): SdCanvasShareSessionRow {
    this.database.db
      .insert(sdCanvasShareSessions)
      .values({
        id: input.id,
        shareId: input.shareId,
        sessionTokenHash: input.sessionTokenHash,
        expiresAt: input.expiresAt,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      })
      .run();

    return {
      id: input.id,
      shareId: input.shareId,
      sessionTokenHash: input.sessionTokenHash,
      expiresAt: input.expiresAt,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
    };
  }

  findValidSessionForShare(shareId: string, rawSessionToken: string | undefined, nowMs = Date.now()): SdCanvasShareSessionRow | null {
    if (!rawSessionToken || !SHARE_TOKEN_RE.test(rawSessionToken)) {
      return null;
    }
    const candidateDigest = hashTokenBuffer(rawSessionToken);
    const sessions = this.database.db
      .select(SESSION_SELECT_COLUMNS)
      .from(sdCanvasShareSessions)
      .where(eq(sdCanvasShareSessions.shareId, shareId))
      .all();

    let matched: SdCanvasShareSessionRow | null = null;
    for (const row of sessions) {
      if (timingSafeHexEquals(row.sessionTokenHash, candidateDigest)) {
        const expMs = Date.parse(row.expiresAt);
        if (Number.isFinite(expMs) && nowMs < expMs) {
          matched = row;
        }
      }
    }
    return matched;
  }

  pruneExpiredSessions(nowIso: string): void {
    this.database.db.delete(sdCanvasShareSessions).where(lt(sdCanvasShareSessions.expiresAt, nowIso)).run();
  }

  viewExistsInProject(projectId: string, viewId: string): boolean {
    const row = this.database.db
      .select({ id: sdViews.id })
      .from(sdViews)
      .where(and(eq(sdViews.id, viewId), eq(sdViews.projectId, projectId)))
      .get();
    return Boolean(row);
  }
}
