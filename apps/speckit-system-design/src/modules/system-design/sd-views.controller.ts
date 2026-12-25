import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from "@nestjs/common";
import { SdViewService } from "./sd-view.service.js";
import { createViewSchema, duplicateViewSchema, parseOrThrow, projectIdSchema, saveViewSchema } from "./sd.schemas.js";

@Controller("v1/system-design/projects/:projectId/views")
export class SdViewsController {
  constructor(@Inject(SdViewService) private readonly views: SdViewService) {}

  @Get()
  list(@Param("projectId") rawId: string) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    return { ok: true as const, views: this.views.list(projectId) };
  }

  @Post()
  @HttpCode(201)
  create(@Param("projectId") rawId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const input = parseOrThrow(createViewSchema, body);
    return { ok: true as const, view: this.views.create(projectId, input) };
  }

  @Get(":viewId")
  get(@Param("projectId") rawId: string, @Param("viewId") viewId: string) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    return { ok: true as const, view: this.views.get(projectId, viewId) };
  }

  @Put(":viewId")
  save(@Param("projectId") rawId: string, @Param("viewId") viewId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const payload = parseOrThrow(saveViewSchema, body);
    return { ok: true as const, view: this.views.save(projectId, viewId, payload) };
  }

  @Post(":viewId/duplicate")
  @HttpCode(201)
  duplicate(@Param("projectId") rawId: string, @Param("viewId") viewId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const { name } = parseOrThrow(duplicateViewSchema, body);
    return { ok: true as const, view: this.views.duplicate(projectId, viewId, name) };
  }

  @Delete(":viewId")
  remove(@Param("projectId") rawId: string, @Param("viewId") viewId: string) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    return { ok: true as const, ...this.views.delete(projectId, viewId) };
  }
}
