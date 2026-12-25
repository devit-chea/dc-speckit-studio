export const ERD_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export function slugifyErdId(input: string, fallback = "erd-project"): string {
  const slug = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  if (!slug || !ERD_ID_RE.test(slug)) return fallback;
  return slug;
}

export const CONVERSATION_STATUSES = ["draft", "starting", "ready", "closed", "failed"] as const;
export type ErdConversationStatus = (typeof CONVERSATION_STATUSES)[number];

export const CONVERSATION_SCOPES = ["selected_table", "active_diagram", "project_summary"] as const;
export type ErdConversationScope = (typeof CONVERSATION_SCOPES)[number];

export const DOMAIN_COLOR_TOKENS = [
  "blue",
  "teal",
  "green",
  "amber",
  "purple",
  "pink",
  "coral",
  "slate",
] as const;

export type DomainColorToken = (typeof DOMAIN_COLOR_TOKENS)[number];

export const CARDINALITIES = ["1:1", "1:N", "0..1:N", "M:N"] as const;
export type RelationshipCardinality = (typeof CARDINALITIES)[number];

export const REFERENTIAL_ACTIONS = [
  "NO ACTION",
  "RESTRICT",
  "CASCADE",
  "SET NULL",
  "SET DEFAULT",
] as const;
export type ReferentialAction = (typeof REFERENTIAL_ACTIONS)[number];

export const SUB_DIAGRAM_MODES = ["custom", "domain", "all"] as const;
export type SubDiagramMode = (typeof SUB_DIAGRAM_MODES)[number];

export const DENSITY_MODES = ["auto", "full", "keys", "header"] as const;
export type DiagramDensityMode = (typeof DENSITY_MODES)[number];

export const SNAPSHOT_SOURCES = ["manual", "pre_proposal", "pre_import", "pre_restore"] as const;
export type SnapshotSource = (typeof SNAPSHOT_SOURCES)[number];

export const PROPOSAL_SOURCES = ["mcp_agent", "chat_block", "manual_batch"] as const;
export type ProposalSource = (typeof PROPOSAL_SOURCES)[number];

