import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Injectable } from "@nestjs/common";
import { ApiError } from "../../common/errors.js";
import type { GroupMemberInfo, GroupOwnedEntry, GroupSkillInfo, PersistedGroup } from "./group-fs.js";
import {
  GROUP_SKILL_CATALOG_URI,
  GROUP_SKILL_CONTAINERS,
  GROUP_SKILL_NAME,
  GROUP_SKILL_PATHS,
  GROUP_SKILL_VERSION,
  GROUP_WORKSPACE_PLAYBOOK_MD,
  GROUP_WORKSPACE_SKILL_MD,
  renderGroupMembersMarkdown,
} from "./group-skill-content.js";

interface ExpectedManagedFile {
  relativePath: string;
  content: string;
  sha256: string;
}

export interface GroupSkillContext {
  groupPath: string;
  group: PersistedGroup;
  initialized: boolean;
  members: GroupMemberInfo[];
}

function sha256Hex(content: string | Buffer): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

function buildExpectedFiles(ctx: GroupSkillContext): ExpectedManagedFile[] {
  const membersMd = renderGroupMembersMarkdown({
    group: ctx.group,
    groupPath: ctx.groupPath,
    initialized: ctx.initialized,
    members: ctx.members,
  });
  return [
    { relativePath: "SKILL.md", content: GROUP_WORKSPACE_SKILL_MD, sha256: sha256Hex(GROUP_WORKSPACE_SKILL_MD) },
    {
      relativePath: "references/symlink-playbook.md",
      content: GROUP_WORKSPACE_PLAYBOOK_MD,
      sha256: sha256Hex(GROUP_WORKSPACE_PLAYBOOK_MD),
    },
    { relativePath: "references/members.md", content: membersMd, sha256: sha256Hex(membersMd) },
  ];
}

function unexpectedSkillEntry(relPath: string, reason: string): ApiError {
  return new ApiError(
    409,
    "unexpected_skill_entry",
    `Refusing to write managed skill at "${relPath}": ${reason}`,
  );
}

function skillSyncFailed(relPath: string, err: unknown): ApiError {
  const code = (err as NodeJS.ErrnoException)?.code;
  const detail = code ? ` (${code})` : "";
  return new ApiError(
    422,
    "skill_sync_failed",
    `Failed to synchronize managed skill file "${relPath}"${detail}`,
  );
}

/**
 * Manages symlink-safe, atomic provisioning and pure-read drift inspection of the
 * `project-group-workspace` Agent Skill inside each Project Group root.
 */
@Injectable()
export class GroupSkillService {
  private baseInfo(group: PersistedGroup): Omit<GroupSkillInfo, "status" | "message"> {
    return {
      name: GROUP_SKILL_NAME,
      version: GROUP_SKILL_VERSION,
      paths: [...GROUP_SKILL_PATHS],
      catalogUri: GROUP_SKILL_CATALOG_URI,
      ...(group.skillSyncedAt ? { lastSyncedAt: group.skillSyncedAt } : {}),
    };
  }

  /**
   * Pure-read inspection of all managed skill directories and files on disk.
   * Never creates or modifies files; fails closed on symbolic links or unexpected file types.
   */
  async inspectSkill(ctx: GroupSkillContext): Promise<GroupSkillInfo> {
    const base = this.baseInfo(ctx.group);
    if (!ctx.groupPath) {
      return {
        ...base,
        status: "missing",
        message: "Group workspace path is not configured on disk.",
      };
    }

    const expected = buildExpectedFiles(ctx);
    let hasMissing = false;
    let hasOutdated = false;
    const missingPaths: string[] = [];
    const outdatedPaths: string[] = [];

    for (const relSkillRoot of GROUP_SKILL_PATHS) {
      const dirSegments = [...relSkillRoot.split("/"), "references"];
      let currentPath = ctx.groupPath;
      let chainMissing = false;

      for (let i = 0; i < dirSegments.length; i++) {
        currentPath = path.join(currentPath, dirSegments[i]!);
        const rel = dirSegments.slice(0, i + 1).join("/");
        try {
          const lst = await fs.lstat(currentPath);
          if (lst.isSymbolicLink()) {
            return {
              ...base,
              status: "error",
              message: `Unexpected symbolic link at managed skill path "${rel}". Remove the symlink and sync again.`,
            };
          }
          if (!lst.isDirectory()) {
            return {
              ...base,
              status: "error",
              message: `Expected directory at managed skill path "${rel}", found a non-directory entry.`,
            };
          }
        } catch (err) {
          const code = (err as NodeJS.ErrnoException).code;
          if (code === "ENOENT") {
            chainMissing = true;
            hasMissing = true;
            missingPaths.push(rel);
            break;
          }
          return {
            ...base,
            status: "error",
            message: `Cannot inspect managed skill path "${rel}" (${code ?? "IO error"}).`,
          };
        }
      }

      if (chainMissing) continue;

      for (const file of expected) {
        const relFile = `${relSkillRoot}/${file.relativePath}`;
        const absFile = path.join(ctx.groupPath, ...relFile.split("/"));
        try {
          const lst = await fs.lstat(absFile);
          if (lst.isSymbolicLink()) {
            return {
              ...base,
              status: "error",
              message: `Unexpected symbolic link at managed skill file "${relFile}". Remove the symlink and sync again.`,
            };
          }
          if (!lst.isFile()) {
            return {
              ...base,
              status: "error",
              message: `Expected regular file at managed skill path "${relFile}", found an unexpected entry.`,
            };
          }
          const actual = await fs.readFile(absFile);
          if (sha256Hex(actual) !== file.sha256) {
            hasOutdated = true;
            outdatedPaths.push(relFile);
          }
        } catch (err) {
          const code = (err as NodeJS.ErrnoException).code;
          if (code === "ENOENT") {
            hasMissing = true;
            missingPaths.push(relFile);
          } else {
            return {
              ...base,
              status: "error",
              message: `Cannot read managed skill file "${relFile}" (${code ?? "IO error"}).`,
            };
          }
        }
      }
    }

    if (hasMissing) {
      return {
        ...base,
        status: "missing",
        message: `Managed skill files are missing (${missingPaths[0]}). Run Sync skill to restore.`,
      };
    }

    if (hasOutdated) {
      return {
        ...base,
        status: "outdated",
        message: `Managed skill files are out of date (${outdatedPaths[0]}). Run Sync skill to refresh.`,
      };
    }

    return {
      ...base,
      status: "synced",
    };
  }

