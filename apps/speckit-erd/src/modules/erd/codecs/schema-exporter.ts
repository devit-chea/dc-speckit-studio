import type { CanonicalSchemaDocument, ErdColumn, ErdTable } from "../erd.types.js";

function fmtType(col: ErdColumn): string {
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

function tablePrefix(schema: CanonicalSchemaDocument, namespaceId: string): string {
  const ns = schema.namespaces.find((n) => n.id === namespaceId)?.name ?? "public";
  return ns === "public" ? "" : `${ns}.`;
}

/** Topologically sorts tables so parent tables appear before referencing child tables where acyclic. */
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

  const queue = schema.tables.filter((t) => (inDegree.get(t.id) ?? 0) === 0).map((t) => t.id);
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

export function exportToSqlDdl(schema: CanonicalSchemaDocument): string {
  const lines: string[] = [`-- Portable SQL DDL Export (Project: ${schema.projectId}, Revision: ${schema.revision})`, ""];

  for (const en of schema.enums) {
    const pref = tablePrefix(schema, en.namespaceId);
    const vals = en.values.map((v) => `'${v.replace(/'/g, "''")}'`).join(", ");
    lines.push(`CREATE TYPE ${pref}${en.name} AS ENUM (${vals});`);
  }
  if (schema.enums.length > 0) lines.push("");

  const orderedTables = topoSortTables(schema);
  for (const table of orderedTables) {
    const pref = tablePrefix(schema, table.namespaceId);
    if (table.note) lines.push(`-- ${table.note.replace(/\r?\n/g, " ")}`);
    const body: string[] = [];
    for (const col of [...table.columns].sort((a, b) => a.order - b.order)) {
      const parts = [`  ${col.name} ${fmtType(col)}`];
      if (!col.isNullable) parts.push("NOT NULL");
      if (col.isUnique && !col.isPrimaryKey) parts.push("UNIQUE");
      if (col.defaultValue !== null && col.defaultValue !== "") parts.push(`DEFAULT ${col.defaultValue}`);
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
        const names = c.columnIds.map((cid) => table.columns.find((col) => col.id === cid)?.name ?? cid);
        body.push(`  CONSTRAINT ${c.name} UNIQUE (${names.join(", ")})`);
      } else if (c.kind === "check" && c.expression) {
        body.push(`  CONSTRAINT ${c.name} CHECK (${c.expression})`);
      }
    }
    lines.push(`CREATE TABLE ${pref}${table.name} (\n${body.join(",\n")}\n);`);

    for (const idx of table.indexes) {
      const names = idx.columnIds.map((cid) => table.columns.find((col) => col.id === cid)?.name ?? cid);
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
    const srcPref = tablePrefix(schema, src.namespaceId);
    const tgtPref = tablePrefix(schema, tgt.namespaceId);
    const srcCols = rel.sourceColumnIds.map((id) => src.columns.find((c) => c.id === id)?.name ?? id);
    const tgtCols = rel.targetColumnIds.map((id) => tgt.columns.find((c) => c.id === id)?.name ?? id);
    lines.push(
      `ALTER TABLE ${srcPref}${src.name} ADD CONSTRAINT ${rel.name || `fk_${src.name}_${tgt.name}`} FOREIGN KEY (${srcCols.join(", ")}) REFERENCES ${tgtPref}${tgt.name} (${tgtCols.join(", ")}) ON DELETE ${rel.onDelete} ON UPDATE ${rel.onUpdate};`,
    );
  }

  return `${lines.join("\n").trim()}\n`;
}

export function exportToDbml(schema: CanonicalSchemaDocument): string {
  const lines: string[] = [`// DBML Export (Project: ${schema.projectId}, Revision: ${schema.revision})`, ""];

  for (const en of schema.enums) {
    const pref = tablePrefix(schema, en.namespaceId);
    lines.push(`Enum ${pref}${en.name} {`);
    for (const v of en.values) lines.push(`  ${v}`);
    lines.push("}", "");
  }

  for (const table of schema.tables) {
    const pref = tablePrefix(schema, table.namespaceId);
    lines.push(`Table ${pref}${table.name} {`);
    for (const col of [...table.columns].sort((a, b) => a.order - b.order)) {
      const attrs: string[] = [];
      if (col.isPrimaryKey) attrs.push("pk");
      if (!col.isNullable) attrs.push("not null");
      if (col.isUnique) attrs.push("unique");
      if (col.isAutoIncrement) attrs.push("increment");
      if (col.defaultValue !== null && col.defaultValue !== "") attrs.push(`default: \`${col.defaultValue}\``);
      if (col.note) attrs.push(`note: '${col.note.replace(/'/g, "\\'")}'`);
      lines.push(`  ${col.name} ${fmtType(col)}${attrs.length ? ` [${attrs.join(", ")}]` : ""}`);
    }
    if (table.note) lines.push(`  Note: '${table.note.replace(/'/g, "\\'")}'`);
    if (table.indexes.length > 0) {
      lines.push("", "  indexes {");
      for (const idx of table.indexes) {
        const names = idx.columnIds.map((id) => table.columns.find((c) => c.id === id)?.name ?? id);
        lines.push(`    (${names.join(", ")}) [name: '${idx.name}'${idx.isUnique ? ", unique" : ""}]`);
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
    if (rel.onDelete !== "NO ACTION") attrs.push(`delete: ${rel.onDelete.toLowerCase()}`);
    if (rel.onUpdate !== "NO ACTION") attrs.push(`update: ${rel.onUpdate.toLowerCase()}`);
    lines.push(
      `Ref ${rel.name || `fk_${src.name}_${tgt.name}`}: ${src.name}.${srcCol} ${op} ${tgt.name}.${tgtCol}${attrs.length ? ` [${attrs.join(", ")}]` : ""}`,
    );
  }

  return `${lines.join("\n").trim()}\n`;
}

export function exportToMarkdown(schema: CanonicalSchemaDocument, title: string): string {
  const domainById = new Map(schema.domains.map((d) => [d.id, d.name]));
  const nsById = new Map(schema.namespaces.map((n) => [n.id, n.name]));
  const tableById = new Map(schema.tables.map((t) => [t.id, t]));

  const lines: string[] = [
    `# ${title} — Schema Documentation`,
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
        `| \`${c.name}\` | \`${fmtType(c)}\` | ${key} | ${c.isNullable ? "NULL" : "NOT NULL"} | ${c.defaultValue ?? ""} | ${c.note} |`,
      );
    }
    const rels = schema.relationships.filter((r) => r.sourceTableId === t.id || r.targetTableId === t.id);
    if (rels.length > 0) {
      lines.push("", "**Relationships**:");
      for (const r of rels) {
        const s = tableById.get(r.sourceTableId)?.name ?? r.sourceTableId;
        const tgt = tableById.get(r.targetTableId)?.name ?? r.targetTableId;
        lines.push(`- \`${s}\` -> \`${tgt}\` (${r.cardinality}, ON DELETE ${r.onDelete})`);
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}
