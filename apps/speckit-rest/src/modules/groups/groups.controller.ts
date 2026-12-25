import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiError } from "../../common/errors.js";
import { KeyedMutex } from "../../common/mutex.js";
import { Mutating } from "../auth/auth.decorators.js";
import { TelemetryMeta } from "../telemetry/telemetry.decorator.js";
import { TelemetryService } from "../telemetry/telemetry.service.js";
import { GroupRegistry } from "./group-registry.service.js";
import { GroupsInitService } from "./groups-init.service.js";
import {
  createGroupSchema,
  deleteGroupSchema,
  initGroupSchema,
  linkGroupMemberSchema,
  updateGroupMemberSchema,
  updateGroupSchema,
  type CreateGroupDto,
  type DeleteGroupDto,
  type InitGroupDto,
  type LinkGroupMemberDto,
  type UpdateGroupDto,
  type UpdateGroupMemberDto,
} from "./groups.schemas.js";

@Controller("v1/groups")
export class GroupsController {
  constructor(
    @Inject(GroupRegistry) private readonly groups: GroupRegistry,
    @Inject(GroupsInitService) private readonly groupsInit: GroupsInitService,
    @Inject(KeyedMutex) private readonly mutex: KeyedMutex,
    @Inject(TelemetryService) private readonly telemetry: TelemetryService,
  ) {}

  @Get()
  async list() {
    const result = await this.groups.list();
    return { ok: true, ...result };
  }

  @Post()
  @HttpCode(201)
  @Mutating()
  @TelemetryMeta({ action: "group_create" })
  async create(@Body({ schema: createGroupSchema }) body: CreateGroupDto) {
    const group = await this.groups.create({
      name: body.name,
      ...(body.id !== undefined ? { id: body.id } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
    });
    this.telemetry.setMeta({ group: group.id });
    return { ok: true, group };
  }

  @Get(":groupId")
  async get(@Param("groupId") groupId: string) {
    const group = await this.groups.get(groupId);
    return { ok: true, group };
  }

  @Patch(":groupId")
  @Mutating()
  @TelemetryMeta({ action: "group_update" })
  async update(@Param("groupId") groupId: string, @Body({ schema: updateGroupSchema }) body: UpdateGroupDto) {
    const group = await this.mutex.run(`group:${groupId}`, () =>
      this.groups.update(groupId, {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
      }),
    );
    return { ok: true, group };
  }

  @Get(":groupId/deletion-preview")
  async deletionPreview(@Param("groupId") groupId: string) {
    const preview = await this.groups.getDeletionPreview(groupId);
    return { ok: true, preview };
  }

  @Post(":groupId/skill/sync")
  @HttpCode(200)
  @Mutating()
  @TelemetryMeta({ action: "group_skill_sync" })
  async syncSkill(@Param("groupId") groupId: string) {
    const group = await this.mutex.run(`group:${groupId}`, () => this.groups.syncSkill(groupId));
    return { ok: true, group };
  }

  @Delete(":groupId")
  @Mutating()
  @TelemetryMeta({ action: "group_delete" })
  async remove(
    @Param("groupId") groupId: string,
    @Query("confirm") queryConfirmParam?: string,
    @Body({ schema: deleteGroupSchema }) body?: DeleteGroupDto,
  ) {
    const queryConfirm = queryConfirmParam === "true" || queryConfirmParam === "1";
    const bodyConfirm = body?.confirm === true;
    if (!queryConfirm && !bodyConfirm) {
      throw new ApiError(
        400,
        "confirmation_required",
        "Deleting a Project Group requires explicit confirmation (confirm: true)",
      );
    }
    const result = await this.mutex.run(`group:${groupId}`, () => this.groups.delete(groupId));
    return { ok: true, deleted: true, ...result };
  }

  @Post(":groupId/init")
  @HttpCode(200)
  @Mutating()
  @TelemetryMeta({ action: "group_init" })
  async init(@Param("groupId") groupId: string, @Body({ schema: initGroupSchema }) body: InitGroupDto) {
    const result = await this.groupsInit.initSpecify(groupId, {
      ...(body.integration !== undefined ? { integration: body.integration } : {}),
      ...(body.integrations !== undefined ? { integrations: body.integrations } : {}),
      ...(body.script !== undefined ? { script: body.script } : {}),
    });
    return { ok: true, ...result };
  }

  @Post(":groupId/members")
  @HttpCode(201)
  @Mutating()
  @TelemetryMeta({ action: "group_member_link" })
  async linkMember(
    @Param("groupId") groupId: string,
    @Body({ schema: linkGroupMemberSchema }) body: LinkGroupMemberDto,
  ) {
    const result = await this.mutex.run(`group:${groupId}`, () =>
      this.groups.linkMember(groupId, {
        path: body.path,
        ...(body.alias !== undefined ? { alias: body.alias } : {}),
      }),
    );
    return { ok: true, ...result };
  }

  @Patch(":groupId/members/:alias")
  @Mutating()
  @TelemetryMeta({ action: "group_member_update" })
  async updateMember(
    @Param("groupId") groupId: string,
    @Param("alias") alias: string,
    @Body({ schema: updateGroupMemberSchema }) body: UpdateGroupMemberDto,
  ) {
    const result = await this.mutex.run(`group:${groupId}`, () =>
      this.groups.updateMember(groupId, alias, {
        ...(body.alias !== undefined ? { alias: body.alias } : {}),
        ...(body.path !== undefined ? { path: body.path } : {}),
      }),
    );
    return { ok: true, ...result };
  }

  @Post(":groupId/members/:alias/repair")
  @HttpCode(200)
  @Mutating()
  @TelemetryMeta({ action: "group_member_repair" })
  async repairMember(@Param("groupId") groupId: string, @Param("alias") alias: string) {
    const result = await this.mutex.run(`group:${groupId}`, () => this.groups.repairMember(groupId, alias));
    return { ok: true, ...result };
  }

  @Delete(":groupId/members/:alias")
  @Mutating()
  @TelemetryMeta({ action: "group_member_unlink" })
  async unlinkMember(@Param("groupId") groupId: string, @Param("alias") alias: string) {
    const result = await this.mutex.run(`group:${groupId}`, () => this.groups.unlinkMember(groupId, alias));
    return { ok: true, unlinked: true, ...result };
  }
}
