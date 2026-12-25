import { z } from "zod";
import {
  CARDINALITIES,
  CONVERSATION_SCOPES,
  CONVERSATION_STATUSES,
  DENSITY_MODES,
  DOMAIN_COLOR_TOKENS,
  ERD_ID_RE,
  MAX_ERD_ARCHIVE_BYTES,
  PROPOSAL_SOURCES,
  REFERENTIAL_ACTIONS,
  SUB_DIAGRAM_MODES,
} from "./types.js";

export const ERD_MAX_PAYLOAD_BYTES = MAX_ERD_ARCHIVE_BYTES; // 20 MiB safety cap

const idSchema = z.string().regex(ERD_ID_RE, "Invalid identifier format");
const entityIdSchema = z.string().trim().min(1).max(128);
const trimmedName = (max = 120) => z.string().trim().min(1).max(max);
const namespaceNameSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/, "Namespace must be a valid identifier");
const colorTokenSchema = z.enum(DOMAIN_COLOR_TOKENS);
const cardinalitySchema = z.enum(CARDINALITIES);
const referentialActionSchema = z.enum(REFERENTIAL_ACTIONS);
const subDiagramModeSchema = z.enum(SUB_DIAGRAM_MODES);
const densityModeSchema = z.enum(DENSITY_MODES);

export const createErdProjectSchema = z.object({
  id: idSchema.optional(),
  name: trimmedName(120),
  description: z.string().max(1000).optional().default(""),
});

export const updateErdProjectSchema = z
  .object({
    name: trimmedName(120).optional(),
    description: z.string().max(1000).optional(),
  })
  .refine((v) => v.name !== undefined || v.description !== undefined, {
    message: "At least one field (name or description) must be provided",
  });

export const duplicateErdProjectSchema = z.object({
  id: idSchema.optional(),
  name: trimmedName(120),
});

export const confirmActionSchema = z
  .object({
    confirm: z.boolean().optional(),
  })
  .optional();

export const columnInputSchema = z
  .object({
    id: entityIdSchema.optional(),
    name: trimmedName(128),
    dataType: trimmedName(128),
    length: z.number().int().positive().max(10_000_000).nullable().optional(),
    precision: z.number().int().positive().max(1000).nullable().optional(),
    scale: z.number().int().min(0).max(1000).nullable().optional(),
    isPrimaryKey: z.boolean().optional(),
    pkOrder: z.number().int().positive().nullable().optional(),
    isNullable: z.boolean().optional(),
    isUnique: z.boolean().optional(),
    isAutoIncrement: z.boolean().optional(),
    defaultValue: z.string().max(500).nullable().optional(),
    note: z.string().max(4000).optional(),
    order: z.number().int().min(0).optional(),
  })
  .refine((c) => !(c.isPrimaryKey === true && c.isNullable === true), {
    message: "Primary key columns cannot be nullable",
  });

export const columnPatchSchema = z.object({
  name: trimmedName(128).optional(),
  dataType: trimmedName(128).optional(),
  length: z.number().int().positive().max(10_000_000).nullable().optional(),
  precision: z.number().int().positive().max(1000).nullable().optional(),
  scale: z.number().int().min(0).max(1000).nullable().optional(),
  isPrimaryKey: z.boolean().optional(),
  pkOrder: z.number().int().positive().nullable().optional(),
  isNullable: z.boolean().optional(),
  isUnique: z.boolean().optional(),
  isAutoIncrement: z.boolean().optional(),
  defaultValue: z.string().max(500).nullable().optional(),
  note: z.string().max(4000).optional(),
  order: z.number().int().min(0).optional(),
});

