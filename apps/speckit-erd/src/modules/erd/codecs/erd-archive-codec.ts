import { newErdEntityId } from "../erd-op-engine.js";
import {
  CARDINALITIES,
  DENSITY_MODES,
  DOMAIN_COLOR_TOKENS,
  ERD_ARCHIVE_FORMAT,
  ERD_ARCHIVE_SCHEMA_VERSION,
  ERD_ARCHIVE_VERSION,
  MAX_ERD_ARCHIVE_BYTES,
  PROPOSAL_SOURCES,
  PROPOSAL_STATUSES,
  REFERENTIAL_ACTIONS,
  SNAPSHOT_SOURCES,
  SUB_DIAGRAM_MODES,
  slugifyErdId,
  type BlastRadiusSummary,
  type CanonicalSchemaDocument,
  type ChangeProposalDocument,
  type DiagramDensityMode,
  type DomainColorToken,
  type ErdArchiveExclusion,
  type ErdArchiveInventory,
  type ErdArchiveValidationIssue,
  type ErdColumn,
  type ErdConstraint,
  type ErdDomain,
  type ErdEnum,
  type ErdIndex,
  type ErdNamespace,
  type ErdPortableProposal,
  type ErdProjectArchiveV1,
  type ErdProjectSummary,
  type ErdRelationship,
  type ErdTable,
  type ProposalSource,
  type ProposalStatus,
  type ProposalValidationResult,
  type ReferentialAction,
  type RelationshipCardinality,
  type SchemaMutationOp,
  type SchemaSnapshotDocument,
  type SnapshotSource,
  type SubDiagramDocument,
  type SubDiagramFrame,
  type SubDiagramMode,
  type SubDiagramNode,
  type SubDiagramNote,
} from "../erd.types.js";

const COLOR_TOKEN_SET = new Set<string>(DOMAIN_COLOR_TOKENS);
const CARDINALITY_SET = new Set<string>(CARDINALITIES);
const REF_ACTION_SET = new Set<string>(REFERENTIAL_ACTIONS);
const DIAGRAM_MODE_SET = new Set<string>(SUB_DIAGRAM_MODES);
const DENSITY_SET = new Set<string>(DENSITY_MODES);
const SNAPSHOT_SOURCE_SET = new Set<string>(SNAPSHOT_SOURCES);
const PROPOSAL_SOURCE_SET = new Set<string>(PROPOSAL_SOURCES);
const PROPOSAL_STATUS_SET = new Set<string>(PROPOSAL_STATUSES);

