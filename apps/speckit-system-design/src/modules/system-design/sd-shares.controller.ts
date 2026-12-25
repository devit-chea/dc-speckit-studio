import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Query } from "@nestjs/common";
import { parseOrThrow, projectIdSchema } from "./sd.schemas.js";
import { createSdShareSchema, shareIdSchema } from "./sd-shares.schemas.js";
import { SdSharesService } from "./sd-shares.service.js";

@Controller("v1/system-design/projects/:projectId/shares")
export class SdSharesController {
  constructor(@Inject(SdSharesService) private readonly shares: SdSharesService) {}

  @Get()
  list(@Param("projectId") rawProjectId: string) {
    const projectId = parseOrThrow(projectIdSchema, rawProjectId);
    return this.shares.listShares(projectId);
  }

  @Post()
  @HttpCode(201)
  async create(@Param("projectId") rawProjectId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawProjectId);
    const input = parseOrThrow(createSdShareSchema, body ?? {});
    return this.shares.createShare(projectId, input);
  }

  @Delete(":shareId")
  revoke(
    @Param("projectId") rawProjectId: string,
    @Param("shareId") rawShareId: string,
    @Query("confirm") rawConfirm?: string,
  ) {
    const projectId = parseOrThrow(projectIdSchema, rawProjectId);
    const shareId = parseOrThrow(shareIdSchema, rawShareId);
    const confirmed = rawConfirm === "true" || rawConfirm === "1";
    return this.shares.revokeShare(projectId, shareId, confirmed);
  }
}
