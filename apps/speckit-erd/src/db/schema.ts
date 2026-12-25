import { desc } from "drizzle-orm";
import { foreignKey, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const erdProjects = sqliteTable(
  "erd_projects",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    revision: integer("revision").notNull().default(1),
    workspacePath: text("workspace_path").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("erd_projects_updated_idx").on(desc(table.updatedAt))],
);

export const erdNamespaces = sqliteTable(
  "erd_namespaces",
  {
    id: text("id").notNull(),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.id] }),
    uniqueIndex("erd_namespaces_project_name_uq").on(table.projectId, table.name),
  ],
);

export const erdDomains = sqliteTable(
  "erd_domains",
  {
    id: text("id").notNull(),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    colorToken: text("color_token").notNull().default("blue"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.id] }),
    uniqueIndex("erd_domains_project_name_uq").on(table.projectId, table.name),
  ],
);

export const erdEnums = sqliteTable(
  "erd_enums",
  {
    id: text("id").notNull(),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    namespaceId: text("namespace_id").notNull(),
    name: text("name").notNull(),
    valuesJson: text("values_json").notNull().default("[]"),
    note: text("note").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.id] }),
    foreignKey({
      columns: [table.projectId, table.namespaceId],
      foreignColumns: [erdNamespaces.projectId, erdNamespaces.id],
    }).onDelete("cascade"),
    uniqueIndex("erd_enums_project_ns_name_uq").on(table.projectId, table.namespaceId, table.name),
  ],
);

export const erdTables = sqliteTable(
  "erd_tables",
  {
    id: text("id").notNull(),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    namespaceId: text("namespace_id").notNull(),
    domainId: text("domain_id"),
    name: text("name").notNull(),
    note: text("note").notNull().default(""),
    tagsJson: text("tags_json").notNull().default("[]"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.id] }),
    foreignKey({
      columns: [table.projectId, table.namespaceId],
      foreignColumns: [erdNamespaces.projectId, erdNamespaces.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.projectId, table.domainId],
      foreignColumns: [erdDomains.projectId, erdDomains.id],
    }).onDelete("no action"),
    uniqueIndex("erd_tables_project_ns_name_uq").on(table.projectId, table.namespaceId, table.name),
    index("erd_tables_project_domain_idx").on(table.projectId, table.domainId),
    index("erd_tables_project_name_idx").on(table.projectId, table.name),
  ],
);

export const erdColumns = sqliteTable(
  "erd_columns",
  {
    id: text("id").notNull(),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    tableId: text("table_id").notNull(),
    name: text("name").notNull(),
    dataType: text("data_type").notNull(),
    length: integer("length"),
    precision: integer("precision"),
    scale: integer("scale"),
    isPrimaryKey: integer("is_primary_key", { mode: "boolean" }).notNull().default(false),
    pkOrder: integer("pk_order"),
    isNullable: integer("is_nullable", { mode: "boolean" }).notNull().default(true),
    isUnique: integer("is_unique", { mode: "boolean" }).notNull().default(false),
    isAutoIncrement: integer("is_auto_increment", { mode: "boolean" }).notNull().default(false),
    defaultValue: text("default_value"),
    note: text("note").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.id] }),
    foreignKey({
      columns: [table.projectId, table.tableId],
      foreignColumns: [erdTables.projectId, erdTables.id],
    }).onDelete("cascade"),
    index("erd_columns_table_order_idx").on(table.projectId, table.tableId, table.sortOrder),
    uniqueIndex("erd_columns_table_name_uq").on(table.projectId, table.tableId, table.name),
    index("erd_columns_project_name_idx").on(table.projectId, table.name),
  ],
);

export const erdIndexes = sqliteTable(
  "erd_indexes",
  {
    id: text("id").notNull(),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    tableId: text("table_id").notNull(),
    name: text("name").notNull(),
    columnIdsJson: text("column_ids_json").notNull().default("[]"),
    isUnique: integer("is_unique", { mode: "boolean" }).notNull().default(false),
    method: text("method").notNull().default("btree"),
    whereClause: text("where_clause"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.id] }),
    foreignKey({
      columns: [table.projectId, table.tableId],
      foreignColumns: [erdTables.projectId, erdTables.id],
    }).onDelete("cascade"),
    index("erd_indexes_table_idx").on(table.projectId, table.tableId),
  ],
);

export const erdConstraints = sqliteTable(
  "erd_constraints",
  {
    id: text("id").notNull(),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    tableId: text("table_id").notNull(),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("check"),
    expression: text("expression").notNull().default(""),
    columnIdsJson: text("column_ids_json").notNull().default("[]"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.id] }),
    foreignKey({
      columns: [table.projectId, table.tableId],
      foreignColumns: [erdTables.projectId, erdTables.id],
    }).onDelete("cascade"),
    index("erd_constraints_table_idx").on(table.projectId, table.tableId),
  ],
);