export const DEFAULT_ERD_ARCHIVE_EXCLUSIONS: ErdArchiveExclusion[] = [
  {
    category: "conversations",
    reason:
      "Machine-local AI agent chat sessions and harness bindings are excluded; imported projects start with fresh AI conversations.",
  },
  {
    category: "workspace_path",
    reason:
      "Host-local filesystem workspace paths are omitted and provisioned cleanly by the target Studio instance.",
  },
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asString(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function asFiniteNumber(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function asOptionalPositiveInt(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null;
}

function asOptionalNonNegInt(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}

function sanitizeColorToken(v: unknown, fallback: DomainColorToken = "blue"): DomainColorToken {
  return typeof v === "string" && COLOR_TOKEN_SET.has(v) ? (v as DomainColorToken) : fallback;
}

function sanitizeProposal(proposal: ChangeProposalDocument): ErdPortableProposal {
  const cloned = structuredClone(proposal);
  return {
    ...cloned,
    conversationId: null,
    sessionId: null,
  };
}

export function computeErdArchiveInventory(
  schema: CanonicalSchemaDocument,
  diagrams: readonly SubDiagramDocument[],
  snapshots: readonly SchemaSnapshotDocument[],
  proposals: readonly Pick<ChangeProposalDocument, "id">[],
): ErdArchiveInventory {
  let columns = 0;
  let indexes = 0;
  let constraints = 0;
  for (const table of schema.tables) {
    columns += table.columns.length;
    indexes += table.indexes.length;
    constraints += table.constraints.length;
  }

  let diagramNodes = 0;
  let domainFrames = 0;
  let notes = 0;
  for (const d of diagrams) {
    diagramNodes += d.nodes.length;
    domainFrames += d.domainFrames.length;
    notes += d.notes.length;
  }

  return {
    namespaces: schema.namespaces.length,
    domains: schema.domains.length,
    enums: schema.enums.length,
    tables: schema.tables.length,
    columns,
    indexes,
    constraints,
    relationships: schema.relationships.length,
    diagrams: diagrams.length,
    diagramNodes,
    domainFrames,
    notes,
    snapshots: snapshots.length,
    proposals: proposals.length,
  };
}

export function buildErdArchiveFilename(nameOrId: string, exportedAt: string): string {
  const slug = slugifyErdId(nameOrId, "erd-project");
  const parsed = Date.parse(exportedAt);
  const d = Number.isNaN(parsed) ? new Date() : new Date(parsed);
  const yyyy = String(d.getUTCFullYear());
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${slug}-${yyyy}${mm}${dd}.erdproj.json`;
}

export function buildErdProjectArchive(params: {
  project: Pick<ErdProjectSummary, "id" | "name" | "description" | "revision" | "createdAt" | "updatedAt">;
  schema: CanonicalSchemaDocument;
  diagrams: SubDiagramDocument[];
  snapshots: SchemaSnapshotDocument[];
  proposals: ChangeProposalDocument[];
  exportedAt?: string;
}): ErdProjectArchiveV1 {
  const exportedAt = params.exportedAt ?? new Date().toISOString();
  const clonedSchema = structuredClone(params.schema);
  const clonedDiagrams = structuredClone(params.diagrams);
  const clonedSnapshots = structuredClone(params.snapshots);
  const sanitizedProposals = params.proposals.map(sanitizeProposal);

  return {
    format: ERD_ARCHIVE_FORMAT,
    archiveVersion: ERD_ARCHIVE_VERSION,
    schemaVersion: ERD_ARCHIVE_SCHEMA_VERSION,
    exportedAt,
    exclusions: DEFAULT_ERD_ARCHIVE_EXCLUSIONS.map((e) => ({ ...e })),
    inventory: computeErdArchiveInventory(clonedSchema, clonedDiagrams, clonedSnapshots, sanitizedProposals),
    project: {
      sourceId: params.project.id,
      name: params.project.name,
      description: params.project.description,
      revision: params.project.revision,
      createdAt: params.project.createdAt,
      updatedAt: params.project.updatedAt,
    },
    schema: clonedSchema,
    diagrams: clonedDiagrams,
    snapshots: clonedSnapshots,
    proposals: sanitizedProposals,
  };
}

export interface ParsedErdArchiveResult {
  valid: boolean;
  detectedFormat: "erd-archive-v1" | "legacy-erd-schema";
  archiveVersion: number;
  schemaVersion: number;
  isLegacyFormat: boolean;
  archive: ErdProjectArchiveV1 | null;
  warnings: string[];
  errors: ErdArchiveValidationIssue[];
}

function humanizeProjectId(id: string): string {
  const cleaned = id
    .trim()
    .replace(/[-_.]+/g, " ")
    .replace(/\s+/g, " ");
  if (!cleaned) return "Imported ERD Project";
  return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function synthesizeOverviewDiagram(
  projectId: string,
  tables: readonly ErdTable[],
  now: string,
): SubDiagramDocument {
  return {
    id: newErdEntityId("diag"),
    projectId,
    name: "Overview",
    description: "",
    mode: "all",
    domainIds: [],
    density: "auto",
    isGridVisible: true,
    isSnapToGrid: true,
    nodes: tables.map((table, idx) => ({
      tableId: table.id,
      x: (idx % 4) * 320 + 60,
      y: Math.floor(idx / 4) * 260 + 60,
      collapsed: false,
    })),
    domainFrames: [],
    notes: [],
    edgeWaypoints: {},
    viewport: { x: 0, y: 0, zoom: 0.9 },
    createdAt: now,
    updatedAt: now,
  };
}

function validateCanonicalSchema(
  rawSchema: unknown,
  pathPrefix: string,
  errors: ErdArchiveValidationIssue[],
  warnings: string[],
  allowDefaultNamespace: boolean,
  fallbackProjectId: string,
  now: string,
): CanonicalSchemaDocument | null {
  if (!isRecord(rawSchema)) {
    errors.push({ code: "invalid_structure", message: "Schema document must be an object.", path: pathPrefix });
    return null;
  }

  if (!Array.isArray(rawSchema.tables)) {
    errors.push({ code: "invalid_structure", message: "Schema must contain a 'tables' array.", path: `${pathPrefix}.tables` });
    return null;
  }

  // Namespaces
  const rawNamespaces = Array.isArray(rawSchema.namespaces) ? rawSchema.namespaces : [];
  const namespaces: ErdNamespace[] = [];
  const nsIds = new Set<string>();
  const nsNames = new Set<string>();
  if (rawNamespaces.length === 0) {
    if (allowDefaultNamespace) {
      const defId = newErdEntityId("ns");
      namespaces.push({ id: defId, name: "public", description: "Default schema namespace", createdAt: now, updatedAt: now });
      nsIds.add(defId);
      nsNames.add("public");
      warnings.push("Legacy schema omitted namespaces; created default 'public' namespace.");
    } else {
      errors.push({
        code: "invalid_structure",
        message: "Schema must contain at least one namespace.",
        path: `${pathPrefix}.namespaces`,
      });
    }
  } else {
    for (let i = 0; i < rawNamespaces.length; i++) {
      const item = rawNamespaces[i];
      const itemPath = `${pathPrefix}.namespaces[${i}]`;
      if (!isRecord(item)) {
        errors.push({ code: "invalid_structure", message: "Namespace entry must be an object.", path: itemPath });
        continue;
      }
      const id = asString(item.id).trim();
      const name = asString(item.name).trim();
      if (!id || !name) {
        errors.push({ code: "invalid_structure", message: "Namespace requires non-empty id and name.", path: itemPath });
        continue;
      }
      if (nsIds.has(id)) {
        errors.push({ code: "duplicate_id", message: `Duplicate namespace id '${id}'.`, path: itemPath });
        continue;
      }
      const lower = name.toLowerCase();
      if (nsNames.has(lower)) {
        errors.push({ code: "duplicate_namespace", message: `Duplicate namespace name '${name}'.`, path: itemPath });
        continue;
      }
      nsIds.add(id);
      nsNames.add(lower);
      namespaces.push({
        id,
        name,
        description: asString(item.description),
        createdAt: asString(item.createdAt, now),
        updatedAt: asString(item.updatedAt, now),
      });
    }
  }

  // Domains
  const rawDomains = Array.isArray(rawSchema.domains) ? rawSchema.domains : [];
  const domains: ErdDomain[] = [];
  const domIds = new Set<string>();
  const domNames = new Set<string>();
  for (let i = 0; i < rawDomains.length; i++) {
    const item = rawDomains[i];
    const itemPath = `${pathPrefix}.domains[${i}]`;
    if (!isRecord(item)) {
      errors.push({ code: "invalid_structure", message: "Domain entry must be an object.", path: itemPath });
      continue;
    }
    const id = asString(item.id).trim();
    const name = asString(item.name).trim();
    if (!id || !name) {
      errors.push({ code: "invalid_structure", message: "Domain requires non-empty id and name.", path: itemPath });
      continue;
    }
    if (domIds.has(id)) {
      errors.push({ code: "duplicate_id", message: `Duplicate domain id '${id}'.`, path: itemPath });
      continue;
    }
    const lower = name.toLowerCase();
    if (domNames.has(lower)) {
      errors.push({ code: "duplicate_domain", message: `Duplicate domain name '${name}'.`, path: itemPath });
      continue;
    }
    domIds.add(id);
    domNames.add(lower);
    domains.push({
      id,
      name,
      description: asString(item.description),
      colorToken: sanitizeColorToken(item.colorToken, "blue"),
      createdAt: asString(item.createdAt, now),
      updatedAt: asString(item.updatedAt, now),
    });
  }

  const defaultNsId = namespaces[0]?.id ?? "";

  // Enums
  const rawEnums = Array.isArray(rawSchema.enums) ? rawSchema.enums : [];
  const enums: ErdEnum[] = [];
  const enumIds = new Set<string>();
  const enumScopedNames = new Set<string>();
  for (let i = 0; i < rawEnums.length; i++) {
    const item = rawEnums[i];
    const itemPath = `${pathPrefix}.enums[${i}]`;
    if (!isRecord(item)) {
      errors.push({ code: "invalid_structure", message: "Enum entry must be an object.", path: itemPath });
      continue;
    }
    const id = asString(item.id).trim();
    const name = asString(item.name).trim();
    const namespaceId = asString(item.namespaceId).trim() || (allowDefaultNamespace ? defaultNsId : "");
    if (!id || !name || !namespaceId) {
      errors.push({ code: "invalid_structure", message: "Enum requires non-empty id, name, and namespaceId.", path: itemPath });
      continue;
    }
    if (!nsIds.has(namespaceId)) {
      errors.push({
        code: "invalid_reference",
        message: `Enum '${name}' references missing namespace '${namespaceId}'.`,
        path: itemPath,
      });
      continue;
    }
    if (enumIds.has(id)) {
      errors.push({ code: "duplicate_id", message: `Duplicate enum id '${id}'.`, path: itemPath });
      continue;
    }
    const scoped = `${namespaceId}::${name.toLowerCase()}`;
    if (enumScopedNames.has(scoped)) {
      errors.push({ code: "duplicate_enum", message: `Duplicate enum '${name}' in namespace '${namespaceId}'.`, path: itemPath });
      continue;
    }
    const values = Array.isArray(item.values) ? item.values.filter((v): v is string => typeof v === "string" && v.trim().length > 0) : [];
    enumIds.add(id);
    enumScopedNames.add(scoped);
    enums.push({
      id,
      namespaceId,
      name,
      values,
      note: asString(item.note),
      createdAt: asString(item.createdAt, now),
      updatedAt: asString(item.updatedAt, now),
    });
  }

  // Tables, columns, indexes, constraints
  const tables: ErdTable[] = [];
  const tableIds = new Set<string>();
  const tableScopedNames = new Set<string>();
  const tableColumnIds = new Map<string, Set<string>>();

  for (let i = 0; i < rawSchema.tables.length; i++) {
    const item = rawSchema.tables[i];
    const itemPath = `${pathPrefix}.tables[${i}]`;
    if (!isRecord(item)) {
      errors.push({ code: "invalid_structure", message: "Table entry must be an object.", path: itemPath });
      continue;
    }
    const id = asString(item.id).trim();
    const name = asString(item.name).trim();
    const namespaceId = asString(item.namespaceId).trim() || (allowDefaultNamespace ? defaultNsId : "");
    const rawDomainId = item.domainId === null || item.domainId === undefined ? null : asString(item.domainId).trim() || null;

    if (!id || !name || !namespaceId) {
      errors.push({ code: "invalid_structure", message: "Table requires non-empty id, name, and namespaceId.", path: itemPath });
      continue;
    }
    if (!nsIds.has(namespaceId)) {
      errors.push({
        code: "invalid_reference",
        message: `Table '${name}' references missing namespace '${namespaceId}'.`,
        path: itemPath,
      });
      continue;
    }
    if (rawDomainId !== null && !domIds.has(rawDomainId)) {
      errors.push({
        code: "invalid_reference",
        message: `Table '${name}' references missing domain '${rawDomainId}'.`,
        path: itemPath,
      });
      continue;
    }
    if (tableIds.has(id)) {
      errors.push({ code: "duplicate_id", message: `Duplicate table id '${id}'.`, path: itemPath });
      continue;
    }
    const scoped = `${namespaceId}::${name.toLowerCase()}`;
    if (tableScopedNames.has(scoped)) {
      errors.push({ code: "duplicate_table", message: `Duplicate table '${name}' in namespace '${namespaceId}'.`, path: itemPath });
      continue;
    }

    const rawColumns = Array.isArray(item.columns) ? item.columns : [];
    const columns: ErdColumn[] = [];
    const colIds = new Set<string>();
    const colNames = new Set<string>();
    for (let c = 0; c < rawColumns.length; c++) {
      const col = rawColumns[c];
      const colPath = `${itemPath}.columns[${c}]`;
      if (!isRecord(col)) {
        errors.push({ code: "invalid_structure", message: "Column entry must be an object.", path: colPath });
        continue;
      }
      const colId = asString(col.id).trim();
      const colName = asString(col.name).trim();
      const dataType = asString(col.dataType).trim();
      if (!colId || !colName || !dataType) {
        errors.push({ code: "invalid_structure", message: `Column in table '${name}' requires id, name, and dataType.`, path: colPath });
        continue;
      }
      if (colIds.has(colId)) {
        errors.push({ code: "duplicate_id", message: `Duplicate column id '${colId}' in table '${name}'.`, path: colPath });
        continue;
      }
      const lowerCol = colName.toLowerCase();
      if (colNames.has(lowerCol)) {
        errors.push({ code: "duplicate_column", message: `Duplicate column '${colName}' in table '${name}'.`, path: colPath });
        continue;
      }
      const isPrimaryKey = Boolean(col.isPrimaryKey);
      const isNullable = col.isNullable === undefined ? !isPrimaryKey : Boolean(col.isNullable);
      if (isPrimaryKey && isNullable) {
        errors.push({
          code: "nullable_primary_key",
          message: `Primary key column '${name}.${colName}' cannot be nullable.`,
          path: colPath,
        });
        continue;
      }
      colIds.add(colId);
      colNames.add(lowerCol);
      columns.push({
        id: colId,
        name: colName,
        dataType,
        length: asOptionalPositiveInt(col.length),
        precision: asOptionalPositiveInt(col.precision),
        scale: asOptionalNonNegInt(col.scale),
        isPrimaryKey,
        pkOrder: asOptionalPositiveInt(col.pkOrder),
        isNullable,
        isUnique: Boolean(col.isUnique),
        isAutoIncrement: Boolean(col.isAutoIncrement),
        defaultValue: typeof col.defaultValue === "string" ? col.defaultValue : null,
        note: asString(col.note),
        order: typeof col.order === "number" && Number.isInteger(col.order) && col.order >= 0 ? col.order : c,
      });
    }

    // Indexes
    const rawIndexes = Array.isArray(item.indexes) ? item.indexes : [];
    const indexes: ErdIndex[] = [];
    const idxIds = new Set<string>();
    for (let x = 0; x < rawIndexes.length; x++) {
      const idx = rawIndexes[x];
      const idxPath = `${itemPath}.indexes[${x}]`;
      if (!isRecord(idx)) {
        errors.push({ code: "invalid_structure", message: "Index entry must be an object.", path: idxPath });
        continue;
      }
      const idxId = asString(idx.id).trim();
      const idxName = asString(idx.name).trim();
      const idxCols = Array.isArray(idx.columnIds) ? idx.columnIds.filter((cid): cid is string => typeof cid === "string") : [];
      if (!idxId || !idxName) {
        errors.push({ code: "invalid_structure", message: `Index in table '${name}' requires id and name.`, path: idxPath });
        continue;
      }
      if (idxIds.has(idxId)) {
        errors.push({ code: "duplicate_id", message: `Duplicate index id '${idxId}' in table '${name}'.`, path: idxPath });
        continue;
      }
      const missingCol = idxCols.find((cid) => !colIds.has(cid));
      if (missingCol) {
        errors.push({
          code: "invalid_reference",
          message: `Index '${idxName}' on table '${name}' references missing column '${missingCol}'.`,
          path: idxPath,
        });
        continue;
      }
      idxIds.add(idxId);
      indexes.push({
        id: idxId,
        name: idxName,
        columnIds: idxCols,
        isUnique: Boolean(idx.isUnique),
        filterNote: typeof idx.filterNote === "string" ? idx.filterNote : null,
        note: asString(idx.note),
      });
    }

    // Constraints
    const rawConstraints = Array.isArray(item.constraints) ? item.constraints : [];
    const constraints: ErdConstraint[] = [];
    const consIds = new Set<string>();
    for (let k = 0; k < rawConstraints.length; k++) {
      const cons = rawConstraints[k];
      const consPath = `${itemPath}.constraints[${k}]`;
      if (!isRecord(cons)) {
        errors.push({ code: "invalid_structure", message: "Constraint entry must be an object.", path: consPath });
        continue;
      }
      const consId = asString(cons.id).trim();
      const consName = asString(cons.name).trim();
      const kind = asString(cons.kind);
      if (!consId || !consName || (kind !== "unique" && kind !== "check")) {
        errors.push({
          code: "invalid_structure",
          message: `Constraint in table '${name}' requires id, name, and kind ('unique' or 'check').`,
          path: consPath,
        });
        continue;
      }
      if (consIds.has(consId)) {
        errors.push({ code: "duplicate_id", message: `Duplicate constraint id '${consId}' in table '${name}'.`, path: consPath });
        continue;
      }
      const consCols = Array.isArray(cons.columnIds)
        ? cons.columnIds.filter((cid): cid is string => typeof cid === "string")
        : [];
      const missingCol = consCols.find((cid) => !colIds.has(cid));
      if (missingCol) {
        errors.push({
          code: "invalid_reference",
          message: `Constraint '${consName}' on table '${name}' references missing column '${missingCol}'.`,
          path: consPath,
        });
        continue;
      }
      consIds.add(consId);
      constraints.push({
        id: consId,
        name: consName,
        kind,
        columnIds: consCols,
        expression: typeof cons.expression === "string" ? cons.expression : null,
        note: asString(cons.note),
      });
    }

    tableIds.add(id);
    tableScopedNames.add(scoped);
    tableColumnIds.set(id, colIds);
    tables.push({
      id,
      namespaceId,
      domainId: rawDomainId,
      name,
      note: asString(item.note),
      tags: Array.isArray(item.tags) ? item.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0) : [],
      columns,
      indexes,
      constraints,
      createdAt: asString(item.createdAt, now),
      updatedAt: asString(item.updatedAt, now),
    });
  }

  // Relationships
  const rawRels = Array.isArray(rawSchema.relationships) ? rawSchema.relationships : [];
  const relationships: ErdRelationship[] = [];
  const relIds = new Set<string>();
  for (let i = 0; i < rawRels.length; i++) {
    const rel = rawRels[i];
    const relPath = `${pathPrefix}.relationships[${i}]`;
    if (!isRecord(rel)) {
      errors.push({ code: "invalid_structure", message: "Relationship entry must be an object.", path: relPath });
      continue;
    }
    const id = asString(rel.id).trim();
    const sourceTableId = asString(rel.sourceTableId).trim();
    const targetTableId = asString(rel.targetTableId).trim();
    const sourceColumnIds = Array.isArray(rel.sourceColumnIds)
      ? rel.sourceColumnIds.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
      : [];
    const targetColumnIds = Array.isArray(rel.targetColumnIds)
      ? rel.targetColumnIds.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
      : [];
    const cardinality = asString(rel.cardinality, "1:N");
    const onDelete = asString(rel.onDelete, "NO ACTION");
    const onUpdate = asString(rel.onUpdate, "NO ACTION");

    if (!id || !sourceTableId || !targetTableId) {
      errors.push({
        code: "invalid_structure",
        message: "Relationship requires non-empty id, sourceTableId, and targetTableId.",
        path: relPath,
      });
      continue;
    }
    if (relIds.has(id)) {
      errors.push({ code: "duplicate_id", message: `Duplicate relationship id '${id}'.`, path: relPath });
      continue;
    }
    if (!tableIds.has(sourceTableId)) {
      errors.push({
        code: "invalid_reference",
        message: `Relationship '${asString(rel.name) || id}' references missing source table '${sourceTableId}'.`,
        path: relPath,
      });
      continue;
    }
    if (!tableIds.has(targetTableId)) {
      errors.push({
        code: "invalid_reference",
        message: `Relationship '${asString(rel.name) || id}' references missing target table '${targetTableId}'.`,
        path: relPath,
      });
      continue;
    }
    if (sourceColumnIds.length === 0 || sourceColumnIds.length !== targetColumnIds.length) {
      errors.push({
        code: "column_count_mismatch",
        message: `Relationship '${asString(rel.name) || id}' must pair equal non-empty source (${sourceColumnIds.length}) and target (${targetColumnIds.length}) column lists.`,
        path: relPath,
      });
      continue;
    }
    const srcCols = tableColumnIds.get(sourceTableId)!;
    const tgtCols = tableColumnIds.get(targetTableId)!;
    const missingSrc = sourceColumnIds.find((cid) => !srcCols.has(cid));
    if (missingSrc) {
      errors.push({
        code: "invalid_reference",
        message: `Relationship '${asString(rel.name) || id}' references missing source column '${missingSrc}'.`,
        path: relPath,
      });
      continue;
    }
    const missingTgt = targetColumnIds.find((cid) => !tgtCols.has(cid));
    if (missingTgt) {
      errors.push({
        code: "invalid_reference",
        message: `Relationship '${asString(rel.name) || id}' references missing target column '${missingTgt}'.`,
        path: relPath,
      });
      continue;
    }
    if (!CARDINALITY_SET.has(cardinality)) {
      errors.push({
        code: "invalid_enum_value",
        message: `Relationship '${asString(rel.name) || id}' has unsupported cardinality '${cardinality}'.`,
        path: relPath,
      });
      continue;
    }
    if (!REF_ACTION_SET.has(onDelete) || !REF_ACTION_SET.has(onUpdate)) {
      errors.push({
        code: "invalid_enum_value",
        message: `Relationship '${asString(rel.name) || id}' has unsupported referential action (onDelete='${onDelete}', onUpdate='${onUpdate}').`,
        path: relPath,
      });
      continue;
    }

    relIds.add(id);
    relationships.push({
      id,
      name: asString(rel.name),
      sourceTableId,
      sourceColumnIds,
      targetTableId,
      targetColumnIds,
      cardinality: cardinality as RelationshipCardinality,
      isIdentifying: Boolean(rel.isIdentifying),
      onDelete: onDelete as ReferentialAction,
      onUpdate: onUpdate as ReferentialAction,
      note: asString(rel.note),
      createdAt: asString(rel.createdAt, now),
      updatedAt: asString(rel.updatedAt, now),
    });
  }

  return {
    schemaVersion: 1,
    projectId: asString(rawSchema.projectId, fallbackProjectId),
    revision:
      typeof rawSchema.revision === "number" && Number.isInteger(rawSchema.revision) && rawSchema.revision >= 1
        ? rawSchema.revision
        : 1,
    namespaces,
    domains,
    enums,
    tables,
    relationships,
    createdAt: asString(rawSchema.createdAt, now),
    updatedAt: asString(rawSchema.updatedAt, now),
  };
}

function normalizeSubDiagrams(
  rawDiagrams: unknown,
  schema: CanonicalSchemaDocument,
  projectId: string,
  warnings: string[],
  errors: ErdArchiveValidationIssue[],
  now: string,
): SubDiagramDocument[] {
  const validTableIds = new Set(schema.tables.map((t) => t.id));
  const validDomainIds = new Set(schema.domains.map((d) => d.id));

  if (!Array.isArray(rawDiagrams) || rawDiagrams.length === 0) {
    warnings.push("Archive contained no sub-diagrams; generated a default 'Overview' sub-diagram.");
    return [synthesizeOverviewDiagram(projectId, schema.tables, now)];
  }

  const diagrams: SubDiagramDocument[] = [];
  const diagIds = new Set<string>();

  for (let i = 0; i < rawDiagrams.length; i++) {
    const raw = rawDiagrams[i];
    const path = `diagrams[${i}]`;
    if (!isRecord(raw)) {
      errors.push({ code: "invalid_structure", message: "Sub-diagram entry must be an object.", path });
      continue;
    }
    const id = asString(raw.id).trim() || newErdEntityId("diag");
    const name = asString(raw.name).trim();
    if (!name) {
      errors.push({ code: "invalid_structure", message: "Sub-diagram requires a non-empty name.", path });
      continue;
    }
    if (diagIds.has(id)) {
      errors.push({ code: "duplicate_id", message: `Duplicate sub-diagram id '${id}'.`, path });
      continue;
    }
    diagIds.add(id);

    const rawMode = asString(raw.mode, "custom");
    const mode: SubDiagramMode = DIAGRAM_MODE_SET.has(rawMode) ? (rawMode as SubDiagramMode) : "custom";
    const rawDensity = asString(raw.density, "auto");
    const density: DiagramDensityMode = DENSITY_SET.has(rawDensity) ? (rawDensity as DiagramDensityMode) : "auto";

    const rawDomainIds = Array.isArray(raw.domainIds) ? raw.domainIds.filter((d): d is string => typeof d === "string") : [];
    const domainIds: string[] = [];
    for (const domId of rawDomainIds) {
      if (validDomainIds.has(domId)) {
        domainIds.push(domId);
      } else {
        warnings.push(`Sub-diagram '${name}' referenced missing domain '${domId}'; removed stale filter.`);
      }
    }

    const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
    const nodes: SubDiagramNode[] = [];
    const seenNodeTables = new Set<string>();
    for (const n of rawNodes) {
      if (!isRecord(n)) continue;
      const tableId = asString(n.tableId).trim();
      if (!tableId || seenNodeTables.has(tableId)) continue;
      if (!validTableIds.has(tableId)) {
        warnings.push(`Sub-diagram '${name}' referenced missing table '${tableId}'; pruned orphaned card.`);
        continue;
      }
      seenNodeTables.add(tableId);
      nodes.push({
        tableId,
        x: asFiniteNumber(n.x, 60),
        y: asFiniteNumber(n.y, 60),
        ...(typeof n.width === "number" && Number.isFinite(n.width) && n.width > 0 ? { width: n.width } : {}),
        collapsed: Boolean(n.collapsed),
        ...(typeof n.pinned === "boolean" ? { pinned: n.pinned } : {}),
      });
    }

    const rawFrames = Array.isArray(raw.domainFrames) ? raw.domainFrames : [];
    const domainFrames: SubDiagramFrame[] = [];
    for (const f of rawFrames) {
      if (!isRecord(f)) continue;
      const frameId = asString(f.id).trim() || newErdEntityId("frm");
      const label = asString(f.label).trim() || "Domain Group";
      let domainId: string | null = typeof f.domainId === "string" && f.domainId.trim() ? f.domainId.trim() : null;
      if (domainId && !validDomainIds.has(domainId)) {
        warnings.push(`Frame '${label}' on sub-diagram '${name}' referenced missing domain '${domainId}'; cleared link.`);
        domainId = null;
      }
      domainFrames.push({
        id: frameId,
        domainId,
        label,
        colorToken: sanitizeColorToken(f.colorToken, "blue"),
        x: asFiniteNumber(f.x, 0),
        y: asFiniteNumber(f.y, 0),
        width: Math.max(80, asFiniteNumber(f.width, 320)),
        height: Math.max(80, asFiniteNumber(f.height, 240)),
        collapsed: Boolean(f.collapsed),
      });
    }

    const rawNotes = Array.isArray(raw.notes) ? raw.notes : [];
    const notes: SubDiagramNote[] = [];
    for (const n of rawNotes) {
      if (!isRecord(n)) continue;
      notes.push({
        id: asString(n.id).trim() || newErdEntityId("note"),
        text: asString(n.text),
        colorToken: sanitizeColorToken(n.colorToken, "amber"),
        x: asFiniteNumber(n.x, 0),
        y: asFiniteNumber(n.y, 0),
        width: Math.max(80, asFiniteNumber(n.width, 210)),
        height: Math.max(40, asFiniteNumber(n.height, 100)),
      });
    }

    const vp = isRecord(raw.viewport) ? raw.viewport : {};
    const zoom = asFiniteNumber(vp.zoom, 0.9);
    diagrams.push({
      id,
      projectId,
      name,
      description: asString(raw.description),
      mode,
      domainIds,
      density,
      isGridVisible: raw.isGridVisible === undefined ? true : Boolean(raw.isGridVisible),
      isSnapToGrid: raw.isSnapToGrid === undefined ? true : Boolean(raw.isSnapToGrid),
      nodes,
      domainFrames,
      notes,
      edgeWaypoints: {},
      viewport: {
        x: asFiniteNumber(vp.x, 0),
        y: asFiniteNumber(vp.y, 0),
        zoom: zoom > 0 && zoom <= 10 ? zoom : 0.9,
      },
      createdAt: asString(raw.createdAt, now),
      updatedAt: asString(raw.updatedAt, now),
    });
  }

  return diagrams;
}

function normalizeSnapshots(
  rawSnapshots: unknown,
  projectId: string,
  warnings: string[],
  now: string,
): SchemaSnapshotDocument[] {
  if (!Array.isArray(rawSnapshots)) return [];
  const snapshots: SchemaSnapshotDocument[] = [];
  for (let i = 0; i < rawSnapshots.length; i++) {
    const raw = rawSnapshots[i];
    if (!isRecord(raw) || !isRecord(raw.schema)) {
      warnings.push(`Skipped malformed snapshot at snapshots[${i}].`);
      continue;
    }
    const snapErrors: ErdArchiveValidationIssue[] = [];
    const snapWarnings: string[] = [];
    const parsedSchema = validateCanonicalSchema(
      raw.schema,
      `snapshots[${i}].schema`,
      snapErrors,
      snapWarnings,
      true,
      projectId,
      asString(raw.createdAt, now),
    );
    if (!parsedSchema || snapErrors.length > 0) {
      warnings.push(`Skipped invalid historical snapshot '${asString(raw.name, `#${i + 1}`)}': ${snapErrors[0]?.message ?? "invalid schema"}.`);
      continue;
    }
    const rawSource = asString(raw.source, "manual");
    const source: SnapshotSource = SNAPSHOT_SOURCE_SET.has(rawSource) ? (rawSource as SnapshotSource) : "manual";
    snapshots.push({
      id: asString(raw.id).trim() || newErdEntityId("snap"),
      projectId,
      name: asString(raw.name).trim() || `Snapshot ${i + 1}`,
      description: asString(raw.description),
      source,
      baseRevision:
        typeof raw.baseRevision === "number" && Number.isInteger(raw.baseRevision) && raw.baseRevision >= 1
          ? raw.baseRevision
          : parsedSchema.revision,
      tableCount: parsedSchema.tables.length,
      relationshipCount: parsedSchema.relationships.length,
      schema: parsedSchema,
      createdAt: asString(raw.createdAt, now),
    });
  }
  return snapshots;
}

function normalizeProposals(
  rawProposals: unknown,
  projectId: string,
  warnings: string[],
  now: string,
): ErdPortableProposal[] {
  if (!Array.isArray(rawProposals)) return [];
  const proposals: ErdPortableProposal[] = [];
  for (let i = 0; i < rawProposals.length; i++) {
    const raw = rawProposals[i];
    if (!isRecord(raw)) {
      warnings.push(`Skipped malformed proposal at proposals[${i}].`);
      continue;
    }
    const title = asString(raw.title).trim();
    if (!title) {
      warnings.push(`Skipped proposal at proposals[${i}] with missing title.`);
      continue;
    }
    const rawSource = asString(raw.source, "mcp_agent");
    const source: ProposalSource = PROPOSAL_SOURCE_SET.has(rawSource) ? (rawSource as ProposalSource) : "mcp_agent";
    const rawStatus = asString(raw.status, "pending");
    const status: ProposalStatus = PROPOSAL_STATUS_SET.has(rawStatus) ? (rawStatus as ProposalStatus) : "pending";
    const rawValidation = isRecord(raw.validation) ? raw.validation : {};
    const validation: ProposalValidationResult = {
      isValid: rawValidation.isValid === undefined ? true : Boolean(rawValidation.isValid),
      errors: Array.isArray(rawValidation.errors) ? (rawValidation.errors as ProposalValidationResult["errors"]) : [],
      warnings: Array.isArray(rawValidation.warnings) ? (rawValidation.warnings as ProposalValidationResult["warnings"]) : [],
    };
    const rawBlast = isRecord(raw.blastRadius) ? raw.blastRadius : {};
    const blastRadius: BlastRadiusSummary = {
      affectedTables: Array.isArray(rawBlast.affectedTables) ? (rawBlast.affectedTables as BlastRadiusSummary["affectedTables"]) : [],
      affectedRelationships: Array.isArray(rawBlast.affectedRelationships)
        ? (rawBlast.affectedRelationships as BlastRadiusSummary["affectedRelationships"])
        : [],
      affectedIndexes: Array.isArray(rawBlast.affectedIndexes)
        ? (rawBlast.affectedIndexes as BlastRadiusSummary["affectedIndexes"])
        : [],
      affectedSubDiagrams: Array.isArray(rawBlast.affectedSubDiagrams)
        ? (rawBlast.affectedSubDiagrams as BlastRadiusSummary["affectedSubDiagrams"])
        : [],
      destructiveCount: asFiniteNumber(rawBlast.destructiveCount, 0),
    };

    proposals.push({
      id: asString(raw.id).trim() || newErdEntityId("prop"),
      projectId,
      conversationId: null,
      sessionId: null,
      source,
      title,
      rationale: asString(raw.rationale),
      status,
      baseRevision:
        typeof raw.baseRevision === "number" && Number.isInteger(raw.baseRevision) && raw.baseRevision >= 1
          ? raw.baseRevision
          : 1,
      operations: Array.isArray(raw.operations) ? (raw.operations as SchemaMutationOp[]) : [],
      validation,
      blastRadius,
      appliedRevision:
        typeof raw.appliedRevision === "number" && Number.isInteger(raw.appliedRevision) && raw.appliedRevision >= 1
          ? raw.appliedRevision
          : null,
      createdAt: asString(raw.createdAt, now),
      updatedAt: asString(raw.updatedAt, now),
    });
  }
  return proposals;
}

export function parseAndValidateErdArchive(rawContent: string): ParsedErdArchiveResult {
  const warnings: string[] = [];
  const errors: ErdArchiveValidationIssue[] = [];

  // 1. Check byte limit FIRST so oversized whitespace/text triggers archive_too_large
  const byteLength = Buffer.byteLength(rawContent, "utf8");
  if (byteLength > MAX_ERD_ARCHIVE_BYTES) {
    errors.push({
      code: "archive_too_large",
      message: `Archive exceeds maximum supported size of ${Math.round(MAX_ERD_ARCHIVE_BYTES / (1024 * 1024))} MiB (${(byteLength / (1024 * 1024)).toFixed(1)} MiB received).`,
    });
    return {
      valid: false,
      detectedFormat: "erd-archive-v1",
      archiveVersion: ERD_ARCHIVE_VERSION,
      schemaVersion: ERD_ARCHIVE_SCHEMA_VERSION,
      isLegacyFormat: false,
      archive: null,
      warnings,
      errors,
    };
  }

  if (!rawContent.trim()) {
    errors.push({ code: "empty_archive", message: "Uploaded archive content is empty." });
    return {
      valid: false,
      detectedFormat: "erd-archive-v1",
      archiveVersion: ERD_ARCHIVE_VERSION,
      schemaVersion: ERD_ARCHIVE_SCHEMA_VERSION,
      isLegacyFormat: false,
      archive: null,
      warnings,
      errors,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawContent);
  } catch (err) {
    errors.push({
      code: "invalid_json",
      message: `File is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
    });
    return {
      valid: false,
      detectedFormat: "erd-archive-v1",
      archiveVersion: ERD_ARCHIVE_VERSION,
      schemaVersion: ERD_ARCHIVE_SCHEMA_VERSION,
      isLegacyFormat: false,
      archive: null,
      warnings,
      errors,
    };
  }

  if (!isRecord(parsed)) {
    errors.push({ code: "invalid_structure", message: "Archive root must be a JSON object." });
    return {
      valid: false,
      detectedFormat: "erd-archive-v1",
      archiveVersion: ERD_ARCHIVE_VERSION,
      schemaVersion: ERD_ARCHIVE_SCHEMA_VERSION,
      isLegacyFormat: false,
      archive: null,
      warnings,
      errors,
    };
  }

  const now = new Date().toISOString();

  // 2. Format discrimination
  if (typeof parsed.format === "string") {
    if (parsed.format !== ERD_ARCHIVE_FORMAT) {
      errors.push({
        code: "unsupported_archive_format",
        message: `Unsupported archive format '${parsed.format}'. Expected an ERD Design Project Archive ('${ERD_ARCHIVE_FORMAT}') or legacy ERD schema JSON.`,
      });
      return {
        valid: false,
        detectedFormat: "erd-archive-v1",
        archiveVersion: typeof parsed.archiveVersion === "number" ? parsed.archiveVersion : 0,
        schemaVersion: typeof parsed.schemaVersion === "number" ? parsed.schemaVersion : 0,
        isLegacyFormat: false,
        archive: null,
        warnings,
        errors,
      };
    }

    const archiveVersion = typeof parsed.archiveVersion === "number" ? parsed.archiveVersion : -1;
    if (!Number.isInteger(archiveVersion) || archiveVersion !== ERD_ARCHIVE_VERSION) {
      errors.push({
        code: "unsupported_archive_version",
        message: `Unsupported archive version '${String(parsed.archiveVersion)}'. This Studio instance supports ERD project archive version ${ERD_ARCHIVE_VERSION}.`,
      });
      return {
        valid: false,
        detectedFormat: "erd-archive-v1",
        archiveVersion: Number.isFinite(archiveVersion) ? archiveVersion : 0,
        schemaVersion: typeof parsed.schemaVersion === "number" ? parsed.schemaVersion : ERD_ARCHIVE_SCHEMA_VERSION,
        isLegacyFormat: false,
        archive: null,
        warnings,
        errors,
      };
    }

    const rawProject = isRecord(parsed.project) ? parsed.project : null;
    if (!rawProject || !asString(rawProject.name).trim()) {
      errors.push({
        code: "invalid_structure",
        message: "Archive 'project' metadata object with a non-empty 'name' is required.",
        path: "project.name",
      });
    }

    const sourceId = asString(rawProject?.sourceId).trim() || slugifyErdId(asString(rawProject?.name, "erd-project"));
    const projectName = asString(rawProject?.name).trim() || humanizeProjectId(sourceId);
    const schema = validateCanonicalSchema(parsed.schema, "schema", errors, warnings, false, sourceId, now);

    if (!schema || errors.length > 0) {
      return {
        valid: false,
        detectedFormat: "erd-archive-v1",
        archiveVersion: ERD_ARCHIVE_VERSION,
        schemaVersion: ERD_ARCHIVE_SCHEMA_VERSION,
        isLegacyFormat: false,
        archive: null,
        warnings,
        errors,
      };
    }

    const diagrams = normalizeSubDiagrams(parsed.diagrams, schema, sourceId, warnings, errors, now);
    if (errors.length > 0) {
      return {
        valid: false,
        detectedFormat: "erd-archive-v1",
        archiveVersion: ERD_ARCHIVE_VERSION,
        schemaVersion: ERD_ARCHIVE_SCHEMA_VERSION,
        isLegacyFormat: false,
        archive: null,
        warnings,
        errors,
      };
    }

    const snapshots = normalizeSnapshots(parsed.snapshots, sourceId, warnings, now);
    const proposals = normalizeProposals(parsed.proposals, sourceId, warnings, now);
    const exportedAt = asString(parsed.exportedAt, now);
    const projectRevision =
      typeof rawProject?.revision === "number" && Number.isInteger(rawProject.revision) && rawProject.revision >= 1
        ? rawProject.revision
        : schema.revision;

    const archive: ErdProjectArchiveV1 = {
      format: ERD_ARCHIVE_FORMAT,
      archiveVersion: ERD_ARCHIVE_VERSION,
      schemaVersion: ERD_ARCHIVE_SCHEMA_VERSION,
      exportedAt,
      exclusions: DEFAULT_ERD_ARCHIVE_EXCLUSIONS.map((e) => ({ ...e })),
      inventory: computeErdArchiveInventory(schema, diagrams, snapshots, proposals),
      project: {
        sourceId,
        name: projectName,
        description: asString(rawProject?.description),
        revision: projectRevision,
        createdAt: asString(rawProject?.createdAt, schema.createdAt),
        updatedAt: asString(rawProject?.updatedAt, schema.updatedAt),
      },
      schema,
      diagrams,
      snapshots,
      proposals,
    };

    return {
      valid: true,
      detectedFormat: "erd-archive-v1",
      archiveVersion: ERD_ARCHIVE_VERSION,
      schemaVersion: ERD_ARCHIVE_SCHEMA_VERSION,
      isLegacyFormat: false,
      archive,
      warnings,
      errors,
    };
  }

  // 3. Legacy ERD Schema-Only JSON Backup (raw CanonicalSchemaDocument)
  if (Array.isArray(parsed.tables)) {
    const sourceId = asString(parsed.projectId).trim() || "imported-erd-project";
    const schema = validateCanonicalSchema(parsed, "schema", errors, warnings, true, sourceId, now);
    if (!schema || errors.length > 0) {
      return {
        valid: false,
        detectedFormat: "legacy-erd-schema",
        archiveVersion: 0,
        schemaVersion: 1,
        isLegacyFormat: true,
        archive: null,
        warnings,
        errors,
      };
    }

    warnings.unshift(
      "Legacy ERD schema-only backup detected; upgraded automatically with a default Overview sub-diagram.",
    );
    const diagrams = [synthesizeOverviewDiagram(sourceId, schema.tables, now)];
    const archive: ErdProjectArchiveV1 = {
      format: ERD_ARCHIVE_FORMAT,
      archiveVersion: ERD_ARCHIVE_VERSION,
      schemaVersion: ERD_ARCHIVE_SCHEMA_VERSION,
      exportedAt: asString(parsed.updatedAt, now),
      exclusions: DEFAULT_ERD_ARCHIVE_EXCLUSIONS.map((e) => ({ ...e })),
      inventory: computeErdArchiveInventory(schema, diagrams, [], []),
      project: {
        sourceId,
        name: humanizeProjectId(sourceId),
        description: "",
        revision: schema.revision,
        createdAt: schema.createdAt,
        updatedAt: schema.updatedAt,
      },
      schema,
      diagrams,
      snapshots: [],
      proposals: [],
    };

    return {
      valid: true,
      detectedFormat: "legacy-erd-schema",
      archiveVersion: 0,
      schemaVersion: 1,
      isLegacyFormat: true,
      archive,
      warnings,
      errors,
    };
  }

  errors.push({
    code: "invalid_structure",
    message:
      "Unrecognized JSON file. Expected a Portable ERD Project Archive (.erdproj.json) or legacy ERD schema backup (.schema.json).",
  });
  return {
    valid: false,
    detectedFormat: "erd-archive-v1",
    archiveVersion: 0,
    schemaVersion: 0,
    isLegacyFormat: false,
    archive: null,
    warnings,
    errors,
  };
}

