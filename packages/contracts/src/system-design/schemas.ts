import { z } from "zod";
import {
  CAPACITY_WORKLOAD_MODEL_VALUES,
  COMMUNICATION_MODE_VALUES,
  DATA_CLASSIFICATION_VALUES,
  DEPLOYMENT_NODE_KIND_VALUES,
  DIAGNOSTIC_CODE_VALUES,
  ELEMENT_KIND_VALUES,
  ELEMENT_SUBTYPE_VALUES,
  NFR_CATEGORY_VALUES,
  SCALING_MODE_VALUES,
  SECURITY_TIER_VALUES,
  SYSTEM_PROFILE_VALUES,
} from "./types.js";

export const SD_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const SD_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export const projectIdSchema = z.string().regex(SD_ID_RE, "Invalid project ID");
export const entityKeySchema = z.string().regex(SD_KEY_RE, "Invalid canonical key (lowercase alphanumeric, _, -)");

export const systemProfileSchema = z.enum(SYSTEM_PROFILE_VALUES);
export const securityTierSchema = z.enum(SECURITY_TIER_VALUES);
export const elementKindSchema = z.enum(ELEMENT_KIND_VALUES);
export const elementSubtypeSchema = z.enum(ELEMENT_SUBTYPE_VALUES);
export const criticalitySchema = z.enum(["critical", "high", "medium", "low"]);
export const communicationModeSchema = z.enum(COMMUNICATION_MODE_VALUES);
export const dataClassificationSchema = z.enum(DATA_CLASSIFICATION_VALUES);
export const deploymentNodeKindSchema = z.enum(DEPLOYMENT_NODE_KIND_VALUES);
export const scalingModeSchema = z.enum(SCALING_MODE_VALUES);
export const flowStepTypeSchema = z.enum(["sequential", "branch", "parallel", "async"]);
export const viewTypeSchema = z.enum(["context", "container", "component", "deployment", "flow", "custom"]);
export const viewDensitySchema = z.enum(["auto", "full", "compact", "minimal"]);
export const nfrCategorySchema = z.enum(NFR_CATEGORY_VALUES);
export const capacityWorkloadModelSchema = z.enum(CAPACITY_WORKLOAD_MODEL_VALUES);
export const diagnosticCodeSchema = z.enum(DIAGNOSTIC_CODE_VALUES);
export const diagnosticEntityTypeSchema = z.enum(["element", "relationship", "flow", "adr", "deployment_node"]);
export const nfrPrioritySchema = z.enum(["must", "should", "could"]);
export const adrStatusSchema = z.enum(["proposed", "accepted", "deprecated", "superseded"]);
export const conversationScopeSchema = z.enum(["selected_element", "active_view", "bounded_context", "project_summary"]);
export const conversationStatusSchema = z.enum(["draft", "active", "idle", "ended", "error"]);
export const proposalSourceSchema = z.enum(["mcp_agent", "fenced_fallback", "import"]);
export const exportFormatSchema = z.enum(["sdsl", "mermaid", "markdown", "json", "drawio"]);
export const importFormatSchema = z.enum(["sdsl", "mermaid", "json"]);

export const createProjectSchema = z.object({
  id: projectIdSchema.optional(),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(4000).optional().default(""),
  profiles: z.array(systemProfileSchema).max(10).optional().default([]),
});

export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().max(4000).optional(),
    profiles: z.array(systemProfileSchema).max(10).optional(),
  })
  .refine((v) => v.name !== undefined || v.description !== undefined || v.profiles !== undefined, {
    message: "At least one field must be provided",
  });

export const duplicateProjectSchema = z.object({
  id: projectIdSchema.optional(),
  name: z.string().trim().min(1).max(120),
});

