import type {
  CanonicalSchemaDocument,
  ErdEnum,
  ErdTable,
  SubDiagramDocument,
} from "../erd.types.js";

const MAX_SCOPE_SLUG_LENGTH = 48;

export interface SchemaScopeFilter {
  diagram?: SubDiagramDocument | null;
  domainId?: string;
  namespaceId?: string;
}

function normalizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SCOPE_SLUG_LENGTH)
    .replace(/-+$/g, "");
}

/** Sanitizes a domain or sub-diagram label into a safe bounded filename slug (`[a-z0-9-]`). */
export function sanitizeScopeSlug(rawName: string, fallbackId: string): string {
  return normalizeSlug(rawName) || normalizeSlug(fallbackId) || "scope";
}

function normalizeColumnDataType(raw: string): string {
  return raw.trim().replace(/(\[\])+$/, "").toLowerCase();
}

function selectReferencedEnums(
  schema: CanonicalSchemaDocument,
  tables: readonly ErdTable[],
): ErdEnum[] {
  if (tables.length === 0 || schema.enums.length === 0) return [];

  const nsNameById = new Map(schema.namespaces.map((n) => [n.id, n.name.toLowerCase()]));
  const enumNameCounts = new Map<string, number>();
  for (const en of schema.enums) {
    const key = en.name.toLowerCase();
    enumNameCounts.set(key, (enumNameCounts.get(key) ?? 0) + 1);
  }

  const refs: Array<{ normType: string; namespaceId: string }> = [];
  for (const table of tables) {
    for (const col of table.columns) {
      const normType = normalizeColumnDataType(col.dataType);
      if (normType) refs.push({ normType, namespaceId: table.namespaceId });
    }
  }

  return schema.enums.filter((en) => {
    const enName = en.name.toLowerCase();
    const enNs = nsNameById.get(en.namespaceId) ?? "public";
    const qualified = `${enNs}.${enName}`;
    const isUniqueName = (enumNameCounts.get(enName) ?? 0) === 1;

    return refs.some((ref) => {
      if (ref.normType === qualified) return true;
      if (ref.normType !== enName) return false;
      return ref.namespaceId === en.namespaceId || enNs === "public" || isUniqueName;
    });
  });
}

/**
 * Projects a CanonicalSchemaDocument into a self-contained subset for a sub-diagram
 * and/or domain/namespace filter. Preserves empty subsets (0 tables) without fallback.
 */
export function projectSchemaDocument(
  schema: CanonicalSchemaDocument,
  filter: SchemaScopeFilter,
): CanonicalSchemaDocument {
  const subsetDiagram =
    filter.diagram && filter.diagram.mode !== "all" ? filter.diagram : null;

  if (!subsetDiagram && !filter.domainId && !filter.namespaceId) {
    return schema;
  }

  const diagramTableIds = subsetDiagram
    ? new Set(subsetDiagram.nodes.map((n) => n.tableId))
    : null;

  const filteredTables = schema.tables.filter((t) => {
    if (diagramTableIds !== null && !diagramTableIds.has(t.id)) return false;
    if (filter.domainId && t.domainId !== filter.domainId) return false;
    if (filter.namespaceId && t.namespaceId !== filter.namespaceId) return false;
    return true;
  });

  const tableIds = new Set(filteredTables.map((t) => t.id));
  const filteredRelationships = schema.relationships.filter(
    (r) => tableIds.has(r.sourceTableId) && tableIds.has(r.targetTableId),
  );
  const filteredEnums = selectReferencedEnums(schema, filteredTables);

  const allowedDomainIds = new Set<string>();
  for (const t of filteredTables) {
    if (t.domainId) allowedDomainIds.add(t.domainId);
  }
  if (filter.domainId) {
    allowedDomainIds.add(filter.domainId);
  } else if (subsetDiagram && subsetDiagram.mode === "domain") {
    for (const did of subsetDiagram.domainIds) allowedDomainIds.add(did);
  }
  const filteredDomains = schema.domains.filter((d) => allowedDomainIds.has(d.id));

  const usedNamespaceIds = new Set<string>();
  for (const t of filteredTables) usedNamespaceIds.add(t.namespaceId);
  for (const en of filteredEnums) usedNamespaceIds.add(en.namespaceId);
  if (filter.namespaceId) usedNamespaceIds.add(filter.namespaceId);
  const filteredNamespaces = schema.namespaces.filter((ns) => usedNamespaceIds.has(ns.id));

  return {
    ...schema,
    namespaces: filteredNamespaces,
    domains: filteredDomains,
    enums: filteredEnums,
    tables: filteredTables,
    relationships: filteredRelationships,
  };
}
