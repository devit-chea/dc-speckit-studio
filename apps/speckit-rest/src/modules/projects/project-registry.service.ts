import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Injectable } from "@nestjs/common";
import { ApiError, badRequest, forbidden, notFound } from "../../common/errors.js";
import type { ProjectSandboxSettings } from "./project-settings.helpers.js";

export const PROJECT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export interface StoredProjectSettings {
  sandbox?: ProjectSandboxSettings;
}

export interface ProjectInfo {
  id: string;
  path: string;
  root: string;
  initialized: boolean;
  source?: "root" | "registered" | "group" | "group-member";
  groupIds?: string[];
}

export interface GroupRegistryBridge {
  hasGroupId(id: string): boolean;
  groupIdsForPath(canonicalPath: string): string[];
  isInsideGroupBoundaries(resolvedPath: string): Promise<boolean>;
  resolveInitializedGroup(id: string): Promise<string | null>;
  resolveMemberWorkspace(id: string): Promise<string | null>;
  list(): Promise<{ groupsDir: string | null; groups: unknown[] }>;
}

/** Dry-run result of registering a path: what `register` would do, without doing it. */
export type ProjectPathCheck =
  | { status: "ready"; resolvedPath: string; id: string }
  | { status: "already_added"; resolvedPath: string; id: string; existing: ProjectInfo }
  | { status: "invalid"; resolvedPath: string | null; problem: { code: string; message: string } };

interface PersistedRegistration {
  id: string;
  path: string;
  settings?: StoredProjectSettings;
  /** False when stored solely to hold settings for a root-discovered project. */
  registered?: boolean;
}

