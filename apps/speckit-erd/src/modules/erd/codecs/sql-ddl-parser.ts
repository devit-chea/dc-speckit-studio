import type {
  CanonicalSchemaDocument,
  ErdColumn,
  ErdConstraint,
  ErdEnum,
  ErdIndex,
  ErdRelationship,
  ErdTable,
  ReferentialAction,
} from "../erd.types.js";
import { newErdEntityId } from "../erd-op-engine.js";
import type { ParsedSchemaResult } from "./dbml-parser.js";

function cleanIdent(raw: string): string {
  return raw.trim().replace(/^["`\[\]]+|["`\[\]]+$/g, "");
}

function splitSchemaTable(raw: string): { ns: string; name: string } {
  const parts = raw.split(".").map(cleanIdent).filter(Boolean);
  if (parts.length >= 2) return { ns: parts[0]!, name: parts[1]! };
  return { ns: "public", name: parts[0] ?? "unnamed" };
}

function splitTopLevelCommas(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inSingle = false;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (ch === "'" && body[i - 1] !== "\\") inSingle = !inSingle;
    if (inSingle) continue;
    if (ch === "(") depth += 1;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      parts.push(body.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = body.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function splitSqlStatements(sql: string): string[] {
  const withoutComments = sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "");
  const stmts: string[] = [];
  let inSingle = false;
  let start = 0;
  for (let i = 0; i < withoutComments.length; i++) {
    const ch = withoutComments[i]!;
    if (ch === "'" && withoutComments[i - 1] !== "\\") inSingle = !inSingle;
    if (!inSingle && ch === ";") {
      const s = withoutComments.slice(start, i).trim();
      if (s) stmts.push(s);
      start = i + 1;
    }
  }
  const tail = withoutComments.slice(start).trim();
  if (tail) stmts.push(tail);
  return stmts;
}

function parseSqlAction(clause: string, kind: "DELETE" | "UPDATE"): ReferentialAction {
  const m = clause.match(new RegExp(`ON\\s+${kind}\\s+(CASCADE|RESTRICT|SET\\s+NULL|SET\\s+DEFAULT|NO\\s+ACTION)`, "i"));
  if (!m) return "NO ACTION";
  return m[1]!.toUpperCase().replace(/\s+/g, " ") as ReferentialAction;
}

/**
 * Zero-dependency standard SQL DDL parser supporting CREATE TABLE, CREATE TYPE ... AS ENUM,
 * CREATE [UNIQUE] INDEX, inline & table-level PK/FK/UNIQUE/CHECK constraints, and ALTER TABLE ADD FOREIGN KEY.
 * Vendor-specific views, triggers, procedures, and pragmas are reported in `warnings[]` non-destructively.
 */
export function parseSqlDdl(content: string, projectId: string): ParsedSchemaResult {
  const now = new Date().toISOString();
  const warnings: string[] = [];
  const namespaces = [{ id: "ns_default", name: "public", description: "Default namespace", createdAt: now, updatedAt: now }];
  const nsByName = new Map<string, string>([["public", "ns_default"]]);
  const enums: ErdEnum[] = [];
  const tables: ErdTable[] = [];
  const relationships: ErdRelationship[] = [];

  interface PendingFk {
    name?: string;
    srcTable: string;
    srcCols: string[];
    tgtTable: string;
    tgtCols: string[];
    onDelete: ReferentialAction;
    onUpdate: ReferentialAction;
  }
  const pendingFks: PendingFk[] = [];

  const ensureNs = (name: string): string => {
    const key = name.toLowerCase();
    const existing = nsByName.get(key);
    if (existing) return existing;
    const id = newErdEntityId("ns");
    namespaces.push({ id, name, description: "", createdAt: now, updatedAt: now });
    nsByName.set(key, id);
    return id;
  };

  for (const stmt of splitSqlStatements(content)) {
    // 1. CREATE TYPE ... AS ENUM (...)
    const enumMatch = stmt.match(/^CREATE\s+TYPE\s+([^\s]+)\s+AS\s+ENUM\s*\(([\s\S]+)\)$/i);
    if (enumMatch) {
      const { ns, name } = splitSchemaTable(enumMatch[1]!);
      const vals = splitTopLevelCommas(enumMatch[2]!)
        .map((v) => v.trim().replace(/^'|'$/g, ""))
        .filter(Boolean);
      if (vals.length > 0) {
        enums.push({
          id: newErdEntityId("enum"),
          namespaceId: ensureNs(ns),
          name,
          values: [...new Set(vals)],
          note: "",
          createdAt: now,
          updatedAt: now,
        });
      }
      continue;
    }

    // 2. CREATE TABLE
    const tableMatch = stmt.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)\s*\(([\s\S]+)\)$/i);
    if (tableMatch) {
      const { ns, name } = splitSchemaTable(tableMatch[1]!);
      const namespaceId = ensureNs(ns);
      const tableId = newErdEntityId("tbl");
      const columns: ErdColumn[] = [];
      const indexes: ErdIndex[] = [];
      const constraints: ErdConstraint[] = [];

      for (const item of splitTopLevelCommas(tableMatch[2]!)) {
        const pkMatch = item.match(/^(?:CONSTRAINT\s+\S+\s+)?PRIMARY\s+KEY\s*\(([^)]+)\)/i);
        if (pkMatch) {
          const pkCols = pkMatch[1]!.split(",").map(cleanIdent);
          pkCols.forEach((cn, idx) => {
            const col = columns.find((c) => c.name.toLowerCase() === cn.toLowerCase());
            if (col) {
              col.isPrimaryKey = true;
              col.pkOrder = idx + 1;
              col.isNullable = false;
            }
          });
          continue;
        }

        const fkMatch = item.match(
          /^(?:CONSTRAINT\s+([^\s]+)\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+([^\s(]+)\s*\(([^)]+)\)([\s\S]*)$/i,
        );
        if (fkMatch) {
          pendingFks.push({
            name: fkMatch[1] ? cleanIdent(fkMatch[1]) : undefined,
            srcTable: name,
            srcCols: fkMatch[2]!.split(",").map(cleanIdent),
            tgtTable: splitSchemaTable(fkMatch[3]!).name,
            tgtCols: fkMatch[4]!.split(",").map(cleanIdent),
            onDelete: parseSqlAction(fkMatch[5] ?? "", "DELETE"),
            onUpdate: parseSqlAction(fkMatch[5] ?? "", "UPDATE"),
          });
          continue;
        }

        const uqMatch = item.match(/^(?:CONSTRAINT\s+([^\s]+)\s+)?UNIQUE\s*\(([^)]+)\)/i);
        if (uqMatch) {
          const colNames = uqMatch[2]!.split(",").map(cleanIdent);
          const colIds = colNames
            .map((cn) => columns.find((c) => c.name.toLowerCase() === cn.toLowerCase())?.id)
            .filter((id): id is string => Boolean(id));
          if (colIds.length > 0) {
            constraints.push({
              id: newErdEntityId("chk"),
              name: uqMatch[1] ? cleanIdent(uqMatch[1]) : `uq_${name}_${colNames.join("_")}`,
              kind: "unique",
              columnIds: colIds,
              expression: null,
              note: "",
            });
          }
          continue;
        }

        const chkMatch = item.match(/^(?:CONSTRAINT\s+([^\s]+)\s+)?CHECK\s*\(([\s\S]+)\)$/i);
        if (chkMatch) {
          constraints.push({
            id: newErdEntityId("chk"),
            name: chkMatch[1] ? cleanIdent(chkMatch[1]) : `chk_${name}_${constraints.length + 1}`,
            kind: "check",
            columnIds: [],
            expression: chkMatch[2]!.trim(),
            note: "",
          });
          continue;
        }

        // Column definition
        const colMatch = item.match(/^("[^"]+"|`[^`]+`|\S+)\s+([A-Za-z0-9_]+(?:\s+varying)?(?:\s*\(\s*\d+(?:\s*,\s*\d+)?\s*\))?)([\s\S]*)$/i);
        if (!colMatch) {
          warnings.push(`Skipped unrecognized clause in table "${name}": ${item.slice(0, 80)}`);
          continue;
        }
        const colName = cleanIdent(colMatch[1]!);
        const rawType = colMatch[2]!.trim();
        const rest = colMatch[3] ?? "";

        const typeParts = rawType.match(/^([A-Za-z0-9_\s]+?)(?:\(\s*(\d+)(?:\s*,\s*(\d+))?\s*\))?$/);
        const baseType = typeParts?.[1]?.trim() || rawType;
        const n1 = typeParts?.[2] ? Number.parseInt(typeParts[2], 10) : null;
        const n2 = typeParts?.[3] ? Number.parseInt(typeParts[3], 10) : null;
        const isDecimal = /^(decimal|numeric)$/i.test(baseType);

        const isPrimaryKey = /\bPRIMARY\s+KEY\b/i.test(rest);
        const isNotNull = isPrimaryKey || /\bNOT\s+NULL\b/i.test(rest);
        const isUnique = /\bUNIQUE\b/i.test(rest);
        const isAutoIncrement = /\b(AUTO_INCREMENT|AUTOINCREMENT|IDENTITY|SERIAL)\b/i.test(`${baseType} ${rest}`);
        const defMatch = rest.match(/\bDEFAULT\s+('[^']*'|\S+)/i);

        const colId = newErdEntityId("col");
        columns.push({
          id: colId,
          name: colName,
          dataType: baseType,
          length: !isDecimal && n2 === null ? n1 : null,
          precision: isDecimal || n2 !== null ? n1 : null,
          scale: n2,
          isPrimaryKey,
          pkOrder: isPrimaryKey ? columns.filter((c) => c.isPrimaryKey).length + 1 : null,
          isNullable: !isNotNull,
          isUnique,
          isAutoIncrement,
          defaultValue: defMatch ? defMatch[1]!.trim() : null,
          note: "",
          order: columns.length,
        });

        const inlineRef = rest.match(/\bREFERENCES\s+([^\s(]+)\s*\(([^)]+)\)([\s\S]*)$/i);
        if (inlineRef) {
          pendingFks.push({
            srcTable: name,
            srcCols: [colName],
            tgtTable: splitSchemaTable(inlineRef[1]!).name,
            tgtCols: inlineRef[2]!.split(",").map(cleanIdent),
            onDelete: parseSqlAction(inlineRef[3] ?? "", "DELETE"),
            onUpdate: parseSqlAction(inlineRef[3] ?? "", "UPDATE"),
          });
        }
      }

      tables.push({
        id: tableId,
        namespaceId,
        domainId: null,
        name,
        note: "",
        tags: [],
        columns,
        indexes,
        constraints,
        createdAt: now,
        updatedAt: now,
      });
      continue;
    }

    // 3. CREATE [UNIQUE] INDEX
    const idxMatch = stmt.match(
      /^CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s]+)\s+ON\s+([^\s(]+)\s*\(([^)]+)\)(?:\s+WHERE\s+([\s\S]+))?$/i,
    );
    if (idxMatch) {
      const isUnique = Boolean(idxMatch[1]);
      const idxName = cleanIdent(idxMatch[2]!);
      const { name: tblName } = splitSchemaTable(idxMatch[3]!);
      const colNames = idxMatch[4]!.split(",").map((c) => cleanIdent(c.trim().split(/\s+/)[0]!));
      const tbl = tables.find((t) => t.name.toLowerCase() === tblName.toLowerCase());
      if (tbl) {
        const colIds = colNames
          .map((cn) => tbl.columns.find((c) => c.name.toLowerCase() === cn.toLowerCase())?.id)
          .filter((id): id is string => Boolean(id));
        if (colIds.length > 0) {
          tbl.indexes.push({
            id: newErdEntityId("idx"),
            name: idxName,
            columnIds: colIds,
            isUnique,
            filterNote: idxMatch[5]?.trim() ?? null,
            note: "",
          });
        }
      } else {
        warnings.push(`Skipped index "${idxName}": table "${tblName}" not found`);
      }
      continue;
    }

    // 4. ALTER TABLE ... ADD [CONSTRAINT ...] FOREIGN KEY
    const alterFk = stmt.match(
      /^ALTER\s+TABLE\s+([^\s]+)\s+ADD\s+(?:CONSTRAINT\s+([^\s]+)\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+([^\s(]+)\s*\(([^)]+)\)([\s\S]*)$/i,
    );
    if (alterFk) {
      pendingFks.push({
        name: alterFk[2] ? cleanIdent(alterFk[2]) : undefined,
        srcTable: splitSchemaTable(alterFk[1]!).name,
        srcCols: alterFk[3]!.split(",").map(cleanIdent),
        tgtTable: splitSchemaTable(alterFk[4]!).name,
        tgtCols: alterFk[5]!.split(",").map(cleanIdent),
        onDelete: parseSqlAction(alterFk[6] ?? "", "DELETE"),
        onUpdate: parseSqlAction(alterFk[6] ?? "", "UPDATE"),
      });
      continue;
    }

    // Non-fatal skipped statement (CREATE TRIGGER, CREATE VIEW, CREATE FUNCTION, SET, etc.)
    warnings.push(`Skipped unsupported SQL statement: ${stmt.slice(0, 90)}`);
  }

  // Resolve pending foreign keys
  const tableByLower = new Map(tables.map((t) => [t.name.toLowerCase(), t]));
  for (const fk of pendingFks) {
    const src = tableByLower.get(fk.srcTable.toLowerCase());
    const tgt = tableByLower.get(fk.tgtTable.toLowerCase());
    if (!src || !tgt) {
      warnings.push(`Skipped unresolved FOREIGN KEY: ${fk.srcTable} -> ${fk.tgtTable}`);
      continue;
    }
    const srcIds = fk.srcCols
      .map((cn) => src.columns.find((c) => c.name.toLowerCase() === cn.toLowerCase())?.id)
      .filter((id): id is string => Boolean(id));
    const tgtIds = fk.tgtCols
      .map((cn) => tgt.columns.find((c) => c.name.toLowerCase() === cn.toLowerCase())?.id)
      .filter((id): id is string => Boolean(id));
    if (srcIds.length === 0 || srcIds.length !== tgtIds.length) {
      warnings.push(`Skipped FK with unresolved columns: ${fk.srcTable}(${fk.srcCols.join(",")})`);
      continue;
    }
    const isIdentifying = srcIds.every((id) => src.columns.find((c) => c.id === id)?.isPrimaryKey);
    relationships.push({
      id: newErdEntityId("rel"),
      name: fk.name ?? `fk_${src.name}_${tgt.name}`,
      sourceTableId: src.id,
      sourceColumnIds: srcIds,
      targetTableId: tgt.id,
      targetColumnIds: tgtIds,
      cardinality: "1:N",
      isIdentifying,
      onDelete: fk.onDelete,
      onUpdate: fk.onUpdate,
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
      domains: [],
      enums,
      tables,
      relationships,
      createdAt: now,
      updatedAt: now,
    },
    warnings,
  };
}
