import { Body, Controller, Get, Inject, Param, Post, Put } from "@nestjs/common";
import { Mutating } from "../auth/auth.decorators.js";
import { SddCommandsService } from "../sdd/sdd-commands.service.js";
import { sddDispatchSchema } from "../sdd/sdd.schemas.js";
import {
  slugParamSchema,
  writeWorkspaceContentSchema,
  type WriteWorkspaceContentDto,
} from "./workspaces.schemas.js";
import { WorkspacesService } from "./workspaces.service.js";

@Controller("v1/projects/:projectId/bugs")
export class BugsController {
  constructor(
    @Inject(WorkspacesService) private readonly workspaces: WorkspacesService,
    @Inject(SddCommandsService) private readonly sddCommands: SddCommandsService,
  ) {}

  @Get()
  list(@Param("projectId") projectId: string) {
    return this.workspaces.listBugs(projectId);
  }

  @Get(":slug")
  get(@Param("projectId") projectId: string, @Param("slug") slug: string) {
    return this.workspaces.getBug(projectId, slug);
  }

  @Get(":slug/files/*")
  readFile(@Param("projectId") projectId: string, @Param("slug") slug: string, @Param("*") filePath: string) {
    return this.workspaces.readWorkspaceFile(projectId, "bugs", slug, filePath);
  }

  @Put(":slug/files/*")
  @Mutating()
  writeFile(
    @Param("projectId") projectId: string,
    @Param("slug") slug: string,
    @Param("*") filePath: string,
    @Body({ schema: writeWorkspaceContentSchema }) body: WriteWorkspaceContentDto,
  ) {
    return this.workspaces.writeWorkspaceFile(projectId, "bugs", slug, filePath, body);
  }

  @Post(":slug/assess")
  @Mutating()
  assess(
    @Param("projectId") projectId: string,
    @Param("slug", { schema: slugParamSchema }) slug: string,
    @Body({ schema: sddDispatchSchema }) body: unknown,
  ) {
    return this.sddCommands.dispatchCommand("speckit.bug.assess", projectId, body, {
      defaultArgsPrefix: `slug=${slug}`,
    });
  }

  @Post(":slug/fix")
  @Mutating()
  fix(
    @Param("projectId") projectId: string,
    @Param("slug", { schema: slugParamSchema }) slug: string,
    @Body({ schema: sddDispatchSchema }) body: unknown,
  ) {
    return this.sddCommands.dispatchCommand("speckit.bug.fix", projectId, body, {
      defaultArgsPrefix: `slug=${slug}`,
    });
  }

  @Post(":slug/test")
  @Mutating()
  test(
    @Param("projectId") projectId: string,
    @Param("slug", { schema: slugParamSchema }) slug: string,
    @Body({ schema: sddDispatchSchema }) body: unknown,
  ) {
    return this.sddCommands.dispatchCommand("speckit.bug.test", projectId, body, {
      defaultArgsPrefix: `slug=${slug}`,
    });
  }
}