  /**
   * Validates that no managed skill path segment or file target is a symbolic link or unexpected entry.
   * Throws 409 `unexpected_skill_entry` or 422 `skill_sync_failed` before any write occurs.
   */
  private async preflightManagedPaths(groupPath: string, expected: ExpectedManagedFile[]): Promise<void> {
    for (const relSkillRoot of GROUP_SKILL_PATHS) {
      const dirSegments = [...relSkillRoot.split("/"), "references"];
      let currentPath = groupPath;
      let stoppedAtMissing = false;

      for (let i = 0; i < dirSegments.length; i++) {
        currentPath = path.join(currentPath, dirSegments[i]!);
        const rel = dirSegments.slice(0, i + 1).join("/");
        try {
          const lst = await fs.lstat(currentPath);
          if (lst.isSymbolicLink()) {
            throw unexpectedSkillEntry(rel, "path component is a symbolic link");
          }
          if (!lst.isDirectory()) {
            throw unexpectedSkillEntry(rel, "path component is not a directory");
          }
        } catch (err) {
          if (err instanceof ApiError) throw err;
          const code = (err as NodeJS.ErrnoException).code;
          if (code === "ENOENT") {
            stoppedAtMissing = true;
            break;
          }
          throw skillSyncFailed(rel, err);
        }
      }

      if (stoppedAtMissing) continue;

      for (const file of expected) {
        const relFile = `${relSkillRoot}/${file.relativePath}`;
        const absFile = path.join(groupPath, ...relFile.split("/"));
        try {
          const lst = await fs.lstat(absFile);
          if (lst.isSymbolicLink()) {
            throw unexpectedSkillEntry(relFile, "target file is a symbolic link");
          }
          if (!lst.isFile()) {
            throw unexpectedSkillEntry(relFile, "target path is not a regular file");
          }
        } catch (err) {
          if (err instanceof ApiError) throw err;
          const code = (err as NodeJS.ErrnoException).code;
          if (code === "ENOENT") continue;
          throw skillSyncFailed(relFile, err);
        }
      }
    }
  }

