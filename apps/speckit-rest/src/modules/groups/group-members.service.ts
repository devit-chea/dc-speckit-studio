import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Injectable } from "@nestjs/common";
import { ApiError, badRequest, notFound } from "../../common/errors.js";
import { PROJECT_ID_RE, type ProjectInfo, type ProjectRegistry } from "../projects/project-registry.service.js";
import {
  createDirSymlink,
  hasRealSpecifyDir,
  MAX_GROUP_MEMBERS,
  sanitizeGroupId,
  validateAlias,
  validateMemberTargetPath,
  type GroupInfo,
  type GroupMemberHealth,
  type GroupMemberInfo,
  type PersistedGroup,
  type PersistedGroupMember,
} from "./group-fs.js";

export interface MemberContext {
  groups: Map<string, PersistedGroup>;
  projects: ProjectRegistry;
  stateDir: string | undefined;
  requireGroupsDir: () => string;
  getGroupPath: (id: string) => string | null;
  save: () => void;
  syncSkill: (g: PersistedGroup) => Promise<void>;
  toGroupInfo: (g: PersistedGroup, standaloneByPath?: Map<string, ProjectInfo>) => Promise<GroupInfo>;
}

@Injectable()
export class GroupMembersService {
  private allocateMemberWorkspaceId(
    groups: Map<string, PersistedGroup>,
    groupId: string,
    alias: string,
    standaloneIds: Set<string>,
  ): string {
    const used = new Set<string>(standaloneIds);
    for (const g of groups.values()) {
      used.add(g.id);
      for (const m of g.members) used.add(m.memberWorkspaceId);
    }
    const base = sanitizeGroupId(`${groupId}--${alias}`) || `member-${Date.now()}`;
    if (!used.has(base) && PROJECT_ID_RE.test(base)) return base;
    for (let i = 2; i < 1000; i++) {
      const candidate = `${base.slice(0, 95)}-${i}`;
      if (!used.has(candidate) && PROJECT_ID_RE.test(candidate)) return candidate;
    }
    return `m-${Date.now()}`;
  }

  async inspectMember(
    groupPath: string,
    member: PersistedGroupMember,
    standaloneByPath: Map<string, ProjectInfo>,
  ): Promise<GroupMemberInfo> {
    const linkPath = path.join(groupPath, member.alias);
    const standalone = standaloneByPath.get(member.targetPath);

    let health: GroupMemberHealth = "healthy";
    let healthMessage: string | undefined;

    try {
      const lst = await fs.lstat(linkPath);
      if (!lst.isSymbolicLink()) {
        health = "unexpected_entry";
        healthMessage = `Expected symlink at "${member.alias}" but found a real filesystem entry`;
      } else {
        const rawTarget = await fs.readlink(linkPath);
        const resolvedLinkTarget = path.isAbsolute(rawTarget)
          ? path.normalize(rawTarget)
          : path.resolve(groupPath, rawTarget);
        if (resolvedLinkTarget !== path.normalize(member.targetPath)) {
          health = "drifted_link";
          healthMessage = `Symlink points to "${resolvedLinkTarget}" instead of "${member.targetPath}"`;
        }
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT") {
        health = "missing_link";
        healthMessage = `Symlink "${member.alias}" is missing from the group directory`;
      } else {
        health = "inaccessible";
        healthMessage = `Cannot inspect symlink "${member.alias}"`;
      }
    }

    let hasSpecify = false;
    if (health === "healthy") {
      try {
        const st = await fs.stat(member.targetPath);
        if (!st.isDirectory()) {
          health = "broken_target";
          healthMessage = `Target "${member.targetPath}" is not a directory`;
        } else {
          await fs.access(member.targetPath, fsSync.constants.R_OK);
          hasSpecify = await hasRealSpecifyDir(member.targetPath);
        }
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "EACCES" || code === "EPERM") {
          health = "inaccessible";
          healthMessage = `Permission denied accessing "${member.targetPath}"`;
        } else {
          health = "broken_target";
          healthMessage = `Linked folder "${member.targetPath}" no longer exists`;
        }
      }
    }

    const projectId =
      health === "healthy" && hasSpecify ? (standalone ? standalone.id : member.memberWorkspaceId) : null;

