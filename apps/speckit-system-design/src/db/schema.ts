import { desc } from "drizzle-orm";
import { type AnySQLiteColumn, index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const sdProjects = sqliteTable(
  "sd_projects",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    profilesJson: text("profiles_json").notNull().default("[]"),
    revision: integer("revision").notNull().default(1),
    workspacePath: text("workspace_path").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("sd_projects_updated_idx").on(desc(table.updatedAt))],
);

export const sdBoundedContexts = sqliteTable(
  "sd_bounded_contexts",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    owner: text("owner").notNull().default(""),
    colorToken: text("color_token").notNull().default("blue"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_bounded_contexts_project_key_uq").on(table.projectId, table.key),
    uniqueIndex("sd_bounded_contexts_project_name_uq").on(table.projectId, table.name),
    index("sd_bounded_contexts_project_idx").on(table.projectId),
  ],
);

export const sdTrustBoundaries = sqliteTable(
  "sd_trust_boundaries",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    securityTier: text("security_tier").notNull().default("internal"),
    description: text("description").notNull().default(""),
    colorToken: text("color_token").notNull().default("amber"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_trust_boundaries_project_key_uq").on(table.projectId, table.key),
    uniqueIndex("sd_trust_boundaries_project_name_uq").on(table.projectId, table.name),
    index("sd_trust_boundaries_project_idx").on(table.projectId),
  ],
);

export const sdElements = sqliteTable(
  "sd_elements",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    kind: text("kind").notNull(),
    subtype: text("subtype").notNull().default("service"),
    customStereotype: text("custom_stereotype").notNull().default(""),
    parentElementId: text("parent_element_id").references((): AnySQLiteColumn => sdElements.id, {
      onDelete: "set null",
    }),
    boundedContextId: text("bounded_context_id").references(() => sdBoundedContexts.id, { onDelete: "set null" }),
    trustBoundaryId: text("trust_boundary_id").references(() => sdTrustBoundaries.id, { onDelete: "set null" }),
    technology: text("technology").notNull().default(""),
    responsibility: text("responsibility").notNull().default(""),
    owner: text("owner").notNull().default(""),
    criticality: text("criticality").notNull().default("medium"),
    tagsJson: text("tags_json").notNull().default("[]"),
    notes: text("notes").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_elements_project_key_uq").on(table.projectId, table.key),
    index("sd_elements_project_kind_idx").on(table.projectId, table.kind),
    index("sd_elements_project_parent_idx").on(table.projectId, table.parentElementId),
    index("sd_elements_project_bc_idx").on(table.projectId, table.boundedContextId),
    index("sd_elements_project_name_idx").on(table.projectId, table.name),
  ],
);

export const sdRelationships = sqliteTable(
  "sd_relationships",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    sourceElementId: text("source_element_id")
      .notNull()
      .references(() => sdElements.id, { onDelete: "cascade" }),
    targetElementId: text("target_element_id")
      .notNull()
      .references(() => sdElements.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    communicationMode: text("communication_mode").notNull().default("sync"),
    protocol: text("protocol").notNull().default(""),
    authMechanism: text("auth_mechanism").notNull().default(""),
    encryptionNote: text("encryption_note").notNull().default(""),
    dataClassification: text("data_classification").notNull().default("internal"),
    latencyBudgetMs: integer("latency_budget_ms"),
    throughputNote: text("throughput_note").notNull().default(""),
    notes: text("notes").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_relationships_project_key_uq").on(table.projectId, table.key),
    index("sd_relationships_project_source_idx").on(table.projectId, table.sourceElementId),
    index("sd_relationships_project_target_idx").on(table.projectId, table.targetElementId),
  ],
);

export const sdDeploymentNodes = sqliteTable(
  "sd_deployment_nodes",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    parentNodeId: text("parent_node_id").references((): AnySQLiteColumn => sdDeploymentNodes.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    nodeKind: text("node_kind").notNull().default("cluster"),
    environment: text("environment").notNull().default("production"),
    technology: text("technology").notNull().default(""),
    trustBoundaryId: text("trust_boundary_id").references(() => sdTrustBoundaries.id, { onDelete: "set null" }),
    notes: text("notes").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_deployment_nodes_project_key_uq").on(table.projectId, table.key),
    index("sd_deployment_nodes_project_parent_idx").on(table.projectId, table.parentNodeId),
  ],
);