  private async ensureSafeDirChain(groupPath: string, relSkillRoot: string): Promise<void> {
    const dirSegments = [...relSkillRoot.split("/"), "references"];
    let currentPath = groupPath;

    for (let i = 0; i < dirSegments.length; i++) {
      currentPath = path.join(currentPath, dirSegments[i]!);
      const rel = dirSegments.slice(0, i + 1).join("/");
      const isManagedLeaf = i >= 2; // project-group-workspace and references
      try {
        const lst = await fs.lstat(currentPath);
        if (lst.isSymbolicLink()) {
          throw unexpectedSkillEntry(rel, "path component is a symbolic link");
        }
        if (!lst.isDirectory()) {
          throw unexpectedSkillEntry(rel, "path component is not a directory");
        }
        if (isManagedLeaf) {
          await fs.chmod(currentPath, 0o700);
        }
      } catch (err) {
        if (err instanceof ApiError) throw err;
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "ENOENT") {
          try {
            await fs.mkdir(currentPath, { mode: 0o700 });
            await fs.chmod(currentPath, 0o700);
          } catch (mkErr) {
            throw skillSyncFailed(rel, mkErr);
          }
        } else {
          throw skillSyncFailed(rel, err);
        }
      }
    }
  }

  private async atomicWriteManagedFile(absFile: string, relFile: string, content: string): Promise<void> {
    try {
      const lst = await fs.lstat(absFile);
      if (lst.isSymbolicLink()) {
        throw unexpectedSkillEntry(relFile, "target file is a symbolic link");
      }
      if (!lst.isFile()) {
        throw unexpectedSkillEntry(relFile, "target path is not a regular file");
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw skillSyncFailed(relFile, err);
      }
    }

    const tmpPath = `${absFile}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    try {
      await fs.writeFile(tmpPath, content, { encoding: "utf8", mode: 0o600 });
      await fs.chmod(tmpPath, 0o600);
      await fs.rename(tmpPath, absFile);
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => {});
      if (err instanceof ApiError) throw err;
      throw skillSyncFailed(relFile, err);
    }
  }

  /**
   * Atomically provisions or refreshes all Studio-managed skill files inside `<groupRoot>`.
   * Fails closed on symlinks (409 `unexpected_skill_entry`) and I/O errors (422 `skill_sync_failed`).
   */
  async syncGroupSkill(ctx: GroupSkillContext): Promise<{ syncedAt: string }> {
    const expected = buildExpectedFiles(ctx);

    // Pre-validate every managed path segment across both trees before writing a single byte
    await this.preflightManagedPaths(ctx.groupPath, expected);

    for (const relSkillRoot of GROUP_SKILL_PATHS) {
      await this.ensureSafeDirChain(ctx.groupPath, relSkillRoot);
      for (const file of expected) {
        const relFile = `${relSkillRoot}/${file.relativePath}`;
        const absFile = path.join(ctx.groupPath, ...relFile.split("/"));
        await this.atomicWriteManagedFile(absFile, relFile, file.content);
      }
    }

    return { syncedAt: new Date().toISOString() };
  }

  /**
   * Bounded, symlink-safe classification of top-level entries inside `<groupRoot>` for deletion preview.
   * Separates Studio-managed skill trees (`managedEntries`) from user-owned files (`ownedEntries`)
   * without ever following symbolic links.
   */
  async classifyDeletionEntries(groupPath: string): Promise<{
    hasSpecify: boolean;
    ownedEntries: GroupOwnedEntry[];
    managedEntries: GroupOwnedEntry[];
  }> {
    const ownedEntries: GroupOwnedEntry[] = [];
    const managedEntries: GroupOwnedEntry[] = [];
    let hasSpecify = false;

    const containerSet = new Set<string>(GROUP_SKILL_CONTAINERS);
    const dirents = await fs.readdir(groupPath, { withFileTypes: true });

    for (const d of dirents.sort((a, b) => a.name.localeCompare(b.name))) {
      if (d.isSymbolicLink()) continue;

      if (d.name === ".specify" && d.isDirectory()) {
        hasSpecify = true;
        ownedEntries.push({ name: ".specify", kind: "directory" });
        continue;
      }

      if (containerSet.has(d.name) && d.isDirectory()) {
        const containerPath = path.join(groupPath, d.name);
        const containerChildren = await fs.readdir(containerPath, { withFileTypes: true });
        for (const child of containerChildren.sort((a, b) => a.name.localeCompare(b.name))) {
          if (child.name === "skills" && !child.isSymbolicLink() && child.isDirectory()) {
            const skillsPath = path.join(containerPath, "skills");
            const skillEntries = await fs.readdir(skillsPath, { withFileTypes: true });
            for (const entry of skillEntries.sort((a, b) => a.name.localeCompare(b.name))) {
              const relName = `${d.name}/skills/${entry.name}`;
              const kind: "directory" | "file" = !entry.isSymbolicLink() && entry.isDirectory() ? "directory" : "file";
              if (entry.name === GROUP_SKILL_NAME && !entry.isSymbolicLink()) {
                managedEntries.push({ name: relName, kind });
              } else {
                ownedEntries.push({ name: relName, kind });
              }
            }
          } else {
            const relName = `${d.name}/${child.name}`;
            const kind: "directory" | "file" = !child.isSymbolicLink() && child.isDirectory() ? "directory" : "file";
            ownedEntries.push({ name: relName, kind });
          }
        }
        continue;
      }

      ownedEntries.push({ name: d.name, kind: d.isDirectory() ? "directory" : "file" });
    }

    ownedEntries.sort((a, b) => a.name.localeCompare(b.name));
    managedEntries.sort((a, b) => a.name.localeCompare(b.name));
    return { hasSpecify, ownedEntries, managedEntries };
  }
}
