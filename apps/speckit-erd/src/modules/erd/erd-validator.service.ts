import { Injectable } from "@nestjs/common";
import type { CanonicalSchemaDocument, ErdColumn, ErdDiagnostic, ErdTable } from "./erd.types.js";

function normalizeBaseType(dataType: string): string {
  const lower = dataType.trim().toLowerCase().replace(/\s+/g, " ");
  const base = lower.split("(")[0]!.trim();
  switch (base) {
    case "int":
    case "int4":
    case "serial":
      return "integer";
    case "int8":
    case "bigserial":
      return "bigint";
    case "int2":
    case "smallserial":
      return "smallint";
    case "bool":
      return "boolean";
    case "character varying":
    case "nvarchar":
    case "varchar":
      return "varchar";
    case "numeric":
    case "decimal":
      return "decimal";
    case "jsonb":
      return "json";
    default:
      return base;
  }
}

function isFkCoveredByIndex(table: ErdTable, fkColumnIds: string[]): boolean {
  const pkCols = table.columns
    .filter((c) => c.isPrimaryKey)
    .sort((a, b) => (a.pkOrder ?? a.order) - (b.pkOrder ?? b.order))
    .map((c) => c.id);

  const hasPrefixMatch = (cols: string[]) =>
    fkColumnIds.length > 0 &&
    cols.length >= fkColumnIds.length &&
    fkColumnIds.every((id, idx) => cols[idx] === id);

  if (hasPrefixMatch(pkCols)) return true;

  if (fkColumnIds.length === 1) {
    const col = table.columns.find((c) => c.id === fkColumnIds[0]);
    if (col?.isUnique) return true;
  }

  for (const idx of table.indexes) {
    if (hasPrefixMatch(idx.columnIds)) return true;
  }

  for (const c of table.constraints) {
    if (c.kind === "unique" && hasPrefixMatch(c.columnIds)) return true;
  }

  return false;
}

