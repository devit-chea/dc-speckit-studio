import { Inject, Injectable } from "@nestjs/common";
import { desc, eq, sql } from "drizzle-orm";
import { SD_DATABASE } from "../../common/tokens.js";
import type { SdDatabase } from "../../db/database.js";
import {
  sdAdrs,
  sdCapacityEstimates,
  sdConversations,
  sdElements,
  sdNfrs,
  sdProjects,
  sdProposals,
  sdRelationships,
  sdRuntimeFlows,
  sdSnapshots,
  sdViews,
} from "../../db/schema.js";
import type { SdDeletionPreview, SdProjectCounts, SdProjectSummary, SystemProfile } from "./sd.types.js";
import { SYSTEM_PROFILE_VALUES } from "./sd.types.js";

const VALID_PROFILES = new Set<string>(SYSTEM_PROFILE_VALUES);

export function parseProfilesJson(raw: string | undefined | null): SystemProfile[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((x): x is SystemProfile => typeof x === "string" && VALID_PROFILES.has(x)))];
  } catch {
    return [];
  }
}

export interface ProjectRow {
  id: string;
  name: string;
  description: string;
  profilesJson: string;
  revision: number;
  workspacePath: string;
  createdAt: string;
  updatedAt: string;
}

@Injectable()
export class SdProjectRepository {
  constructor(@Inject(SD_DATABASE) private readonly database: SdDatabase) {}

  findRowById(projectId: string): ProjectRow | null {
    const row = this.database.db
      .select({
        id: sdProjects.id,
        name: sdProjects.name,
        description: sdProjects.description,
        profilesJson: sdProjects.profilesJson,
        revision: sdProjects.revision,
        workspacePath: sdProjects.workspacePath,
        createdAt: sdProjects.createdAt,
        updatedAt: sdProjects.updatedAt,
      })
      .from(sdProjects)
      .where(eq(sdProjects.id, projectId))
      .get();
    return row ?? null;
  }

  countForProject(projectId: string): SdProjectCounts {
    const db = this.database.db;
    const countOf = (table: { projectId: unknown }) => {
      const row = db
        .select({ count: sql<number>`count(*)` })
        .from(table as never)
        .where(eq(table.projectId as never, projectId))
        .get() as { count?: number } | undefined;
      return Number(row?.count ?? 0);
    };

    return {
      elements: countOf(sdElements),
      relationships: countOf(sdRelationships),
      views: countOf(sdViews),
      flows: countOf(sdRuntimeFlows),
      nfrs: countOf(sdNfrs),
      capacityEstimates: countOf(sdCapacityEstimates),
      adrs: countOf(sdAdrs),
      conversations: countOf(sdConversations),
    };
  }

  toSummary(row: ProjectRow): SdProjectSummary {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      profiles: parseProfilesJson(row.profilesJson),
      revision: row.revision,
      workspaceId: `sysdesign:${row.id}`,
      workspacePath: row.workspacePath,
      counts: this.countForProject(row.id),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  listSummaries(): SdProjectSummary[] {
    const rows = this.database.db
      .select({
        id: sdProjects.id,
        name: sdProjects.name,
        description: sdProjects.description,
        profilesJson: sdProjects.profilesJson,
        revision: sdProjects.revision,
        workspacePath: sdProjects.workspacePath,
        createdAt: sdProjects.createdAt,
        updatedAt: sdProjects.updatedAt,
      })
      .from(sdProjects)
      .orderBy(desc(sdProjects.updatedAt))
      .all();
    return rows.map((r) => this.toSummary(r));
  }

  insert(row: ProjectRow): void {
    this.database.db.insert(sdProjects).values(row).run();
  }

  updateMetadata(
    projectId: string,
    patch: { name?: string; description?: string; profiles?: SystemProfile[]; updatedAt: string },
  ): void {
    this.database.db
      .update(sdProjects)
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.profiles !== undefined ? { profilesJson: JSON.stringify([...new Set(patch.profiles)]) } : {}),
        updatedAt: patch.updatedAt,
      })
      .where(eq(sdProjects.id, projectId))
      .run();
  }

  bumpRevision(projectId: string, newRevision: number, updatedAt: string): void {
    this.database.db
      .update(sdProjects)
      .set({ revision: newRevision, updatedAt })
      .where(eq(sdProjects.id, projectId))
      .run();
  }

  getDeletionPreview(row: ProjectRow): SdDeletionPreview {
    const db = this.database.db;
    const base = this.countForProject(row.id);
    const snapshots = Number(
      db
        .select({ count: sql<number>`count(*)` })
        .from(sdSnapshots)
        .where(eq(sdSnapshots.projectId, row.id))
        .get()?.count ?? 0,
    );
    const proposals = Number(
      db
        .select({ count: sql<number>`count(*)` })
        .from(sdProposals)
        .where(eq(sdProposals.projectId, row.id))
        .get()?.count ?? 0,
    );
    return {
      projectId: row.id,
      projectName: row.name,
      counts: { ...base, snapshots, proposals },
    };
  }

  delete(projectId: string): void {
    this.database.db.delete(sdProjects).where(eq(sdProjects.id, projectId)).run();
  }
}