function remapCanonicalSchema(
  source: CanonicalSchemaDocument,
  targetProjectId: string,
  sharedMap: Map<string, string>,
  fallbackMap: Map<string, string>,
): CanonicalSchemaDocument {
  const mapId = (oldId: string, prefix: string): string => {
    const existing = sharedMap.get(oldId) ?? fallbackMap.get(oldId);
    if (existing) return existing;
    const fresh = newErdEntityId(prefix);
    fallbackMap.set(oldId, fresh);
    return fresh;
  };

  return {
    schemaVersion: 1,
    projectId: targetProjectId,
    revision: source.revision,
    namespaces: source.namespaces.map((n) => ({
      ...n,
      id: mapId(n.id, "ns"),
    })),
    domains: source.domains.map((d) => ({
      ...d,
      id: mapId(d.id, "dom"),
    })),
    enums: source.enums.map((e) => ({
      ...e,
      id: mapId(e.id, "enum"),
      namespaceId: mapId(e.namespaceId, "ns"),
      values: [...e.values],
    })),
    tables: source.tables.map((t) => ({
      ...t,
      id: mapId(t.id, "tbl"),
      namespaceId: mapId(t.namespaceId, "ns"),
      domainId: t.domainId ? mapId(t.domainId, "dom") : null,
      tags: [...t.tags],
      columns: t.columns.map((c) => ({ ...c, id: mapId(c.id, "col") })),
      indexes: t.indexes.map((i) => ({
        ...i,
        id: mapId(i.id, "idx"),
        columnIds: i.columnIds.map((cid) => mapId(cid, "col")),
      })),
      constraints: t.constraints.map((c) => ({
        ...c,
        id: mapId(c.id, "chk"),
        columnIds: c.columnIds.map((cid) => mapId(cid, "col")),
      })),
    })),
    relationships: source.relationships.map((r) => ({
      ...r,
      id: mapId(r.id, "rel"),
      sourceTableId: mapId(r.sourceTableId, "tbl"),
      sourceColumnIds: r.sourceColumnIds.map((cid) => mapId(cid, "col")),
      targetTableId: mapId(r.targetTableId, "tbl"),
      targetColumnIds: r.targetColumnIds.map((cid) => mapId(cid, "col")),
    })),
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
  };
}