export const schemaMutationOpSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("create_namespace"),
    id: entityIdSchema.optional(),
    name: namespaceNameSchema,
    description: z.string().max(1000).optional(),
  }),
  z.object({
    op: z.literal("update_namespace"),
    id: entityIdSchema,
    name: namespaceNameSchema.optional(),
    description: z.string().max(1000).optional(),
  }),
  z.object({ op: z.literal("delete_namespace"), id: entityIdSchema }),
  z.object({
    op: z.literal("create_domain"),
    id: entityIdSchema.optional(),
    name: trimmedName(80),
    description: z.string().max(1000).optional(),
    colorToken: colorTokenSchema.optional(),
  }),
  z.object({
    op: z.literal("update_domain"),
    id: entityIdSchema,
    name: trimmedName(80).optional(),
    description: z.string().max(1000).optional(),
    colorToken: colorTokenSchema.optional(),
  }),
  z.object({ op: z.literal("delete_domain"), id: entityIdSchema }),
  z.object({
    op: z.literal("create_enum"),
    id: entityIdSchema.optional(),
    namespaceId: entityIdSchema.optional(),
    name: trimmedName(128),
    values: z.array(trimmedName(128)).min(1).max(500),
    note: z.string().max(4000).optional(),
  }),
  z.object({
    op: z.literal("update_enum"),
    id: entityIdSchema,
    namespaceId: entityIdSchema.optional(),
    name: trimmedName(128).optional(),
    values: z.array(trimmedName(128)).min(1).max(500).optional(),
    note: z.string().max(4000).optional(),
  }),
  z.object({ op: z.literal("delete_enum"), id: entityIdSchema }),
  z.object({
    op: z.literal("create_table"),
    id: entityIdSchema.optional(),
    namespaceId: entityIdSchema.optional(),
    domainId: entityIdSchema.nullable().optional(),
    name: trimmedName(128),
    note: z.string().max(4000).optional(),
    tags: z.array(trimmedName(64)).max(50).optional(),
    columns: z.array(columnInputSchema).max(500).optional(),
  }),
  z.object({
    op: z.literal("update_table"),
    id: entityIdSchema,
    namespaceId: entityIdSchema.optional(),
    domainId: entityIdSchema.nullable().optional(),
    name: trimmedName(128).optional(),
    note: z.string().max(4000).optional(),
    tags: z.array(trimmedName(64)).max(50).optional(),
  }),
  z.object({ op: z.literal("delete_table"), id: entityIdSchema }),
  z.object({
    op: z.literal("add_column"),
    tableId: entityIdSchema,
    column: columnInputSchema,
  }),
  z.object({
    op: z.literal("update_column"),
    tableId: entityIdSchema,
    columnId: entityIdSchema,
    patch: columnPatchSchema,
  }),
  z.object({
    op: z.literal("reorder_columns"),
    tableId: entityIdSchema,
    columnIds: z.array(entityIdSchema).min(1),
  }),
  z.object({
    op: z.literal("delete_column"),
    tableId: entityIdSchema,
    columnId: entityIdSchema,
  }),
  z.object({
    op: z.literal("create_index"),
    tableId: entityIdSchema,
    id: entityIdSchema.optional(),
    name: trimmedName(128),
    columnIds: z.array(entityIdSchema).min(1).max(32),
    isUnique: z.boolean().optional(),
    filterNote: z.string().max(500).nullable().optional(),
    note: z.string().max(2000).optional(),
  }),
  z.object({
    op: z.literal("update_index"),
    tableId: entityIdSchema,
    indexId: entityIdSchema,
    name: trimmedName(128).optional(),
    columnIds: z.array(entityIdSchema).min(1).max(32).optional(),
    isUnique: z.boolean().optional(),
    filterNote: z.string().max(500).nullable().optional(),
    note: z.string().max(2000).optional(),
  }),
  z.object({
    op: z.literal("delete_index"),
    tableId: entityIdSchema,
    indexId: entityIdSchema,
  }),
  z.object({
    op: z.literal("create_constraint"),
    tableId: entityIdSchema,
    id: entityIdSchema.optional(),
    name: trimmedName(128),
    kind: z.enum(["unique", "check"]),
    columnIds: z.array(entityIdSchema).max(32).optional(),
    expression: z.string().max(2000).nullable().optional(),
    note: z.string().max(2000).optional(),
  }),
  z.object({
    op: z.literal("delete_constraint"),
    tableId: entityIdSchema,
    constraintId: entityIdSchema,
  }),
  z.object({
    op: z.literal("create_relationship"),
    id: entityIdSchema.optional(),
    name: z.string().trim().max(128).optional(),
    sourceTableId: entityIdSchema,
    sourceColumnIds: z.array(entityIdSchema).min(1).max(16),
    targetTableId: entityIdSchema,
    targetColumnIds: z.array(entityIdSchema).min(1).max(16),
    cardinality: cardinalitySchema.optional(),
    isIdentifying: z.boolean().optional(),
    onDelete: referentialActionSchema.optional(),
    onUpdate: referentialActionSchema.optional(),
    note: z.string().max(2000).optional(),
  }),
  z.object({
    op: z.literal("update_relationship"),
    id: entityIdSchema,
    name: z.string().trim().max(128).optional(),
    sourceColumnIds: z.array(entityIdSchema).min(1).max(16).optional(),
    targetColumnIds: z.array(entityIdSchema).min(1).max(16).optional(),
    cardinality: cardinalitySchema.optional(),
    isIdentifying: z.boolean().optional(),
    onDelete: referentialActionSchema.optional(),
    onUpdate: referentialActionSchema.optional(),
    note: z.string().max(2000).optional(),
  }),
  z.object({ op: z.literal("delete_relationship"), id: entityIdSchema }),
  z.object({
    op: z.literal("create_sub_diagram"),
    id: idSchema.optional(),
    name: trimmedName(120),
    description: z.string().max(1000).optional(),
    mode: subDiagramModeSchema.optional(),
    domainIds: z.array(entityIdSchema).optional(),
    tableIds: z.array(entityIdSchema).optional(),
  }),
  z.object({
    op: z.literal("update_sub_diagram"),
    id: idSchema,
    name: trimmedName(120).optional(),
    description: z.string().max(1000).optional(),
    domainIds: z.array(entityIdSchema).optional(),
    addTableIds: z.array(entityIdSchema).optional(),
    removeTableIds: z.array(entityIdSchema).optional(),
  }),
]);