export const flowStepInputSchema = z.object({
  stepOrder: z.number().int().min(1).optional(),
  stepLabel: z.string().max(24).optional(),
  stepType: flowStepTypeSchema.optional(),
  sourceKeyOrId: z.string().min(1).max(128),
  targetKeyOrId: z.string().min(1).max(128),
  relationshipKeyOrId: z.string().min(1).max(128).nullable().optional(),
  description: z.string().trim().min(1).max(500),
  conditionLabel: z.string().max(200).optional(),
  payloadSummary: z.string().max(500).optional(),
  failureModeNote: z.string().max(500).optional(),
});

export const mutationOpSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("create_bounded_context"),
    key: entityKeySchema,
    name: z.string().trim().min(1).max(120),
    description: z.string().max(2000).optional(),
    owner: z.string().max(120).optional(),
    colorToken: z.string().max(32).optional(),
  }),
  z.object({
    op: z.literal("update_bounded_context"),
    keyOrId: z.string().min(1).max(128),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().max(2000).optional(),
    owner: z.string().max(120).optional(),
    colorToken: z.string().max(32).optional(),
  }),
  z.object({ op: z.literal("delete_bounded_context"), keyOrId: z.string().min(1).max(128) }),
  z.object({
    op: z.literal("create_trust_boundary"),
    key: entityKeySchema,
    name: z.string().trim().min(1).max(120),
    securityTier: securityTierSchema,
    description: z.string().max(2000).optional(),
    colorToken: z.string().max(32).optional(),
  }),
  z.object({
    op: z.literal("update_trust_boundary"),
    keyOrId: z.string().min(1).max(128),
    name: z.string().trim().min(1).max(120).optional(),
    securityTier: securityTierSchema.optional(),
    description: z.string().max(2000).optional(),
    colorToken: z.string().max(32).optional(),
  }),
  z.object({ op: z.literal("delete_trust_boundary"), keyOrId: z.string().min(1).max(128) }),
  z.object({
    op: z.literal("create_element"),
    key: entityKeySchema,
    name: z.string().trim().min(1).max(120),
    kind: elementKindSchema,
    subtype: elementSubtypeSchema.optional(),
    customStereotype: z.string().trim().max(64).optional(),
    parentKeyOrId: z.string().min(1).max(128).nullable().optional(),
    boundedContextKeyOrId: z.string().min(1).max(128).nullable().optional(),
    trustBoundaryKeyOrId: z.string().min(1).max(128).nullable().optional(),
    technology: z.string().max(200).optional(),
    responsibility: z.string().max(1000).optional(),
    owner: z.string().max(120).optional(),
    criticality: criticalitySchema.optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    notes: z.string().max(8000).optional(),
  }),
  z.object({
    op: z.literal("update_element"),
    keyOrId: z.string().min(1).max(128),
    name: z.string().trim().min(1).max(120).optional(),
    kind: elementKindSchema.optional(),
    subtype: elementSubtypeSchema.optional(),
    customStereotype: z.string().trim().max(64).optional(),
    parentKeyOrId: z.string().min(1).max(128).nullable().optional(),
    boundedContextKeyOrId: z.string().min(1).max(128).nullable().optional(),
    trustBoundaryKeyOrId: z.string().min(1).max(128).nullable().optional(),
    technology: z.string().max(200).optional(),
    responsibility: z.string().max(1000).optional(),
    owner: z.string().max(120).optional(),
    criticality: criticalitySchema.optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    notes: z.string().max(8000).optional(),
  }),
  z.object({ op: z.literal("delete_element"), keyOrId: z.string().min(1).max(128) }),
  z.object({
    op: z.literal("create_relationship"),
    key: entityKeySchema,
    sourceKeyOrId: z.string().min(1).max(128),
    targetKeyOrId: z.string().min(1).max(128),
    label: z.string().trim().min(1).max(200),
    communicationMode: communicationModeSchema.optional(),
    protocol: z.string().max(120).optional(),
    authMechanism: z.string().max(120).optional(),
    encryptionNote: z.string().max(120).optional(),
    dataClassification: dataClassificationSchema.optional(),
    latencyBudgetMs: z.number().int().min(0).max(3_600_000).nullable().optional(),
    throughputNote: z.string().max(120).optional(),
    notes: z.string().max(4000).optional(),
  }),
  z.object({
    op: z.literal("update_relationship"),
    keyOrId: z.string().min(1).max(128),
    label: z.string().trim().min(1).max(200).optional(),
    communicationMode: communicationModeSchema.optional(),
    protocol: z.string().max(120).optional(),
    authMechanism: z.string().max(120).optional(),
    encryptionNote: z.string().max(120).optional(),
    dataClassification: dataClassificationSchema.optional(),
    latencyBudgetMs: z.number().int().min(0).max(3_600_000).nullable().optional(),
    throughputNote: z.string().max(120).optional(),
    notes: z.string().max(4000).optional(),
  }),
  z.object({ op: z.literal("delete_relationship"), keyOrId: z.string().min(1).max(128) }),
  z.object({
    op: z.literal("create_deployment_node"),
    key: entityKeySchema,
    name: z.string().trim().min(1).max(120),
    nodeKind: deploymentNodeKindSchema,
    environment: z.string().max(64).optional(),
    parentNodeKeyOrId: z.string().min(1).max(128).nullable().optional(),
    technology: z.string().max(200).optional(),
    trustBoundaryKeyOrId: z.string().min(1).max(128).nullable().optional(),
    notes: z.string().max(4000).optional(),
  }),
  z.object({
    op: z.literal("update_deployment_node"),
    keyOrId: z.string().min(1).max(128),
    name: z.string().trim().min(1).max(120).optional(),
    nodeKind: deploymentNodeKindSchema.optional(),
    environment: z.string().max(64).optional(),
    parentNodeKeyOrId: z.string().min(1).max(128).nullable().optional(),
    technology: z.string().max(200).optional(),
    trustBoundaryKeyOrId: z.string().min(1).max(128).nullable().optional(),
    notes: z.string().max(4000).optional(),
  }),
  z.object({ op: z.literal("delete_deployment_node"), keyOrId: z.string().min(1).max(128) }),
  z.object({
    op: z.literal("upsert_deployment_placement"),
    deploymentNodeKeyOrId: z.string().min(1).max(128),
    elementKeyOrId: z.string().min(1).max(128),
    replicas: z.number().int().min(0).max(100_000).optional(),
    scalingMode: scalingModeSchema.optional(),
    redundancyNote: z.string().max(500).optional(),
  }),
  z.object({
    op: z.literal("delete_deployment_placement"),
    deploymentNodeKeyOrId: z.string().min(1).max(128),
    elementKeyOrId: z.string().min(1).max(128),
  }),
  z.object({
    op: z.literal("create_flow"),
    key: entityKeySchema,
    name: z.string().trim().min(1).max(140),
    description: z.string().max(2000).optional(),
    boundedContextKeyOrId: z.string().min(1).max(128).nullable().optional(),
    steps: z.array(flowStepInputSchema).max(200).optional(),
  }),
  z.object({
    op: z.literal("update_flow"),
    keyOrId: z.string().min(1).max(128),
    name: z.string().trim().min(1).max(140).optional(),
    description: z.string().max(2000).optional(),
    boundedContextKeyOrId: z.string().min(1).max(128).nullable().optional(),
  }),
  z.object({
    op: z.literal("replace_flow_steps"),
    flowKeyOrId: z.string().min(1).max(128),
    steps: z.array(flowStepInputSchema).max(200),
  }),
  z.object({ op: z.literal("delete_flow"), keyOrId: z.string().min(1).max(128) }),
  z.object({
    op: z.literal("create_view"),
    key: entityKeySchema,
    name: z.string().trim().min(1).max(140),
    viewType: viewTypeSchema,
    scopeElementKeyOrId: z.string().min(1).max(128).nullable().optional(),
    boundedContextKeyOrId: z.string().min(1).max(128).nullable().optional(),
    flowKeyOrId: z.string().min(1).max(128).nullable().optional(),
    includeElementKeys: z.array(z.string().min(1).max(128)).max(500).optional(),
    includeDeploymentNodeKeys: z.array(z.string().min(1).max(128)).max(500).optional(),
  }),
  z.object({
    op: z.literal("update_view"),
    keyOrId: z.string().min(1).max(128),
    name: z.string().trim().min(1).max(140).optional(),
    scopeElementKeyOrId: z.string().min(1).max(128).nullable().optional(),
    boundedContextKeyOrId: z.string().min(1).max(128).nullable().optional(),
    flowKeyOrId: z.string().min(1).max(128).nullable().optional(),
    density: viewDensitySchema.optional(),
    activePerspective: z.string().max(64).optional(),
    includeElementKeys: z.array(z.string().min(1).max(128)).max(500).optional(),
    removeElementKeys: z.array(z.string().min(1).max(128)).max(500).optional(),
    includeDeploymentNodeKeys: z.array(z.string().min(1).max(128)).max(500).optional(),
    removeDeploymentNodeKeys: z.array(z.string().min(1).max(128)).max(500).optional(),
  }),
  z.object({ op: z.literal("delete_view"), keyOrId: z.string().min(1).max(128) }),
  z.object({
    op: z.literal("create_nfr"),
    key: entityKeySchema,
    category: nfrCategorySchema,
    title: z.string().trim().min(1).max(160),
    targetMetric: z.string().trim().min(1).max(200),
    priority: nfrPrioritySchema.optional(),
    rationale: z.string().max(2000).optional(),
    verificationApproach: z.string().max(2000).optional(),
    linkedElementKeys: z.array(z.string().min(1).max(128)).max(200).optional(),
  }),
  z.object({
    op: z.literal("update_nfr"),
    keyOrId: z.string().min(1).max(128),
    category: nfrCategorySchema.optional(),
    title: z.string().trim().min(1).max(160).optional(),
    targetMetric: z.string().trim().min(1).max(200).optional(),
    priority: nfrPrioritySchema.optional(),
    rationale: z.string().max(2000).optional(),
    verificationApproach: z.string().max(2000).optional(),
    linkedElementKeys: z.array(z.string().min(1).max(128)).max(200).optional(),
  }),
  z.object({ op: z.literal("delete_nfr"), keyOrId: z.string().min(1).max(128) }),
  z.object({
    op: z.literal("upsert_capacity_estimate"),
    key: entityKeySchema,
    name: z.string().trim().min(1).max(140),
    workloadModel: capacityWorkloadModelSchema.optional(),
    inputs: z.record(z.string().max(64), z.union([z.number().finite(), z.string().max(64)])).optional(),
    dau: z.number().int().min(0).max(10_000_000_000).optional(),
    requestsPerUserPerDay: z.number().min(0).max(1_000_000).optional(),
    readWriteRatio: z.string().max(32).optional(),
    peakMultiplier: z.number().min(1).max(1000).optional(),
    avgRequestKb: z.number().min(0).max(1_000_000).optional(),
    avgResponseKb: z.number().min(0).max(1_000_000).optional(),
    avgRecordKb: z.number().min(0).max(1_000_000).optional(),
    retentionYears: z.number().min(0).max(100).optional(),
    cacheHotRatio: z.number().min(0).max(1).optional(),
    notes: z.string().max(4000).optional(),
  }),
  z.object({ op: z.literal("delete_capacity_estimate"), keyOrId: z.string().min(1).max(128) }),
  z.object({
    op: z.literal("create_adr"),
    adrNumber: z.number().int().min(1).max(100_000).optional(),
    title: z.string().trim().min(1).max(180),
    status: adrStatusSchema.optional(),
    context: z.string().max(8000).optional(),
    decision: z.string().max(8000).optional(),
    consequences: z.string().max(8000).optional(),
    supersededByAdrNumber: z.number().int().min(1).nullable().optional(),
    linkedElementKeys: z.array(z.string().min(1).max(128)).max(200).optional(),
  }),
  z.object({
    op: z.literal("update_adr"),
    idOrNumber: z.union([z.string().min(1).max(128), z.number().int().min(1)]),
    title: z.string().trim().min(1).max(180).optional(),
    status: adrStatusSchema.optional(),
    context: z.string().max(8000).optional(),
    decision: z.string().max(8000).optional(),
    consequences: z.string().max(8000).optional(),
    supersededByAdrNumber: z.number().int().min(1).nullable().optional(),
    linkedElementKeys: z.array(z.string().min(1).max(128)).max(200).optional(),
  }),
  z.object({
    op: z.literal("delete_adr"),
    idOrNumber: z.union([z.string().min(1).max(128), z.number().int().min(1)]),
  }),
  z.object({
    op: z.literal("update_project_profiles"),
    profiles: z.array(systemProfileSchema).max(10),
  }),
  z.object({
    op: z.literal("upsert_diagnostic_waiver"),
    code: diagnosticCodeSchema,
    entityType: diagnosticEntityTypeSchema,
    entityKeyOrId: z.string().min(1).max(128),
    rationale: z.string().trim().min(1).max(2000),
    adrIdOrNumber: z.union([z.string().min(1).max(128), z.number().int().min(1)]).nullable().optional(),
  }),
  z.object({
    op: z.literal("delete_diagnostic_waiver"),
    code: diagnosticCodeSchema,
    entityType: diagnosticEntityTypeSchema,
    entityKeyOrId: z.string().min(1).max(128),
  }),
]);

