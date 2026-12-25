import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import { ApiError, badRequest, notFound } from "../../common/errors.js";
import { KeyedMutex } from "../../common/mutex.js";
import {
  PROJECT_ID_RE,
  ProjectRegistry,
  type GroupRegistryBridge,
  type ProjectInfo,
} from "../projects/project-registry.service.js";
import {
  hasRealSpecifyDir,
  isDir,
  loadGroupsFile,
  safeRealpath,
  sanitizeGroupId,
  saveGroupsFile,
  validateGroupDescription,
  validateGroupName,
  within,
  type GroupDeletionPreview,
  type GroupInfo,
  type GroupMemberInfo,
  type GroupOwnedEntry,
  type PersistedGroup,
} from "./group-fs.js";
import { GroupMembersService, type MemberContext } from "./group-members.service.js";
import { GROUP_SKILL_VERSION } from "./group-skill-content.js";
import { GroupSkillService } from "./group-skill.service.js";

/**
 * Manages Studio-owned Project Group directories (`<groupsDir>/<groupId>`) and their
 * allowlisted direct-child member symlinks, persisted atomically in `<stateDir>/groups.json`.
 */
@Injectable()
export class GroupRegistry implements GroupRegistryBridge, OnModuleInit {
  private readonly logger = new Logger(GroupRegistry.name);
  private readonly groups = new Map<string, PersistedGroup>();
  public readonly groupsDir: string | undefined;
  private readonly persistPath: string | undefined;
  private readonly stateDir: string | undefined;
  private readonly readonlyMode: boolean;

  constructor(
    @Inject(APP_CONFIG_KEY) config: Config,
    @Inject(ProjectRegistry) private readonly projects: ProjectRegistry,
    @Inject(GroupMembersService) private readonly membersService: GroupMembersService,
    @Inject(GroupSkillService) private readonly skillService: GroupSkillService,
    @Inject(KeyedMutex) private readonly mutex: KeyedMutex,
  ) {
    const groupsDir = config.groupsDir ?? (config.stateDir ? path.join(config.stateDir, "groups") : undefined);
    this.groupsDir = groupsDir ? path.resolve(groupsDir) : undefined;
    this.persistPath = config.stateDir ? path.resolve(path.join(config.stateDir, "groups.json")) : undefined;
    this.stateDir = config.stateDir ? path.resolve(config.stateDir) : undefined;
    this.readonlyMode = config.readonly;
    if (this.persistPath) loadGroupsFile(this.persistPath, this.groups);
    // Attach one-way onto ProjectRegistry so ProjectsController can serve ?includeGroups without circular imports.
    this.projects.attachGroups(this);
  }

  async onModuleInit(): Promise<void> {
    if (this.readonlyMode || !this.groupsDir) return;
    for (const g of this.groups.values()) {
      if (g.skillProvisionedVersion === GROUP_SKILL_VERSION) continue;
      const groupPath = this.getGroupPath(g.id);
      if (!groupPath || !fsSync.existsSync(groupPath)) continue;
      await this.mutex.run(`group:${g.id}`, async () => {
        await this.syncGroupSkillInternal(g, { throwOnError: false });
      });
    }
  }

  private save(): void {
    if (!this.persistPath) return;
    saveGroupsFile(this.persistPath, this.groups);
  }

  private requireGroupsDir(): string {
    if (!this.groupsDir) {
      throw new ApiError(
        503,
        "groups_unconfigured",
        "Project Groups require a configured state directory (--state-dir or --groups-dir)",
      );
    }
    fsSync.mkdirSync(this.groupsDir, { recursive: true, mode: 0o700 });
    fsSync.chmodSync(this.groupsDir, 0o700);
    return fsSync.realpathSync(this.groupsDir);
  }