export const PROPOSAL_STATUSES = ["pending", "approved", "rejected"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export const DIAGNOSTIC_CODES = [
  "MISSING_PRIMARY_KEY",
  "NULLABLE_PRIMARY_KEY",
  "DUPLICATE_TABLE_NAME",
  "DUPLICATE_COLUMN_NAME",
  "DUPLICATE_INDEX_OR_CONSTRAINT_NAME",
  "BROKEN_RELATIONSHIP_REF",
  "FK_COLUMN_COUNT_MISMATCH",
  "FK_TYPE_MISMATCH",
  "UNINDEXED_FOREIGN_KEY",
  "ORPHANED_TABLE",
  "CIRCULAR_RELATIONSHIP",
] as const;
export type ErdDiagnosticCode = (typeof DIAGNOSTIC_CODES)[number];

export type ErdDiagnosticSeverity = "error" | "warning";

export const STANDARD_DATA_TYPE_PRESETS = [
  "uuid",
  "integer",
  "bigint",
  "smallint",
  "decimal",
  "numeric",
  "float",
  "boolean",
  "varchar",
  "char",
  "text",
  "date",
  "time",
  "timestamp",
  "timestamptz",
  "json",
  "binary",
] as const;

export interface ErdProjectSummary {
  id: string;
  name: string;
  description: string;
  revision: number;
  tableCount: number;
  relationshipCount: number;
  domainCount: number;
  diagramCount: number;
  conversationCount: number;
  workspaceId?: string;
  workspacePath?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ErdConversationSummary {
  id: string;
  projectId: string;
  gatewaySessionId: string | null;
  harnessSessionId: string | null;
  agentId: string | null;
  agentLabel: string | null;
  title: string;
  defaultScope: ErdConversationScope;
  status: ErdConversationStatus;
  isArchived: boolean;
  lastActivityAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ErdProjectRegistryIndex {
  schemaVersion: 1;
  projects: ErdProjectSummary[];
}

export interface ErdNamespace {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface ErdDomain {
  id: string;
  name: string;
  description: string;
  colorToken: DomainColorToken;
  createdAt: string;
  updatedAt: string;
}

export interface ErdEnum {
  id: string;
  namespaceId: string;
  name: string;
  values: string[];
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface ErdColumn {
  id: string;
  name: string;
  dataType: string;
  length: number | null;
  precision: number | null;
  scale: number | null;
  isPrimaryKey: boolean;
  pkOrder: number | null;
  isNullable: boolean;
  isUnique: boolean;
  isAutoIncrement: boolean;
  defaultValue: string | null;
  note: string;
  order: number;
}

export interface ErdIndex {
  id: string;
  name: string;
  columnIds: string[];
  isUnique: boolean;
  filterNote: string | null;
  note: string;
}

export interface ErdConstraint {
  id: string;
  name: string;
  kind: "unique" | "check";
  columnIds: string[];
  expression: string | null;
  note: string;
}

export interface ErdTable {
  id: string;
  namespaceId: string;
  domainId: string | null;
  name: string;
  note: string;
  tags: string[];
  columns: ErdColumn[];
  indexes: ErdIndex[];
  constraints: ErdConstraint[];
  createdAt: string;
  updatedAt: string;
}

export interface ErdRelationship {
  id: string;
  name: string;
  sourceTableId: string;
  sourceColumnIds: string[];
  targetTableId: string;
  targetColumnIds: string[];
  cardinality: RelationshipCardinality;
  isIdentifying: boolean;
  onDelete: ReferentialAction;
  onUpdate: ReferentialAction;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface CanonicalSchemaDocument {
  schemaVersion: 1;
  projectId: string;
  revision: number;
  namespaces: ErdNamespace[];
  domains: ErdDomain[];
  enums: ErdEnum[];
  tables: ErdTable[];
  relationships: ErdRelationship[];
  createdAt: string;
  updatedAt: string;
}

export interface SubDiagramNode {
  tableId: string;
  x: number;
  y: number;
  width?: number;
  collapsed?: boolean;
  pinned?: boolean;
}

export interface SubDiagramFrame {
  id: string;
  domainId?: string | null;
  label: string;
  colorToken: DomainColorToken;
  x: number;
  y: number;
  width: number;
  height: number;
  collapsed: boolean;
}

export interface SubDiagramNote {
  id: string;
  text: string;
  colorToken: DomainColorToken;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SubDiagramPoint {
  x: number;
  y: number;
}

export interface SubDiagramViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface SubDiagramDocument {
  id: string;
  projectId: string;
  name: string;
  description: string;
  mode: SubDiagramMode;
  domainIds: string[];
  density: DiagramDensityMode;
  isGridVisible: boolean;
  isSnapToGrid: boolean;
  nodes: SubDiagramNode[];
  domainFrames: SubDiagramFrame[];
  notes: SubDiagramNote[];
  edgeWaypoints: Record<string, SubDiagramPoint[]>;
  viewport: SubDiagramViewport;
  createdAt: string;
  updatedAt: string;
}

export interface SubDiagramSummary {
  id: string;
  name: string;
  description: string;
  mode: SubDiagramMode;
  domainIds: string[];
  tableCount: number;
  updatedAt: string;
}

export interface SchemaSnapshotDocument {
  id: string;
  projectId: string;
  name: string;
  description: string;
  source: SnapshotSource;
  baseRevision: number;
  tableCount: number;
  relationshipCount: number;
  schema: CanonicalSchemaDocument;
  createdAt: string;
}

export interface SchemaSnapshotSummary {
  id: string;
  projectId: string;
  name: string;
  description: string;
  source: SnapshotSource;
  baseRevision: number;
  tableCount: number;
  relationshipCount: number;
  createdAt: string;
}

export interface ErdDiagnostic {
  id: string;
  code: ErdDiagnosticCode | (string & {});
  severity: ErdDiagnosticSeverity;
  message: string;
  tableId?: string;
  columnId?: string;
  relationshipId?: string;
  indexId?: string;
}

export interface ProposalValidationResult {
  isValid: boolean;
  errors: ErdDiagnostic[];
  warnings: ErdDiagnostic[];
}

export interface BlastRadiusSummary {
  affectedTables: { id: string; name: string }[];
  affectedRelationships: { id: string; name: string; sourceTableId: string; targetTableId: string }[];
  affectedIndexes: { id: string; name: string; tableId: string }[];
  affectedSubDiagrams: { id: string; name: string }[];
  destructiveCount: number;
}

export interface ChangeProposalDocument {
  id: string;
  projectId: string;
  conversationId?: string | null;
  sessionId: string | null;
  source: ProposalSource;
  title: string;
  rationale: string;
  status: ProposalStatus;
  baseRevision: number;
  operations: SchemaMutationOp[];
  validation: ProposalValidationResult;
  blastRadius: BlastRadiusSummary;
  appliedRevision: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ErdSearchHit {
  kind: "table" | "column" | "relationship" | "index" | "enum" | "domain" | "note";
  id: string;
  label: string;
  subtitle: string;
  tableId?: string;
  columnId?: string;
  domainId?: string | null;
  namespaceId?: string;
  score: number;
}

export interface ErdTableNeighborhood {
  table: ErdTable;
  hops: 1 | 2;
  neighborTables: ErdTable[];
  relationships: ErdRelationship[];
}

export interface SchemaDiffEntityChange {
  id: string;
  name: string;
  change: "added" | "modified" | "removed";
  details?: string[];
}

export interface SchemaDiff {
  fromLabel: string;
  toLabel: string;
  tables: SchemaDiffEntityChange[];
  relationships: SchemaDiffEntityChange[];
  enums: SchemaDiffEntityChange[];
  domains: SchemaDiffEntityChange[];
  summary: {
    added: number;
    modified: number;
    removed: number;
  };
  ddlPreview: string;
}

export interface ErdImportPreview {
  format: "dbml" | "sql" | "json";
  mode: "merge" | "replace";
  summary: {
    namespaces: number;
    domains: number;
    enums: number;
    tables: number;
    columns: number;
    relationships: number;
    indexes: number;
  };
  conflicts: string[];
  warnings: string[];
  autoSliceDomains: boolean;
}

export interface ErdColumnInput {
  id?: string;
  name: string;
  dataType: string;
  length?: number | null;
  precision?: number | null;
  scale?: number | null;
  isPrimaryKey?: boolean;
  pkOrder?: number | null;
  isNullable?: boolean;
  isUnique?: boolean;
  isAutoIncrement?: boolean;
  defaultValue?: string | null;
  note?: string;
  order?: number;
}

export type SchemaMutationOp =
  | { op: "create_namespace"; id?: string; name: string; description?: string }
  | { op: "update_namespace"; id: string; name?: string; description?: string }
  | { op: "delete_namespace"; id: string }
  | { op: "create_domain"; id?: string; name: string; description?: string; colorToken?: DomainColorToken }
  | { op: "update_domain"; id: string; name?: string; description?: string; colorToken?: DomainColorToken }
  | { op: "delete_domain"; id: string }
  | { op: "create_enum"; id?: string; namespaceId?: string; name: string; values: string[]; note?: string }
  | { op: "update_enum"; id: string; namespaceId?: string; name?: string; values?: string[]; note?: string }
  | { op: "delete_enum"; id: string }
  | {
      op: "create_table";
      id?: string;
      namespaceId?: string;
      domainId?: string | null;
      name: string;
      note?: string;
      tags?: string[];
      columns?: ErdColumnInput[];
    }
  | {
      op: "update_table";
      id: string;
      namespaceId?: string;
      domainId?: string | null;
      name?: string;
      note?: string;
      tags?: string[];
    }
  | { op: "delete_table"; id: string }
  | { op: "add_column"; tableId: string; column: ErdColumnInput }
  | { op: "update_column"; tableId: string; columnId: string; patch: Partial<ErdColumnInput> }
  | { op: "reorder_columns"; tableId: string; columnIds: string[] }
  | { op: "delete_column"; tableId: string; columnId: string }
  | {
      op: "create_index";
      tableId: string;
      id?: string;
      name: string;
      columnIds: string[];
      isUnique?: boolean;
      filterNote?: string | null;
      note?: string;
    }
  | {
      op: "update_index";
      tableId: string;
      indexId: string;
      name?: string;
      columnIds?: string[];
      isUnique?: boolean;
      filterNote?: string | null;
      note?: string;
    }
  | { op: "delete_index"; tableId: string; indexId: string }
  | {
      op: "create_constraint";
      tableId: string;
      id?: string;
      name: string;
      kind: "unique" | "check";
      columnIds?: string[];
      expression?: string | null;
      note?: string;
    }
  | { op: "delete_constraint"; tableId: string; constraintId: string }
  | {
      op: "create_relationship";
      id?: string;
      name?: string;
      sourceTableId: string;
      sourceColumnIds: string[];
      targetTableId: string;
      targetColumnIds: string[];
      cardinality?: RelationshipCardinality;
      isIdentifying?: boolean;
      onDelete?: ReferentialAction;
      onUpdate?: ReferentialAction;
      note?: string;
    }
  | {
      op: "update_relationship";
      id: string;
      name?: string;
      sourceColumnIds?: string[];
      targetColumnIds?: string[];
      cardinality?: RelationshipCardinality;
      isIdentifying?: boolean;
      onDelete?: ReferentialAction;
      onUpdate?: ReferentialAction;
      note?: string;
    }
  | { op: "delete_relationship"; id: string }
  | {
      op: "create_sub_diagram";
      id?: string;
      name: string;
      description?: string;
      mode?: SubDiagramMode;
      domainIds?: string[];
      tableIds?: string[];
    }
  | {
      op: "update_sub_diagram";
      id: string;
      name?: string;
      description?: string;
      domainIds?: string[];
      addTableIds?: string[];
      removeTableIds?: string[];
    };

export const ERD_ARCHIVE_FORMAT = "speckit-erd-project-archive" as const;
export const ERD_ARCHIVE_VERSION = 1 as const;
export const ERD_ARCHIVE_SCHEMA_VERSION = 1 as const;
export const MAX_ERD_ARCHIVE_BYTES = 20 * 1024 * 1024; // 20 MiB

export interface ErdArchiveExclusion {
  category: "conversations" | "workspace_path";
  reason: string;
}

export interface ErdArchiveInventory {
  namespaces: number;
  domains: number;
  enums: number;
  tables: number;
  columns: number;
  indexes: number;
  constraints: number;
  relationships: number;
  diagrams: number;
  diagramNodes: number;
  domainFrames: number;
  notes: number;
  snapshots: number;
  proposals: number;
}

export interface ErdPortableProposal extends Omit<ChangeProposalDocument, "conversationId" | "sessionId"> {
  conversationId: null;
  sessionId: null;
}

export interface ErdProjectArchiveV1 {
  format: typeof ERD_ARCHIVE_FORMAT;
  archiveVersion: typeof ERD_ARCHIVE_VERSION;
  schemaVersion: typeof ERD_ARCHIVE_SCHEMA_VERSION;
  exportedAt: string;
  exclusions: ErdArchiveExclusion[];
  inventory: ErdArchiveInventory;
  project: {
    sourceId: string;
    name: string;
    description: string;
    revision: number;
    createdAt: string;
    updatedAt: string;
  };
  schema: CanonicalSchemaDocument;
  diagrams: SubDiagramDocument[];
  snapshots: SchemaSnapshotDocument[];
  proposals: ErdPortableProposal[];
}

export type ErdArchiveValidationIssueCode =
  | "empty_archive"
  | "archive_too_large"
  | "invalid_json"
  | "unsupported_archive_format"
  | "unsupported_archive_version"
  | "invalid_structure"
  | "duplicate_namespace"
  | "duplicate_domain"
  | "duplicate_enum"
  | "duplicate_table"
  | "duplicate_column"
  | "duplicate_id"
  | "nullable_primary_key"
  | "invalid_reference"
  | "column_count_mismatch"
  | "invalid_enum_value";

export interface ErdArchiveValidationIssue {
  code: ErdArchiveValidationIssueCode;
  message: string;
  path?: string;
}

export interface ErdArchivePreview {
  valid: boolean;
  detectedFormat: "erd-archive-v1" | "legacy-erd-schema";
  archiveVersion: number;
  schemaVersion: number;
  isLegacyFormat: boolean;
  exportedAt: string | null;
  sourceProject: {
    sourceId: string;
    name: string;
    description: string;
    revision: number;
  };
  suggestedProjectName: string;
  suggestedProjectId: string;
  hasNameCollision: boolean;
  inventory: ErdArchiveInventory;
  exclusions: ErdArchiveExclusion[];
  conflicts: string[];
  warnings: string[];
  errors: ErdArchiveValidationIssue[];
}

export interface ErdArchiveImportCounts {
  namespaces: number;
  domains: number;
  enums: number;
  tables: number;
  columns: number;
  indexes: number;
  constraints: number;
  relationships: number;
  diagrams: number;
  snapshots: number;
  proposals: number;
}

export type ErdExportFormat = "sql" | "dbml" | "markdown" | "json" | "drawio";
export type ErdImportFormat = "dbml" | "sql" | "json";

export interface ErdDeletionPreview {
  projectId: string;
  name: string;
  tableCount: number;
  relationshipCount: number;
  domainCount: number;
  diagramCount: number;
  snapshotCount: number;
  proposalCount: number;
  conversationCount?: number;
}

export interface ErdExportResult {
  filename: string;
  mimeType: string;
  content: string;
}

export interface CreateErdConversationInput {
  title?: string;
  defaultScope?: ErdConversationScope;
  gatewaySessionId?: string | null;
  harnessSessionId?: string | null;
  agentId?: string | null;
  agentLabel?: string | null;
  status?: ErdConversationStatus;
}

export interface UpdateErdConversationInput {
  title?: string;
  defaultScope?: ErdConversationScope;
  gatewaySessionId?: string | null;
  harnessSessionId?: string | null;
  agentId?: string | null;
  agentLabel?: string | null;
  status?: ErdConversationStatus;
  isArchived?: boolean;
  lastActivityAt?: string;
}

export interface ErdServerInfo {
  ok: true;
  service: string;
  version: string;
  readonly: boolean;
  projectCount: number;
  conversationCount: number;
}