export const batchApplySchema = z.object({
  expectedRevision: z.number().int().min(1),
  operations: z.array(mutationOpSchema).min(1).max(2000),
  confirmDestructive: z.boolean().optional().default(false),
});

export const impactPreviewSchema = z.object({
  operations: z.array(mutationOpSchema).min(1).max(2000),
});

export const createViewSchema = z.object({
  key: entityKeySchema.optional(),
  name: z.string().trim().min(1).max(140),
  viewType: viewTypeSchema.default("container"),
  scopeElementId: z.string().min(1).max(128).nullable().optional(),
  boundedContextId: z.string().min(1).max(128).nullable().optional(),
  flowId: z.string().min(1).max(128).nullable().optional(),
  includeElementIds: z.array(z.string().min(1).max(128)).max(500).optional(),
  includeDeploymentNodeIds: z.array(z.string().min(1).max(128)).max(500).optional(),
});

export const saveViewSchema = z.object({
  name: z.string().trim().min(1).max(140).optional(),
  scopeElementId: z.string().min(1).max(128).nullable().optional(),
  boundedContextId: z.string().min(1).max(128).nullable().optional(),
  flowId: z.string().min(1).max(128).nullable().optional(),
  density: viewDensitySchema.optional(),
  activePerspective: z.string().max(64).optional(),
  isGridVisible: z.boolean().optional(),
  isSnapToGrid: z.boolean().optional(),
  viewport: z
    .object({
      x: z.number().finite(),
      y: z.number().finite(),
      zoom: z.number().finite().min(0.05).max(5),
    })
    .optional(),
  nodes: z
    .array(
      z.object({
        id: z.string().min(1).max(128).optional(),
        targetKind: z.enum(["element", "deployment_node"]).default("element"),
        elementId: z.string().min(1).max(128).nullable().optional(),
        deploymentNodeId: z.string().min(1).max(128).nullable().optional(),
        x: z.number().finite(),
        y: z.number().finite(),
        width: z.number().finite().nullable().optional(),
        height: z.number().finite().nullable().optional(),
        isCollapsed: z.boolean().optional().default(false),
      }),
    )
    .max(2000)
    .optional(),
  frames: z
    .array(
      z.object({
        id: z.string().min(1).max(128).optional(),
        frameKind: z.enum(["bounded_context", "trust_boundary", "custom"]).default("bounded_context"),
        boundedContextId: z.string().min(1).max(128).nullable().optional(),
        trustBoundaryId: z.string().min(1).max(128).nullable().optional(),
        label: z.string().trim().min(1).max(140),
        colorToken: z.string().max(32).default("blue"),
        x: z.number().finite(),
        y: z.number().finite(),
        width: z.number().finite().min(80),
        height: z.number().finite().min(60),
        isCollapsed: z.boolean().optional().default(false),
      }),
    )
    .max(500)
    .optional(),
  notes: z
    .array(
      z.object({
        id: z.string().min(1).max(128).optional(),
        text: z.string().max(4000),
        colorToken: z.string().max(32).default("amber"),
        x: z.number().finite(),
        y: z.number().finite(),
        width: z.number().finite().min(80),
        height: z.number().finite().min(50),
      }),
    )
    .max(500)
    .optional(),
});

