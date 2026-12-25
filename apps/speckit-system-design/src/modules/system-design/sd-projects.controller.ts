import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from "@nestjs/common";
import { SdArchiveService } from "./sd-archive.service.js";
import { SdProjectService } from "./sd-project.service.js";
import {
  archivePreviewSchema,
  archiveStandaloneImportSchema,
  createProjectSchema,
  duplicateProjectSchema,
  parseOrThrow,
  projectIdSchema,
  updateProjectSchema,
} from "./sd.schemas.js";

@Controller("v1/system-design/projects")
export class SdProjectsController {
  constructor(
    @Inject(SdProjectService) private readonly projects: SdProjectService,
    @Inject(SdArchiveService) private readonly archives: SdArchiveService,
  ) {}

  @Get()
  list() {
    return { ok: true as const, projects: this.projects.list() };
  }

  @Post()
  @HttpCode(201)
  async create(@Body() body: unknown) {
    const input = parseOrThrow(createProjectSchema, body);
    const created = await this.projects.create(input);
    return { ok: true as const, ...created };
  }

  @Post("import/preview")
  @HttpCode(200)
  previewImportProject(@Body() body: unknown) {
    const input = parseOrThrow(archivePreviewSchema, body);
    const preview = this.archives.previewStandaloneImport(input);
    return { ok: true as const, preview };
  }

  @Post("import")
  @HttpCode(201)
  async importProject(@Body() body: unknown) {
    const input = parseOrThrow(archiveStandaloneImportSchema, body);
    const imported = await this.archives.importAsNewProject(input);
    return { ok: true as const, ...imported };
  }

  @Get(":projectId/archive")
  exportArchive(@Param("projectId") rawId: string) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const exported = this.archives.exportArchive(projectId);
    return { ok: true as const, ...exported };
  }

  @Get(":projectId")
  get(@Param("projectId") rawId: string) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    return { ok: true as const, ...this.projects.getDetail(projectId) };
  }

  @Patch(":projectId")
  update(@Param("projectId") rawId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const patch = parseOrThrow(updateProjectSchema, body);
    return { ok: true as const, project: this.projects.update(projectId, patch) };
  }

  @Post(":projectId/duplicate")
  @HttpCode(201)
  async duplicate(@Param("projectId") rawId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const input = parseOrThrow(duplicateProjectSchema, body);
    const dup = await this.projects.duplicate(projectId, input);
    return { ok: true as const, ...dup };
  }

  @Get(":projectId/deletion-preview")
  deletionPreview(@Param("projectId") rawId: string) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    return { ok: true as const, preview: this.projects.getDeletionPreview(projectId) };
  }

  @Delete(":projectId")
  async remove(@Param("projectId") rawId: string, @Query("confirm") rawConfirm?: string) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const confirm = rawConfirm === "true" || rawConfirm === "1";
    const result = await this.projects.delete(projectId, confirm);
    return { ok: true as const, ...result };
  }
}