export const impactPreviewSchema = z.object({
  operations: z.array(schemaMutationOpSchema).min(1).max(2000),
});

export const batchMutationSchema = z.object({
  expectedRevision: z.number().int().positive(),
  confirm: z.boolean().optional(),
  operations: z.array(schemaMutationOpSchema).min(1).max(2000),
});

export const createDiagramSchema = z.object({
  id: idSchema.optional(),
  name: trimmedName(120),
  description: z.string().max(1000).optional().default(""),
  mode: subDiagramModeSchema.optional().default("custom"),
  domainIds: z.array(entityIdSchema).optional().default([]),
  tableIds: z.array(entityIdSchema).optional().default([]),
});

const pointSchema = z.object({ x: z.number().finite(), y: z.number().finite() });

export const saveDiagramSchema = z.object({
  name: trimmedName(120),
  description: z.string().max(1000).default(""),
  mode: subDiagramModeSchema,
  domainIds: z.array(entityIdSchema).default([]),
  density: densityModeSchema.default("auto"),
  isGridVisible: z.boolean().default(true),
  isSnapToGrid: z.boolean().default(true),
  nodes: z
    .array(
      z.object({
        tableId: entityIdSchema,
        x: z.number().finite(),
        y: z.number().finite(),
        width: z.number().positive().max(2000).optional(),
        collapsed: z.boolean().optional(),
        pinned: z.boolean().optional(),
      }),
    )
    .max(5000),
  domainFrames: z
    .array(
      z.object({
        id: entityIdSchema,
        domainId: entityIdSchema.nullable().optional(),
        label: trimmedName(120),
        colorToken: colorTokenSchema,
        x: z.number().finite(),
        y: z.number().finite(),
        width: z.number().positive().max(20000),
        height: z.number().positive().max(20000),
        collapsed: z.boolean(),
      }),
    )
    .max(500)
    .default([]),
  notes: z
    .array(
      z.object({
        id: entityIdSchema,
        text: z.string().max(4000),
        colorToken: colorTokenSchema,
        x: z.number().finite(),
        y: z.number().finite(),
        width: z.number().positive().max(5000),
        height: z.number().positive().max(5000),
      }),
    )
    .max(500)
    .default([]),
  edgeWaypoints: z.record(z.string(), z.array(pointSchema).max(50)).default({}),
  viewport: z
    .object({
      x: z.number().finite(),
      y: z.number().finite(),
      zoom: z.number().positive().max(10),
    })
    .default({ x: 0, y: 0, zoom: 1 }),
});

export const duplicateDiagramSchema = z.object({
  name: trimmedName(120),
});

export const createSnapshotSchema = z
  .object({
    name: trimmedName(120).optional(),
    label: trimmedName(120).optional(),
    description: z.string().max(1000).optional().default(""),
  })
  .refine((v) => Boolean(v.name || v.label), {
    message: "Snapshot name or label is required",
  })
  .transform((v) => ({
    name: (v.name ?? v.label)!,
    description: v.description,
  }));

export const restoreSnapshotSchema = z.object({
  expectedRevision: z.number().int().positive(),
  confirm: z.boolean().optional(),
});

