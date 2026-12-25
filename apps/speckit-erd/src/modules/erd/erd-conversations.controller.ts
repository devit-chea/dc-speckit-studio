import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from "@nestjs/common";
import { parseWithZod } from "../../common/zod-validation.pipe.js";
import { ErdConversationService } from "./erd-conversation.service.js";
import { createConversationSchema, updateConversationSchema } from "./erd.schemas.js";

@Controller("v1/erd")
export class ErdConversationsController {
  constructor(@Inject(ErdConversationService) private readonly conversations: ErdConversationService) {}

  @Get("conversations")
  listAll(
    @Query("includeArchived") includeArchivedRaw?: string,
    @Query("limitPerProject") limitRaw?: string,
  ) {
    const includeArchived = includeArchivedRaw === "true" || includeArchivedRaw === "1";
    const limitPerProject = limitRaw ? Number(limitRaw) : undefined;
    return {
      ok: true as const,
      conversations: this.conversations.listAll({
        includeArchived,
        limitPerProject: Number.isFinite(limitPerProject) ? limitPerProject : undefined,
      }),
    };
  }

  @Get("projects/:projectId/conversations")
  listForProject(
    @Param("projectId") projectId: string,
    @Query("includeArchived") includeArchivedRaw?: string,
    @Query("limit") limitRaw?: string,
  ) {
    const includeArchived = includeArchivedRaw === "true" || includeArchivedRaw === "1";
    const limit = limitRaw ? Number(limitRaw) : undefined;
    return {
      ok: true as const,
      conversations: this.conversations.listForProject(projectId, {
        includeArchived,
        limit: Number.isFinite(limit) ? limit : undefined,
      }),
    };
  }

  @Post("projects/:projectId/conversations")
  @HttpCode(201)
  create(@Param("projectId") projectId: string, @Body() raw: unknown) {
    const dto = parseWithZod(createConversationSchema, raw ?? {});
    return { ok: true as const, conversation: this.conversations.createOrUpsert(projectId, dto) };
  }

  @Patch("projects/:projectId/conversations/:conversationId")
  update(
    @Param("projectId") projectId: string,
    @Param("conversationId") conversationId: string,
    @Body() raw: unknown,
  ) {
    const dto = parseWithZod(updateConversationSchema, raw);
    return { ok: true as const, conversation: this.conversations.update(projectId, conversationId, dto) };
  }

  @Delete("projects/:projectId/conversations/:conversationId")
  remove(
    @Param("projectId") projectId: string,
    @Param("conversationId") conversationId: string,
    @Query("confirm") confirmRaw?: string,
  ) {
    const confirm = confirmRaw === "true" || confirmRaw === "1";
    return { ok: true as const, ...this.conversations.delete(projectId, conversationId, confirm) };
  }
}