export const sdDeploymentPlacements = sqliteTable(
  "sd_deployment_placements",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    deploymentNodeId: text("deployment_node_id")
      .notNull()
      .references(() => sdDeploymentNodes.id, { onDelete: "cascade" }),
    elementId: text("element_id")
      .notNull()
      .references(() => sdElements.id, { onDelete: "cascade" }),
    replicas: integer("replicas").notNull().default(1),
    scalingMode: text("scaling_mode").notNull().default("fixed"),
    redundancyNote: text("redundancy_note").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_deployment_placements_node_element_uq").on(table.deploymentNodeId, table.elementId),
    index("sd_deployment_placements_project_element_idx").on(table.projectId, table.elementId),
  ],
);

export const sdRuntimeFlows = sqliteTable(
  "sd_runtime_flows",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    boundedContextId: text("bounded_context_id").references(() => sdBoundedContexts.id, { onDelete: "set null" }),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_runtime_flows_project_key_uq").on(table.projectId, table.key),
    index("sd_runtime_flows_project_idx").on(table.projectId),
  ],
);

export const sdRuntimeFlowSteps = sqliteTable(
  "sd_runtime_flow_steps",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    flowId: text("flow_id")
      .notNull()
      .references(() => sdRuntimeFlows.id, { onDelete: "cascade" }),
    stepOrder: integer("step_order").notNull(),
    stepLabel: text("step_label").notNull().default(""),
    stepType: text("step_type").notNull().default("sequential"),
    sourceElementId: text("source_element_id")
      .notNull()
      .references(() => sdElements.id, { onDelete: "cascade" }),
    targetElementId: text("target_element_id")
      .notNull()
      .references(() => sdElements.id, { onDelete: "cascade" }),
    relationshipId: text("relationship_id").references(() => sdRelationships.id, { onDelete: "set null" }),
    description: text("description").notNull(),
    conditionLabel: text("condition_label").notNull().default(""),
    payloadSummary: text("payload_summary").notNull().default(""),
    failureModeNote: text("failure_mode_note").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("sd_runtime_flow_steps_flow_order_idx").on(table.flowId, table.stepOrder),
    index("sd_runtime_flow_steps_project_idx").on(table.projectId),
  ],
);

export const sdViews = sqliteTable(
  "sd_views",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    viewType: text("view_type").notNull().default("container"),
    scopeElementId: text("scope_element_id").references(() => sdElements.id, { onDelete: "set null" }),
    boundedContextId: text("bounded_context_id").references(() => sdBoundedContexts.id, { onDelete: "set null" }),
    flowId: text("flow_id").references(() => sdRuntimeFlows.id, { onDelete: "set null" }),
    density: text("density").notNull().default("auto"),
    activePerspective: text("active_perspective").notNull().default("none"),
    isGridVisible: integer("is_grid_visible", { mode: "boolean" }).notNull().default(true),
    isSnapToGrid: integer("is_snap_to_grid", { mode: "boolean" }).notNull().default(true),
    viewportX: real("viewport_x").notNull().default(0),
    viewportY: real("viewport_y").notNull().default(0),
    viewportZoom: real("viewport_zoom").notNull().default(0.9),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_views_project_key_uq").on(table.projectId, table.key),
    index("sd_views_project_idx").on(table.projectId),
  ],
);

export const sdViewNodes = sqliteTable(
  "sd_view_nodes",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    viewId: text("view_id")
      .notNull()
      .references(() => sdViews.id, { onDelete: "cascade" }),
    targetKind: text("target_kind").notNull().default("element"),
    elementId: text("element_id").references(() => sdElements.id, { onDelete: "cascade" }),
    deploymentNodeId: text("deployment_node_id").references(() => sdDeploymentNodes.id, { onDelete: "cascade" }),
    x: real("x").notNull().default(0),
    y: real("y").notNull().default(0),
    width: real("width"),
    height: real("height"),
    isCollapsed: integer("is_collapsed", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("sd_view_nodes_view_idx").on(table.viewId),
    uniqueIndex("sd_view_nodes_view_element_uq").on(table.viewId, table.elementId),
    uniqueIndex("sd_view_nodes_view_deployment_uq").on(table.viewId, table.deploymentNodeId),
  ],
);

