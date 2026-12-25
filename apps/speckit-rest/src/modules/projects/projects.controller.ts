import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Query } from "@nestjs/common";
import { ApiError } from "../../common/errors.js";
import { httpResponse } from "../../common/http-response.js";
import { Mutating } from "../auth/auth.decorators.js";
import { ProjectRegistry } from "./project-registry.service.js";
import {
  registerProjectSchema,
  validateProjectSchema,
  type RegisterProjectDto,
  type ValidateProjectDto,
} from "./projects.schemas.js";

@Controller("v1/projects")
export class ProjectsController {
  constructor(@Inject(ProjectRegistry) private readonly projects: ProjectRegistry) {}

  @Get()
  async list(@Query("includeGroups") includeGroupsParam?: string) {
    const visible = await this.projects.list();
    const includeGroups = includeGroupsParam === "true" || includeGroupsParam === "1";
    const response: Record<string, unknown> = { ok: true, projects: visible };
    if (includeGroups) {
      response.groups = await this.projects.listAttachedGroups();
    }
    return response;
  }

  @Post("register")
  @Mutating()
  async register(@Body({ schema: registerProjectSchema }) body: RegisterProjectDto) {
    const { project, created } = await this.projects.register(body.path, body.id);
    return httpResponse({ ok: true, created, project }, created ? 201 : 200);
  }

  @Post("validate")
  @HttpCode(200)
  @Mutating()
  async validate(@Body({ schema: validateProjectSchema }) body: ValidateProjectDto) {
    const check = await this.projects.check(
      body.path as string,
      body.id === undefined ? undefined : (body.id as string),
    );
    return { ok: true, ...check };
  }

  @Delete(":projectId/registration")
  @Mutating()
  unregister(@Param("projectId") projectId: string) {
    const removed = this.projects.unregister(projectId);
    if (!removed) throw new ApiError(404, "not_found", `Registered project "${projectId}" not found`);
    return { ok: true, unregistered: projectId };
  }
}
