import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Query } from "@nestjs/common";
import { CurrentUser } from "@nestjs/authentication";
import type { ApiKeyIdentity } from "../../common/types.js";
import { Mutating } from "../auth/auth.decorators.js";
import { createFeatureShareSchema, type CreateFeatureShareBody } from "./shares.schemas.js";
import { SharesService } from "./shares.service.js";

@Controller("v1/projects/:projectId/sdd/features/:feature/shares")
export class FeatureSharesController {
  constructor(@Inject(SharesService) private readonly shares: SharesService) {}

  @Get()
  listShares(@Param("projectId") projectId: string, @Param("feature") feature: string) {
    return this.shares.listShares(projectId, feature);
  }

  @Post()
  @Mutating()
  @HttpCode(201)
  createShare(
    @Param("projectId") projectId: string,
    @Param("feature") feature: string,
    @Body({ schema: createFeatureShareSchema }) body: CreateFeatureShareBody,
    @CurrentUser() actor: ApiKeyIdentity,
  ) {
    return this.shares.createShare(projectId, feature, body, actor);
  }

  @Delete(":shareId")
  @Mutating()
  revokeShare(
    @Param("projectId") projectId: string,
    @Param("feature") feature: string,
    @Param("shareId") shareId: string,
    @Query("confirm") confirmParam?: string,
  ) {
    const confirmed = confirmParam === "true" || confirmParam === "1";
    return this.shares.revokeShare(projectId, feature, shareId, confirmed);
  }
}