export const erdRelationships = sqliteTable(
  "erd_relationships",
  {
    id: text("id").notNull(),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sourceTableId: text("source_table_id").notNull(),
    sourceColumnIdsJson: text("source_column_ids_json").notNull().default("[]"),
    targetTableId: text("target_table_id").notNull(),
    targetColumnIdsJson: text("target_column_ids_json").notNull().default("[]"),
    cardinality: text("cardinality").notNull().default("1:N"),
    isIdentifying: integer("is_identifying", { mode: "boolean" }).notNull().default(false),
    onDelete: text("on_delete").notNull().default("NO ACTION"),
    onUpdate: text("on_update").notNull().default("NO ACTION"),
    note: text("note").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.id] }),
    foreignKey({
      columns: [table.projectId, table.sourceTableId],
      foreignColumns: [erdTables.projectId, erdTables.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.projectId, table.targetTableId],
      foreignColumns: [erdTables.projectId, erdTables.id],
    }).onDelete("cascade"),
    index("erd_relationships_project_source_idx").on(table.projectId, table.sourceTableId),
    index("erd_relationships_project_target_idx").on(table.projectId, table.targetTableId),
  ],
);

export const erdDiagrams = sqliteTable(
  "erd_diagrams",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    mode: text("mode").notNull().default("overview"),
    domainIdsJson: text("domain_ids_json").notNull().default("[]"),
    density: text("density").notNull().default("auto"),
    isGridVisible: integer("is_grid_visible", { mode: "boolean" }).notNull().default(true),
    isSnapToGrid: integer("is_snap_to_grid", { mode: "boolean" }).notNull().default(true),
    viewportX: real("viewport_x").notNull().default(0),
    viewportY: real("viewport_y").notNull().default(0),
    viewportZoom: real("viewport_zoom").notNull().default(0.9),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("erd_diagrams_project_idx").on(table.projectId)],
);

export const erdDiagramNodes = sqliteTable(
  "erd_diagram_nodes",
  {
    id: text("id").primaryKey(),
    diagramId: text("diagram_id")
      .notNull()
      .references(() => erdDiagrams.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    tableId: text("table_id").notNull(),
    x: real("x").notNull().default(0),
    y: real("y").notNull().default(0),
    collapsed: integer("collapsed", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.projectId, table.tableId],
      foreignColumns: [erdTables.projectId, erdTables.id],
    }).onDelete("cascade"),
    uniqueIndex("erd_diagram_nodes_diagram_table_uq").on(table.diagramId, table.tableId),
  ],
);

export const erdDiagramFrames = sqliteTable(
  "erd_diagram_frames",
  {
    id: text("id").primaryKey(),
    diagramId: text("diagram_id")
      .notNull()
      .references(() => erdDiagrams.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    domainId: text("domain_id"),
    label: text("label").notNull(),
    colorToken: text("color_token").notNull().default("blue"),
    x: real("x").notNull().default(0),
    y: real("y").notNull().default(0),
    width: real("width").notNull().default(320),
    height: real("height").notNull().default(240),
    collapsed: integer("collapsed", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.projectId, table.domainId],
      foreignColumns: [erdDomains.projectId, erdDomains.id],
    }).onDelete("no action"),
    index("erd_diagram_frames_diagram_idx").on(table.diagramId),
  ],
);

export const erdDiagramNotes = sqliteTable(
  "erd_diagram_notes",
  {
    id: text("id").primaryKey(),
    diagramId: text("diagram_id")
      .notNull()
      .references(() => erdDiagrams.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    text: text("text").notNull().default(""),
    colorToken: text("color_token").notNull().default("amber"),
    x: real("x").notNull().default(0),
    y: real("y").notNull().default(0),
    width: real("width").notNull().default(210),
    height: real("height").notNull().default(100),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("erd_diagram_notes_diagram_idx").on(table.diagramId)],
);

export const erdSnapshots = sqliteTable(
  "erd_snapshots",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    label: text("label").notNull(),
    author: text("author").notNull().default("user"),
    schemaJson: text("schema_json").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("erd_snapshots_project_created_idx").on(table.projectId, desc(table.createdAt))],
);

export const erdConversations = sqliteTable(
  "erd_conversations",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    gatewaySessionId: text("gateway_session_id"),
    harnessSessionId: text("harness_session_id"),
    agentId: text("agent_id"),
    agentLabel: text("agent_label"),
    title: text("title").notNull().default("New Chat"),
    defaultScope: text("default_scope").notNull().default("active_diagram"),
    status: text("status").notNull().default("draft"),
    isArchived: integer("is_archived", { mode: "boolean" }).notNull().default(false),
    lastActivityAt: text("last_activity_at").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("erd_conversations_project_activity_idx").on(table.projectId, table.isArchived, desc(table.lastActivityAt)),
    uniqueIndex("erd_conversations_gateway_session_uq").on(table.gatewaySessionId),
    index("erd_conversations_harness_session_idx").on(table.projectId, table.harnessSessionId),
  ],
);

export const erdProposals = sqliteTable(
  "erd_proposals",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => erdProjects.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").references(() => erdConversations.id, { onDelete: "set null" }),
    sessionId: text("session_id"),
    title: text("title").notNull(),
    rationale: text("rationale").notNull().default(""),
    baseRevision: integer("base_revision").notNull(),
    status: text("status").notNull().default("pending"),
    operationsJson: text("operations_json").notNull(),
    validationJson: text("validation_json").notNull(),
    blastRadiusJson: text("blast_radius_json").notNull(),
    appliedRevision: integer("applied_revision"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("erd_proposals_project_status_idx").on(table.projectId, table.status, desc(table.createdAt))],
);