export const sdViewFrames = sqliteTable(
  "sd_view_frames",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    viewId: text("view_id")
      .notNull()
      .references(() => sdViews.id, { onDelete: "cascade" }),
    frameKind: text("frame_kind").notNull().default("bounded_context"),
    boundedContextId: text("bounded_context_id").references(() => sdBoundedContexts.id, { onDelete: "set null" }),
    trustBoundaryId: text("trust_boundary_id").references(() => sdTrustBoundaries.id, { onDelete: "set null" }),
    label: text("label").notNull(),
    colorToken: text("color_token").notNull().default("blue"),
    x: real("x").notNull().default(0),
    y: real("y").notNull().default(0),
    width: real("width").notNull().default(360),
    height: real("height").notNull().default(260),
    isCollapsed: integer("is_collapsed", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("sd_view_frames_view_idx").on(table.viewId)],
);

export const sdViewNotes = sqliteTable(
  "sd_view_notes",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    viewId: text("view_id")
      .notNull()
      .references(() => sdViews.id, { onDelete: "cascade" }),
    text: text("text").notNull().default(""),
    colorToken: text("color_token").notNull().default("amber"),
    x: real("x").notNull().default(0),
    y: real("y").notNull().default(0),
    width: real("width").notNull().default(220),
    height: real("height").notNull().default(110),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("sd_view_notes_view_idx").on(table.viewId)],
);

export const sdNfrs = sqliteTable(
  "sd_nfrs",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    category: text("category").notNull(),
    title: text("title").notNull(),
    targetMetric: text("target_metric").notNull(),
    priority: text("priority").notNull().default("must"),
    rationale: text("rationale").notNull().default(""),
    verificationApproach: text("verification_approach").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_nfrs_project_key_uq").on(table.projectId, table.key),
    index("sd_nfrs_project_idx").on(table.projectId),
  ],
);

export const sdNfrElements = sqliteTable(
  "sd_nfr_elements",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    nfrId: text("nfr_id")
      .notNull()
      .references(() => sdNfrs.id, { onDelete: "cascade" }),
    elementId: text("element_id")
      .notNull()
      .references(() => sdElements.id, { onDelete: "cascade" }),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_nfr_elements_uq").on(table.nfrId, table.elementId),
    index("sd_nfr_elements_element_idx").on(table.elementId),
  ],
);

export const sdCapacityEstimates = sqliteTable(
  "sd_capacity_estimates",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    workloadModel: text("workload_model").notNull().default("user_traffic"),
    inputsJson: text("inputs_json").notNull().default("{}"),
    computedMetricsJson: text("computed_metrics_json").notNull().default("{}"),
    dau: integer("dau").notNull().default(0),
    requestsPerUserPerDay: real("requests_per_user_per_day").notNull().default(1),
    readWriteRatio: text("read_write_ratio").notNull().default("10:1"),
    peakMultiplier: real("peak_multiplier").notNull().default(3),
    avgRequestKb: real("avg_request_kb").notNull().default(2),
    avgResponseKb: real("avg_response_kb").notNull().default(10),
    avgRecordKb: real("avg_record_kb").notNull().default(4),
    retentionYears: real("retention_years").notNull().default(5),
    cacheHotRatio: real("cache_hot_ratio").notNull().default(0.2),
    computedAvgRps: real("computed_avg_rps").notNull().default(0),
    computedPeakRps: real("computed_peak_rps").notNull().default(0),
    computedIngressMbps: real("computed_ingress_mbps").notNull().default(0),
    computedEgressMbps: real("computed_egress_mbps").notNull().default(0),
    computedDailyStorageGb: real("computed_daily_storage_gb").notNull().default(0),
    computedTotalStorageGb: real("computed_total_storage_gb").notNull().default(0),
    computedCacheGb: real("computed_cache_gb").notNull().default(0),
    notes: text("notes").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_capacity_estimates_project_key_uq").on(table.projectId, table.key),
    index("sd_capacity_estimates_project_idx").on(table.projectId),
  ],
);

export const sdAdrs = sqliteTable(
  "sd_adrs",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    adrNumber: integer("adr_number").notNull(),
    title: text("title").notNull(),
    status: text("status").notNull().default("proposed"),
    context: text("context").notNull().default(""),
    decision: text("decision").notNull().default(""),
    consequences: text("consequences").notNull().default(""),
    supersededByAdrId: text("superseded_by_adr_id").references((): AnySQLiteColumn => sdAdrs.id, {
      onDelete: "set null",
    }),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_adrs_project_number_uq").on(table.projectId, table.adrNumber),
    index("sd_adrs_project_idx").on(table.projectId),
  ],
);