    return {
      alias: member.alias,
      path: member.targetPath,
      projectId,
      isStandaloneRegistered: Boolean(standalone),
      hasSpecify,
      health,
      ...(healthMessage ? { healthMessage } : {}),
      addedAt: member.addedAt,
    };
  }

  async linkMember(
    ctx: MemberContext,
    groupId: string,
    input: { path: unknown; alias?: unknown },
  ): Promise<{ group: GroupInfo; member: GroupMemberInfo }> {
    const g = ctx.groups.get(groupId);
    if (!g) throw notFound(`Unknown group "${groupId}"`);
    if (g.members.length >= MAX_GROUP_MEMBERS) {
      throw new ApiError(400, "group_member_limit", `Group "${groupId}" cannot exceed ${MAX_GROUP_MEMBERS} members`);
    }

    const baseDir = ctx.requireGroupsDir();
    const groupRootReal = path.join(baseDir, g.id);
    await fs.mkdir(groupRootReal, { recursive: true, mode: 0o700 });

    const targetReal = await validateMemberTargetPath({
      groupRootReal,
      groupsDirReal: baseDir,
      stateDir: ctx.stateDir,
      rawPath: input.path,
    });

    const dupTarget = g.members.find((m) => m.targetPath === targetReal);
    if (dupTarget) {
      throw new ApiError(
        409,
        "duplicate_member_target",
        `Folder "${targetReal}" is already linked in group "${groupId}" as "${dupTarget.alias}"`,
        { existingAlias: dupTarget.alias },
      );
    }

    const alias =
      input.alias !== undefined
        ? validateAlias(input.alias)
        : validateAlias(sanitizeGroupId(path.basename(targetReal)));

    if (g.members.some((m) => m.alias === alias)) {
      throw new ApiError(409, "alias_conflict", `Alias "${alias}" is already used in group "${groupId}"`);
    }

    const linkPath = path.join(groupRootReal, alias);
    try {
      await fs.lstat(linkPath);
      throw new ApiError(
        409,
        "alias_conflict",
        `An entry named "${alias}" already exists in group folder "${groupRootReal}"; choose a different alias`,
      );
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }

    await createDirSymlink(targetReal, linkPath);

    const standalone = await ctx.projects.listStandalone();
    const standaloneIds = new Set(standalone.map((p) => p.id));
    const memberWorkspaceId = this.allocateMemberWorkspaceId(ctx.groups, g.id, alias, standaloneIds);
    const now = new Date().toISOString();

    g.members.push({ alias, targetPath: targetReal, memberWorkspaceId, addedAt: now });
    g.updatedAt = now;
    ctx.save();
    await ctx.syncSkill(g);

    const group = await ctx.toGroupInfo(g);
    const member = group.members.find((m) => m.alias === alias)!;
    return { group, member };
  }

  async unlinkMember(ctx: MemberContext, groupId: string, rawAlias: string): Promise<{ group: GroupInfo; alias: string }> {
    const g = ctx.groups.get(groupId);
    if (!g) throw notFound(`Unknown group "${groupId}"`);
    const idx = g.members.findIndex((m) => m.alias === rawAlias);
    if (idx === -1) throw notFound(`Member "${rawAlias}" not found in group "${groupId}"`);

    const groupRoot = ctx.getGroupPath(groupId);
    if (groupRoot) {
      const linkPath = path.join(groupRoot, rawAlias);
      try {
        const lst = await fs.lstat(linkPath);
        if (!lst.isSymbolicLink()) {
          throw new ApiError(
            409,
            "unexpected_non_symlink",
            `Refusing to remove "${rawAlias}": path on disk is a real file or directory, not a symlink`,
          );
        }
        await fs.unlink(linkPath);
      } catch (err) {
        if (err instanceof ApiError) throw err;
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
    }

    g.members.splice(idx, 1);
    g.updatedAt = new Date().toISOString();
    ctx.save();
    await ctx.syncSkill(g);
    return { group: await ctx.toGroupInfo(g), alias: rawAlias };
  }

  async updateMember(
    ctx: MemberContext,
    groupId: string,
    currentAlias: string,
    patch: { alias?: unknown; path?: unknown },
  ): Promise<{ group: GroupInfo; member: GroupMemberInfo }> {
    const g = ctx.groups.get(groupId);
    if (!g) throw notFound(`Unknown group "${groupId}"`);
    const member = g.members.find((m) => m.alias === currentAlias);
    if (!member) throw notFound(`Member "${currentAlias}" not found in group "${groupId}"`);
    if (patch.alias === undefined && patch.path === undefined) {
      throw badRequest(`At least one of "alias" or "path" must be provided`);
    }

    const baseDir = ctx.requireGroupsDir();
    const groupRootReal = path.join(baseDir, g.id);
    await fs.mkdir(groupRootReal, { recursive: true, mode: 0o700 });

    const nextAlias = patch.alias !== undefined ? validateAlias(patch.alias) : member.alias;
    const nextTarget =
      patch.path !== undefined
        ? await validateMemberTargetPath({
            groupRootReal,
            groupsDirReal: baseDir,
            stateDir: ctx.stateDir,
            rawPath: patch.path,
          })
        : member.targetPath;

    if (nextTarget !== member.targetPath) {
      const dupTarget = g.members.find((m) => m.alias !== currentAlias && m.targetPath === nextTarget);
      if (dupTarget) {
        throw new ApiError(
          409,
          "duplicate_member_target",
          `Folder "${nextTarget}" is already linked in group "${groupId}" as "${dupTarget.alias}"`,
          { existingAlias: dupTarget.alias },
        );
      }
    }

    if (nextAlias !== currentAlias) {
      if (g.members.some((m) => m.alias === nextAlias)) {
        throw new ApiError(409, "alias_conflict", `Alias "${nextAlias}" is already used in group "${groupId}"`);
      }
      const nextLinkPath = path.join(groupRootReal, nextAlias);
      try {
        await fs.lstat(nextLinkPath);
        throw new ApiError(409, "alias_conflict", `An entry named "${nextAlias}" already exists in group folder`);
      } catch (err) {
        if (err instanceof ApiError) throw err;
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
    }

    const oldLinkPath = path.join(groupRootReal, currentAlias);
    try {
      const lst = await fs.lstat(oldLinkPath);
      if (!lst.isSymbolicLink()) {
        throw new ApiError(
          409,
          "unexpected_non_symlink",
          `Refusing to replace "${currentAlias}": path on disk is a real file or directory, not a symlink`,
        );
      }
      await fs.unlink(oldLinkPath);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }

    await createDirSymlink(nextTarget, path.join(groupRootReal, nextAlias));

    member.alias = nextAlias;
    member.targetPath = nextTarget;
    g.updatedAt = new Date().toISOString();
    ctx.save();
    await ctx.syncSkill(g);

    const group = await ctx.toGroupInfo(g);
    const updated = group.members.find((m) => m.alias === nextAlias)!;
    return { group, member: updated };
  }

  async repairMember(
    ctx: MemberContext,
    groupId: string,
    alias: string,
  ): Promise<{ group: GroupInfo; member: GroupMemberInfo }> {
    const g = ctx.groups.get(groupId);
    if (!g) throw notFound(`Unknown group "${groupId}"`);
    const member = g.members.find((m) => m.alias === alias);
    if (!member) throw notFound(`Member "${alias}" not found in group "${groupId}"`);

    const baseDir = ctx.requireGroupsDir();
    const groupRootReal = path.join(baseDir, g.id);
    await fs.mkdir(groupRootReal, { recursive: true, mode: 0o700 });

    try {
      await validateMemberTargetPath({
        groupRootReal,
        groupsDirReal: baseDir,
        stateDir: ctx.stateDir,
        rawPath: member.targetPath,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        throw new ApiError(
          422,
          "target_missing",
          `Target folder "${member.targetPath}" no longer exists; relink to a new path or unlink this member`,
        );
      }
      throw err;
    }

    const linkPath = path.join(groupRootReal, alias);
    try {
      const lst = await fs.lstat(linkPath);
      if (!lst.isSymbolicLink()) {
        throw new ApiError(
          409,
          "unexpected_non_symlink",
          `Refusing to repair "${alias}": a real file or directory exists at "${linkPath}"`,
        );
      }
      await fs.unlink(linkPath);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }

    await createDirSymlink(member.targetPath, linkPath);
    g.updatedAt = new Date().toISOString();
    ctx.save();
    await ctx.syncSkill(g);

    const group = await ctx.toGroupInfo(g);
    const repaired = group.members.find((m) => m.alias === alias)!;
    return { group, member: repaired };
  }
}