async function isDir(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

function within(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** realpath of the deepest existing ancestor, with the not-yet-existing tail re-appended. */
async function realpathLoose(p: string): Promise<string> {
  const abs = path.resolve(p);
  const tail: string[] = [];
  let cur = abs;
  for (;;) {
    try {
      const real = await fs.realpath(cur);
      return path.join(real, ...tail.reverse());
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return abs;
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}

/** Expands a leading `~` to the home folder; other paths are returned unchanged. */
export function expandHome(p: string): string {
  if (p === "~") return os.homedir();
  if (p.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[^A-Za-z0-9]+/, "");
  return cleaned.slice(0, 100);
}

/**
 * Projects are either:
 *  1. Immediate child directories of configured roots (plus a root containing `.specify/`), OR
 *  2. Explicitly registered by full absolute path (only allowed if `<path>/.specify` exists
 *     as a real directory right at the root of the provided path).
 */
@Injectable()
export class ProjectRegistry {
  private realRoots: string[] | undefined;
  private registered = new Map<string, string>();
  private settingsById = new Map<string, StoredProjectSettings>();
  private readonly persistPath: string | undefined;
  private groupsBridge: GroupRegistryBridge | undefined;

  constructor(
    public readonly roots: string[],
    persistPath?: string,
  ) {
    this.persistPath = persistPath ? path.resolve(persistPath) : undefined;
    if (this.persistPath) this.loadRegistered();
  }

  attachGroups(groups: GroupRegistryBridge): void {
    this.groupsBridge = groups;
  }

  async listAttachedGroups(): Promise<unknown[]> {
    if (!this.groupsBridge) return [];
    const { groups } = await this.groupsBridge.list();
    return groups;
  }

  isGroupId(id: string): boolean {
    return this.groupsBridge?.hasGroupId(id) ?? false;
  }

  private loadRegistered(): void {
    if (!this.persistPath || !fsSync.existsSync(this.persistPath)) return;
    try {
      const raw = JSON.parse(fsSync.readFileSync(this.persistPath, "utf8")) as PersistedRegistration[];
      if (!Array.isArray(raw)) return;
      for (const item of raw) {
        if (!item || typeof item.id !== "string" || !PROJECT_ID_RE.test(item.id)) continue;
        if (item.registered !== false && typeof item.path === "string" && path.isAbsolute(item.path)) {
          this.registered.set(item.id, item.path);
        }
        if (item.settings && typeof item.settings === "object") {
          this.settingsById.set(item.id, item.settings);
        }
      }
    } catch {
      /* ignore corrupt state */
    }
  }

  private saveRegistered(): void {
    if (!this.persistPath) return;
    try {
      fsSync.mkdirSync(path.dirname(this.persistPath), { recursive: true, mode: 0o700 });
      const payload: PersistedRegistration[] = [];
      const seen = new Set<string>();
      for (const [id, p] of this.registered.entries()) {
        seen.add(id);
        const settings = this.settingsById.get(id);
        payload.push({ id, path: p, ...(settings ? { settings } : {}) });
      }
      for (const [id, settings] of this.settingsById.entries()) {
        if (seen.has(id)) continue;
        payload.push({ id, path: "", registered: false, settings });
      }
      const tmp = `${this.persistPath}.${process.pid}.${Date.now()}.tmp`;
      fsSync.writeFileSync(tmp, JSON.stringify(payload, null, 2) + "\n", { mode: 0o600 });
      fsSync.renameSync(tmp, this.persistPath);
    } catch {
      /* best-effort persistence */
    }
  }

  getSettings(id: string): StoredProjectSettings | undefined {
    return this.settingsById.get(id);
  }

  updateSettings(id: string, sandboxPatch: Partial<ProjectSandboxSettings>): StoredProjectSettings {
    const prev = this.settingsById.get(id)?.sandbox;
    const nextSandbox: ProjectSandboxSettings = {
      isDefaultEnabled: sandboxPatch.isDefaultEnabled ?? prev?.isDefaultEnabled ?? false,
      defaultMode: sandboxPatch.defaultMode ?? prev?.defaultMode ?? "shared",
      denyNetwork:
        sandboxPatch.denyNetwork !== undefined
          ? [...sandboxPatch.denyNetwork]
          : prev?.denyNetwork
            ? [...prev.denyNetwork]
            : [],
      isJobsSandboxed: sandboxPatch.isJobsSandboxed ?? prev?.isJobsSandboxed ?? false,
    };
    const next: StoredProjectSettings = { sandbox: nextSandbox };
    this.settingsById.set(id, next);
    this.saveRegistered();
    return next;
  }

  private async getRealRoots(): Promise<string[]> {
    if (!this.realRoots) {
      this.realRoots = await Promise.all(
        this.roots.map(async (r) => {
          try {
            return await fs.realpath(r);
          } catch {
            return r;
          }
        }),
      );
    }
    return this.realRoots;
  }

  async register(fullPath: string, customId?: string): Promise<{ project: ProjectInfo; created: boolean }> {
    const target = await this.inspect(fullPath, customId);
    if (target.existing) return { project: target.existing, created: false };
    const { id, realDir } = target;
    this.registered.set(id, realDir);
    this.saveRegistered();
    return {
      created: true,
      project: { id, path: realDir, root: realDir, initialized: true, source: "registered" },
    };
  }

  async check(fullPath: string, customId?: string): Promise<ProjectPathCheck> {
    try {
      const { realDir, id, existing } = await this.inspect(fullPath, customId);
      return existing
        ? { status: "already_added", resolvedPath: realDir, id: existing.id, existing }
        : { status: "ready", resolvedPath: realDir, id };
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      const expanded = typeof fullPath === "string" ? expandHome(fullPath.trim()) : "";
      const resolvedPath = path.isAbsolute(expanded) && !expanded.includes("\0") ? await realpathLoose(expanded) : null;
      return { status: "invalid", resolvedPath, problem: { code: err.code, message: err.message } };
    }
  }

  private async inspect(
    rawPath: string,
    customId?: string,
  ): Promise<{ realDir: string; id: string; existing: ProjectInfo | null }> {
    if (typeof rawPath !== "string" || !rawPath.trim() || rawPath.includes("\0")) {
      throw badRequest(`"path" must be a non-empty string`);
    }
    const fullPath = expandHome(rawPath.trim());
    if (!path.isAbsolute(fullPath)) {
      throw badRequest(`"path" must be an absolute directory path`);
    }

    let realDir: string;
    try {
      realDir = await fs.realpath(fullPath);
      const st = await fs.stat(realDir);
      if (!st.isDirectory()) throw badRequest(`"${fullPath}" is not a directory`);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw notFound(`Directory "${fullPath}" does not exist`);
    }

    const specifyPath = path.join(realDir, ".specify");
    try {
      const lst = await fs.lstat(specifyPath);
      if (lst.isSymbolicLink()) {
        const realSpecify = await fs.realpath(specifyPath);
        if (!within(realDir, realSpecify)) {
          throw forbidden("path_not_allowed", `".specify" at "${realDir}" is a symlink escaping the project directory`);
        }
      }
      const st = await fs.stat(specifyPath);
      if (!st.isDirectory()) {
        throw new ApiError(
          422,
          "missing_specify_dir",
          `Path "${realDir}" cannot be added: ".specify" at its root is not a directory`,
        );
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(
        422,
        "missing_specify_dir",
        `Path "${realDir}" cannot be added: a ".specify" directory must exist at the root of the provided path`,
      );
    }

    const existingList = await this.list();
    const byPath = existingList.find((p) => p.path === realDir);
    if (byPath) {
      return { realDir, id: byPath.id, existing: byPath };
    }

    let id: string;
    if (customId !== undefined) {
      if (typeof customId !== "string" || !PROJECT_ID_RE.test(customId)) {
        throw badRequest(`"id" must match ${PROJECT_ID_RE.source}`);
      }
      id = customId;
    } else {
      id = sanitizeId(path.basename(realDir));
      if (!id || !PROJECT_ID_RE.test(id)) {
        throw badRequest(`Could not derive a valid project id from "${realDir}"; supply an explicit "id"`);
      }
    }

    const collision = existingList.find((p) => p.id === id);
    if (collision) {
      throw new ApiError(
        409,
        "id_conflict",
        `Project id "${id}" already points to "${collision.path}"; supply a different "id"`,
      );
    }
    if (this.groupsBridge?.hasGroupId(id)) {
      throw new ApiError(
        409,
        "id_conflict",
        `Project id "${id}" conflicts with an existing Project Group; supply a different "id"`,
      );
    }

    return { realDir, id, existing: null };
  }

  unregister(id: string): boolean {
    if (!this.registered.has(id)) return false;
    this.registered.delete(id);
    this.saveRegistered();
    return true;
  }

  async listStandalone(): Promise<ProjectInfo[]> {
    const real = await this.getRealRoots();
    const out: ProjectInfo[] = [];
    const seen = new Set<string>();
    const seenPaths = new Set<string>();

    for (const [i, root] of real.entries()) {
      const rootInitialized = await isDir(path.join(root, ".specify"));
      if (rootInitialized && PROJECT_ID_RE.test(path.basename(root))) {
        const id = path.basename(root);
        if (!seen.has(id)) {
          seen.add(id);
          seenPaths.add(root);
          out.push({ id, path: root, root: this.roots[i]!, initialized: true, source: "root" });
        }
      }
      let entries: import("node:fs").Dirent[] = [];
      try {
        entries = await fs.readdir(root, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (!e.isDirectory() || !PROJECT_ID_RE.test(e.name) || seen.has(e.name)) continue;
        const p = path.join(root, e.name);
        const resolved = await realpathLoose(p);
        if (!within(root, resolved)) continue;
        if (!(await isDir(path.join(resolved, ".specify")))) continue;
        seen.add(e.name);
        seenPaths.add(resolved);
        out.push({
          id: e.name,
          path: resolved,
          root: this.roots[i]!,
          initialized: true,
          source: "root",
        });
      }
    }

    for (const [id, regPath] of this.registered.entries()) {
      if (seen.has(id) || seenPaths.has(regPath)) continue;
      if (!(await isDir(regPath)) || !(await isDir(path.join(regPath, ".specify")))) continue;
      seen.add(id);
      seenPaths.add(regPath);
      out.push({
        id,
        path: regPath,
        root: regPath,
        initialized: true,
        source: "registered",
      });
    }

    return out.sort((a, b) => a.id.localeCompare(b.id));
  }

  async list(): Promise<ProjectInfo[]> {
    const base = await this.listStandalone();
    if (!this.groupsBridge) return base;
    return base.map((p) => ({
      ...p,
      groupIds: this.groupsBridge!.groupIdsForPath(p.path),
    }));
  }

  async resolve(id: string): Promise<string> {
    if (!PROJECT_ID_RE.test(id)) throw notFound(`Unknown project "${id}"`);
    const real = await this.getRealRoots();
    for (const root of real) {
      if (path.basename(root) === id && (await isDir(path.join(root, ".specify")))) return root;
      const candidate = path.join(root, id);
      if (!(await isDir(candidate))) continue;
      const resolved = await realpathLoose(candidate);
      if (within(root, resolved) && (await isDir(path.join(resolved, ".specify")))) return resolved;
    }
    const reg = this.registered.get(id);
    if (reg && (await isDir(reg)) && (await isDir(path.join(reg, ".specify")))) return reg;
    if (this.groupsBridge) {
      const groupPath = await this.groupsBridge.resolveInitializedGroup(id);
      if (groupPath) return groupPath;
      const memberPath = await this.groupsBridge.resolveMemberWorkspace(id);
      if (memberPath) return memberPath;
    }
    throw notFound(`Unknown project "${id}"`);
  }

  async isInsideRoots(p: string): Promise<boolean> {
    const real = await this.getRealRoots();
    const resolved = await realpathLoose(p);
    if (real.some((root) => within(root, resolved))) return true;
    for (const reg of this.registered.values()) {
      if (within(reg, resolved)) return true;
    }
    if (this.groupsBridge && (await this.groupsBridge.isInsideGroupBoundaries(resolved))) {
      return true;
    }
    return false;
  }
}
