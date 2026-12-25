import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { badRequest, notFound } from "../../common/errors.js";
import { erdConversations } from "../../db/schema.js";
import { newErdEntityId } from "./erd-op-engine.js";
import { ErdRepositoryService } from "./erd-repository.service.js";
import type {
  ErdConversationScope,
  ErdConversationStatus,
  ErdConversationSummary,
} from "./erd.types.js";
import type { CreateConversationDto, UpdateConversationDto } from "./erd.schemas.js";

const CONVERSATION_COLUMNS = {
  id: erdConversations.id,
  projectId: erdConversations.projectId,
  gatewaySessionId: erdConversations.gatewaySessionId,
  harnessSessionId: erdConversations.harnessSessionId,
  agentId: erdConversations.agentId,
  agentLabel: erdConversations.agentLabel,
  title: erdConversations.title,
  defaultScope: erdConversations.defaultScope,
  status: erdConversations.status,
  isArchived: erdConversations.isArchived,
  lastActivityAt: erdConversations.lastActivityAt,
  createdAt: erdConversations.createdAt,
  updatedAt: erdConversations.updatedAt,
};

function toSummary(row: typeof erdConversations.$inferSelect): ErdConversationSummary {
  return {
    id: row.id,
    projectId: row.projectId,
    gatewaySessionId: row.gatewaySessionId,
    harnessSessionId: row.harnessSessionId,
    agentId: row.agentId,
    agentLabel: row.agentLabel,
    title: row.title,
    defaultScope: row.defaultScope as ErdConversationScope,
    status: row.status as ErdConversationStatus,
    isArchived: row.isArchived,
    lastActivityAt: row.lastActivityAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

@Injectable()
export class ErdConversationService {
  constructor(@Inject(ErdRepositoryService) private readonly repo: ErdRepositoryService) {}

  listForProject(
    projectId: string,
    opts: { includeArchived?: boolean; limit?: number } = {},
  ): ErdConversationSummary[] {
    this.repo.requireProjectRow(projectId);
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
    const whereClause = opts.includeArchived
      ? eq(erdConversations.projectId, projectId)
      : and(eq(erdConversations.projectId, projectId), eq(erdConversations.isArchived, false));

    const rows = this.repo.db
      .select(CONVERSATION_COLUMNS)
      .from(erdConversations)
      .where(whereClause)
      .orderBy(desc(erdConversations.lastActivityAt), desc(erdConversations.createdAt))
      .limit(limit)
      .all();

    return rows.map(toSummary);
  }

  listAll(opts: { includeArchived?: boolean; limitPerProject?: number } = {}): ErdConversationSummary[] {
    const limitPerProject = Math.min(Math.max(opts.limitPerProject ?? 20, 1), 50);
    const rows = this.repo.db
      .select(CONVERSATION_COLUMNS)
      .from(erdConversations)
      .where(opts.includeArchived ? undefined : eq(erdConversations.isArchived, false))
      .orderBy(desc(erdConversations.lastActivityAt), desc(erdConversations.createdAt))
      .all();

    const perProjectCounts = new Map<string, number>();
    const bounded: ErdConversationSummary[] = [];
    for (const row of rows) {
      const count = perProjectCounts.get(row.projectId) ?? 0;
      if (count >= limitPerProject) continue;
      perProjectCounts.set(row.projectId, count + 1);
      bounded.push(toSummary(row));
    }
    return bounded;
  }

  createOrUpsert(projectId: string, input: CreateConversationDto): ErdConversationSummary {
    this.repo.requireProjectRow(projectId);
    const now = new Date().toISOString();

    // Upsert by gatewaySessionId within the same project to avoid duplicate bindings
    if (input.gatewaySessionId) {
      const existing = this.repo.db
        .select(CONVERSATION_COLUMNS)
        .from(erdConversations)
        .where(
          and(
            eq(erdConversations.projectId, projectId),
            eq(erdConversations.gatewaySessionId, input.gatewaySessionId),
          ),
        )
        .get();

      if (existing) {
        return this.update(projectId, existing.id, {
          ...(input.title ? { title: input.title } : {}),
          ...(input.harnessSessionId ? { harnessSessionId: input.harnessSessionId } : {}),
          ...(input.agentId ? { agentId: input.agentId } : {}),
          ...(input.agentLabel ? { agentLabel: input.agentLabel } : {}),
          ...(input.defaultScope ? { defaultScope: input.defaultScope } : {}),
          ...(input.status ? { status: input.status } : {}),
          lastActivityAt: now,
        });
      }
    }

    const id = newErdEntityId("conv");
    const status: ErdConversationStatus =
      input.status ?? (input.gatewaySessionId || input.harnessSessionId ? "ready" : "draft");

    this.repo.db
      .insert(erdConversations)
      .values({
        id,
        projectId,
        gatewaySessionId: input.gatewaySessionId ?? null,
        harnessSessionId: input.harnessSessionId ?? null,
        agentId: input.agentId ?? null,
        agentLabel: input.agentLabel ?? null,
        title: input.title || "New Chat",
        defaultScope: input.defaultScope ?? "active_diagram",
        status,
        isArchived: false,
        lastActivityAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const created = this.repo.db
      .select(CONVERSATION_COLUMNS)
      .from(erdConversations)
      .where(eq(erdConversations.id, id))
      .get()!;
    return toSummary(created);
  }

  update(projectId: string, conversationId: string, patch: UpdateConversationDto): ErdConversationSummary {
    this.repo.requireProjectRow(projectId);
    const existing = this.repo.db
      .select(CONVERSATION_COLUMNS)
      .from(erdConversations)
      .where(and(eq(erdConversations.projectId, projectId), eq(erdConversations.id, conversationId)))
      .get();

    if (!existing) {
      throw notFound("conversation_not_found", `Conversation '${conversationId}' not found in project '${projectId}'`);
    }

    const now = new Date().toISOString();
    this.repo.db
      .update(erdConversations)
      .set({
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.defaultScope !== undefined ? { defaultScope: patch.defaultScope } : {}),
        ...(patch.gatewaySessionId !== undefined ? { gatewaySessionId: patch.gatewaySessionId } : {}),
        ...(patch.harnessSessionId !== undefined ? { harnessSessionId: patch.harnessSessionId } : {}),
        ...(patch.agentId !== undefined ? { agentId: patch.agentId } : {}),
        ...(patch.agentLabel !== undefined ? { agentLabel: patch.agentLabel } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.isArchived !== undefined ? { isArchived: patch.isArchived } : {}),
        lastActivityAt: patch.lastActivityAt ?? now,
        updatedAt: now,
      })
      .where(and(eq(erdConversations.projectId, projectId), eq(erdConversations.id, conversationId)))
      .run();

    const updated = this.repo.db
      .select(CONVERSATION_COLUMNS)
      .from(erdConversations)
      .where(and(eq(erdConversations.projectId, projectId), eq(erdConversations.id, conversationId)))
      .get()!;
    return toSummary(updated);
  }

  delete(projectId: string, conversationId: string, confirm: boolean): { deletedId: string } {
    this.repo.requireProjectRow(projectId);
    const existing = this.repo.db
      .select(CONVERSATION_COLUMNS)
      .from(erdConversations)
      .where(and(eq(erdConversations.projectId, projectId), eq(erdConversations.id, conversationId)))
      .get();

    if (!existing) {
      throw notFound("conversation_not_found", `Conversation '${conversationId}' not found in project '${projectId}'`);
    }

    const hasSession = Boolean(existing.gatewaySessionId || existing.harnessSessionId);
    if (hasSession && !confirm) {
      throw badRequest(
        "confirmation_required",
        `Deleting conversation '${existing.title}' removes its saved harness session linkage. Pass ?confirm=true.`,
      );
    }

    this.repo.db
      .delete(erdConversations)
      .where(and(eq(erdConversations.projectId, projectId), eq(erdConversations.id, conversationId)))
      .run();

    return { deletedId: conversationId };
  }
}