@Injectable()
export class SchemaValidatorService {
  validate(schema: CanonicalSchemaDocument): ErdDiagnostic[] {
    const diagnostics: ErdDiagnostic[] = [];
    const tableById = new Map<string, ErdTable>();
    const tableColMaps = new Map<string, Map<string, ErdColumn>>();
    const seenTableNames = new Map<string, string>();
    const connectedTables = new Set<string>();

    let seq = 0;
    const push = (diag: Omit<ErdDiagnostic, "id">) => {
      seq += 1;
      diagnostics.push({ id: `diag_${seq}`, ...diag });
    };

    for (const table of schema.tables) {
      tableById.set(table.id, table);
      const colMap = new Map<string, ErdColumn>();
      tableColMaps.set(table.id, colMap);

      const tableKey = `${table.namespaceId}:${table.name.trim().toLowerCase()}`;
      if (seenTableNames.has(tableKey)) {
        push({
          code: "DUPLICATE_TABLE_NAME",
          severity: "error",
          tableId: table.id,
          message: `Duplicate table name "${table.name}" in namespace`,
        });
      } else {
        seenTableNames.set(tableKey, table.id);
      }

      const seenCols = new Set<string>();
      let pkCount = 0;
      for (const col of table.columns) {
        colMap.set(col.id, col);
        const colKey = col.name.trim().toLowerCase();
        if (seenCols.has(colKey)) {
          push({
            code: "DUPLICATE_COLUMN_NAME",
            severity: "error",
            tableId: table.id,
            columnId: col.id,
            message: `Duplicate column "${col.name}" in table "${table.name}"`,
          });
        } else {
          seenCols.add(colKey);
        }

        if (col.isPrimaryKey) {
          pkCount += 1;
          if (col.isNullable) {
            push({
              code: "NULLABLE_PRIMARY_KEY",
              severity: "error",
              tableId: table.id,
              columnId: col.id,
              message: `Primary key column "${table.name}.${col.name}" cannot be nullable`,
            });
          }
        }
      }

      if (pkCount === 0) {
        push({
          code: "MISSING_PRIMARY_KEY",
          severity: "warning",
          tableId: table.id,
          message: `Table "${table.name}" has no primary key`,
        });
      }

      const seenNamedObjects = new Set<string>();
      for (const idx of table.indexes) {
        const key = idx.name.trim().toLowerCase();
        if (seenNamedObjects.has(key)) {
          push({
            code: "DUPLICATE_INDEX_OR_CONSTRAINT_NAME",
            severity: "error",
            tableId: table.id,
            indexId: idx.id,
            message: `Duplicate index or constraint name "${idx.name}" on table "${table.name}"`,
          });
        } else {
          seenNamedObjects.add(key);
        }
      }
      for (const c of table.constraints) {
        const key = c.name.trim().toLowerCase();
        if (seenNamedObjects.has(key)) {
          push({
            code: "DUPLICATE_INDEX_OR_CONSTRAINT_NAME",
            severity: "error",
            tableId: table.id,
            message: `Duplicate index or constraint name "${c.name}" on table "${table.name}"`,
          });
        } else {
          seenNamedObjects.add(key);
        }
      }
    }

    const adj = new Map<string, Set<string>>();
    for (const rel of schema.relationships) {
      const sourceTable = tableById.get(rel.sourceTableId);
      const targetTable = tableById.get(rel.targetTableId);
      if (!sourceTable || !targetTable) {
        push({
          code: "BROKEN_RELATIONSHIP_REF",
          severity: "error",
          relationshipId: rel.id,
          message: `Relationship "${rel.name || rel.id}" references a missing table`,
        });
        continue;
      }

      connectedTables.add(sourceTable.id);
      connectedTables.add(targetTable.id);

      if (rel.sourceColumnIds.length !== rel.targetColumnIds.length || rel.sourceColumnIds.length === 0) {
        push({
          code: "FK_COLUMN_COUNT_MISMATCH",
          severity: "error",
          relationshipId: rel.id,
          tableId: sourceTable.id,
          message: `Relationship "${rel.name || rel.id}" has mismatched source/target column counts`,
        });
        continue;
      }

      const sourceCols = tableColMaps.get(sourceTable.id)!;
      const targetCols = tableColMaps.get(targetTable.id)!;
      let brokenCol = false;
      for (let i = 0; i < rel.sourceColumnIds.length; i++) {
        const srcCol = sourceCols.get(rel.sourceColumnIds[i]!);
        const tgtCol = targetCols.get(rel.targetColumnIds[i]!);
        if (!srcCol || !tgtCol) {
          brokenCol = true;
          push({
            code: "BROKEN_RELATIONSHIP_REF",
            severity: "error",
            relationshipId: rel.id,
            tableId: sourceTable.id,
            message: `Relationship "${rel.name || rel.id}" references a missing column`,
          });
          break;
        }
        if (normalizeBaseType(srcCol.dataType) !== normalizeBaseType(tgtCol.dataType)) {
          push({
            code: "FK_TYPE_MISMATCH",
            severity: "warning",
            relationshipId: rel.id,
            tableId: sourceTable.id,
            columnId: srcCol.id,
            message: `Type mismatch on "${sourceTable.name}.${srcCol.name}" (${srcCol.dataType}) -> "${targetTable.name}.${tgtCol.name}" (${tgtCol.dataType})`,
          });
        }
      }

      if (brokenCol) continue;

      if (!isFkCoveredByIndex(sourceTable, rel.sourceColumnIds)) {
        push({
          code: "UNINDEXED_FOREIGN_KEY",
          severity: "warning",
          relationshipId: rel.id,
          tableId: sourceTable.id,
          columnId: rel.sourceColumnIds[0],
          message: `Foreign key "${rel.name || rel.id}" on "${sourceTable.name}" is not covered by an index`,
        });
      }

      if (sourceTable.id !== targetTable.id) {
        let edges = adj.get(sourceTable.id);
        if (!edges) {
          edges = new Set<string>();
          adj.set(sourceTable.id, edges);
        }
        edges.add(targetTable.id);
      }
    }

    if (schema.tables.length > 1) {
      for (const table of schema.tables) {
        if (!connectedTables.has(table.id)) {
          push({
            code: "ORPHANED_TABLE",
            severity: "warning",
            tableId: table.id,
            message: `Table "${table.name}" has no incoming or outgoing relationships`,
          });
        }
      }
    }

    // Tarjan strongly connected components for non-self foreign-key cycles
    for (const cycle of findStronglyConnectedCycles(adj)) {
      const names = cycle.map((id) => tableById.get(id)?.name ?? id);
      push({
        code: "CIRCULAR_RELATIONSHIP",
        severity: "warning",
        tableId: cycle[0],
        message: `Circular foreign-key dependency detected among tables: ${names.join(" -> ")}`,
      });
    }

    return diagnostics;
  }
}

function findStronglyConnectedCycles(adj: Map<string, Set<string>>): string[][] {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const strongConnect = (v: string) => {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      if (component.length > 1) {
        cycles.push(component.reverse());
      }
    }
  };

  for (const node of adj.keys()) {
    if (!indices.has(node)) strongConnect(node);
  }
  return cycles;
}
