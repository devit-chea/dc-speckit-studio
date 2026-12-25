import { Body, Controller, Get, Inject, Param, Patch } from "@nestjs/common";
import { ApiError } from "../../common/errors.js";
import { Mutating } from "../auth/auth.decorators.js";
import { ProjectRegistry } from "./project-registry.service.js";
import { resolveProjectSettings } from "./project-settings.helpers.js";
import { patchProjectSettingsSchema, type PatchProjectSettingsDto } from "./projects.schemas.js";

@Controller("v1/projects/:projectId/settings")
export class ProjectSettingsController {
  constructor(@Inject(ProjectRegistry) private readonly projects: ProjectRegistry) {}

  @Get()
  async getSettings(@Param("projectId") projectId: string) {
    if (this.projects.isGroupId(projectId)) {
      return { ok: true, settings: resolveProjectSettings(undefined) };
    }
    await this.projects.resolve(projectId);
    return { ok: true, settings: resolveProjectSettings(this.projects.getSettings(projectId)) };
  }

  @Patch()
  @Mutating()
  async patchSettings(
    @Param("projectId") projectId: string,
    @Body({ schema: patchProjectSettingsSchema }) body: PatchProjectSettingsDto,
  ) {
    const isGroup = this.projects.isGroupId(projectId);
    if (!isGroup) {
      await this.projects.resolve(projectId);
    }
    const patch = body.sandbox;
    if (isGroup && (patch.isDefaultEnabled === true || patch.isJobsSandboxed === true)) {
      throw new ApiError(
        422,
        "sandbox_unsupported_for_group",
        "Docker Sandbox is not supported for Project Groups yet",
      );
    }
    const updated = this.projects.updateSettings(projectId, patch);
    return { ok: true, settings: resolveProjectSettings(updated) };
  }
}
