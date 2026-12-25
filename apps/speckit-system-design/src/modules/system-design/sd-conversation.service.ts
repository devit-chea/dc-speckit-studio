import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { AuditLogService } from "../../common/audit-log.service.js";
import { badRequest, conflict, notFound } from "../../common/errors.js";
import { SD_DATABASE } from "../../common/tokens.js";
import type { SdDatabase } from "../../db/database.js";
import { sdConversations } from "../../db/schema.js";
import { SdProjectRepository } from "./sd-project.repository.js";
import type { ConversationScope, ConversationStatus, SdConversationSummary } from "./sd.types.js";

const CONV_SELECT = {
  id: sdConversations.id,
  projectId: sdConversations.projectId,
  gatewaySessionId: sdConversations.gatewaySessionId,
  harnessSessionId: sdConversations.harnessSessionId,
  agentId: sdConversations.agentId,
  agentLabel: sdConversations.agentLabel,
  title: sdConversations.title,
  defaultScope: sdConversations.defaultScope,
  status: sdConversations.status,
  isArchived: sdConversations.isArchived,
  lastActivityAt: sdConversations.lastActivityAt,
  createdAt: sdConversations.createdAt,
  updatedAt: sdConversations.updatedAt,
};

function mapRow(row: {
  id: string;
  projectId: string;
  gatewaySessionId: string | null;
  harnessSessionId: string | null;
  agentId: string | null;
  agentLabel: string | null;
  title: string;
  defaultScope: string;
  status: string;
  isArchived: boolean;
  lastActivityAt: string;
  createdAt: string;
  updatedAt: string;
}): SdConversationSummary {
  return {
    ...row,
    defaultScope: row.defaultScope as ConversationScope,
    status: row.status as ConversationStatus,
  };
}

const DEFAULT_CONVERSATION_TITLE = "New Chat";

