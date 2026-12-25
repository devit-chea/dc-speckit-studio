import type {
  CanonicalSchemaDocument,
  ErdColumn,
  ErdDomain,
  ErdEnum,
  ErdIndex,
  ErdRelationship,
  ErdTable,
  ReferentialAction,
  RelationshipCardinality,
} from "../erd.types.js";
import { DOMAIN_COLOR_TOKENS } from "../erd.types.js";
import { newErdEntityId } from "../erd-op-engine.js";

export interface ParsedSchemaResult {
  schema: CanonicalSchemaDocument;
  warnings: string[];
}

function stripQuotes(s: string): string {
  return s.trim().replace(/^["'`]|["'`]$/g, "");
}

function splitNamespaceAndName(raw: string): { ns: string; name: string } {
  const parts = raw.split(".").map(stripQuotes).filter(Boolean);
  if (parts.length >= 2) {
    return { ns: parts[0]!, name: parts[1]! };
  }
  return { ns: "public", name: parts[0] ?? "unnamed" };
}

function parseTypeSpec(rawType: string): { dataType: string; length: number | null; precision: number | null; scale: number | null } {
  const cleaned = stripQuotes(rawType);
  const m = cleaned.match(/^([A-Za-z0-9_:\s]+)\((\d+)(?:\s*,\s*(\d+))?\)$/);
  if (!m) {
    return { dataType: cleaned || "text", length: null, precision: null, scale: null };
  }
  const base = m[1]!.trim();
  const n1 = Number.parseInt(m[2]!, 10);
  const n2 = m[3] ? Number.parseInt(m[3], 10) : null;
  if (n2 !== null || /^(decimal|numeric)$/i.test(base)) {
    return { dataType: base, length: null, precision: n1, scale: n2 };
  }
  return { dataType: base, length: n1, precision: null, scale: null };
}

function mapAction(raw?: string): ReferentialAction {
  const upper = (raw ?? "").trim().toUpperCase().replace(/_/g, " ");
  if (upper === "CASCADE" || upper === "RESTRICT" || upper === "SET NULL" || upper === "SET DEFAULT") {
    return upper;
  }
  return "NO ACTION";
}

function mapCardinality(op: string): RelationshipCardinality {
  if (op === "-") return "1:1";
  if (op === "<>") return "M:N";
  return "1:N";
}

/**
 * Zero-dependency DBML parser supporting Table, Enum, TableGroup, Ref, Indexes, and inline ref/note attributes.
 * Unrecognized top-level statements are reported in `warnings[]` without failing the import.
 */
export function parseDbml(content: string, projectId: string): ParsedSchemaResult {
  const now = new Date().toISOString();
  const warnings: string[] = [];
  const namespaces = [{ id: "ns_default", name: "public", description: "Default namespace", createdAt: now, updatedAt: now }];
  const nsByName = new Map<string, string>([["public", "ns_default"]]);
  const domains: ErdDomain[] = [];
  const enums: ErdEnum[] = [];
  const tables: ErdTable[] = [];
  const relationships: ErdRelationship[] = [];

  const ensureNs = (name: string): string => {
    const key = name.toLowerCase();
    const existing = nsByName.get(key);
    if (existing) return existing;
    const id = newErdEntityId("ns");
    namespaces.push({ id, name, description: "", createdAt: now, updatedAt: now });
    nsByName.set(key, id);
    return id;
  };

  interface PendingRef {
    leftTable: string;
    leftCol: string;
    op: string;
    rightTable: string;
    rightCol: string;
    onDelete: ReferentialAction;
    onUpdate: ReferentialAction;
    name?: string;
  }
  const pendingRefs: PendingRef[] = [];
  const domainTableLinks: Array<{ domainId: string; tableNames: string[] }> = [];

  // Strip // line comments (outside single quotes) and /* */ block comments
  const cleaned = content.replace(/\/\*[\s\S]*?\*\//g, "");
  const lines = cleaned.split(/\r?\n/);

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i]!.replace(/\/\/.*$/, "").trim();
    i += 1;
    if (!rawLine) continue;

    // 1. Table block
    const tableMatch = rawLine.match(/^Table\s+([^\s{]+)(?:\s+as\s+\w+)?(?:\s*\[[^\]]*\])?\s*\{$/i);
    if (tableMatch) {
      const { ns, name } = splitNamespaceAndName(tableMatch[1]!);
      const namespaceId = ensureNs(ns);
      const tableId = newErdEntityId("tbl");
      const columns: ErdColumn[] = [];
      const indexes: ErdIndex[] = [];
      let tableNote = "";
      let inIndexes = false;

      while (i < lines.length) {
        const inner = lines[i]!.replace(/\/\/.*$/, "").trim();
        i += 1;
        if (!inner) continue;
        if (inner === "}") {
          if (inIndexes) {
            inIndexes = false;
            continue;
          }
          break;
        }
        if (/^indexes\s*\{$/i.test(inner)) {
          inIndexes = true;
          continue;
        }
        if (inIndexes) {
          const idxMatch = inner.match(/^(?:\(([^)]+)\)|([^\s\[]+))(?:\s*\[([^\]]*)\])?/);
          if (idxMatch) {
            const colNames = (idxMatch[1] ?? idxMatch[2] ?? "")
              .split(",")
              .map(stripQuotes)
              .filter(Boolean);
            const attrStr = idxMatch[3] ?? "";
            const isPk = /\bpk\b/i.test(attrStr);
            const isUnique = /\bunique\b/i.test(attrStr);
            const nameMatch = attrStr.match(/name\s*:\s*['"]([^'"]+)['"]/i);
            const colIds = colNames
              .map((cn) => columns.find((c) => c.name.toLowerCase() === cn.toLowerCase())?.id)
              .filter((id): id is string => Boolean(id));
            if (isPk) {
              colIds.forEach((cid, idx) => {
                const col = columns.find((c) => c.id === cid);
                if (col) {
                  col.isPrimaryKey = true;
                  col.pkOrder = idx + 1;
                  col.isNullable = false;
                }
              });
            } else if (colIds.length > 0) {
              indexes.push({
                id: newErdEntityId("idx"),
                name: nameMatch?.[1] ?? `idx_${name}_${colNames.join("_")}`,
                columnIds: colIds,
                isUnique,
                filterNote: null,
                note: "",
              });
            }
          }
          continue;
        }
        const noteMatch = inner.match(/^Note\s*:\s*['"]([\s\S]*?)['"]$/i);
        if (noteMatch) {
          tableNote = noteMatch[1]!;
          continue;
        }

        // Column definition: col_name type_spec [attrs]
        const colMatch = inner.match(/^("[^"]+"|\S+)\s+([A-Za-z0-9_.:]+(?:\([^)]*\))?)(?:\s*\[([^\]]*)\])?/);
        if (!colMatch) {
          warnings.push(`Skipped unrecognized table body line in "${name}": ${inner.slice(0, 80)}`);
          continue;
        }
        const colName = stripQuotes(colMatch[1]!);
        const typeSpec = parseTypeSpec(colMatch[2]!);
        const attrs = colMatch[3] ?? "";
        const isPrimaryKey = /\b(pk|primary\s+key)\b/i.test(attrs);
        const isNotNull = isPrimaryKey || /\bnot\s+null\b/i.test(attrs);
        const isUnique = /\bunique\b/i.test(attrs);
        const isAutoIncrement = /\bincrement\b/i.test(attrs);
        const defMatch = attrs.match(/default\s*:\s*(`[^`]*`|'[^']*'|"[^"]*"|[^,\]]+)/i);
        const colNoteMatch = attrs.match(/note\s*:\s*['"]([^'"]*)['"]/i);

        const colId = newErdEntityId("col");
        columns.push({
          id: colId,
          name: colName,
          dataType: typeSpec.dataType,
          length: typeSpec.length,
          precision: typeSpec.precision,
          scale: typeSpec.scale,
          isPrimaryKey,
          pkOrder: isPrimaryKey ? columns.filter((c) => c.isPrimaryKey).length + 1 : null,
          isNullable: !isNotNull,
          isUnique,
          isAutoIncrement,
          defaultValue: defMatch ? defMatch[1]!.trim().replace(/^`|`$/g, "") : null,
          note: colNoteMatch?.[1] ?? "",
          order: columns.length,
        });

        // Inline ref: [ref: > users.id]
        const inlineRef = attrs.match(/ref\s*:\s*(<>|>|<|-)\s*([^\s,\]]+)\.([^\s,\]]+)/i);
        if (inlineRef) {
          const op = inlineRef[1]!;
          const targetTbl = stripQuotes(inlineRef[2]!);
          const targetCol = stripQuotes(inlineRef[3]!);
          const delMatch = attrs.match(/delete\s*:\s*([a-z\s_]+)/i);
          const updMatch = attrs.match(/update\s*:\s*([a-z\s_]+)/i);
          pendingRefs.push({
            leftTable: name,
            leftCol: colName,
            op,
            rightTable: targetTbl,
            rightCol: targetCol,
            onDelete: mapAction(delMatch?.[1]),
            onUpdate: mapAction(updMatch?.[1]),
          });
        }
      }

      tables.push({
        id: tableId,
        namespaceId,
        domainId: null,
        name,
        note: tableNote,
        tags: [],
        columns,
        indexes,
        constraints: [],
        createdAt: now,
        updatedAt: now,
      });
      continue;
    }

    // 2. Enum block
    const enumMatch = rawLine.match(/^Enum\s+([^\s{]+)\s*\{$/i);
    if (enumMatch) {
      const { ns, name } = splitNamespaceAndName(enumMatch[1]!);
      const values: string[] = [];
      while (i < lines.length) {
        const inner = lines[i]!.replace(/\/\/.*$/, "").trim();
        i += 1;
        if (!inner) continue;
        if (inner === "}") break;
        const val = stripQuotes(inner.split(/\s+/)[0]!);
        if (val) values.push(val);
      }
      if (values.length > 0) {
        enums.push({
          id: newErdEntityId("enum"),
          namespaceId: ensureNs(ns),
          name,
          values: [...new Set(values)],
          note: "",
          createdAt: now,
          updatedAt: now,
        });
      }
      continue;
    }

    // 3. TableGroup (Domain) block
    const groupMatch = rawLine.match(/^TableGroup\s+([^\s{]+)\s*\{$/i);
    if (groupMatch) {
      const domName = stripQuotes(groupMatch[1]!);
      const domId = newErdEntityId("dom");
      domains.push({
        id: domId,
        name: domName,
        description: "",
        colorToken: DOMAIN_COLOR_TOKENS[domains.length % DOMAIN_COLOR_TOKENS.length]!,
        createdAt: now,
        updatedAt: now,
      });
      const members: string[] = [];
      while (i < lines.length) {
        const inner = lines[i]!.replace(/\/\/.*$/, "").trim();
        i += 1;
        if (!inner) continue;
        if (inner === "}") break;
        members.push(splitNamespaceAndName(inner).name);
      }
      domainTableLinks.push({ domainId: domId, tableNames: members });
      continue;
    }

    // 4. Standalone Ref line: Ref: orders.user_id > users.id [delete: cascade]
    const refMatch = rawLine.match(
      /^Ref(?:\s+([^\s:]+))?\s*:\s*([^\s.]+(?:\.[^\s.]+)?)\.([^\s<>-]+)\s*(<>|>|<|-)\s*([^\s.]+(?:\.[^\s.]+)?)\.([^\s\[]+)(?:\s*\[([^\]]*)\])?/i,
    );
    if (refMatch) {
      const attrs = refMatch[7] ?? "";
      const delMatch = attrs.match(/delete\s*:\s*([a-z\s_]+)/i);
      const updMatch = attrs.match(/update\s*:\s*([a-z\s_]+)/i);
      pendingRefs.push({
        name: refMatch[1] ? stripQuotes(refMatch[1]) : undefined,
        leftTable: splitNamespaceAndName(refMatch[2]!).name,
        leftCol: stripQuotes(refMatch[3]!),
        op: refMatch[4]!,
        rightTable: splitNamespaceAndName(refMatch[5]!).name,
        rightCol: stripQuotes(refMatch[6]!),
        onDelete: mapAction(delMatch?.[1]),
        onUpdate: mapAction(updMatch?.[1]),
      });
      continue;
    }

    if (/^Project\s+/i.test(rawLine) && rawLine.endsWith("{")) {
      while (i < lines.length && lines[i]!.trim() !== "}") i += 1;
      i += 1;
      continue;
    }

    warnings.push(`Skipped unrecognized DBML statement: ${rawLine.slice(0, 100)}`);
  }

  // Assign domains from TableGroup blocks
  const tableByLower = new Map(tables.map((t) => [t.name.toLowerCase(), t]));
  for (const link of domainTableLinks) {
    for (const tName of link.tableNames) {
      const tbl = tableByLower.get(tName.toLowerCase());
      if (tbl) tbl.domainId = link.domainId;
    }
  }

  // Resolve pending Refs
  for (const ref of pendingRefs) {
    const isFlipped = ref.op === "<";
    const srcName = isFlipped ? ref.rightTable : ref.leftTable;
    const srcColName = isFlipped ? ref.rightCol : ref.leftCol;
    const tgtName = isFlipped ? ref.leftTable : ref.rightTable;
    const tgtColName = isFlipped ? ref.leftCol : ref.rightCol;

    const srcTable = tableByLower.get(srcName.toLowerCase());
    const tgtTable = tableByLower.get(tgtName.toLowerCase());
    const srcCol = srcTable?.columns.find((c) => c.name.toLowerCase() === srcColName.toLowerCase());
    const tgtCol = tgtTable?.columns.find((c) => c.name.toLowerCase() === tgtColName.toLowerCase());
    if (!srcTable || !tgtTable || !srcCol || !tgtCol) {
      warnings.push(`Skipped unresolved Ref: ${srcName}.${srcColName} -> ${tgtName}.${tgtColName}`);
      continue;
    }

    relationships.push({
      id: newErdEntityId("rel"),
      name: ref.name ?? `fk_${srcTable.name}_${tgtTable.name}`,
      sourceTableId: srcTable.id,
      sourceColumnIds: [srcCol.id],
      targetTableId: tgtTable.id,
      targetColumnIds: [tgtCol.id],
      cardinality: mapCardinality(ref.op),
      isIdentifying: srcCol.isPrimaryKey,
      onDelete: ref.onDelete,
      onUpdate: ref.onUpdate,
      note: "",
      createdAt: now,
      updatedAt: now,
    });
  }

  return {
    schema: {
      schemaVersion: 1,
      projectId,
      revision: 1,
      namespaces,
      domains,
      enums,
      tables,
      relationships,
      createdAt: now,
      updatedAt: now,
    },
    warnings,
  };
}
