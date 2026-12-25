import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { ApiError, badRequest, forbidden, notFound } from "../../common/errors.js";
import { expandHome, PROJECT_ID_RE } from "../projects/project-registry.service.js";

export const GROUP_ALIAS_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
export const MAX_GROUP_MEMBERS = 100;
const MAX_NAME_LEN = 120;
const MAX_DESC_LEN = 500;

const RESERVED_ALIASES = new Set([
  ".",
  "..",
  ".specify",
  "specs",
  ".git",
  ".agents",
  ".claude",
  ".codex",
  ".github",
  ".cursor",
  ".vscode",
]);

export type GroupMemberHealth =
  | "healthy"
  | "broken_target"
  | "missing_link"
  | "inaccessible"
  | "drifted_link"
  | "unexpected_entry";

export type GroupSkillStatus = "synced" | "missing" | "outdated" | "error";

export interface GroupSkillInfo {
  name: string;
  version: string;
  status: GroupSkillStatus;
  message?: string;
  paths: string[];
  catalogUri: string;
  lastSyncedAt?: string;
}

export interface PersistedGroupMember {
  alias: string;
  targetPath: string;
  memberWorkspaceId: string;
  addedAt: string;
}

export interface PersistedGroup {
  id: string;
  name: string;
  description?: string;
  members: PersistedGroupMember[];
  createdAt: string;
  updatedAt: string;
  skillProvisionedVersion?: string;
  skillSyncedAt?: string;
}

export interface PersistedGroupsFile {
  version: 1;
  groups: PersistedGroup[];
}

export interface GroupMemberInfo {
  alias: string;
  path: string;
  projectId: string | null;
  isStandaloneRegistered: boolean;
  hasSpecify: boolean;
  health: GroupMemberHealth;
  healthMessage?: string;
  addedAt: string;
}

export interface GroupInfo {
  id: string;
  name: string;
  description?: string;
  path: string;
  initialized: boolean;
  members: GroupMemberInfo[];
  skill: GroupSkillInfo;
  createdAt: string;
  updatedAt: string;
}

export interface GroupOwnedEntry {
  name: string;
  kind: "directory" | "file";
}

export interface GroupDeletionPreview {
  groupId: string;
  groupPath: string;
  hasSpecify: boolean;
  ownedEntries: GroupOwnedEntry[];
  managedEntries: GroupOwnedEntry[];
  linkedMembers: Array<{ alias: string; path: string }>;
}

export function within(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export function sanitizeGroupId(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[^A-Za-z0-9]+/, "").replace(/-+$/, "");
  return cleaned.slice(0, 100);
}

export async function isDir(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

export async function hasRealSpecifyDir(dir: string): Promise<boolean> {
  const sp = path.join(dir, ".specify");
  try {
    const lst = await fs.lstat(sp);
    if (lst.isSymbolicLink()) return false;
    return lst.isDirectory();
  } catch {
    return false;
  }
}

export async function safeRealpath(p: string): Promise<string> {
  try {
    return await fs.realpath(p);
  } catch {
    return path.resolve(p);
  }
}

export function validateGroupName(raw: unknown): string {
  if (typeof raw !== "string") throw badRequest(`"name" must be a non-empty string`);
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_NAME_LEN || /[\0\r\n]/.test(trimmed)) {
    throw badRequest(`"name" must be 1..${MAX_NAME_LEN} printable characters`);
  }
  return trimmed;
}

export function validateGroupDescription(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") throw badRequest(`"description" must be a string`);
  if (raw.includes("\0") || raw.length > MAX_DESC_LEN) {
    throw badRequest(`"description" must be at most ${MAX_DESC_LEN} characters without NUL bytes`);
  }
  const trimmed = raw.trim();
  return trimmed ? trimmed : undefined;
}

export function validateAlias(raw: unknown): string {
  if (typeof raw !== "string") throw new ApiError(400, "invalid_alias", `"alias" must be a string`);
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("\0") ||
    trimmed.includes("..") ||
    RESERVED_ALIASES.has(trimmed.toLowerCase()) ||
    !GROUP_ALIAS_RE.test(trimmed)
  ) {
    throw new ApiError(
      400,
      "invalid_alias",
      `Invalid member alias "${raw}": must start with an alphanumeric character, use only letters/digits/._-, and not be a reserved name`,
    );
  }
  return trimmed;
}