function remapMutationOp(op: SchemaMutationOp, idMap: Map<string, string>): SchemaMutationOp {
  const mapIfPresent = (id: string | null | undefined) => (id ? (idMap.get(id) ?? id) : id);
  const mapArr = (arr: string[] | undefined) => arr?.map((id) => idMap.get(id) ?? id);
  const clone = structuredClone(op) as Record<string, unknown>;

  if (typeof clone.id === "string") clone.id = mapIfPresent(clone.id);
  if (typeof clone.namespaceId === "string") clone.namespaceId = mapIfPresent(clone.namespaceId);
  if (typeof clone.domainId === "string") clone.domainId = mapIfPresent(clone.domainId);
  if (typeof clone.tableId === "string") clone.tableId = mapIfPresent(clone.tableId);
  if (typeof clone.columnId === "string") clone.columnId = mapIfPresent(clone.columnId);
  if (typeof clone.indexId === "string") clone.indexId = mapIfPresent(clone.indexId);
  if (typeof clone.constraintId === "string") clone.constraintId = mapIfPresent(clone.constraintId);
  if (typeof clone.sourceTableId === "string") clone.sourceTableId = mapIfPresent(clone.sourceTableId);
  if (typeof clone.targetTableId === "string") clone.targetTableId = mapIfPresent(clone.targetTableId);
  if (Array.isArray(clone.columnIds)) clone.columnIds = mapArr(clone.columnIds as string[]);
  if (Array.isArray(clone.sourceColumnIds)) clone.sourceColumnIds = mapArr(clone.sourceColumnIds as string[]);
  if (Array.isArray(clone.targetColumnIds)) clone.targetColumnIds = mapArr(clone.targetColumnIds as string[]);
  if (Array.isArray(clone.domainIds)) clone.domainIds = mapArr(clone.domainIds as string[]);
  if (Array.isArray(clone.tableIds)) clone.tableIds = mapArr(clone.tableIds as string[]);
  if (Array.isArray(clone.addTableIds)) clone.addTableIds = mapArr(clone.addTableIds as string[]);
  if (Array.isArray(clone.removeTableIds)) clone.removeTableIds = mapArr(clone.removeTableIds as string[]);
  if (isRecord(clone.column) && typeof clone.column.id === "string") {
    clone.column.id = mapIfPresent(clone.column.id);
  }
  if (Array.isArray(clone.columns)) {
    clone.columns = (clone.columns as Array<Record<string, unknown>>).map((c) =>
      typeof c.id === "string" ? { ...c, id: mapIfPresent(c.id) } : c,
    );
  }
  return clone as unknown as SchemaMutationOp;
}