export const duplicateViewSchema = z.object({
  name: z.string().trim().min(1).max(140),
});

export const createSnapshotSchema = z.object({
  label: z.string().trim().min(1).max(140),
  author: z.enum(["user", "agent"]).optional().default("user"),
});

export const restoreSnapshotSchema = z.object({
  confirm: z.boolean(),
});

export const stageProposalSchema = z.object({
  title: z.string().trim().min(1).max(160),
  rationale: z.string().max(4000).optional().default(""),
  conversationId: z.string().max(128).nullable().optional(),
  sessionId: z.string().max(128).nullable().optional(),
  source: proposalSourceSchema.optional().default("mcp_agent"),
  operations: z.array(mutationOpSchema).min(1).max(2000),
});

export const applyProposalSchema = z.object({
  expectedRevision: z.number().int().min(1).optional(),
  selectedIndices: z.array(z.number().int().min(0)).optional(),
  confirmDestructive: z.boolean().optional().default(false),
});

export const rejectProposalSchema = z.object({
  reason: z.string().max(1000).optional(),
});

export const importPreviewSchema = z.object({
  format: importFormatSchema,
  content: z.string().min(1).max(20 * 1024 * 1024),
});

export const importApplySchema = z.object({
  format: importFormatSchema,
  content: z.string().min(1).max(20 * 1024 * 1024),
  mode: z.enum(["merge", "replace"]).default("merge"),
  scopedViewId: z.string().min(1).max(128).nullable().optional(),
  expectedRevision: z.number().int().min(1),
  confirmDestructive: z.boolean().optional().default(false),
});

