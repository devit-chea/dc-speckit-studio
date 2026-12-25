import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Query } from "@nestjs/common";
import { badRequest } from "../../common/errors.js";
import { parseWithZod } from "../../common/zod-validation.pipe.js";
import { ErdArchiveService } from "./erd-archive.service.js";
import { ErdDiagramService } from "./erd-diagram.service.js";
import { ErdProposalService } from "./erd-proposal.service.js";
import { ErdSchemaService } from "./erd-schema.service.js";
import { ErdSnapshotService } from "./erd-snapshot.service.js";
import {
  applyProposalSchema,
  archiveInPlaceImportSchema,
  createDiagramSchema,
  createSnapshotSchema,
  duplicateDiagramSchema,
  importApplySchema,
  importPreviewSchema,
  rejectProposalSchema,
  restoreSnapshotSchema,
  saveDiagramSchema,
  stageProposalSchema,
} from "./erd.schemas.js";
import { ERD_ARCHIVE_FORMAT, type ProposalStatus } from "./erd.types.js";

const VALID_EXPORT_FORMATS = new Set(["sql", "dbml", "markdown", "json", "drawio"]);

@Controller("v1/erd/projects/:projectId")
export class ErdLifecycleController {
  constructor(
    @Inject(ErdDiagramService) private readonly diagrams: ErdDiagramService,
    @Inject(ErdSnapshotService) private readonly snapshots: ErdSnapshotService,
    @Inject(ErdProposalService) private readonly proposals: ErdProposalService,
    @Inject(ErdSchemaService) private readonly schemas: ErdSchemaService,
    @Inject(ErdArchiveService) private readonly archives: ErdArchiveService,
  ) {}

  // ---- Diagrams ----

  @Get("diagrams")
  listDiagrams(@Param("projectId") projectId: string) {
    return { ok: true as const, diagrams: this.diagrams.list(projectId) };
  }

  @Post("diagrams")
  @HttpCode(201)
  createDiagram(@Param("projectId") projectId: string, @Body() raw: unknown) {
    const dto = parseWithZod(createDiagramSchema, raw);
    return { ok: true as const, diagram: this.diagrams.create(projectId, dto) };
  }

  @Get("diagrams/:diagramId")
  getDiagram(@Param("projectId") projectId: string, @Param("diagramId") diagramId: string) {
    return { ok: true as const, diagram: this.diagrams.get(projectId, diagramId) };
  }

  @Put("diagrams/:diagramId")
  saveDiagram(@Param("projectId") projectId: string, @Param("diagramId") diagramId: string, @Body() raw: unknown) {
    const dto = parseWithZod(saveDiagramSchema, raw);
    return { ok: true as const, diagram: this.diagrams.save(projectId, diagramId, dto) };
  }

  @Post("diagrams/:diagramId/duplicate")
  @HttpCode(201)
  duplicateDiagram(
    @Param("projectId") projectId: string,
    @Param("diagramId") diagramId: string,
    @Body() raw: unknown,
  ) {
    const dto = parseWithZod(duplicateDiagramSchema, raw);
    return { ok: true as const, diagram: this.diagrams.duplicate(projectId, diagramId, dto.name) };
  }

  @Delete("diagrams/:diagramId")
  deleteDiagram(@Param("projectId") projectId: string, @Param("diagramId") diagramId: string) {
    return { ok: true as const, ...this.diagrams.delete(projectId, diagramId) };
  }

  // ---- Snapshots ----

  @Get("snapshots")
  listSnapshots(@Param("projectId") projectId: string) {
    return { ok: true as const, snapshots: this.snapshots.list(projectId) };
  }

  @Post("snapshots")
  @HttpCode(201)
  createSnapshot(@Param("projectId") projectId: string, @Body() raw: unknown) {
    const dto = parseWithZod(createSnapshotSchema, raw);
    return { ok: true as const, snapshot: this.snapshots.create(projectId, dto) };
  }

  @Get("snapshots/diff")
  snapshotsDiff(@Param("projectId") projectId: string, @Query("from") from?: string, @Query("to") to?: string) {
    if (!from) throw badRequest("invalid_request", "Query parameter 'from' is required");
    return { ok: true as const, diff: this.snapshots.diff(projectId, from, to || "current") };
  }

  @Get("diff")
  diff(@Param("projectId") projectId: string, @Query("from") from?: string, @Query("to") to?: string) {
    return this.snapshotsDiff(projectId, from, to);
  }