  private async syncGroupSkillInternal(
    g: PersistedGroup,
    opts: { throwOnError: boolean },
  ): Promise<void> {
    if (this.readonlyMode) return;
    const groupPath = this.getGroupPath(g.id);
    if (!groupPath) return;

    try {
      const standalone = await this.projects.listStandalone();
      const byPath = new Map(standalone.map((p) => [p.path, p] as const));
      const [initialized, members] = await Promise.all([
        hasRealSpecifyDir(groupPath),
        Promise.all(g.members.map((m) => this.membersService.inspectMember(groupPath, m, byPath))),
      ]);
      const { syncedAt } = await this.skillService.syncGroupSkill({
        groupPath,
        group: g,
        initialized,
        members,
      });
      g.skillProvisionedVersion = GROUP_SKILL_VERSION;
      g.skillSyncedAt = syncedAt;
      this.save();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "skill_sync_failed";
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Group "${g.id}" skill sync degraded (${code}): ${message}`);
      if (opts.throwOnError) throw err;
    }
  }

  private memberCtx(): MemberContext {
    return {
      groups: this.groups,
      projects: this.projects,
      stateDir: this.stateDir,
      requireGroupsDir: () => this.requireGroupsDir(),
      getGroupPath: (id) => this.getGroupPath(id),
      save: () => this.save(),
      syncSkill: (g) => this.syncGroupSkillInternal(g, { throwOnError: false }),
      toGroupInfo: (g, byPath) => this.toGroupInfo(g, byPath),
    };
  }

  hasGroupId(id: string): boolean {
    return this.groups.has(id);
  }

  getGroupPath(id: string): string | null {
    if (!this.groups.has(id) || !this.groupsDir) return null;
    const base = fsSync.existsSync(this.groupsDir) ? fsSync.realpathSync(this.groupsDir) : this.groupsDir;
    return path.join(base, id);
  }

  groupIdsForPath(canonicalPath: string): string[] {
    const out: string[] = [];
    for (const g of this.groups.values()) {
      if (g.members.some((m) => m.targetPath === canonicalPath)) out.push(g.id);
    }
    return out.sort();
  }

  async isInsideGroupBoundaries(resolvedPath: string): Promise<boolean> {
    if (!this.groupsDir) return false;
    const base = await safeRealpath(this.groupsDir);
    for (const g of this.groups.values()) {
      const root = path.join(base, g.id);
      if (within(root, resolvedPath)) return true;
      for (const m of g.members) {
        if (within(m.targetPath, resolvedPath)) return true;
      }
    }
    return false;
  }

  async resolveInitializedGroup(id: string): Promise<string | null> {
    if (!this.groups.has(id)) return null;
    const groupPath = this.getGroupPath(id);
    if (!groupPath || !(await isDir(groupPath))) return null;
    if (!(await hasRealSpecifyDir(groupPath))) return null;
    return groupPath;
  }

  async resolveMemberWorkspace(id: string): Promise<string | null> {
    for (const g of this.groups.values()) {
      for (const m of g.members) {
        if (m.memberWorkspaceId !== id) continue;
        if ((await isDir(m.targetPath)) && (await hasRealSpecifyDir(m.targetPath))) {
          return m.targetPath;
        }
      }
    }
    return null;
  }

  private async ensureUniqueWorkspaceId(candidate: string): Promise<void> {
    if (this.groups.has(candidate)) {
      throw new ApiError(409, "id_conflict", `Group id "${candidate}" already exists`);
    }
    const existingProjects = await this.projects.listStandalone();
    const collision = existingProjects.find((p) => p.id === candidate);
    if (collision) {
      throw new ApiError(
        409,
        "id_conflict",
        `Id "${candidate}" already belongs to project "${collision.path}"; choose a different id`,
      );
    }
    for (const g of this.groups.values()) {
      if (g.members.some((m) => m.memberWorkspaceId === candidate)) {
        throw new ApiError(409, "id_conflict", `Id "${candidate}" conflicts with an existing group member workspace`);
      }
    }
  }

  private async toGroupInfo(g: PersistedGroup, standaloneByPath?: Map<string, ProjectInfo>): Promise<GroupInfo> {
    const baseDir = this.groupsDir
      ? fsSync.existsSync(this.groupsDir)
        ? fsSync.realpathSync(this.groupsDir)
        : this.groupsDir
      : "";
    const groupPath = baseDir ? path.join(baseDir, g.id) : "";
    const byPath =
      standaloneByPath ??
      new Map((await this.projects.listStandalone()).map((p) => [p.path, p] as const));

    const [initialized, members] = await Promise.all([
      groupPath ? hasRealSpecifyDir(groupPath) : Promise.resolve(false),
      Promise.all(g.members.map((m) => this.membersService.inspectMember(groupPath, m, byPath))),
    ]);

    const skill = await this.skillService.inspectSkill({
      groupPath,
      group: g,
      initialized,
      members,
    });

    return {
      id: g.id,
      name: g.name,
      ...(g.description ? { description: g.description } : {}),
      path: groupPath,
      initialized,
      members,
      skill,
      createdAt: g.createdAt,
      updatedAt: g.updatedAt,
    };
  }

  async list(): Promise<{ groupsDir: string | null; groups: GroupInfo[] }> {
    const standalone = await this.projects.listStandalone();
    const byPath = new Map(standalone.map((p) => [p.path, p] as const));
    const list = await Promise.all(
      [...this.groups.values()]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((g) => this.toGroupInfo(g, byPath)),
    );
    const resolvedDir = this.groupsDir
      ? fsSync.existsSync(this.groupsDir)
        ? fsSync.realpathSync(this.groupsDir)
        : this.groupsDir
      : null;
    return { groupsDir: resolvedDir, groups: list };
  }

  async get(groupId: string): Promise<GroupInfo> {
    const g = this.groups.get(groupId);
    if (!g) throw notFound(`Unknown group "${groupId}"`);
    return this.toGroupInfo(g);
  }

  async create(input: { name: unknown; id?: unknown; description?: unknown }): Promise<GroupInfo> {
    const baseDir = this.requireGroupsDir();
    const name = validateGroupName(input.name);
    const description = validateGroupDescription(input.description);

    let id: string;
    if (input.id !== undefined) {
      if (typeof input.id !== "string" || !PROJECT_ID_RE.test(input.id)) {
        throw badRequest(`"id" must match ${PROJECT_ID_RE.source}`);
      }
      id = input.id;
    } else {
      id = sanitizeGroupId(name);
      if (!id || !PROJECT_ID_RE.test(id)) {
        throw badRequest(`Could not derive a valid group id from "${name}"; supply an explicit "id"`);
      }
    }

    await this.ensureUniqueWorkspaceId(id);

    const groupPath = path.join(baseDir, id);
    await fs.mkdir(groupPath, { recursive: true, mode: 0o700 });
    await fs.chmod(groupPath, 0o700);

    const now = new Date().toISOString();
    const record: PersistedGroup = {
      id,
      name,
      ...(description ? { description } : {}),
      members: [],
      createdAt: now,
      updatedAt: now,
    };
    this.groups.set(id, record);
    this.save();
    await this.mutex.run(`group:${id}`, () => this.syncGroupSkillInternal(record, { throwOnError: false }));
    return this.toGroupInfo(record);
  }

  async update(groupId: string, patch: { name?: unknown; description?: unknown }): Promise<GroupInfo> {
    const g = this.groups.get(groupId);
    if (!g) throw notFound(`Unknown group "${groupId}"`);
    if (patch.name === undefined && patch.description === undefined) {
      throw badRequest(`At least one of "name" or "description" must be provided`);
    }
    if (patch.name !== undefined) g.name = validateGroupName(patch.name);
    if (patch.description !== undefined) {
      const desc = validateGroupDescription(patch.description);
      if (desc === undefined) delete g.description;
      else g.description = desc;
    }
    g.updatedAt = new Date().toISOString();
    this.save();
    await this.syncGroupSkillInternal(g, { throwOnError: false });
    return this.toGroupInfo(g);
  }

  linkMember(groupId: string, input: { path: unknown; alias?: unknown }): Promise<{ group: GroupInfo; member: GroupMemberInfo }> {
    return this.membersService.linkMember(this.memberCtx(), groupId, input);
  }

  unlinkMember(groupId: string, alias: string): Promise<{ group: GroupInfo; alias: string }> {
    return this.membersService.unlinkMember(this.memberCtx(), groupId, alias);
  }

  updateMember(
    groupId: string,
    currentAlias: string,
    patch: { alias?: unknown; path?: unknown },
  ): Promise<{ group: GroupInfo; member: GroupMemberInfo }> {
    return this.membersService.updateMember(this.memberCtx(), groupId, currentAlias, patch);
  }

  repairMember(groupId: string, alias: string): Promise<{ group: GroupInfo; member: GroupMemberInfo }> {
    return this.membersService.repairMember(this.memberCtx(), groupId, alias);
  }

  async syncSkill(groupId: string): Promise<GroupInfo> {
    const g = this.groups.get(groupId);
    if (!g) throw notFound(`Unknown group "${groupId}"`);
    this.requireGroupsDir();
    await this.syncGroupSkillInternal(g, { throwOnError: true });
    return this.toGroupInfo(g);
  }

  async syncSkillAfterInit(groupId: string): Promise<void> {
    const g = this.groups.get(groupId);
    if (!g) return;
    await this.syncGroupSkillInternal(g, { throwOnError: false });
  }

  async getDeletionPreview(groupId: string): Promise<GroupDeletionPreview> {
    const g = this.groups.get(groupId);
    if (!g) throw notFound(`Unknown group "${groupId}"`);
    const groupPath = this.getGroupPath(groupId) ?? "";
    let ownedEntries: GroupOwnedEntry[] = [];
    let managedEntries: GroupOwnedEntry[] = [];
    let hasSpecify = false;

    if (groupPath && fsSync.existsSync(groupPath)) {
      const classified = await this.skillService.classifyDeletionEntries(groupPath);
      hasSpecify = classified.hasSpecify;
      ownedEntries = classified.ownedEntries;
      managedEntries = classified.managedEntries;
    }

    return {
      groupId: g.id,
      groupPath,
      hasSpecify,
      ownedEntries,
      managedEntries,
      linkedMembers: g.members.map((m) => ({ alias: m.alias, path: m.targetPath })),
    };
  }

  async delete(groupId: string): Promise<{ groupId: string; unlinkedMembers: string[] }> {
    const g = this.groups.get(groupId);
    if (!g) throw notFound(`Unknown group "${groupId}"`);
    const groupPath = this.getGroupPath(groupId);
    const unlinkedMembers: string[] = [];

    if (groupPath && fsSync.existsSync(groupPath)) {
      const dirents = await fs.readdir(groupPath, { withFileTypes: true });
      for (const d of dirents) {
        if (!d.isSymbolicLink()) continue;
        await fs.unlink(path.join(groupPath, d.name));
        if (g.members.some((m) => m.alias === d.name)) unlinkedMembers.push(d.name);
      }
      await fs.rm(groupPath, { recursive: true, force: false });
    }

    this.groups.delete(groupId);
    this.save();
    return { groupId, unlinkedMembers: unlinkedMembers.sort() };
  }
}