export async function validateMemberTargetPath(opts: {
  groupRootReal: string;
  groupsDirReal: string;
  stateDir?: string;
  rawPath: unknown;
}): Promise<string> {
  const { groupRootReal, groupsDirReal, stateDir, rawPath } = opts;
  if (typeof rawPath !== "string" || !rawPath.trim() || rawPath.includes("\0")) {
    throw badRequest(`"path" must be a non-empty string`);
  }
  const expanded = expandHome(rawPath.trim());
  if (!path.isAbsolute(expanded)) {
    throw badRequest(`"path" must be an absolute directory path`);
  }

  let targetReal: string;
  try {
    targetReal = await fs.realpath(expanded);
  } catch {
    throw notFound(`Directory "${expanded}" does not exist`);
  }

  try {
    const st = await fs.stat(targetReal);
    if (!st.isDirectory()) throw badRequest(`"${expanded}" is not a directory`);
    await fs.access(targetReal, fsSync.constants.R_OK);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw forbidden("path_not_allowed", `Cannot read directory "${targetReal}"`);
  }

  const stateDirReal = stateDir ? await safeRealpath(stateDir) : undefined;
  if (within(groupRootReal, targetReal)) {
    throw new ApiError(400, "cyclic_member_target", "Cannot link a group's own folder or subdirectory into itself");
  }
  if (within(targetReal, groupRootReal) || within(targetReal, groupsDirReal)) {
    throw new ApiError(
      400,
      "cyclic_member_target",
      "Cannot link an ancestor folder that contains this group or Studio's groups directory",
    );
  }
  if (stateDirReal && within(targetReal, stateDirReal)) {
    throw new ApiError(
      400,
      "cyclic_member_target",
      "Cannot link an ancestor folder that contains Studio's state directory",
    );
  }
  if (within(groupsDirReal, targetReal)) {
    throw new ApiError(400, "cyclic_member_target", "Cannot link another Project Group folder inside a group");
  }
  return targetReal;
}

export async function createDirSymlink(targetReal: string, linkPath: string): Promise<void> {
  try {
    await fs.symlink(targetReal, linkPath, "dir");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES") {
      throw new ApiError(
        422,
        "symlink_not_permitted",
        `Host OS denied symlink creation at "${linkPath}". Enable symlink privileges or run on a host that permits directory symlinks.`,
      );
    }
    throw err;
  }
}

export function loadGroupsFile(persistPath: string, target: Map<string, PersistedGroup>): void {
  if (!fsSync.existsSync(persistPath)) return;
  try {
    const parsed = JSON.parse(fsSync.readFileSync(persistPath, "utf8")) as PersistedGroupsFile;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.groups)) return;
    for (const g of parsed.groups) {
      if (!g || typeof g.id !== "string" || !PROJECT_ID_RE.test(g.id) || typeof g.name !== "string") continue;
      const members: PersistedGroupMember[] = Array.isArray(g.members)
        ? g.members.filter(
            (m): m is PersistedGroupMember =>
              Boolean(m) &&
              typeof m.alias === "string" &&
              GROUP_ALIAS_RE.test(m.alias) &&
              typeof m.targetPath === "string" &&
              path.isAbsolute(m.targetPath) &&
              typeof m.memberWorkspaceId === "string" &&
              PROJECT_ID_RE.test(m.memberWorkspaceId) &&
              typeof m.addedAt === "string",
          )
        : [];
      const skillProvisionedVersion =
        typeof g.skillProvisionedVersion === "string" && g.skillProvisionedVersion.trim()
          ? g.skillProvisionedVersion.trim()
          : undefined;
      const skillSyncedAt =
        typeof g.skillSyncedAt === "string" && g.skillSyncedAt.trim() ? g.skillSyncedAt.trim() : undefined;
      target.set(g.id, {
        id: g.id,
        name: g.name,
        ...(typeof g.description === "string" && g.description ? { description: g.description } : {}),
        members,
        createdAt: typeof g.createdAt === "string" ? g.createdAt : new Date().toISOString(),
        updatedAt: typeof g.updatedAt === "string" ? g.updatedAt : new Date().toISOString(),
        ...(skillProvisionedVersion ? { skillProvisionedVersion } : {}),
        ...(skillSyncedAt ? { skillSyncedAt } : {}),
      });
    }
  } catch {
    /* ignore corrupt state file */
  }
}

export function saveGroupsFile(persistPath: string, groups: Map<string, PersistedGroup>): void {
  fsSync.mkdirSync(path.dirname(persistPath), { recursive: true, mode: 0o700 });
  const payload: PersistedGroupsFile = {
    version: 1,
    groups: [...groups.values()].sort((a, b) => a.id.localeCompare(b.id)),
  };
  const tmp = `${persistPath}.${process.pid}.${Date.now()}.tmp`;
  fsSync.writeFileSync(tmp, JSON.stringify(payload, null, 2) + "\n", { mode: 0o600 });
  fsSync.chmodSync(tmp, 0o600);
  fsSync.renameSync(tmp, persistPath);
}