  @Post("snapshots/:snapshotId/restore")
  @HttpCode(200)
  async restoreSnapshot(
    @Param("projectId") projectId: string,
    @Param("snapshotId") snapshotId: string,
    @Body() raw: unknown,
  ) {
    const dto = parseWithZod(restoreSnapshotSchema, raw);
    const res = await this.snapshots.restore(projectId, snapshotId, dto);
    return { ok: true as const, ...res };
  }

  @Delete("snapshots/:snapshotId")
  deleteSnapshot(
    @Param("projectId") projectId: string,
    @Param("snapshotId") snapshotId: string,
    @Query("confirm") confirmRaw?: string,
  ) {
    const confirm = confirmRaw === "true" || confirmRaw === "1";
    return { ok: true as const, ...this.snapshots.delete(projectId, snapshotId, confirm) };
  }

  // ---- Import / Export ----

  @Post("import/preview")
  @HttpCode(200)
  previewImport(@Param("projectId") projectId: string, @Body() raw: unknown) {
    const dto = parseWithZod(importPreviewSchema, raw);
    return { ok: true as const, preview: this.schemas.previewImport(projectId, dto) };
  }

  @Post("import/apply")
  @HttpCode(200)
  async applyImport(@Param("projectId") projectId: string, @Body() raw: unknown) {
    const dto = parseWithZod(importApplySchema, raw);
    if (dto.format === "json") {
      try {
        const parsed = JSON.parse(dto.content) as { format?: unknown };
        if (parsed && typeof parsed === "object" && parsed.format === ERD_ARCHIVE_FORMAT) {
          const res = await this.archives.importIntoExistingProject(projectId, {
            content: dto.content,
            mode: dto.mode,
            expectedRevision: dto.expectedRevision,
            confirmDestructive: Boolean(dto.confirm),
          });
          return {
            ok: true as const,
            revision: res.revision,
            schema: res.schema,
            diagrams: res.diagrams,
            warnings: res.warnings,
            checkpointSnapshotId: res.checkpointSnapshotId,
          };
        }
      } catch {
        // Fall through to standard schema parser for error reporting
      }
    }
    const res = await this.schemas.applyImport(projectId, dto);
    return { ok: true as const, ...res };
  }

  @Post("archive/import")
  @HttpCode(200)
  async importArchiveIntoProject(@Param("projectId") projectId: string, @Body() raw: unknown) {
    const dto = parseWithZod(archiveInPlaceImportSchema, raw);
    const res = await this.archives.importIntoExistingProject(projectId, dto);
    return { ok: true as const, ...res };
  }

  @Get("export")
  exportSchema(
    @Param("projectId") projectId: string,
    @Query("format") format = "dbml",
    @Query("domainId") domainId?: string,
    @Query("diagramId") diagramId?: string,
  ) {
    if (!VALID_EXPORT_FORMATS.has(format)) {
      throw badRequest("invalid_export_format", `Unsupported export format '${format}'`);
    }
    const result = this.schemas.exportSchema(projectId, {
      format: format as "sql" | "dbml" | "markdown" | "json" | "drawio",
      domainId,
      diagramId,
    });
    return { ok: true as const, ...result };
  }

  // ---- Proposals ----

  @Get("proposals")
  listProposals(@Param("projectId") projectId: string, @Query("status") status?: string) {
    const validStatus =
      status === "pending" || status === "approved" || status === "rejected"
        ? (status as ProposalStatus)
        : undefined;
    return { ok: true as const, proposals: this.proposals.list(projectId, validStatus) };
  }

  @Post("proposals")
  @HttpCode(201)
  stageProposal(@Param("projectId") projectId: string, @Body() raw: unknown) {
    const dto = parseWithZod(stageProposalSchema, raw);
    return { ok: true as const, proposal: this.proposals.stage(projectId, dto) };
  }

  @Post("proposals/:proposalId/apply")
  @HttpCode(200)
  async applyProposal(
    @Param("projectId") projectId: string,
    @Param("proposalId") proposalId: string,
    @Body() raw: unknown,
  ) {
    const dto = parseWithZod(applyProposalSchema, raw);
    const res = await this.proposals.apply(projectId, proposalId, dto);
    return { ok: true as const, ...res };
  }

  @Post("proposals/:proposalId/reject")
  @HttpCode(200)
  rejectProposal(
    @Param("projectId") projectId: string,
    @Param("proposalId") proposalId: string,
    @Body() raw: unknown,
  ) {
    const dto = parseWithZod(rejectProposalSchema, raw);
    return { ok: true as const, proposal: this.proposals.reject(projectId, proposalId, dto?.reason) };
  }
}
