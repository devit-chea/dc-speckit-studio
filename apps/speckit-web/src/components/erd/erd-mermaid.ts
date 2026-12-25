import type {
  CanonicalSchemaDocument,
  DiagramDensityMode,
  ErdColumn,
  ErdRelationship,
  ErdTable,
} from "@speckit-studio/client/browser";

export type MermaidDirection = "LR" | "TB";

export interface ErdMermaidBuildOptions {
  /** Ordered table IDs placed on the active sub-diagram. When omitted, all schema tables are included. */
  tableIds?: readonly string[];
  /** Optional focus neighborhood filter (1-hop / 2-hop). */
  focusedTableIds?: ReadonlySet<string> | null;
  /** Controls which columns are emitted per entity. */
  density?: DiagramDensityMode;
  /** Mermaid erDiagram flow direction. */
  direction?: MermaidDirection;
  /** Optional currently selected table ID to highlight in the rendered diagram. */
  selectedTableId?: string | null;
}

export interface ErdMermaidResult {
  code: string;
  entityIdToTableId: Record<string, string>;
  tableIdToEntityId: Record<string, string>;
  tableCount: number;
  relationshipCount: number;
}

const RESERVED_MERMAID_KEYWORDS = new Set([
  "erdiagram",
  "direction",
  "class",
  "classdef",
  "style",
  "click",
  "acctitle",
  "accdescr",
  "end",
  "tb",
  "bt",
  "lr",
  "rl",
]);

const MAX_COMMENT_LENGTH = 64;

function sanitizeComment(raw: string): string {
  const cleaned = raw.replace(/\s+/g, " ").replace(/"/g, "'").trim();
  if (cleaned.length <= MAX_COMMENT_LENGTH) return cleaned;
  return `${cleaned.slice(0, MAX_COMMENT_LENGTH - 1)}…`;
}

export function sanitizeMermaidEntityId(raw: string): string {
  let id = raw
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!id || !/^[A-Za-z_]/.test(id)) {
    id = `t_${id || "entity"}`;
  }
  if (RESERVED_MERMAID_KEYWORDS.has(id.toLowerCase())) {
    id = `${id}_tbl`;
  }
  return id;
}

export function sanitizeMermaidColumnName(raw: string): string {
  let name = raw
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/_+/g, "_");

  if (!name || !/^[A-Za-z_]/.test(name)) {
    name = `_${name || "col"}`;
  }
  return name;
}

export function formatMermaidColumnType(col: ErdColumn): string {
  let base = col.dataType.trim();
  if (col.precision !== null && col.precision !== undefined) {
    base =
      col.scale !== null && col.scale !== undefined
        ? `${base}(${col.precision},${col.scale})`
        : `${base}(${col.precision})`;
  } else if (col.length !== null && col.length !== undefined) {
    base = `${base}(${col.length})`;
  }

  const normalized = base
    .replace(/,\s+/g, ",")
    .replace(/\s+/g, "_")
    .replace(/[^A-Za-z0-9_()[\],.-]/g, "");

  return normalized || "text";
}

export function mermaidCardinalityConnector(
  rel: Pick<ErdRelationship, "cardinality" | "isIdentifying">,
  isOptional: boolean,
): string {
  const line = rel.isIdentifying ? "--" : "..";
  switch (rel.cardinality) {
    case "1:1":
      return `${isOptional ? "|o" : "||"}${line}||`;
    case "0..1:N":
      return `|o${line}o{`;
    case "M:N":
      return `}o${line}o{`;
    case "1:N":
    default:
      return `||${line}${isOptional ? "o{" : "|{"}`;
  }
}

function buildEntityDisplayLabel(
  table: ErdTable,
  namespaceName: string,
): string {
  return namespaceName && namespaceName !== "public"
    ? `${namespaceName}.${table.name}`
    : table.name;
}