function normalizeOptionalId(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

@Injectable()
export class SdConversationService {
  constructor(
    @Inject(SD_DATABASE) private readonly database: SdDatabase,
    @Inject(SdProjectRepository) private readonly projects: SdProjectRepository,
    @Inject(AuditLogService) private readonly audit: AuditLogService,
  ) {}

  private ensureProject(projectId: string): void {
    if (!this.projects.findRowById(projectId)) {
      throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
    }
  }

  listAll(opts: { includeArchived?: boolean } = {}): SdConversationSummary[] {
    const query = opts.includeArchived
      ? this.database.db.select(CONV_SELECT).from(sdConversations)
      : this.database.db
          .select(CONV_SELECT)
          .from(sdConversations)
          .where(eq(sdConversations.isArchived, false));
    return query.orderBy(desc(sdConversations.lastActivityAt)).all().map(mapRow);
  }

  listByProject(projectId: string, opts: { includeArchived?: boolean } = {}): SdConversationSummary[] {
    this.ensureProject(projectId);
    const cond = opts.includeArchived
      ? eq(sdConversations.projectId, projectId)
      : and(eq(sdConversations.projectId, projectId), eq(sdConversations.isArchived, false));
    return this.database.db
      .select(CONV_SELECT)
      .from(sdConversations)
      .where(cond)
      .orderBy(desc(sdConversations.lastActivityAt))
      .all()
      .map(mapRow);
  }

  getById(projectId: string, conversationId: string): SdConversationSummary {
    const row = this.database.db
      .select(CONV_SELECT)
      .from(sdConversations)
      .where(and(eq(sdConversations.projectId, projectId), eq(sdConversations.id, conversationId)))
      .get();
    if (!row) throw notFound("conversation_not_found", `Conversation "${conversationId}" not found.`);
    return mapRow(row);
  }

  private findByGatewaySessionId(gatewaySessionId: string): SdConversationSummary | null {
    const row = this.database.db
      .select(CONV_SELECT)
      .from(sdConversations)
      .where(eq(sdConversations.gatewaySessionId, gatewaySessionId))
      .get();
    return row ? mapRow(row) : null;
  }

  create(
    projectId: string,
    input: {
      title?: string;
      defaultScope?: ConversationScope;
      agentId?: string | null;
      agentLabel?: string | null;
      gatewaySessionId?: string | null;
      harnessSessionId?: string | null;
    } = {},
  ): SdConversationSummary {
    this.ensureProject(projectId);
    const gatewaySessionId = normalizeOptionalId(input.gatewaySessionId) ?? null;
    const harnessSessionId = normalizeOptionalId(input.harnessSessionId) ?? null;
    const trimmedTitle = input.title?.trim();

    if (gatewaySessionId) {
      const existing = this.findByGatewaySessionId(gatewaySessionId);
      if (existing) {
        if (existing.projectId !== projectId) {
          throw conflict(
            "gateway_session_conflict",
            `Gateway session "${gatewaySessionId}" is already bound to another conversation.`,
          );
        }
        const shouldUpdateTitle =
          Boolean(trimmedTitle) &&
          (trimmedTitle !== DEFAULT_CONVERSATION_TITLE || existing.title === DEFAULT_CONVERSATION_TITLE);
        return this.update(projectId, existing.id, {
          ...(shouldUpdateTitle ? { title: trimmedTitle } : {}),
          ...(input.defaultScope !== undefined ? { defaultScope: input.defaultScope } : {}),
          ...(input.agentId !== undefined ? { agentId: input.agentId } : {}),
          ...(input.agentLabel !== undefined ? { agentLabel: input.agentLabel } : {}),
          ...(harnessSessionId ? { harnessSessionId } : {}),
          ...(existing.status === "draft" ? { status: "active" } : {}),
        });
      }
    }

    const nowIso = new Date().toISOString();
    const id = `sdconv_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    this.database.db
      .insert(sdConversations)
      .values({
        id,
        projectId,
        gatewaySessionId,
        harnessSessionId,
        agentId: input.agentId ?? null,
        agentLabel: input.agentLabel ?? null,
        title: trimmedTitle || DEFAULT_CONVERSATION_TITLE,
        defaultScope: input.defaultScope ?? "active_view",
        status: gatewaySessionId ? "active" : "draft",
        isArchived: false,
        lastActivityAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();
    this.audit.record("conversation.created", { projectId, conversationId: id });
    return this.getById(projectId, id);
  }

  update(
    projectId: string,
    conversationId: string,
    patch: {
      title?: string;
      defaultScope?: ConversationScope;
      agentId?: string | null;
      agentLabel?: string | null;
      gatewaySessionId?: string | null;
      harnessSessionId?: string | null;
      status?: ConversationStatus;
      isArchived?: boolean;
    },
  ): SdConversationSummary {
    this.getById(projectId, conversationId);
    const gatewaySessionId = normalizeOptionalId(patch.gatewaySessionId);
    const harnessSessionId = normalizeOptionalId(patch.harnessSessionId);

    if (gatewaySessionId) {
      const existingOwner = this.findByGatewaySessionId(gatewaySessionId);
      if (existingOwner && existingOwner.id !== conversationId) {
        throw conflict(
          "gateway_session_conflict",
          `Gateway session "${gatewaySessionId}" is already bound to another conversation.`,
        );
      }
    }

    const nowIso = new Date().toISOString();
    this.database.db
      .update(sdConversations)
      .set({
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.defaultScope !== undefined ? { defaultScope: patch.defaultScope } : {}),
        ...(patch.agentId !== undefined ? { agentId: patch.agentId } : {}),
        ...(patch.agentLabel !== undefined ? { agentLabel: patch.agentLabel } : {}),
        ...(gatewaySessionId !== undefined ? { gatewaySessionId } : {}),
        ...(harnessSessionId !== undefined ? { harnessSessionId } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.isArchived !== undefined ? { isArchived: patch.isArchived } : {}),
        lastActivityAt: nowIso,
        updatedAt: nowIso,
      })
      .where(and(eq(sdConversations.projectId, projectId), eq(sdConversations.id, conversationId)))
      .run();
    return this.getById(projectId, conversationId);
  }

  delete(projectId: string, conversationId: string, confirm: boolean): { conversationId: string; deleted: true } {
    const existing = this.getById(projectId, conversationId);
    const hasHistory = Boolean(existing.gatewaySessionId || existing.harnessSessionId || existing.status !== "draft");
    if (hasHistory && !confirm) {
      throw badRequest(
        "confirmation_required",
        `Conversation "${existing.title}" has saved session history. Pass confirm=true to delete.`,
      );
    }
    this.database.db
      .delete(sdConversations)
      .where(and(eq(sdConversations.projectId, projectId), eq(sdConversations.id, conversationId)))
      .run();
    this.audit.record("conversation.deleted", { projectId, conversationId });
    return { conversationId, deleted: true };
  }
}
