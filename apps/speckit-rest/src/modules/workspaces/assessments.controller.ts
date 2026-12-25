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

@Controller("v1/projects/:projectId/assessments")
export class AssessmentsController {
  constructor(
    @Inject(WorkspacesService) private readonly workspaces: WorkspacesService,
    @Inject(SddCommandsService) private readonly sddCommands: SddCommandsService,
  ) {}

  @Get()
  list(@Param("projectId") projectId: string) {
    return this.workspaces.listAssessments(projectId);
  }

  @Get(":slug")
  get(@Param("projectId") projectId: string, @Param("slug") slug: string) {
    return this.workspaces.getAssessment(projectId, slug);
  }

  @Get(":slug/files/*")
  readFile(@Param("projectId") projectId: string, @Param("slug") slug: string, @Param("*") filePath: string) {
    return this.workspaces.readWorkspaceFile(projectId, "assessments", slug, filePath);
  }

  @Put(":slug/files/*")
  @Mutating()
  writeFile(
    @Param("projectId") projectId: string,
    @Param("slug") slug: string,
    @Param("*") filePath: string,
    @Body({ schema: writeWorkspaceContentSchema }) body: WriteWorkspaceContentDto,
  ) {
    return this.workspaces.writeWorkspaceFile(projectId, "assessments", slug, filePath, body);
  }

  @Post(":slug/intake")
  @Mutating()
  intake(
    @Param("projectId") projectId: string,
    @Param("slug", { schema: slugParamSchema }) slug: string,
    @Body({ schema: sddDispatchSchema }) body: unknown,
  ) {
    return this.sddCommands.dispatchCommand("speckit.assess.intake", projectId, body, {
      defaultArgsPrefix: `slug=${slug}`,
    });
  }

  @Post(":slug/research")
  @Mutating()
  research(
    @Param("projectId") projectId: string,
    @Param("slug", { schema: slugParamSchema }) slug: string,
    @Body({ schema: sddDispatchSchema }) body: unknown,
  ) {
    return this.sddCommands.dispatchCommand("speckit.assess.research", projectId, body, {
      defaultArgsPrefix: `slug=${slug}`,
    });
  }

  @Post(":slug/define")
  @Mutating()
  define(
    @Param("projectId") projectId: string,
    @Param("slug", { schema: slugParamSchema }) slug: string,
    @Body({ schema: sddDispatchSchema }) body: unknown,
  ) {
    return this.sddCommands.dispatchCommand("speckit.assess.define", projectId, body, {
      defaultArgsPrefix: `slug=${slug}`,
    });
  }

  @Post(":slug/shape")
  @Mutating()
  shape(
    @Param("projectId") projectId: string,
    @Param("slug", { schema: slugParamSchema }) slug: string,
    @Body({ schema: sddDispatchSchema }) body: unknown,
  ) {
    return this.sddCommands.dispatchCommand("speckit.assess.shape", projectId, body, {
      defaultArgsPrefix: `slug=${slug}`,
    });
  }

  @Post(":slug/decide")
  @Mutating()
  decide(
    @Param("projectId") projectId: string,
    @Param("slug", { schema: slugParamSchema }) slug: string,
    @Body({ schema: sddDispatchSchema }) body: unknown,
  ) {
    return this.sddCommands.dispatchCommand("speckit.assess.decide", projectId, body, {
      defaultArgsPrefix: `slug=${slug}`,
    });
  }
}