export const archivePreviewSchema = z.object({
  content: z.string(),
  nameOverride: z.string().trim().max(120).optional(),
});

export const archiveStandaloneImportSchema = z.object({
  content: z.string(),
  name: z.string().trim().min(1).max(120).optional(),
  id: projectIdSchema.optional(),
});

export const archiveInPlaceImportSchema = z.object({
  content: z.string(),
  mode: z.enum(["merge", "replace"]).default("merge"),
  expectedRevision: z.number().int().min(1),
  confirmDestructive: z.boolean().optional().default(false),
  scopedViewId: z.string().min(1).max(128).nullable().optional(),
});

export const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  defaultScope: conversationScopeSchema.optional(),
  agentId: z.string().max(128).nullable().optional(),
  agentLabel: z.string().max(128).nullable().optional(),
  gatewaySessionId: z.string().max(128).nullable().optional(),
  harnessSessionId: z.string().max(128).nullable().optional(),
});

export const updateConversationSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  defaultScope: conversationScopeSchema.optional(),
  agentId: z.string().max(128).nullable().optional(),
  agentLabel: z.string().max(128).nullable().optional(),
  gatewaySessionId: z.string().max(128).nullable().optional(),
  harnessSessionId: z.string().max(128).nullable().optional(),
  status: conversationStatusSchema.optional(),
  isArchived: z.boolean().optional(),
});