export interface RemappedErdArchive {
  schema: CanonicalSchemaDocument;
  diagrams: SubDiagramDocument[];
  snapshots: SchemaSnapshotDocument[];
  proposals: ErdPortableProposal[];
  idMap: Map<string, string>;
}

export function remapErdArchiveForProject(
  archive: ErdProjectArchiveV1,
  targetProjectId: string,
): RemappedErdArchive {
  const idMap = new Map<string, string>();
  const schema = remapCanonicalSchema(archive.schema, targetProjectId, idMap, idMap);

  const diagrams: SubDiagramDocument[] = archive.diagrams.map((d) => {
    const newDiagId = newErdEntityId("diag");
    idMap.set(d.id, newDiagId);
    const nodes: SubDiagramNode[] = [];
    for (const n of d.nodes) {
      const mappedTableId = idMap.get(n.tableId);
      if (mappedTableId) {
        nodes.push({ ...n, tableId: mappedTableId });
      }
    }
    return {
      ...d,
      id: newDiagId,
      projectId: targetProjectId,
      domainIds: d.domainIds.map((domId) => idMap.get(domId)).filter((v): v is string => Boolean(v)),
      nodes,
      domainFrames: d.domainFrames.map((f) => ({
        ...f,
        id: newErdEntityId("frm"),
        domainId: f.domainId ? (idMap.get(f.domainId) ?? null) : null,
      })),
      notes: d.notes.map((n) => ({
        ...n,
        id: newErdEntityId("note"),
      })),
      edgeWaypoints: {},
      viewport: { ...d.viewport },
    };
  });

  // Snapshot-local ID map shares canonical IDs for still-existing entities while remapping historically deleted ones cleanly
  const snapshots: SchemaSnapshotDocument[] = archive.snapshots.map((s) => {
    const snapLocalMap = new Map<string, string>();
    const remappedSnapSchema = remapCanonicalSchema(s.schema, targetProjectId, idMap, snapLocalMap);
    return {
      ...s,
      id: newErdEntityId("snap"),
      projectId: targetProjectId,
      tableCount: remappedSnapSchema.tables.length,
      relationshipCount: remappedSnapSchema.relationships.length,
      schema: remappedSnapSchema,
    };
  });

  const proposals: ErdPortableProposal[] = archive.proposals.map((p) => {
    const mapOrKeep = (id: string) => idMap.get(id) ?? id;
    return {
      ...p,
      id: newErdEntityId("prop"),
      projectId: targetProjectId,
      conversationId: null,
      sessionId: null,
      operations: p.operations.map((op) => remapMutationOp(op, idMap)),
      validation: {
        isValid: p.validation.isValid,
        errors: p.validation.errors.map((e) => ({
          ...e,
          ...(e.tableId ? { tableId: mapOrKeep(e.tableId) } : {}),
          ...(e.columnId ? { columnId: mapOrKeep(e.columnId) } : {}),
          ...(e.relationshipId ? { relationshipId: mapOrKeep(e.relationshipId) } : {}),
          ...(e.indexId ? { indexId: mapOrKeep(e.indexId) } : {}),
        })),
        warnings: p.validation.warnings.map((w) => ({
          ...w,
          ...(w.tableId ? { tableId: mapOrKeep(w.tableId) } : {}),
          ...(w.columnId ? { columnId: mapOrKeep(w.columnId) } : {}),
          ...(w.relationshipId ? { relationshipId: mapOrKeep(w.relationshipId) } : {}),
          ...(w.indexId ? { indexId: mapOrKeep(w.indexId) } : {}),
        })),
      },
      blastRadius: {
        affectedTables: p.blastRadius.affectedTables.map((t) => ({ ...t, id: mapOrKeep(t.id) })),
        affectedRelationships: p.blastRadius.affectedRelationships.map((r) => ({
          ...r,
          id: mapOrKeep(r.id),
          sourceTableId: mapOrKeep(r.sourceTableId),
          targetTableId: mapOrKeep(r.targetTableId),
        })),
        affectedIndexes: p.blastRadius.affectedIndexes.map((idx) => ({
          ...idx,
          id: mapOrKeep(idx.id),
          tableId: mapOrKeep(idx.tableId),
        })),
        affectedSubDiagrams: p.blastRadius.affectedSubDiagrams.map((d) => ({ ...d, id: mapOrKeep(d.id) })),
        destructiveCount: p.blastRadius.destructiveCount,
      },
    };
  });

  return { schema, diagrams, snapshots, proposals, idMap };
}

