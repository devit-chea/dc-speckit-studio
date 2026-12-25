import type { CodeLanguage } from "@astryxdesign/core/CodeBlock";
import type {
  CanonicalSchemaDocument,
  ErdColumn,
  ErdEnum,
  ErdExportFormat,
  ErdTable,
  SubDiagramDocument,
} from "@speckit-studio/client/browser";
import { dbmlLanguage } from "./dbml-language";

export interface ErdCodeFileSpec {
  format: ErdExportFormat;
  filename: string;
  label: string;
  language: string | CodeLanguage;
  isEditable: boolean;
}

export const ERD_CODE_FILES: readonly ErdCodeFileSpec[] = [
  {
    format: "sql",
    filename: "schema.sql",
    label: "SQL DDL",
    language: "sql",
    isEditable: true,
  },
  {
    format: "dbml",
    filename: "schema.dbml",
    label: "DBML",
    language: dbmlLanguage,
    isEditable: true,
  },
  {
    format: "json",
    filename: "schema.json",
    label: "JSON",
    language: "json",
    isEditable: true,
  },
  {
    format: "markdown",
    filename: "schema.md",
    label: "Markdown",
    language: "markdown",
    isEditable: false,
  },
  {
    format: "drawio",
    filename: "diagram.drawio",
    label: "Draw.io XML",
    language: "xml",
    isEditable: false,
  },
];

export interface SchemaCodeSymbol {
  id: string;
  kind: "enum" | "table" | "relationship";
  name: string;
  detail?: string;
  tableId?: string;
  startLine: number;
  endLine: number;
}

function fmtColType(col: ErdColumn): string {
  if (col.precision !== null && col.precision !== undefined) {
    return col.scale !== null && col.scale !== undefined
      ? `${col.dataType}(${col.precision},${col.scale})`
      : `${col.dataType}(${col.precision})`;
  }
  if (col.length !== null && col.length !== undefined) {
    return `${col.dataType}(${col.length})`;
  }
  return col.dataType;
}

function nsPrefix(schema: CanonicalSchemaDocument, namespaceId: string): string {
  const ns = schema.namespaces.find((n) => n.id === namespaceId)?.name ?? "public";
  return ns === "public" ? "" : `${ns}.`;
}

function topoSortTables(schema: CanonicalSchemaDocument): ErdTable[] {
  const tableById = new Map(schema.tables.map((t) => [t.id, t]));
  const inDegree = new Map<string, number>();
  const children = new Map<string, Set<string>>();

  for (const t of schema.tables) {
    inDegree.set(t.id, 0);
    children.set(t.id, new Set());
  }
  for (const r of schema.relationships) {
    if (r.sourceTableId === r.targetTableId) continue;
    if (!tableById.has(r.sourceTableId) || !tableById.has(r.targetTableId)) continue;
    const set = children.get(r.targetTableId)!;
    if (!set.has(r.sourceTableId)) {
      set.add(r.sourceTableId);
      inDegree.set(r.sourceTableId, (inDegree.get(r.sourceTableId) ?? 0) + 1);
    }
  }

  const queue = schema.tables
    .filter((t) => (inDegree.get(t.id) ?? 0) === 0)
    .map((t) => t.id);
  const ordered: ErdTable[] = [];
  const seen = new Set<string>();

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    ordered.push(tableById.get(id)!);
    for (const childId of children.get(id) ?? []) {
      const next = (inDegree.get(childId) ?? 1) - 1;
      inDegree.set(childId, next);
      if (next <= 0) queue.push(childId);
    }
  }
  for (const t of schema.tables) {
    if (!seen.has(t.id)) ordered.push(t);
  }
  return ordered;
}

