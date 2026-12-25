import crypto from "node:crypto";
import fs from "node:fs/promises";
import { Inject, Injectable } from "@nestjs/common";
import type { IdeConfig } from "../../common/config.js";
import { badRequest, notFound } from "../../common/errors.js";
import { IDE_CONFIG } from "../../common/tokens.js";

const PROJECT_LOOKUP_TIMEOUT_MS = 5_000;
const PROJECT_CACHE_MS = 5_000;
const PROJECT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export interface ResolvedFlatProject {
  id: string;
  canonicalRoot: string;
}

export interface ProjectResolver {
  resolveFlatProject(token: string, projectId: string): Promise<ResolvedFlatProject>;
}

interface CachedProjectList {
  flatProjects: Map<string, string>;
  groupIds: Set<string>;
  expiresAt: number;
}

/**
 * Resolves flat project canonical directories through speckit-rest using the caller's Bearer token.
 * Rejects virtual Project Group roots with 400 group_not_supported (FR-022).
 */
@Injectable()
export class RestProjectResolver implements ProjectResolver {
  private readonly cache = new Map<string, CachedProjectList>();

  constructor(@Inject(IDE_CONFIG) private readonly config: IdeConfig) {}

  async resolveFlatProject(token: string, projectId: string): Promise<ResolvedFlatProject> {
    if (!PROJECT_ID_RE.test(projectId)) {
      throw badRequest("invalid_project_id", `Invalid project identifier "${projectId}"`);
    }

    let snapshot = await this.fetchProjectLists(token, false);
    if (!snapshot.flatProjects.has(projectId) && !snapshot.groupIds.has(projectId)) {
      // Confirm misses against a fresh lookup in case the project was just registered
      snapshot = await this.fetchProjectLists(token, true);
    }

    if (snapshot.groupIds.has(projectId) && !snapshot.flatProjects.has(projectId)) {
      throw badRequest("group_not_supported", "Read-Only Online IDE supports flat projects only in v1.");
    }

    const rawPath = snapshot.flatProjects.get(projectId);
    if (!rawPath) {
      throw notFound("project_not_found", `Flat project "${projectId}" not found`);
    }

    let canonicalRoot: string;
    try {
      canonicalRoot = await fs.realpath(rawPath);
      const stat = await fs.stat(canonicalRoot);
      if (!stat.isDirectory()) {
        throw notFound("project_not_found", `Project root for "${projectId}" is not a directory`);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "ApiError") throw err;
      throw notFound("project_not_found", `Project root for "${projectId}" is inaccessible`);
    }

    return { id: projectId, canonicalRoot };
  }

  private async fetchProjectLists(token: string, isFresh: boolean): Promise<CachedProjectList> {
    const cacheKey = crypto.createHash("sha256").update(token, "utf8").digest("hex");
    const cached = this.cache.get(cacheKey);
    if (!isFresh && cached && cached.expiresAt > Date.now()) {
      return cached;
    }

    const res = await fetch(`${this.config.restUrl}/v1/projects?includeGroups=true`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(PROJECT_LOOKUP_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`speckit-rest project lookup failed (HTTP ${res.status})`);
    }

    const body = (await res.json()) as {
      projects?: Array<{ id: string; path: string }>;
      groups?: Array<{
        id: string;
        path: string;
        members?: Array<{
          path: string;
          projectId: string | null;
          health?: string;
        }>;
      }>;
    };

    const flatProjects = new Map<string, string>();
    const groupIds = new Set<string>();

    for (const p of body.projects ?? []) {
      if (p.id && p.path) flatProjects.set(p.id, p.path);
    }

    for (const g of body.groups ?? []) {
      if (g.id) groupIds.add(g.id);
      for (const m of g.members ?? []) {
        if (m.health === "healthy" && m.projectId && m.path && !flatProjects.has(m.projectId)) {
          flatProjects.set(m.projectId, m.path);
        }
      }
    }

    const entry: CachedProjectList = {
      flatProjects,
      groupIds,
      expiresAt: Date.now() + PROJECT_CACHE_MS,
    };
    this.cache.set(cacheKey, entry);
    return entry;
  }
}
