import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from "@nestjs/common";
import { parseWithZod } from "../../common/zod-validation.pipe.js";
import { ErdArchiveService } from "./erd-archive.service.js";
import { ErdProjectService } from "./erd-project.service.js";
import {
  archivePreviewSchema,
  archiveStandaloneImportSchema,
  createErdProjectSchema,
  duplicateErdProjectSchema,
  updateErdProjectSchema,
} from "./erd.schemas.js";

@Controller("v1/erd/projects")
export class ErdProjectsController {
  constructor(
    @Inject(ErdProjectService) private readonly projects: ErdProjectService,
    @Inject(ErdArchiveService) private readonly archives: ErdArchiveService,
  ) {}

  @Get()
  list() {
    return { ok: true as const, projects: this.projects.listProjects() };
  }

  @Post()
  @HttpCode(201)
  async create(@Body() raw: unknown) {
    const dto = parseWithZod(createErdProjectSchema, raw);
    const created = await this.projects.createProject(dto);
    return { ok: true as const, ...created };
  }

  // Static archive import routes MUST precede `:projectId` parameter routes
  @Post("import/preview")
  @HttpCode(200)
  previewImportArchive(@Body() raw: unknown) {
    const dto = parseWithZod(archivePreviewSchema, raw);
    return { ok: true as const, preview: this.archives.previewStandaloneImport(dto) };
  }

  @Post("import")
  @HttpCode(201)
  async importProjectArchive(@Body() raw: unknown) {
    const dto = parseWithZod(archiveStandaloneImportSchema, raw);
    const res = await this.archives.importAsNewProject(dto);
    return { ok: true as const, ...res };
  }

  @Get(":projectId")
  get(@Param("projectId") projectId: string) {
    const detail = this.projects.getProjectDetail(projectId);
    return { ok: true as const, ...detail };
  }

  @Get(":projectId/archive")
  exportArchive(@Param("projectId") projectId: string) {
    const exported = this.archives.exportArchive(projectId);
    return { ok: true as const, ...exported };
  }

  @Patch(":projectId")
  async update(@Param("projectId") projectId: string, @Body() raw: unknown) {
    const dto = parseWithZod(updateErdProjectSchema, raw);
    const project = await this.projects.updateProject(projectId, dto);
    return { ok: true as const, project };
  }

  @Post(":projectId/duplicate")
  @HttpCode(201)
  async duplicate(@Param("projectId") projectId: string, @Body() raw: unknown) {
    const dto = parseWithZod(duplicateErdProjectSchema, raw);
    const res = await this.projects.duplicateProject(projectId, dto);
    return { ok: true as const, ...res };
  }

  @Get(":projectId/deletion-preview")
  deletionPreview(@Param("projectId") projectId: string) {
    return { ok: true as const, preview: this.projects.getDeletionPreview(projectId) };
  }

  @Delete(":projectId")
  async remove(@Param("projectId") projectId: string, @Query("confirm") confirmRaw?: string) {
    const confirm = confirmRaw === "true" || confirmRaw === "1";
    const res = await this.projects.deleteProject(projectId, confirm);
    return { ok: true as const, ...res };
  }
}
