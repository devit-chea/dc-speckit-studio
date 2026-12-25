import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query } from "@nestjs/common";
import { parseWithZod } from "../../common/zod-validation.pipe.js";
import { ErdSchemaService } from "./erd-schema.service.js";
import { batchMutationSchema, impactPreviewSchema } from "./erd.schemas.js";

@Controller("v1/erd/projects/:projectId")
export class ErdSchemaController {
  constructor(@Inject(ErdSchemaService) private readonly schemas: ErdSchemaService) {}

  @Get("schema")
  getSchema(
    @Param("projectId") projectId: string,
    @Query("domainId") domainId?: string,
    @Query("namespaceId") namespaceId?: string,
  ) {
    return { ok: true as const, schema: this.schemas.getSchema(projectId, { domainId, namespaceId }) };
  }

  @Get("search")
  search(
    @Param("projectId") projectId: string,
    @Query("q") q?: string,
    @Query("domainId") domainId?: string,
    @Query("namespaceId") namespaceId?: string,
    @Query("tag") tag?: string,
    @Query("limit") limitRaw?: string,
  ) {
    const limit = limitRaw ? Number(limitRaw) : undefined;
    const hits = this.schemas.search(projectId, {
      q,
      domainId,
      namespaceId,
      tag,
      limit: Number.isFinite(limit) ? limit : undefined,
    });
    return { ok: true as const, hits };
  }

  @Get("tables/:tableId/neighborhood")
  neighborhood(
    @Param("projectId") projectId: string,
    @Param("tableId") tableId: string,
    @Query("hops") hopsRaw?: string,
  ) {
    const hops: 1 | 2 = hopsRaw === "2" ? 2 : 1;
    return { ok: true as const, neighborhood: this.schemas.getTableNeighborhood(projectId, tableId, hops) };
  }

  @Get("diagnostics")
  diagnostics(@Param("projectId") projectId: string) {
    return { ok: true as const, ...this.schemas.getDiagnostics(projectId) };
  }

  @Post("impact-preview")
  @HttpCode(200)
  impactPreview(@Param("projectId") projectId: string, @Body() raw: unknown) {
    const dto = parseWithZod(impactPreviewSchema, raw);
    return { ok: true as const, blastRadius: this.schemas.previewImpact(projectId, dto.operations) };
  }

  @Post("schema/impact")
  @HttpCode(200)
  impact(@Param("projectId") projectId: string, @Body() raw: unknown) {
    return this.impactPreview(projectId, raw);
  }

  @Patch("schema/batch")
  @HttpCode(200)
  async patchBatch(@Param("projectId") projectId: string, @Body() raw: unknown) {
    const dto = parseWithZod(batchMutationSchema, raw);
    const res = await this.schemas.applyBatch(projectId, dto);
    return { ok: true as const, ...res };
  }

  @Post("schema/batch")
  @HttpCode(200)
  async batch(@Param("projectId") projectId: string, @Body() raw: unknown) {
    return this.patchBatch(projectId, raw);
  }

  /** Alias matching contracts/erd-service-api.md */
  @Post("schema/operations")
  @HttpCode(200)
  async operations(@Param("projectId") projectId: string, @Body() raw: unknown) {
    return this.patchBatch(projectId, raw);
  }
}
