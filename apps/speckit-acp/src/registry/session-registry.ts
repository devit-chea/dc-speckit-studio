import type { PermissionOption, ToolCallUpdate } from "@agentclientprotocol/sdk";
import { asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { Question, QuestionOutcome, QuestionValue, TitleSource } from "../protocol.js";
import type { RegistryDb } from "./database.js";
import {
  agentSessions,
  sessionInteractions,
  type NewSessionRow,
  type SessionRow,
  type StoredAgentInfo,
} from "./schema.js";

export interface PersistedQuestionInteraction {
  id: string;
  kind: "question";
  toolCallId: string | null;
  turnIndex: number;
  seqOrder: number;
  question: Question;
  resolution: { outcome: QuestionOutcome; content?: Record<string, QuestionValue> };
}

export interface PersistedPermissionInteraction {
  id: string;
  kind: "permission";
  toolCallId: string | null;
  turnIndex: number;
  seqOrder: number;
  requestId: string;
  toolCall: ToolCallUpdate;
  options: PermissionOption[];
  resolution: { optionId: string | null };
}

export type PersistedSessionInteraction =
  | PersistedQuestionInteraction
  | PersistedPermissionInteraction;

const VALID_TITLE_SOURCES = new Set<TitleSource>(["provisional", "native", "generated", "custom"]);

/** Normalize a stored row's `titleSource`, handling legacy NULL rows cleanly (data-model.md §2). */
export function normalizeTitleSource(row: {
  title: string | null;
  isTitleCustom: boolean;
  titleSource?: TitleSource | null;
}): TitleSource | null {
  if (row.titleSource && VALID_TITLE_SOURCES.has(row.titleSource)) return row.titleSource;
  if (row.isTitleCustom) return "custom";
  if (row.title !== null) return "provisional";
  return null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AGENT_NAME_MAX_CHARS = 200;
const AGENT_VERSION_MAX_CHARS = 100;

/** Studio session ids are gateway-generated UUIDs; anything else is rejected before a query. */
export function isSessionId(id: string): boolean {
  return UUID_PATTERN.test(id);
}

function assertSessionId(id: string): void {
  if (!isSessionId(id)) throw new Error(`Invalid session id: ${id}`);
}

/** Agent output is untrusted: keep `{ name, version? }` only when it has the right shape and size. */
export function sanitizeAgentInfo(value: unknown): StoredAgentInfo | null {
  if (value === null || typeof value !== "object") return null;
  const { name, version } = value as { name?: unknown; version?: unknown };
  if (typeof name !== "string" || name.length === 0 || name.length > AGENT_NAME_MAX_CHARS) return null;
  if (version === undefined) return { name };
  if (typeof version !== "string" || version.length > AGENT_VERSION_MAX_CHARS) return null;
  return { name, version };
}

/** Fields a lifecycle change may write; identity, project, workspace kind, agent link and creation time never change. */
export type SessionRowPatch = Partial<
  Omit<NewSessionRow, "id" | "projectId" | "workspaceKind" | "agentId" | "agentSessionId" | "cwd" | "createdAt" | "updatedAt" | "parentSessionId">
>;

const SESSION_COLUMNS = {
  id: agentSessions.id,
  projectId: agentSessions.projectId,
  workspaceKind: agentSessions.workspaceKind,
  agentId: agentSessions.agentId,
  agentSessionId: agentSessions.agentSessionId,
  cwd: agentSessions.cwd,
  hasSpeckitTools: agentSessions.hasSpeckitTools,
  title: agentSessions.title,
  isTitleCustom: agentSessions.isTitleCustom,
  titleSource: agentSessions.titleSource,
  isArchived: agentSessions.isArchived,
  status: agentSessions.status,
  endReason: agentSessions.endReason,
  turnCount: agentSessions.turnCount,
  canLoad: agentSessions.canLoad,
  canResume: agentSessions.canResume,
  canDelete: agentSessions.canDelete,
  agentInfo: agentSessions.agentInfo,
  createdAt: agentSessions.createdAt,
  updatedAt: agentSessions.updatedAt,
  lastActivityAt: agentSessions.lastActivityAt,
  sandboxName: agentSessions.sandboxName,
  sandboxMode: agentSessions.sandboxMode,
  sandboxStatus: agentSessions.sandboxStatus,
  sandboxPolicy: agentSessions.sandboxPolicy,
  exportBranch: agentSessions.exportBranch,
  exportCommit: agentSessions.exportCommit,
  exportedAt: agentSessions.exportedAt,
  parentSessionId: agentSessions.parentSessionId,
} as const;

const SESSION_INTERACTION_COLUMNS = {
  id: sessionInteractions.id,
  kind: sessionInteractions.kind,
  toolCallId: sessionInteractions.toolCallId,
  turnIndex: sessionInteractions.turnIndex,
  seqOrder: sessionInteractions.seqOrder,
  requestJson: sessionInteractions.requestJson,
  resolutionJson: sessionInteractions.resolutionJson,
} as const;

function parseStoredInteraction(row: {
  id: string;
  kind: string;
  toolCallId: string | null;
  turnIndex: number;
  seqOrder: number;
  requestJson: string;
  resolutionJson: string;
}): PersistedSessionInteraction | null {
  try {
    const req = JSON.parse(row.requestJson) as Record<string, unknown>;
    const res = JSON.parse(row.resolutionJson) as Record<string, unknown>;
    if (!req || typeof req !== "object" || !res || typeof res !== "object") return null;

    if (row.kind === "question") {
      if (typeof req.questionId !== "string" || typeof res.outcome !== "string") return null;
      const content =
        res.content && typeof res.content === "object"
          ? (res.content as Record<string, QuestionValue>)
          : undefined;
      return {
        id: row.id,
        kind: "question",
        toolCallId: row.toolCallId,
        turnIndex: row.turnIndex,
        seqOrder: row.seqOrder,
        question: req as unknown as Question,
        resolution: {
          outcome: res.outcome as QuestionOutcome,
          ...(content ? { content } : {}),
        },
      };
    }

    if (row.kind === "permission") {
      if (typeof req.requestId !== "string" || !req.toolCall || !Array.isArray(req.options)) return null;
      const optionId = typeof res.optionId === "string" ? res.optionId : null;
      return {
        id: row.id,
        kind: "permission",
        toolCallId: row.toolCallId,
        turnIndex: row.turnIndex,
        seqOrder: row.seqOrder,
        requestId: req.requestId,
        toolCall: req.toolCall as ToolCallUpdate,
        options: req.options as PermissionOption[],
        resolution: { optionId },
      };
    }

    return null;
  } catch {
    return null;
  }
}

/** Typed access to the `agent_sessions` table. All writes are single statements or one transaction. */
export class SessionRegistry {
  constructor(
    private readonly db: RegistryDb,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  insert(row: NewSessionRow): void {
    assertSessionId(row.id);
    this.db
      .insert(agentSessions)
      .values({ ...row, agentInfo: sanitizeAgentInfo(row.agentInfo) })
      .run();
  }

  get(id: string): SessionRow | null {
    if (!isSessionId(id)) return null;
    return this.db.select(SESSION_COLUMNS).from(agentSessions).where(eq(agentSessions.id, id)).get() ?? null;
  }

  /** One project's sessions, newest activity first (served by the project/activity index). */
  listForProject(projectId: string): SessionRow[] {
    return this.db
      .select(SESSION_COLUMNS)
      .from(agentSessions)
      .where(eq(agentSessions.projectId, projectId))
      .orderBy(desc(agentSessions.lastActivityAt))
      .all();
  }

  /** Multiple projects' sessions in one query (chunked for SQLite parameter limits), newest activity first. */
  listForProjects(projectIds: readonly string[]): SessionRow[] {
    if (projectIds.length === 0) return [];
    const unique = [...new Set(projectIds)];
    const CHUNK_SIZE = 500;
    if (unique.length <= CHUNK_SIZE) {
      return this.db
        .select(SESSION_COLUMNS)
        .from(agentSessions)
        .where(inArray(agentSessions.projectId, unique))
        .orderBy(desc(agentSessions.lastActivityAt))
        .all();
    }
    const rows: SessionRow[] = [];
    for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
      rows.push(
        ...this.db
          .select(SESSION_COLUMNS)
          .from(agentSessions)
          .where(inArray(agentSessions.projectId, unique.slice(i, i + CHUNK_SIZE)))
          .all(),
      );
    }
    rows.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
    return rows;
  }

  /** Apply a patch and stamp `updated_at`. Returns false when the row no longer exists. */
  update(id: string, patch: SessionRowPatch): boolean {
    assertSessionId(id);
    const values = "agentInfo" in patch ? { ...patch, agentInfo: sanitizeAgentInfo(patch.agentInfo) } : patch;
    const result = this.db
      .update(agentSessions)
      .set({ ...values, updatedAt: this.now() })
      .where(eq(agentSessions.id, id))
      .run();
    return result.changes > 0;
  }

  /** Direct child sessions spawned under `parentSessionId`, newest activity first. */
  listByParentSessionId(parentSessionId: string): SessionRow[] {
    if (!isSessionId(parentSessionId)) return [];
    return this.db
      .select(SESSION_COLUMNS)
      .from(agentSessions)
      .where(eq(agentSessions.parentSessionId, parentSessionId))
      .orderBy(desc(agentSessions.lastActivityAt))
      .all();
  }

  /** Remove one session in a single statement. Returns false when it was already gone. */
  delete(id: string): boolean {
    if (!isSessionId(id)) return false;
    return this.db.delete(agentSessions).where(eq(agentSessions.id, id)).run().changes > 0;
  }

  /** All rows that own or owned a sandbox (`sandbox_name IS NOT NULL`), used by the orphan reaper. */
  listSandboxed(): SessionRow[] {
    return this.db.select(SESSION_COLUMNS).from(agentSessions).where(isNotNull(agentSessions.sandboxName)).all();
  }

  /** Lookup a session row by its sandbox name (indexed). */
  findBySandboxName(sandboxName: string): SessionRow | null {
    return this.db.select(SESSION_COLUMNS).from(agentSessions).where(eq(agentSessions.sandboxName, sandboxName)).get() ?? null;
  }

  /**
   * Persist or update one resolved interaction (answered question or resolved permission)
   * so reopened sessions can rehydrate it during ACP `session/load` replay.
   */
  upsertInteraction(sessionId: string, interaction: PersistedSessionInteraction): void {
    assertSessionId(sessionId);
    const now = this.now();
    const requestJson =
      interaction.kind === "question"
        ? JSON.stringify(interaction.question)
        : JSON.stringify({
            requestId: interaction.requestId,
            toolCall: interaction.toolCall,
            options: interaction.options,
          });
    const resolutionJson = JSON.stringify(interaction.resolution);

    this.db
      .insert(sessionInteractions)
      .values({
        id: interaction.id,
        sessionId,
        kind: interaction.kind,
        toolCallId: interaction.toolCallId,
        turnIndex: interaction.turnIndex,
        seqOrder: interaction.seqOrder,
        requestJson,
        resolutionJson,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: sessionInteractions.id,
        set: {
          resolutionJson,
          updatedAt: now,
        },
      })
      .run();
  }

  /** Ordered resolved interactions for one session (oldest first). Corrupt rows are skipped safely. */
  listInteractions(sessionId: string): PersistedSessionInteraction[] {
    if (!isSessionId(sessionId)) return [];
    const rows = this.db
      .select(SESSION_INTERACTION_COLUMNS)
      .from(sessionInteractions)
      .where(eq(sessionInteractions.sessionId, sessionId))
      .orderBy(asc(sessionInteractions.seqOrder))
      .all();
    const parsed: PersistedSessionInteraction[] = [];
    for (const row of rows) {
      const item = parseStoredInteraction(row);
      if (item) parsed.push(item);
    }
    return parsed;
  }

  /**
   * At gateway start, sessions still marked running were cut off by the restart: mark them
   * ended by `gateway_restart` in one statement. They stay reopenable; no agent is started.
   */
  recoverAtStartup(): number {
    // last_activity_at is left alone: a restart is not user activity and must not reorder lists.
    return this.db
      .update(agentSessions)
      .set({ status: "closed", endReason: "gateway_restart", updatedAt: this.now() })
      .where(inArray(agentSessions.status, ["starting", "ready"]))
      .run().changes;
  }
}
