import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from "@nestjs/common";
import { SdConversationService } from "./sd-conversation.service.js";
import { createConversationSchema, parseOrThrow, projectIdSchema, updateConversationSchema } from "./sd.schemas.js";

@Controller("v1/system-design")
export class SdConversationsController {
  constructor(@Inject(SdConversationService) private readonly conversations: SdConversationService) {}

  @Get("conversations")
  listAll(@Query("includeArchived") includeArchived?: string) {
    return {
      ok: true as const,
      conversations: this.conversations.listAll({
        includeArchived: includeArchived === "true" || includeArchived === "1",
      }),
    };
  }

  @Get("projects/:projectId/conversations")
  listByProject(@Param("projectId") rawId: string, @Query("includeArchived") includeArchived?: string) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    return {
      ok: true as const,
      conversations: this.conversations.listByProject(projectId, {
        includeArchived: includeArchived === "true" || includeArchived === "1",
      }),
    };
  }

  @Post("projects/:projectId/conversations")
  @HttpCode(201)
  create(@Param("projectId") rawId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const input = parseOrThrow(createConversationSchema, body ?? {});
    return { ok: true as const, conversation: this.conversations.create(projectId, input) };
  }

  @Patch("projects/:projectId/conversations/:conversationId")
  update(
    @Param("projectId") rawId: string,
    @Param("conversationId") conversationId: string,
    @Body() body: unknown,
  ) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const patch = parseOrThrow(updateConversationSchema, body ?? {});
    return { ok: true as const, conversation: this.conversations.update(projectId, conversationId, patch) };
  }

  @Delete("projects/:projectId/conversations/:conversationId")
  remove(
    @Param("projectId") rawId: string,
    @Param("conversationId") conversationId: string,
    @Query("confirm") rawConfirm?: string,
  ) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const confirm = rawConfirm === "true" || rawConfirm === "1";
    return { ok: true as const, ...this.conversations.delete(projectId, conversationId, confirm) };
  }
}