function sanitizeAliasLabel(label: string): string {
  return label.replace(/\s+/g, " ").replace(/"/g, "'").trim();
}

/**
 * Generates deterministic, strictly valid Mermaid v12 `erDiagram` source from a
 * CanonicalSchemaDocument and active diagram/focus/density settings.
 */
export function buildErdMermaid(
  schema: CanonicalSchemaDocument,
  options: ErdMermaidBuildOptions = {},
): ErdMermaidResult {
  const {
    tableIds,
    focusedTableIds = null,
    density = "full",
    direction = "LR",
    selectedTableId = null,
  } = options;

  const tableById = new Map(schema.tables.map((t) => [t.id, t]));
  const nsById = new Map(schema.namespaces.map((n) => [n.id, n.name]));

  // Resolve visible tables in deterministic order
  let visibleTables: ErdTable[];
  if (tableIds) {
    const seen = new Set<string>();
    visibleTables = [];
    for (const tid of tableIds) {
      if (seen.has(tid)) continue;
      const tbl = tableById.get(tid);
      if (!tbl) continue;
      if (focusedTableIds && !focusedTableIds.has(tid)) continue;
      seen.add(tid);
      visibleTables.push(tbl);
    }
  } else {
    visibleTables = focusedTableIds
      ? schema.tables.filter((t) => focusedTableIds.has(t.id))
      : [...schema.tables];
  }

  if (visibleTables.length === 0) {
    return {
      code: "",
      entityIdToTableId: {},
      tableIdToEntityId: {},
      tableCount: 0,
      relationshipCount: 0,
    };
  }

  // Assign unique, safe Mermaid entity identifiers
  const entityIdToTableId: Record<string, string> = {};
  const tableIdToEntityId: Record<string, string> = {};
  const usedIds = new Set<string>();

  for (const table of visibleTables) {
    const nsName = nsById.get(table.namespaceId) ?? "public";
    const displayLabel = buildEntityDisplayLabel(table, nsName);
    const baseId = sanitizeMermaidEntityId(displayLabel);
    let candidate = baseId;
    let suffix = 2;
    while (usedIds.has(candidate.toLowerCase())) {
      candidate = `${baseId}_${suffix++}`;
    }
    usedIds.add(candidate.toLowerCase());
    entityIdToTableId[candidate] = table.id;
    tableIdToEntityId[table.id] = candidate;
  }

  // Build FK column lookup across all relationships in the schema
  const fkColsByTable = new Map<string, Set<string>>();
  for (const rel of schema.relationships) {
    let set = fkColsByTable.get(rel.sourceTableId);
    if (!set) {
      set = new Set<string>();
      fkColsByTable.set(rel.sourceTableId, set);
    }
    for (const colId of rel.sourceColumnIds) {
      set.add(colId);
    }
  }

  const lines: string[] = ["erDiagram", `  direction ${direction}`];

  for (const table of visibleTables) {
    const entityId = tableIdToEntityId[table.id]!;
    const nsName = nsById.get(table.namespaceId) ?? "public";
    const displayLabel = sanitizeAliasLabel(
      buildEntityDisplayLabel(table, nsName),
    );
    const header =
      displayLabel !== entityId ? `${entityId}["${displayLabel}"]` : entityId;

    if (density === "header") {
      lines.push(`  ${header}`);
      continue;
    }

    const fkSet = fkColsByTable.get(table.id) ?? new Set<string>();
    const sortedCols = [...table.columns].sort((a, b) => a.order - b.order);
    const cols =
      density === "keys"
        ? sortedCols.filter(
            (c) => c.isPrimaryKey || fkSet.has(c.id) || c.isUnique,
          )
        : sortedCols;

    if (cols.length === 0) {
      lines.push(`  ${header}`);
      continue;
    }

    lines.push(`  ${header} {`);
    for (const col of cols) {
      const colType = formatMermaidColumnType(col);
      const colName = sanitizeMermaidColumnName(col.name);
      const keys: string[] = [];
      if (col.isPrimaryKey) keys.push("PK");
      if (fkSet.has(col.id)) keys.push("FK");
      if (col.isUnique && !col.isPrimaryKey) keys.push("UK");

      const parts = [colType, colName];
      if (keys.length > 0) parts.push(keys.join(","));
      if (col.note?.trim()) {
        parts.push(`"${sanitizeComment(col.note)}"`);
      }
      lines.push(`    ${parts.join(" ")}`);
    }
    lines.push("  }");
  }

  // Emit visible relationships (Parent "1" -> Child "N", matching ErdCanvas orientation)
  let relationshipCount = 0;
  for (const rel of schema.relationships) {
    const parentEntityId = tableIdToEntityId[rel.targetTableId];
    const childEntityId = tableIdToEntityId[rel.sourceTableId];
    if (!parentEntityId || !childEntityId) continue;

    const parentTable = tableById.get(rel.targetTableId);
    const childTable = tableById.get(rel.sourceTableId);
    const srcCol = childTable?.columns.find(
      (c) => c.id === rel.sourceColumnIds[0],
    );
    const tgtCol = parentTable?.columns.find(
      (c) => c.id === rel.targetColumnIds[0],
    );
    const isOptional =
      rel.cardinality === "0..1:N" || Boolean(srcCol?.isNullable);
    const connector = mermaidCardinalityConnector(rel, isOptional);
    const rawLabel =
      rel.name?.trim() ||
      (srcCol && tgtCol ? `${srcCol.name} -> ${tgtCol.name}` : "relates");
    const safeLabel = sanitizeComment(rawLabel) || "relates";

    lines.push(
      `  ${parentEntityId} ${connector} ${childEntityId} : "${safeLabel}"`,
    );
    relationshipCount += 1;
  }

  if (selectedTableId && tableIdToEntityId[selectedTableId]) {
    lines.push("  classDef erdSelected stroke-width:3px");
    lines.push(`  class ${tableIdToEntityId[selectedTableId]} erdSelected`);
  }

  return {
    code: `${lines.join("\n")}\n`,
    entityIdToTableId,
    tableIdToEntityId,
    tableCount: visibleTables.length,
    relationshipCount,
  };
}

/**
 * Resolves a canonical table ID from a click target inside a Mermaid erDiagram SVG.
 * Mermaid v12 assigns entity group IDs such as `entity-<entityId>-<index>` or `data-id="<entityId>"`.
 */
export function resolveTableIdFromMermaidTarget(
  target: Element | null,
  entityIdToTableId: Readonly<Record<string, string>>,
): string | null {
  const entries = Object.entries(entityIdToTableId);
  if (!target || entries.length === 0) return null;

  let cur: Element | null = target;
  while (cur) {
    const dataId = cur.getAttribute?.("data-id");
    if (dataId && entityIdToTableId[dataId]) {
      return entityIdToTableId[dataId]!;
    }
    const id = cur.getAttribute?.("id");
    if (id) {
      if (entityIdToTableId[id]) {
        return entityIdToTableId[id]!;
      }
      // Mermaid v12 erDiagram entity groups use `entity-<entityId>-<n>` (or `flowchart-...`)
      if (id.startsWith("entity-")) {
        const rest = id.slice("entity-".length);
        // Match longest entityId prefix followed by `-` or end of string
        let bestMatch: string | null = null;
        let bestLen = -1;
        for (const [entityId, tableId] of entries) {
          if (
            (rest === entityId || rest.startsWith(`${entityId}-`)) &&
            entityId.length > bestLen
          ) {
            bestMatch = tableId;
            bestLen = entityId.length;
          }
        }
        if (bestMatch) return bestMatch;
      }
    }
    if (cur.tagName?.toLowerCase() === "svg") break;
    cur = cur.parentElement;
  }
  return null;
}
