import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from "@nestjs/common";
import { badRequest } from "../../common/errors.js";
import { projectDocumentForView } from "./codecs/json-codec.js";
import { SdModelService } from "./sd-model.service.js";
import { batchApplySchema, impactPreviewSchema, parseOrThrow, projectIdSchema } from "./sd.schemas.js";

@Controller("v1/system-design/projects/:projectId")
export class SdModelController {
  constructor(@Inject(SdModelService) private readonly modelService: SdModelService) {}

  @Get("model")
  getModel(
    @Param("projectId") rawId: string,
    @Query("viewId") viewId?: string,
    @Query("boundedContextId") boundedContextId?: string,
  ) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    let model = this.modelService.loadDocument(projectId);
    if (viewId) {
      model = projectDocumentForView(model, viewId).document;
    } else if (boundedContextId) {
      const elements = model.elements.filter((e) => e.boundedContextId === boundedContextId);
      const idSet = new Set(elements.map((e) => e.id));
      model = {
        ...model,
        elements,
        relationships: model.relationships.filter((r) => idSet.has(r.sourceElementId) && idSet.has(r.targetElementId)),
      };
    }
    return { ok: true as const, model };
  }

  @Post("model/batch")
  @HttpCode(200)
  applyBatch(@Param("projectId") rawId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const input = parseOrThrow(batchApplySchema, body);
    const result = this.modelService.applyBatch(projectId, input);
    return { ok: true as const, ...result };
  }

  @Post("model/impact")
  @HttpCode(200)
  previewImpact(@Param("projectId") rawId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const input = parseOrThrow(impactPreviewSchema, body);
    return { ok: true as const, ...this.modelService.previewImpact(projectId, input.operations) };
  }

  @Get("search")
  search(
    @Param("projectId") rawId: string,
    @Query("q") q?: string,
    @Query("kind") kind?: string,
    @Query("boundedContextId") boundedContextId?: string,
    @Query("limit") rawLimit?: string,
  ) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    if (!q || !q.trim()) throw badRequest("validation_error", "Query parameter 'q' is required.");
    const limit = rawLimit ? Number(rawLimit) : undefined;
    return {
      ok: true as const,
      ...this.modelService.search(projectId, {
        q: q.trim().slice(0, 200),
        kind: kind?.trim() || undefined,
        boundedContextId: boundedContextId?.trim() || undefined,
        limit: Number.isFinite(limit) ? limit : undefined,
      }),
    };
  }

  @Get("elements/:elementIdOrKey/neighborhood")
  neighborhood(
    @Param("projectId") rawId: string,
    @Param("elementIdOrKey") elementIdOrKey: string,
    @Query("hops") rawHops?: string,
  ) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const hops = rawHops === "2" ? 2 : 1;
    return {
      ok: true as const,
      neighborhood: this.modelService.getElementNeighborhood(projectId, elementIdOrKey, hops),
    };
  }
}