/** Deterministic client-side code preview matching server exporter output for zero-flash IDE rendering. */
export function buildClientSchemaCode(
  schema: CanonicalSchemaDocument,
  projectName: string,
  format: ErdExportFormat,
): string {
  if (format === "json") {
    return `${JSON.stringify(schema, null, 2)}\n`;
  }

  if (format === "sql") {
    const lines: string[] = [
      `-- Portable SQL DDL Export (Project: ${schema.projectId}, Revision: ${schema.revision})`,
      "",
    ];
    for (const en of schema.enums) {
      const pref = nsPrefix(schema, en.namespaceId);
      const vals = en.values.map((v) => `'${v.replace(/'/g, "''")}'`).join(", ");
      lines.push(`CREATE TYPE ${pref}${en.name} AS ENUM (${vals});`);
    }
    if (schema.enums.length > 0) lines.push("");

    for (const table of topoSortTables(schema)) {
      const pref = nsPrefix(schema, table.namespaceId);
      if (table.note) lines.push(`-- ${table.note.replace(/\r?\n/g, " ")}`);
      const body: string[] = [];
      for (const col of [...table.columns].sort((a, b) => a.order - b.order)) {
        const parts = [`  ${col.name} ${fmtColType(col)}`];
        if (!col.isNullable) parts.push("NOT NULL");
        if (col.isUnique && !col.isPrimaryKey) parts.push("UNIQUE");
        if (col.defaultValue !== null && col.defaultValue !== "") {
          parts.push(`DEFAULT ${col.defaultValue}`);
        }
        body.push(parts.join(" "));
      }
      const pks = table.columns
        .filter((c) => c.isPrimaryKey)
        .sort((a, b) => (a.pkOrder ?? a.order) - (b.pkOrder ?? b.order));
      if (pks.length > 0) {
        body.push(`  PRIMARY KEY (${pks.map((c) => c.name).join(", ")})`);
      }
      for (const c of table.constraints) {
        if (c.kind === "unique" && c.columnIds.length > 0) {
          const names = c.columnIds.map(
            (cid) => table.columns.find((col) => col.id === cid)?.name ?? cid,
          );
          body.push(`  CONSTRAINT ${c.name} UNIQUE (${names.join(", ")})`);
        } else if (c.kind === "check" && c.expression) {
          body.push(`  CONSTRAINT ${c.name} CHECK (${c.expression})`);
        }
      }
      lines.push(`CREATE TABLE ${pref}${table.name} (\n${body.join(",\n")}\n);`);
      for (const idx of table.indexes) {
        const names = idx.columnIds.map(
          (cid) => table.columns.find((col) => col.id === cid)?.name ?? cid,
        );
        const where = idx.filterNote ? ` WHERE ${idx.filterNote}` : "";
        lines.push(
          `CREATE ${idx.isUnique ? "UNIQUE " : ""}INDEX ${idx.name} ON ${pref}${table.name} (${names.join(", ")})${where};`,
        );
      }
      lines.push("");
    }

    const tableById = new Map(schema.tables.map((t) => [t.id, t]));
    for (const rel of schema.relationships) {
      const src = tableById.get(rel.sourceTableId);
      const tgt = tableById.get(rel.targetTableId);
      if (!src || !tgt) continue;
      const srcPref = nsPrefix(schema, src.namespaceId);
      const tgtPref = nsPrefix(schema, tgt.namespaceId);
      const srcCols = rel.sourceColumnIds.map(
        (id) => src.columns.find((c) => c.id === id)?.name ?? id,
      );
      const tgtCols = rel.targetColumnIds.map(
        (id) => tgt.columns.find((c) => c.id === id)?.name ?? id,
      );
      lines.push(
        `ALTER TABLE ${srcPref}${src.name} ADD CONSTRAINT ${rel.name || `fk_${src.name}_${tgt.name}`} FOREIGN KEY (${srcCols.join(", ")}) REFERENCES ${tgtPref}${tgt.name} (${tgtCols.join(", ")}) ON DELETE ${rel.onDelete} ON UPDATE ${rel.onUpdate};`,
      );
    }
    return `${lines.join("\n").trim()}\n`;
  }

  if (format === "dbml") {
    const lines: string[] = [
      `// DBML Export (Project: ${schema.projectId}, Revision: ${schema.revision})`,
      "",
    ];
    for (const en of schema.enums) {
      const pref = nsPrefix(schema, en.namespaceId);
      lines.push(`Enum ${pref}${en.name} {`);
      for (const v of en.values) lines.push(`  ${v}`);
      lines.push("}", "");
    }
    for (const table of schema.tables) {
      const pref = nsPrefix(schema, table.namespaceId);
      lines.push(`Table ${pref}${table.name} {`);
      for (const col of [...table.columns].sort((a, b) => a.order - b.order)) {
        const attrs: string[] = [];
        if (col.isPrimaryKey) attrs.push("pk");
        if (!col.isNullable) attrs.push("not null");
        if (col.isUnique) attrs.push("unique");
        if (col.isAutoIncrement) attrs.push("increment");
        if (col.defaultValue !== null && col.defaultValue !== "") {
          attrs.push(`default: \`${col.defaultValue}\``);
        }
        if (col.note) attrs.push(`note: '${col.note.replace(/'/g, "\\'")}'`);
        lines.push(
          `  ${col.name} ${fmtColType(col)}${attrs.length ? ` [${attrs.join(", ")}]` : ""}`,
        );
      }
      if (table.note) lines.push(`  Note: '${table.note.replace(/'/g, "\\'")}'`);
      if (table.indexes.length > 0) {
        lines.push("", "  indexes {");
        for (const idx of table.indexes) {
          const names = idx.columnIds.map(
            (id) => table.columns.find((c) => c.id === id)?.name ?? id,
          );
          lines.push(
            `    (${names.join(", ")}) [name: '${idx.name}'${idx.isUnique ? ", unique" : ""}]`,
          );
        }
        lines.push("  }");
      }
      lines.push("}", "");
    }
    for (const dom of schema.domains) {
      const members = schema.tables.filter((t) => t.domainId === dom.id);
      if (members.length === 0) continue;
      lines.push(`TableGroup ${dom.name.replace(/\s+/g, "_")} {`);
      for (const m of members) lines.push(`  ${m.name}`);
      lines.push("}", "");
    }
    const tableById = new Map(schema.tables.map((t) => [t.id, t]));
    for (const rel of schema.relationships) {
      const src = tableById.get(rel.sourceTableId);
      const tgt = tableById.get(rel.targetTableId);
      if (!src || !tgt) continue;
      const srcCol = src.columns.find((c) => c.id === rel.sourceColumnIds[0])?.name;
      const tgtCol = tgt.columns.find((c) => c.id === rel.targetColumnIds[0])?.name;
      if (!srcCol || !tgtCol) continue;
      const op = rel.cardinality === "1:1" ? "-" : rel.cardinality === "M:N" ? "<>" : ">";
      const attrs: string[] = [];
      if (rel.onDelete !== "NO ACTION") {
        attrs.push(`delete: ${rel.onDelete.toLowerCase()}`);
      }
      if (rel.onUpdate !== "NO ACTION") {
        attrs.push(`update: ${rel.onUpdate.toLowerCase()}`);
      }
      lines.push(
        `Ref ${rel.name || `fk_${src.name}_${tgt.name}`}: ${src.name}.${srcCol} ${op} ${tgt.name}.${tgtCol}${attrs.length ? ` [${attrs.join(", ")}]` : ""}`,
      );
    }
    return `${lines.join("\n").trim()}\n`;
  }

  if (format === "markdown") {
    const domainById = new Map(schema.domains.map((d) => [d.id, d.name]));
    const nsById = new Map(schema.namespaces.map((n) => [n.id, n.name]));
    const lines: string[] = [
      `# ${projectName} — Schema Documentation`,
      "",
      `- **Project ID**: \`${schema.projectId}\``,
      `- **Revision**: \`${schema.revision}\``,
      `- **Tables**: ${schema.tables.length} | **Relationships**: ${schema.relationships.length} | **Domains**: ${schema.domains.length}`,
      "",
      "## Entities",
      "",
    ];
    for (const t of schema.tables) {
      const ns = nsById.get(t.namespaceId) ?? "public";
      const dom = t.domainId ? domainById.get(t.domainId) : undefined;
      lines.push(`### \`${ns}.${t.name}\`${dom ? ` (${dom})` : ""}`, "");
      if (t.note) lines.push(t.note, "");
      lines.push("| Column | Type | Key | Nullable | Default | Notes |");
      lines.push("|--------|------|-----|----------|---------|-------|");
      for (const c of [...t.columns].sort((a, b) => a.order - b.order)) {
        const key = c.isPrimaryKey ? "PK" : c.isUnique ? "UQ" : "";
        lines.push(
          `| \`${c.name}\` | \`${fmtColType(c)}\` | ${key} | ${c.isNullable ? "NULL" : "NOT NULL"} | ${c.defaultValue ?? ""} | ${c.note} |`,
        );
      }
      lines.push("");
    }
    return lines.join("\n");
  }

  return "";
}

