import { Body, Controller, Get, Inject, Param, Put } from "@nestjs/common";
import { Mutating } from "../auth/auth.decorators.js";
import { writeWorkspaceContentSchema, type WriteWorkspaceContentDto } from "./workspaces.schemas.js";
import { WorkspacesService } from "./workspaces.service.js";

@Controller("v1/projects/:projectId/config")
export class ProjectConfigController {
  constructor(@Inject(WorkspacesService) private readonly workspaces: WorkspacesService) {}

  @Get("project")
  getProjectConfig(@Param("projectId") projectId: string) {
    return this.workspaces.getProjectConfig(projectId);
  }

  @Get("hooks")
  readHooks(@Param("projectId") projectId: string) {
    return this.workspaces.readHooks(projectId);
  }

  @Put("hooks")
  @Mutating()
  writeHooks(
    @Param("projectId") projectId: string,
    @Body({ schema: writeWorkspaceContentSchema }) body: WriteWorkspaceContentDto,
  ) {
    return this.workspaces.writeHooks(projectId, body);
  }

  @Get("extensions/:extensionId")
  readExtensionConfig(@Param("projectId") projectId: string, @Param("extensionId") extensionId: string) {
    return this.workspaces.readExtensionConfig(projectId, extensionId);
  }

  @Put("extensions/:extensionId")
  @Mutating()
  writeExtensionConfig(
    @Param("projectId") projectId: string,
    @Param("extensionId") extensionId: string,
    @Body({ schema: writeWorkspaceContentSchema }) body: WriteWorkspaceContentDto,
  ) {
    return this.workspaces.writeExtensionConfig(projectId, extensionId, body);
  }
}