export const sdAdrElements = sqliteTable(
  "sd_adr_elements",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    adrId: text("adr_id")
      .notNull()
      .references(() => sdAdrs.id, { onDelete: "cascade" }),
    elementId: text("element_id")
      .notNull()
      .references(() => sdElements.id, { onDelete: "cascade" }),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_adr_elements_uq").on(table.adrId, table.elementId),
    index("sd_adr_elements_element_idx").on(table.elementId),
  ],
);

export const sdSnapshots = sqliteTable(
  "sd_snapshots",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    label: text("label").notNull(),
    author: text("author").notNull().default("user"),
    documentJson: text("document_json").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("sd_snapshots_project_created_idx").on(table.projectId, desc(table.createdAt))],
);

export const sdConversations = sqliteTable(
  "sd_conversations",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    gatewaySessionId: text("gateway_session_id"),
    harnessSessionId: text("harness_session_id"),
    agentId: text("agent_id"),
    agentLabel: text("agent_label"),
    title: text("title").notNull().default("New Chat"),
    defaultScope: text("default_scope").notNull().default("active_view"),
    status: text("status").notNull().default("draft"),
    isArchived: integer("is_archived", { mode: "boolean" }).notNull().default(false),
    lastActivityAt: text("last_activity_at").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("sd_conversations_project_activity_idx").on(table.projectId, table.isArchived, desc(table.lastActivityAt)),
    uniqueIndex("sd_conversations_gateway_session_uq").on(table.gatewaySessionId),
    index("sd_conversations_harness_session_idx").on(table.projectId, table.harnessSessionId),
  ],
);

export const sdProposals = sqliteTable(
  "sd_proposals",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").references(() => sdConversations.id, { onDelete: "set null" }),
    sessionId: text("session_id"),
    title: text("title").notNull(),
    rationale: text("rationale").notNull().default(""),
    source: text("source").notNull().default("mcp_agent"),
    baseRevision: integer("base_revision").notNull(),
    status: text("status").notNull().default("pending"),
    operationsJson: text("operations_json").notNull(),
    validationJson: text("validation_json").notNull(),
    blastRadiusJson: text("blast_radius_json").notNull(),
    appliedRevision: integer("applied_revision"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("sd_proposals_project_status_idx").on(table.projectId, table.status, desc(table.createdAt))],
);

export const sdDiagnosticWaivers = sqliteTable(
  "sd_diagnostic_waivers",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    rationale: text("rationale").notNull(),
    adrId: text("adr_id").references(() => sdAdrs.id, { onDelete: "set null" }),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_diagnostic_waivers_uq").on(table.projectId, table.code, table.entityType, table.entityId),
    index("sd_diagnostic_waivers_project_idx").on(table.projectId),
  ],
);

export const sdCanvasShares = sqliteTable(
  "sd_canvas_shares",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => sdProjects.id, { onDelete: "cascade" }),
    defaultViewId: text("default_view_id").references(() => sdViews.id, { onDelete: "set null" }),
    label: text("label"),
    tokenHash: text("token_hash").notNull(),
    tokenValue: text("token_value"),
    passwordHash: text("password_hash"),
    createdBy: text("created_by").notNull().default("api-key"),
    expiresAt: text("expires_at"),
    revokedAt: text("revoked_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_canvas_shares_token_hash_uq").on(table.tokenHash),
    index("sd_canvas_shares_project_created_idx").on(table.projectId, desc(table.createdAt)),
  ],
);

export const sdCanvasShareSessions = sqliteTable(
  "sd_canvas_share_sessions",
  {
    id: text("id").primaryKey(),
    shareId: text("share_id")
      .notNull()
      .references(() => sdCanvasShares.id, { onDelete: "cascade" }),
    sessionTokenHash: text("session_token_hash").notNull(),
    expiresAt: text("expires_at").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sd_canvas_share_sessions_token_hash_uq").on(table.sessionTokenHash),
    index("sd_canvas_share_sessions_share_idx").on(table.shareId),
    index("sd_canvas_share_sessions_expires_idx").on(table.expiresAt),
  ],
);