/** Extracts navigable IDE outline symbols (enums, tables, relationships) with 1-based line ranges. */
export function extractCodeSymbols(
  content: string,
  format: ErdExportFormat,
  schema: CanonicalSchemaDocument,
): SchemaCodeSymbol[] {
  if (!content) return [];
  const lines = content.split("\n");
  const tableByName = new Map(schema.tables.map((t) => [t.name, t]));
  const symbols: SchemaCodeSymbol[] = [];

  if (format === "sql") {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const enumMatch = line.match(/^CREATE\s+TYPE\s+(?:[\w"]+\.)?([\w"]+)\s+AS\s+ENUM/i);
      if (enumMatch) {
        const name = enumMatch[1]!.replace(/"/g, "");
        symbols.push({
          id: `enum:${name}:${i}`,
          kind: "enum",
          name,
          startLine: i + 1,
          endLine: i + 1,
        });
        continue;
      }
      const tableMatch = line.match(/^CREATE\s+TABLE\s+(?:[\w"]+\.)?([\w"]+)\s*\(/i);
      if (tableMatch) {
        const name = tableMatch[1]!.replace(/"/g, "");
        let end = i;
        while (end < lines.length && !lines[end]!.trimEnd().endsWith(");")) {
          end += 1;
        }
        const tableObj = tableByName.get(name);
        symbols.push({
          id: `table:${tableObj?.id ?? name}:${i}`,
          kind: "table",
          name,
          detail: tableObj ? `${tableObj.columns.length} cols` : undefined,
          tableId: tableObj?.id,
          startLine: i + 1,
          endLine: Math.min(end + 1, lines.length),
        });
        continue;
      }
      const fkMatch = line.match(/^ALTER\s+TABLE\s+(?:[\w"]+\.)?([\w"]+)\s+ADD\s+CONSTRAINT\s+([\w"]+)\s+FOREIGN\s+KEY/i);
      if (fkMatch) {
        const srcName = fkMatch[1]!.replace(/"/g, "");
        const relName = fkMatch[2]!.replace(/"/g, "");
        symbols.push({
          id: `rel:${relName}:${i}`,
          kind: "relationship",
          name: relName,
          detail: srcName,
          tableId: tableByName.get(srcName)?.id,
          startLine: i + 1,
          endLine: i + 1,
        });
      }
    }
    return symbols;
  }

  if (format === "dbml") {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const enumMatch = line.match(/^Enum\s+(?:[\w"]+\.)?([\w"]+)\s*\{/);
      if (enumMatch) {
        const name = enumMatch[1]!.replace(/"/g, "");
        let end = i;
        while (end < lines.length && lines[end]!.trim() !== "}") end += 1;
        symbols.push({
          id: `enum:${name}:${i}`,
          kind: "enum",
          name,
          startLine: i + 1,
          endLine: Math.min(end + 1, lines.length),
        });
        continue;
      }
      const tableMatch = line.match(/^Table\s+(?:[\w"]+\.)?([\w"]+)\s*\{/);
      if (tableMatch) {
        const name = tableMatch[1]!.replace(/"/g, "");
        let depth = 0;
        let end = i;
        for (let j = i; j < lines.length; j++) {
          for (const ch of lines[j]!) {
            if (ch === "{") depth += 1;
            else if (ch === "}") depth -= 1;
          }
          end = j;
          if (depth <= 0) break;
        }
        const tableObj = tableByName.get(name);
        symbols.push({
          id: `table:${tableObj?.id ?? name}:${i}`,
          kind: "table",
          name,
          detail: tableObj ? `${tableObj.columns.length} cols` : undefined,
          tableId: tableObj?.id,
          startLine: i + 1,
          endLine: Math.min(end + 1, lines.length),
        });
        continue;
      }
      const refMatch = line.match(/^Ref\s+([\w"]+)\s*:/);
      if (refMatch) {
        const name = refMatch[1]!.replace(/"/g, "");
        symbols.push({
          id: `rel:${name}:${i}`,
          kind: "relationship",
          name,
          startLine: i + 1,
          endLine: i + 1,
        });
      }
    }
    return symbols;
  }

  if (format === "markdown") {
    for (let i = 0; i < lines.length; i++) {
      const match = lines[i]!.match(/^###\s+`(?:[^.`]+\.)?([^`]+)`/);
      if (match) {
        const name = match[1]!;
        let end = i + 1;
        while (end < lines.length && !lines[end]!.startsWith("### ")) end += 1;
        const tableObj = tableByName.get(name);
        symbols.push({
          id: `table:${tableObj?.id ?? name}:${i}`,
          kind: "table",
          name,
          detail: tableObj ? `${tableObj.columns.length} cols` : undefined,
          tableId: tableObj?.id,
          startLine: i + 1,
          endLine: Math.max(i + 1, end),
        });
      }
    }
    return symbols;
  }

  if (format === "json") {
    for (const t of schema.tables) {
      const idNeedle = `"id": "${t.id}"`;
      const idx = lines.findIndex((l) => l.includes(idNeedle));
      if (idx >= 0) {
        const start = Math.max(0, idx - 1);
        symbols.push({
          id: `table:${t.id}`,
          kind: "table",
          name: t.name,
          detail: `${t.columns.length} cols`,
          tableId: t.id,
          startLine: start + 1,
          endLine: Math.min(idx + 3, lines.length),
        });
      }
    }
    return symbols;
  }

  return symbols;
}

/** Returns 1-based line numbers containing the case-insensitive search query. */
export function findMatchingLines(content: string, query: string): number[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const lines = content.split("\n");
  const matches: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.toLowerCase().includes(needle)) {
      matches.push(i + 1);
    }
  }
  return matches;
}

export function expandLineRange(startLine: number, endLine: number): number[] {
  const out: number[] = [];
  const safeEnd = Math.min(endLine, startLine + 200);
  for (let l = startLine; l <= safeEnd; l++) {
    out.push(l);
  }
  return out;
}

export function formatByteSize(text: string): string {
  const bytes = new TextEncoder().encode(text).byteLength;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const MAX_SCOPE_SLUG_LENGTH = 48;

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
 * Projects a CanonicalSchemaDocument on the client to match the active header-top diagram
 * for zero-flash Code view rendering and scoped symbol outline extraction.
 */
export function projectSchemaForDiagram(
  schema: CanonicalSchemaDocument,
  activeDiagram: SubDiagramDocument | null,
  scope: "diagram" | "project",
): CanonicalSchemaDocument {
  if (scope === "project" || !activeDiagram || activeDiagram.mode === "all") {
    return schema;
  }

  const nodeTableIds = new Set(activeDiagram.nodes.map((n) => n.tableId));
  const filteredTables = schema.tables.filter((t) => nodeTableIds.has(t.id));
  const tableIds = new Set(filteredTables.map((t) => t.id));
  const filteredRelationships = schema.relationships.filter(
    (r) => tableIds.has(r.sourceTableId) && tableIds.has(r.targetTableId),
  );
  const filteredEnums = selectReferencedEnums(schema, filteredTables);

  const allowedDomainIds = new Set<string>();
  for (const t of filteredTables) {
    if (t.domainId) allowedDomainIds.add(t.domainId);
  }
  if (activeDiagram.mode === "domain") {
    for (const did of activeDiagram.domainIds) allowedDomainIds.add(did);
  }
  const filteredDomains = schema.domains.filter((d) => allowedDomainIds.has(d.id));

  const usedNamespaceIds = new Set<string>();
  for (const t of filteredTables) usedNamespaceIds.add(t.namespaceId);
  for (const en of filteredEnums) usedNamespaceIds.add(en.namespaceId);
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

/** Formats the download/breadcrumb filename matching server export naming conventions. */
export function formatScopedExportFilename(
  projectId: string,
  format: ErdExportFormat,
  activeDiagram: SubDiagramDocument | null,
  scope: "diagram" | "project",
): string {
  const isSubset = scope === "diagram" && Boolean(activeDiagram && activeDiagram.mode !== "all");
  const suffix = isSubset && activeDiagram
    ? `-${sanitizeScopeSlug(activeDiagram.name, activeDiagram.id)}`
    : "";

  switch (format) {
    case "sql":
      return `${projectId}${suffix}.sql`;
    case "dbml":
      return `${projectId}${suffix}.dbml`;
    case "markdown":
      return `${projectId}${suffix}.md`;
    case "json":
      return `${projectId}${suffix}.schema.json`;
    case "drawio":
      if (isSubset && activeDiagram) {
        return `${projectId}${suffix}.drawio`;
      }
      return activeDiagram ? `${projectId}-${activeDiagram.id}.drawio` : `${projectId}.drawio`;
  }
}

export interface CodeScopeDescriptor {
  label: string;
  tableCount: number;
  isSubset: boolean;
}

/** Summarizes the currently rendered Code view scope for badges and labels. */
export function describeCodeScope(
  schema: CanonicalSchemaDocument,
  scopedSchema: CanonicalSchemaDocument,
  activeDiagram: SubDiagramDocument | null,
  scope: "diagram" | "project",
): CodeScopeDescriptor {
  if (scope === "project" || !activeDiagram) {
    return {
      label: "Full Project",
      tableCount: schema.tables.length,
      isSubset: false,
    };
  }
  if (activeDiagram.mode === "all") {
    return {
      label: activeDiagram.name || "All Domains",
      tableCount: schema.tables.length,
      isSubset: false,
    };
  }
  return {
    label: activeDiagram.name,
    tableCount: scopedSchema.tables.length,
    isSubset: true,
  };
}
