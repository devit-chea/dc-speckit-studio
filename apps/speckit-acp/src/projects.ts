import type { WorkspaceKind } from "./protocol.js";

const PROJECT_LOOKUP_TIMEOUT_MS = 5_000;
/** Session routes check project access on every call; the web polls, so lookups are cached briefly. */
const PROJECT_CACHE_MS = 5_000;

export type SandboxMode = "shared" | "clone";

/** Per-project sandbox settings from speckit-rest (data-model.md §2 ProjectSandboxSettings). */
export interface ProjectSandboxSettings {
  isDefaultEnabled: boolean;
  defaultMode: SandboxMode;
  denyNetwork: string[];
  isJobsSandboxed: boolean;
}

export const DEFAULT_PROJECT_SANDBOX_SETTINGS: ProjectSandboxSettings = {
  isDefaultEnabled: false,
  defaultMode: "shared",
  denyNetwork: [],
  isJobsSandboxed: false,
};

export interface ProjectRef {
  id: string;
  path: string;
  kind?: WorkspaceKind;
  settings?: { sandbox: ProjectSandboxSettings };
}

/** Finds projects the caller can see. The token's own access decides what is visible. */
export interface ProjectResolver {
  resolve(token: string, projectId: string): Promise<ProjectRef | null>;
  listVisible(token: string): Promise<ProjectRef[]>;
  getSettings?(token: string, projectId: string): Promise<ProjectSandboxSettings>;
}

/** Resolves project directories through speckit-rest, so agents only ever start in registered projects. */
export class RestProjectResolver implements ProjectResolver {
  private readonly cache = new Map<string, { projects: ProjectRef[]; expiresAt: number }>();

  constructor(
    private readonly restUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly erdUrl?: string,
    private readonly systemDesignUrl?: string,
  ) {}

  async resolve(token: string, projectId: string): Promise<ProjectRef | null> {
    const cachedMatch = (await this.listVisible(token)).find((p) => p.id === projectId);
    if (cachedMatch) return cachedMatch;
    // A miss may be a project added since the list was cached (the web opens it right away),
    // so a miss is confirmed against a fresh list before it is reported as unknown.
    return (await this.listVisible(token, { isFresh: true })).find((p) => p.id === projectId) ?? null;
  }

  async listVisible(token: string, opts: { isFresh?: boolean } = {}): Promise<ProjectRef[]> {
    const cached = this.cache.get(token);
    if (!opts.isFresh && cached && cached.expiresAt > Date.now()) return cached.projects;
    const res = await this.fetchImpl(`${this.restUrl}/v1/projects?includeGroups=true&includeErd=true`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(PROJECT_LOOKUP_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`speckit-rest project lookup failed (HTTP ${res.status})`);
    const body = (await res.json()) as {
      projects?: { id: string; path: string }[];
      groups?: Array<{
        id: string;
        path: string;
        members?: Array<{
          path: string;
          projectId: string | null;
          isStandaloneRegistered?: boolean;
          hasSpecify?: boolean;
          health?: string;
        }>;
      }>;
      erdProjects?: Array<{
        id: string;
        name: string;
        workspaceId: string;
        path: string;
      }>;
    };
    const projects: ProjectRef[] = (body.projects ?? []).map((p) => ({ id: p.id, path: p.path }));
    const seen = new Set(projects.map((p) => p.id));

    for (const g of body.groups ?? []) {
      if (g.id && g.path && !seen.has(g.id)) {
        seen.add(g.id);
        projects.push({ id: g.id, path: g.path, kind: "group" });
      }
      for (const m of g.members ?? []) {
        if (
          m.health === "healthy" &&
          m.hasSpecify &&
          m.projectId &&
          !m.isStandaloneRegistered &&
          !seen.has(m.projectId)
        ) {
          seen.add(m.projectId);
          projects.push({ id: m.projectId, path: m.path });
        }
      }
    }

    for (const ep of body.erdProjects ?? []) {
      if (ep.workspaceId && ep.path && !seen.has(ep.workspaceId)) {
        seen.add(ep.workspaceId);
        projects.push({ id: ep.workspaceId, path: ep.path, kind: "erd" });
      }
    }

    // Fetch isolated ERD workspaces directly from dedicated speckit-erd service (non-fatal if offline)
    if (this.erdUrl) {
      try {
        const erdRes = await this.fetchImpl(`${this.erdUrl}/v1/erd/projects`, {
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(PROJECT_LOOKUP_TIMEOUT_MS),
        });
        if (erdRes.ok) {
          const erdBody = (await erdRes.json()) as {
            projects?: Array<{
              id: string;
              workspaceId?: string;
              workspacePath?: string;
            }>;
          };
          for (const ep of erdBody.projects ?? []) {
            const wid = ep.workspaceId || `erd:${ep.id}`;
            if (wid && ep.workspacePath && !seen.has(wid)) {
              seen.add(wid);
              projects.push({ id: wid, path: ep.workspacePath, kind: "erd" });
            }
          }
        }
      } catch {
        // speckit-erd may be offline; regular Spec Kit projects remain accessible
      }
    }

    // Fetch isolated System Design workspaces directly from dedicated speckit-system-design service (non-fatal if offline)
    if (this.systemDesignUrl) {
      try {
        const sdRes = await this.fetchImpl(`${this.systemDesignUrl}/v1/system-design/projects`, {
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(PROJECT_LOOKUP_TIMEOUT_MS),
        });
        if (sdRes.ok) {
          const sdBody = (await sdRes.json()) as {
            projects?: Array<{
              id: string;
              workspaceId?: string;
              workspacePath?: string;
            }>;
          };
          for (const ep of sdBody.projects ?? []) {
            const wid = ep.workspaceId || `sysdesign:${ep.id}`;
            if (wid && ep.workspacePath && !seen.has(wid)) {
              seen.add(wid);
              projects.push({ id: wid, path: ep.workspacePath, kind: "system-design" });
            }
          }
        }
      } catch {
        // speckit-system-design may be offline; regular Spec Kit projects remain accessible
      }
    }

    const now = Date.now();
    for (const [key, entry] of this.cache) if (entry.expiresAt <= now) this.cache.delete(key);
    this.cache.set(token, { projects, expiresAt: now + PROJECT_CACHE_MS });
    return projects;
  }

  /** Fetch per-project sandbox settings (`data-model.md §2`); defaults apply on 404. */
  async getSettings(token: string, projectId: string): Promise<ProjectSandboxSettings> {
    const res = await this.fetchImpl(`${this.restUrl}/v1/projects/${encodeURIComponent(projectId)}/settings`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(PROJECT_LOOKUP_TIMEOUT_MS),
    });
    if (res.status === 404) return { ...DEFAULT_PROJECT_SANDBOX_SETTINGS, denyNetwork: [] };
    if (!res.ok) throw new Error(`speckit-rest project settings lookup failed (HTTP ${res.status})`);
    const body = (await res.json()) as { settings?: { sandbox?: Partial<ProjectSandboxSettings> } };
    const s = body.settings?.sandbox;
    return {
      isDefaultEnabled: typeof s?.isDefaultEnabled === "boolean" ? s.isDefaultEnabled : false,
      defaultMode: s?.defaultMode === "clone" ? "clone" : "shared",
      denyNetwork: Array.isArray(s?.denyNetwork) ? s.denyNetwork.filter((x): x is string => typeof x === "string") : [],
      isJobsSandboxed: typeof s?.isJobsSandboxed === "boolean" ? s.isJobsSandboxed : false,
    };
  }
}
