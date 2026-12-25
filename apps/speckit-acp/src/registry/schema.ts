import { desc } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type {
  EndReason,
  HarnessUsageStatus,
  SandboxMode,
  SandboxPolicySummary,
  SandboxStatus,
  SessionStatus,
  TitleSource,
  WorkspaceKind,
} from "../protocol.js";

/** Agent name and version as reported by ACP `initialize`, validated before saving. */
export interface StoredAgentInfo {
  name: string;
  version?: string;
}

/**
 * One row per Studio session: the link between a project and an agent's own conversation.
 * No message content is stored; the agent's history is the source of truth.
 * See specs/002-agent-session-registry/data-model.md and specs/004-docker-agent-sandbox/data-model.md §4.
 */
export const agentSessions = sqliteTable(
  "agent_sessions",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id").notNull(),
    workspaceKind: text("workspace_kind").$type<WorkspaceKind>().notNull().default("project"),
    agentId: text("agent_id").notNull(),
    agentSessionId: text("agent_session_id").notNull(),
    cwd: text("cwd").notNull(),
    hasSpeckitTools: integer("has_speckit_tools", { mode: "boolean" }).notNull().default(false),
    title: text("title"),
    isTitleCustom: integer("is_title_custom", { mode: "boolean" }).notNull().default(false),
    titleSource: text("title_source").$type<TitleSource>(),
    isArchived: integer("is_archived", { mode: "boolean" }).notNull().default(false),
    status: text("status").$type<SessionStatus>().notNull().default("starting"),
    endReason: text("end_reason").$type<EndReason>(),
    turnCount: integer("turn_count").notNull().default(0),
    canLoad: integer("can_load", { mode: "boolean" }).notNull(),
    canResume: integer("can_resume", { mode: "boolean" }).notNull(),
    canDelete: integer("can_delete", { mode: "boolean" }).notNull(),
    agentInfo: text("agent_info", { mode: "json" }).$type<StoredAgentInfo>(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    lastActivityAt: text("last_activity_at").notNull(),
    sandboxName: text("sandbox_name"),
    sandboxMode: text("sandbox_mode").$type<SandboxMode>(),
    sandboxStatus: text("sandbox_status").$type<SandboxStatus>(),
    sandboxPolicy: text("sandbox_policy", { mode: "json" }).$type<SandboxPolicySummary>(),
    exportBranch: text("export_branch"),
    exportCommit: text("export_commit"),
    exportedAt: integer("exported_at"),
    parentSessionId: text("parent_session_id"),
  },
  (table) => [
    index("agent_sessions_project_activity_idx").on(table.projectId, desc(table.lastActivityAt)),
    uniqueIndex("agent_sessions_agent_conversation_uq").on(table.agentId, table.agentSessionId),
    index("agent_sessions_sandbox_name_idx").on(table.sandboxName),
    index("agent_sessions_parent_session_idx").on(table.parentSessionId),
  ],
);

export type SessionRow = typeof agentSessions.$inferSelect;
export type NewSessionRow = typeof agentSessions.$inferInsert;

/**
 * Persisted non-secret last-known usage snapshot per harness (specs/007-harness-usage-telemetry/data-model.md §2).
 */
export const harnessUsageSnapshots = sqliteTable("harness_usage_snapshots", {
  id: text("id").primaryKey(),
  status: text("status").$type<HarnessUsageStatus>().notNull(),
  fetchedAt: text("fetched_at"),
  retryAfterUntil: text("retry_after_until"),
  snapshotJson: text("snapshot_json").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export type HarnessUsageRow = typeof harnessUsageSnapshots.$inferSelect;
export type NewHarnessUsageRow = typeof harnessUsageSnapshots.$inferInsert;

export type SessionInteractionKind = "question" | "permission";

/**
 * Persisted resolved interactive prompts (ACP elicitations & permission requests) per session.
 * ACP `session/load` only replays `session/update` notifications, not past client-bound RPCs,
 * so storing resolved interactions lets Studio rehydrate answered Q&A and permission cards on reopen.
 */
export const sessionInteractions = sqliteTable(
  "session_interactions",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => agentSessions.id, { onDelete: "cascade" }),
    kind: text("kind").$type<SessionInteractionKind>().notNull(),
    toolCallId: text("tool_call_id"),
    turnIndex: integer("turn_index").notNull().default(0),
    seqOrder: integer("seq_order").notNull(),
    requestJson: text("request_json").notNull(),
    resolutionJson: text("resolution_json").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("session_interactions_session_order_idx").on(table.sessionId, table.seqOrder),
    index("session_interactions_session_tool_call_idx").on(table.sessionId, table.toolCallId),
  ],
);

export type SessionInteractionRow = typeof sessionInteractions.$inferSelect;
export type NewSessionInteractionRow = typeof sessionInteractions.$inferInsert;

/**
 * Dynamic ACP harness configurations (built-in overrides, ACP Registry installs, and custom local commands).
 */
export const acpAgentConfigs = sqliteTable(
  "acp_agent_configs",
  {
    id: text("id").primaryKey(),
    source: text("source").$type<"builtin" | "registry" | "local">().notNull(),
    registryAgentId: text("registry_agent_id"),
    label: text("label").notNull(),
    description: text("description").notNull().default(""),
    iconUrl: text("icon_url"),
    command: text("command").notNull(),
    argsJson: text("args_json").notNull().default("[]"),
    envJson: text("env_json"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    supportsSteering: integer("supports_steering", { mode: "boolean" }),
    distribution: text("distribution").$type<"auto" | "binary" | "npx" | "uvx">(),
    installedVersion: text("installed_version"),
    managedInstallPath: text("managed_install_path"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("acp_agent_configs_registry_id_idx").on(table.registryAgentId)],
);

export type AcpAgentConfigRow = typeof acpAgentConfigs.$inferSelect;
export type NewAcpAgentConfigRow = typeof acpAgentConfigs.$inferInsert;