export interface MergedErdArchiveResult {
  mergedSchema: CanonicalSchemaDocument;
  addedTableIds: string[];
  addedDiagrams: SubDiagramDocument[];
  remappedSnapshots: SchemaSnapshotDocument[];
  remappedProposals: ErdPortableProposal[];
  conflicts: string[];
  warnings: string[];
}

export function mergeErdArchiveIntoSchema(params: {
  existingSchema: CanonicalSchemaDocument;
  existingDiagrams: readonly SubDiagramDocument[];
  incomingArchive: ErdProjectArchiveV1;
  projectId: string;
  now?: string;
}): MergedErdArchiveResult {
  const now = params.now ?? new Date().toISOString();
  const merged = structuredClone(params.existingSchema);
  const incoming = params.incomingArchive;
  const conflicts: string[] = [];
  const warnings: string[] = [];

  const idMap = new Map<string, string>();

  // 1. Reconcile namespaces by case-insensitive name
  for (const ns of incoming.schema.namespaces) {
    const match = merged.namespaces.find((n) => n.name.toLowerCase() === ns.name.toLowerCase());
    if (match) {
      idMap.set(ns.id, match.id);
      if (!match.description && ns.description) match.description = ns.description;
    } else {
      const freshId = newErdEntityId("ns");
      idMap.set(ns.id, freshId);
      merged.namespaces.push({ ...ns, id: freshId, createdAt: ns.createdAt || now, updatedAt: now });
    }
  }
  const fallbackNsId = merged.namespaces[0]?.id ?? newErdEntityId("ns");

  // 2. Reconcile domains by case-insensitive name
  for (const dom of incoming.schema.domains) {
    const match = merged.domains.find((d) => d.name.toLowerCase() === dom.name.toLowerCase());
    if (match) {
      idMap.set(dom.id, match.id);
      if (!match.description && dom.description) match.description = dom.description;
    } else {
      const freshId = newErdEntityId("dom");
      idMap.set(dom.id, freshId);
      merged.domains.push({ ...dom, id: freshId, createdAt: dom.createdAt || now, updatedAt: now });
    }
  }

  // 3. Reconcile enums by (namespaceId, name)
  for (const en of incoming.schema.enums) {
    const mappedNs = idMap.get(en.namespaceId) ?? fallbackNsId;
    const match = merged.enums.find(
      (e) => e.namespaceId === mappedNs && e.name.toLowerCase() === en.name.toLowerCase(),
    );
    if (match) {
      idMap.set(en.id, match.id);
      for (const v of en.values) {
        if (!match.values.includes(v)) match.values.push(v);
      }
      if (!match.note && en.note) match.note = en.note;
    } else {
      const freshId = newErdEntityId("enum");
      idMap.set(en.id, freshId);
      merged.enums.push({
        ...en,
        id: freshId,
        namespaceId: mappedNs,
        values: [...en.values],
        createdAt: en.createdAt || now,
        updatedAt: now,
      });
    }
  }

  // 4. Reconcile tables by (namespaceId, name)
  const addedTableIds: string[] = [];
  for (const tbl of incoming.schema.tables) {
    const mappedNs = idMap.get(tbl.namespaceId) ?? fallbackNsId;
    const mappedDom = tbl.domainId ? (idMap.get(tbl.domainId) ?? null) : null;
    const match = merged.tables.find(
      (t) => t.namespaceId === mappedNs && t.name.toLowerCase() === tbl.name.toLowerCase(),
    );

    if (match) {
      conflicts.push(`Table "${tbl.name}" matched existing table (merged missing columns/indexes/metadata without deleting existing fields)`);
      idMap.set(tbl.id, match.id);
      if (!match.note && tbl.note) match.note = tbl.note;
      if (!match.domainId && mappedDom) match.domainId = mappedDom;
      for (const tag of tbl.tags) {
        if (!match.tags.includes(tag)) match.tags.push(tag);
      }
      for (const col of tbl.columns) {
        const existingCol = match.columns.find((c) => c.name.toLowerCase() === col.name.toLowerCase());
        if (existingCol) {
          idMap.set(col.id, existingCol.id);
          if (!existingCol.note && col.note) existingCol.note = col.note;
        } else {
          const freshColId = newErdEntityId("col");
          idMap.set(col.id, freshColId);
          match.columns.push({ ...col, id: freshColId, order: match.columns.length });
        }
      }
      for (const idx of tbl.indexes) {
        const mappedColIds = idx.columnIds.map((cid) => idMap.get(cid)).filter((v): v is string => Boolean(v));
        if (mappedColIds.length !== idx.columnIds.length) continue;
        const dup = match.indexes.some((i) => i.name.toLowerCase() === idx.name.toLowerCase());
        if (!dup) {
          const freshIdxId = newErdEntityId("idx");
          idMap.set(idx.id, freshIdxId);
          match.indexes.push({ ...idx, id: freshIdxId, columnIds: mappedColIds });
        }
      }
      for (const cons of tbl.constraints) {
        const mappedColIds = cons.columnIds.map((cid) => idMap.get(cid)).filter((v): v is string => Boolean(v));
        if (mappedColIds.length !== cons.columnIds.length) continue;
        const dup = match.constraints.some((c) => c.name.toLowerCase() === cons.name.toLowerCase());
        if (!dup) {
          const freshConsId = newErdEntityId("chk");
          idMap.set(cons.id, freshConsId);
          match.constraints.push({ ...cons, id: freshConsId, columnIds: mappedColIds });
        }
      }
    } else {
      const freshTblId = newErdEntityId("tbl");
      idMap.set(tbl.id, freshTblId);
      const mappedCols = tbl.columns.map((c) => {
        const freshColId = newErdEntityId("col");
        idMap.set(c.id, freshColId);
        return { ...c, id: freshColId };
      });
      const mappedIdxs = tbl.indexes.map((i) => {
        const freshIdxId = newErdEntityId("idx");
        idMap.set(i.id, freshIdxId);
        return { ...i, id: freshIdxId, columnIds: i.columnIds.map((cid) => idMap.get(cid) ?? cid) };
      });
      const mappedCons = tbl.constraints.map((c) => {
        const freshConsId = newErdEntityId("chk");
        idMap.set(c.id, freshConsId);
        return { ...c, id: freshConsId, columnIds: c.columnIds.map((cid) => idMap.get(cid) ?? cid) };
      });
      merged.tables.push({
        ...tbl,
        id: freshTblId,
        namespaceId: mappedNs,
        domainId: mappedDom,
        tags: [...tbl.tags],
        columns: mappedCols,
        indexes: mappedIdxs,
        constraints: mappedCons,
        createdAt: tbl.createdAt || now,
        updatedAt: now,
      });
      addedTableIds.push(freshTblId);
    }
  }

  // 5. Reconcile relationships by structural endpoint signature
  const relSig = (r: ErdRelationship) =>
    `${r.sourceTableId}:${r.sourceColumnIds.join(",")}=>${r.targetTableId}:${r.targetColumnIds.join(",")}`;
  const existingRelSigs = new Set(merged.relationships.map(relSig));
  const mergedTableIds = new Set(merged.tables.map((t) => t.id));

  for (const r of incoming.schema.relationships) {
    const srcTbl = idMap.get(r.sourceTableId);
    const tgtTbl = idMap.get(r.targetTableId);
    const srcCols = r.sourceColumnIds.map((cid) => idMap.get(cid)).filter((v): v is string => Boolean(v));
    const tgtCols = r.targetColumnIds.map((cid) => idMap.get(cid)).filter((v): v is string => Boolean(v));
    if (
      !srcTbl ||
      !tgtTbl ||
      !mergedTableIds.has(srcTbl) ||
      !mergedTableIds.has(tgtTbl) ||
      srcCols.length !== r.sourceColumnIds.length ||
      tgtCols.length !== r.targetColumnIds.length
    ) {
      continue;
    }
    const candidate: ErdRelationship = {
      ...r,
      id: newErdEntityId("rel"),
      sourceTableId: srcTbl,
      sourceColumnIds: srcCols,
      targetTableId: tgtTbl,
      targetColumnIds: tgtCols,
      createdAt: r.createdAt || now,
      updatedAt: now,
    };
    const sig = relSig(candidate);
    if (!existingRelSigs.has(sig)) {
      existingRelSigs.add(sig);
      idMap.set(r.id, candidate.id);
      merged.relationships.push(candidate);
    }
  }

  // 6. Add non-colliding sub-diagrams (matched by case-insensitive name) preserving exact layouts
  const existingDiagramNames = new Set(params.existingDiagrams.map((d) => d.name.trim().toLowerCase()));
  const addedDiagrams: SubDiagramDocument[] = [];
  for (const d of incoming.diagrams) {
    if (existingDiagramNames.has(d.name.trim().toLowerCase())) {
      warnings.push(`Sub-diagram '${d.name}' already exists in this project; kept existing diagram layout.`);
      continue;
    }
    const newDiagId = newErdEntityId("diag");
    idMap.set(d.id, newDiagId);
    existingDiagramNames.add(d.name.trim().toLowerCase());
    const nodes: SubDiagramNode[] = [];
    for (const n of d.nodes) {
      const mappedTableId = idMap.get(n.tableId);
      if (mappedTableId && mergedTableIds.has(mappedTableId)) {
        nodes.push({ ...n, tableId: mappedTableId });
      }
    }
    addedDiagrams.push({
      ...d,
      id: newDiagId,
      projectId: params.projectId,
      domainIds: d.domainIds.map((domId) => idMap.get(domId)).filter((v): v is string => Boolean(v)),
      nodes,
      domainFrames: d.domainFrames.map((f) => ({
        ...f,
        id: newErdEntityId("frm"),
        domainId: f.domainId ? (idMap.get(f.domainId) ?? null) : null,
      })),
      notes: d.notes.map((n) => ({ ...n, id: newErdEntityId("note") })),
      edgeWaypoints: {},
      viewport: { ...d.viewport },
      createdAt: d.createdAt || now,
      updatedAt: now,
    });
  }

  // 7. Remap historical snapshots & sanitized proposals for non-duplicate append
  const remappedSnapshots: SchemaSnapshotDocument[] = incoming.snapshots.map((s) => {
    const snapLocalMap = new Map<string, string>();
    const remappedSnapSchema = remapCanonicalSchema(s.schema, params.projectId, idMap, snapLocalMap);
    return {
      ...s,
      id: newErdEntityId("snap"),
      projectId: params.projectId,
      tableCount: remappedSnapSchema.tables.length,
      relationshipCount: remappedSnapSchema.relationships.length,
      schema: remappedSnapSchema,
    };
  });

  const remappedProposals: ErdPortableProposal[] = incoming.proposals.map((p) => ({
    ...p,
    id: newErdEntityId("prop"),
    projectId: params.projectId,
    conversationId: null,
    sessionId: null,
    operations: p.operations.map((op) => remapMutationOp(op, idMap)),
  }));

  return {
    mergedSchema: merged,
    addedTableIds,
    addedDiagrams,
    remappedSnapshots,
    remappedProposals,
    conflicts,
    warnings,
  };
}