export const importPreviewSchema = z.object({
  format: z.enum(["dbml", "sql", "json"]),
  mode: z.enum(["merge", "replace"]).default("merge"),
  content: z
    .string()
    .min(1)
    .refine((s) => Buffer.byteLength(s, "utf8") <= ERD_MAX_PAYLOAD_BYTES, {
      message: "Import payload exceeds 20 MiB limit",
    }),
});

export const importApplySchema = importPreviewSchema.extend({
  expectedRevision: z.number().int().positive(),
  confirm: z.boolean().optional(),
});

export const archivePreviewSchema = z.object({
  content: z.string(),
  name: trimmedName(120).optional(),
});

export const archiveStandaloneImportSchema = z.object({
  content: z.string(),
  name: trimmedName(120).optional(),
  id: idSchema.optional(),
});

export const archiveInPlaceImportSchema = z.object({
  content: z.string(),
  mode: z.enum(["merge", "replace"]).default("merge"),
  expectedRevision: z.number().int().positive(),
  confirmDestructive: z.boolean().optional().default(false),
});

export const stageProposalSchema = z.object({
  title: trimmedName(160),
  rationale: z.string().max(4000).optional().default(""),
  conversationId: z.string().max(128).nullable().optional().default(null),
  sessionId: z.string().max(128).nullable().optional().default(null),
  source: z.enum(PROPOSAL_SOURCES).optional().default("mcp_agent"),
  operations: z.array(schemaMutationOpSchema).min(1).max(2000),
});

export const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(160).optional().default("New Chat"),
  defaultScope: z.enum(CONVERSATION_SCOPES).optional().default("active_diagram"),
  gatewaySessionId: z.string().trim().min(1).max(128).nullable().optional().default(null),
  harnessSessionId: z.string().trim().min(1).max(256).nullable().optional().default(null),
  agentId: z.string().trim().min(1).max(128).nullable().optional().default(null),
  agentLabel: z.string().trim().min(1).max(128).nullable().optional().default(null),
  status: z.enum(CONVERSATION_STATUSES).optional(),
});

export const updateConversationSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  defaultScope: z.enum(CONVERSATION_SCOPES).optional(),
  gatewaySessionId: z.string().trim().min(1).max(128).nullable().optional(),
  harnessSessionId: z.string().trim().min(1).max(256).nullable().optional(),
  agentId: z.string().trim().min(1).max(128).nullable().optional(),
  agentLabel: z.string().trim().min(1).max(128).nullable().optional(),
  status: z.enum(CONVERSATION_STATUSES).optional(),
  isArchived: z.boolean().optional(),
  lastActivityAt: z.string().datetime().optional(),
});

export const applyProposalSchema = z.object({
  expectedRevision: z.number().int().positive(),
  selectedOperationIndexes: z.array(z.number().int().min(0)).optional(),
  confirm: z.boolean().optional(),
});

export const rejectProposalSchema = z
  .object({
    reason: z.string().max(1000).optional(),
  })
  .optional();

export type CreateErdProjectDto = z.infer<typeof createErdProjectSchema>;
export type UpdateErdProjectDto = z.infer<typeof updateErdProjectSchema>;
export type DuplicateErdProjectDto = z.infer<typeof duplicateErdProjectSchema>;
export type BatchMutationDto = z.infer<typeof batchMutationSchema>;
export type ImpactPreviewDto = z.infer<typeof impactPreviewSchema>;
export type CreateDiagramDto = z.infer<typeof createDiagramSchema>;
export type SaveDiagramDto = z.infer<typeof saveDiagramSchema>;
export type DuplicateDiagramDto = z.infer<typeof duplicateDiagramSchema>;
export type CreateSnapshotDto = z.infer<typeof createSnapshotSchema>;
export type RestoreSnapshotDto = z.infer<typeof restoreSnapshotSchema>;
export type ImportPreviewDto = z.infer<typeof importPreviewSchema>;
export type ImportApplyDto = z.infer<typeof importApplySchema>;
export type ArchivePreviewDto = z.infer<typeof archivePreviewSchema>;
export type ArchiveStandaloneImportDto = z.infer<typeof archiveStandaloneImportSchema>;
export type ArchiveInPlaceImportDto = z.infer<typeof archiveInPlaceImportSchema>;
export type StageProposalDto = z.infer<typeof stageProposalSchema>;
export type ApplyProposalDto = z.infer<typeof applyProposalSchema>;
export type RejectProposalDto = z.infer<typeof rejectProposalSchema>;
export type CreateConversationDto = z.infer<typeof createConversationSchema>;
export type UpdateConversationDto = z.infer<typeof updateConversationSchema>;
