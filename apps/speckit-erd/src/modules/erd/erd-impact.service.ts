import { Injectable } from "@nestjs/common";
import type {
  BlastRadiusSummary,
  CanonicalSchemaDocument,
  ErdColumn,
  ErdTable,
  SchemaDiff,
  SchemaDiffEntityChange,
  SchemaMutationOp,
  SubDiagramDocument,
} from "./erd.types.js";

function formatColumnType(col: ErdColumn): string {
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

@Injectable()
export class SchemaImpactService {
  computeBlastRadius(
    schema: CanonicalSchemaDocument,
    diagrams: SubDiagramDocument[],
    operations: SchemaMutationOp[],
  ): BlastRadiusSummary {
    const tableById = new Map(schema.tables.map((t) => [t.id, t]));
    const affectedTables = new Map<string, { id: string; name: string }>();
    const affectedRelationships = new Map<
      string,
      { id: string; name: string; sourceTableId: string; targetTableId: string }
    >();
    const affectedIndexes = new Map<string, { id: string; name: string; tableId: string }>();
    const affectedSubDiagrams = new Map<string, { id: string; name: string }>();
    let destructiveCount = 0;

    const recordTable = (table: ErdTable) => {
      affectedTables.set(table.id, { id: table.id, name: table.name });
      for (const diag of diagrams) {
        if (diag.nodes.some((n) => n.tableId === table.id)) {
          affectedSubDiagrams.set(diag.id, { id: diag.id, name: diag.name });
        }
      }
    };

    for (const op of operations) {
      if (op.op === "delete_table") {
        destructiveCount += 1;
        const table = tableById.get(op.id);
        if (!table) continue;
        recordTable(table);
        for (const idx of table.indexes) {
          affectedIndexes.set(idx.id, { id: idx.id, name: idx.name, tableId: table.id });
        }
        for (const rel of schema.relationships) {
          if (rel.sourceTableId === table.id || rel.targetTableId === table.id) {
            affectedRelationships.set(rel.id, {
              id: rel.id,
              name: rel.name || rel.id,
              sourceTableId: rel.sourceTableId,
              targetTableId: rel.targetTableId,
            });
            const other = tableById.get(rel.sourceTableId === table.id ? rel.targetTableId : rel.sourceTableId);
            if (other) affectedTables.set(other.id, { id: other.id, name: other.name });
          }
        }
      } else if (op.op === "delete_column" || (op.op === "update_column" && op.patch.dataType !== undefined)) {
        const table = tableById.get(op.tableId);
        if (!table) continue;
        const isDelete = op.op === "delete_column";
        if (isDelete) destructiveCount += 1;

        let touchesLinks = false;
        for (const idx of table.indexes) {
          if (idx.columnIds.includes(op.columnId)) {
            touchesLinks = true;
            affectedIndexes.set(idx.id, { id: idx.id, name: idx.name, tableId: table.id });
          }
        }
        for (const rel of schema.relationships) {
          const matchesSource = rel.sourceTableId === table.id && rel.sourceColumnIds.includes(op.columnId);
          const matchesTarget = rel.targetTableId === table.id && rel.targetColumnIds.includes(op.columnId);
          if (matchesSource || matchesTarget) {
            touchesLinks = true;
            affectedRelationships.set(rel.id, {
              id: rel.id,
              name: rel.name || rel.id,
              sourceTableId: rel.sourceTableId,
              targetTableId: rel.targetTableId,
            });
          }
        }
        if (isDelete || touchesLinks) {
          recordTable(table);
        }
      } else if (op.op === "delete_relationship" || op.op === "delete_namespace" || op.op === "delete_enum") {
        destructiveCount += 1;
        if (op.op === "delete_relationship") {
          const rel = schema.relationships.find((r) => r.id === op.id);
          if (rel) {
            affectedRelationships.set(rel.id, {
              id: rel.id,
              name: rel.name || rel.id,
              sourceTableId: rel.sourceTableId,
              targetTableId: rel.targetTableId,
            });
          }
        }
      }
    }

    return {
      affectedTables: [...affectedTables.values()],
      affectedRelationships: [...affectedRelationships.values()],
      affectedIndexes: [...affectedIndexes.values()],
      affectedSubDiagrams: [...affectedSubDiagrams.values()],
      destructiveCount,
    };
  }

  diffSchemas(
    fromSchema: CanonicalSchemaDocument,
    toSchema: CanonicalSchemaDocument,
    fromLabel: string,
    toLabel: string,
  ): SchemaDiff {
    const ddlLines: string[] = [`-- Structural diff: ${fromLabel} -> ${toLabel}`];
    const tableChanges: SchemaDiffEntityChange[] = [];
    const relChanges: SchemaDiffEntityChange[] = [];
    const enumChanges: SchemaDiffEntityChange[] = [];
    const domainChanges: SchemaDiffEntityChange[] = [];

    const fromTables = new Map(fromSchema.tables.map((t) => [t.id, t]));
    const toTables = new Map(toSchema.tables.map((t) => [t.id, t]));

    for (const [id, after] of toTables) {
      const before = fromTables.get(id);
      if (!before) {
        tableChanges.push({ id, name: after.name, change: "added", details: [`${after.columns.length} columns`] });
        const cols = after.columns
          .map((c) => `  ${c.name} ${formatColumnType(c)}${c.isNullable ? "" : " NOT NULL"}`)
          .join(",\n");
        ddlLines.push(`CREATE TABLE ${after.name} (\n${cols}\n);`);
      } else {
        const details: string[] = [];
        if (before.name !== after.name) {
          details.push(`Renamed from ${before.name} to ${after.name}`);
          ddlLines.push(`ALTER TABLE ${before.name} RENAME TO ${after.name};`);
        }
        const beforeCols = new Map(before.columns.map((c) => [c.id, c]));
        const afterCols = new Map(after.columns.map((c) => [c.id, c]));

        for (const [colId, col] of afterCols) {
          const prev = beforeCols.get(colId);
          if (!prev) {
            details.push(`Added column ${col.name} (${formatColumnType(col)})`);
            ddlLines.push(
              `ALTER TABLE ${after.name} ADD COLUMN ${col.name} ${formatColumnType(col)}${col.isNullable ? "" : " NOT NULL"};`,
            );
          } else if (
            prev.name !== col.name ||
            formatColumnType(prev) !== formatColumnType(col) ||
            prev.isNullable !== col.isNullable ||
            prev.isPrimaryKey !== col.isPrimaryKey ||
            prev.defaultValue !== col.defaultValue
          ) {
            details.push(`Modified column ${col.name}`);
            ddlLines.push(`-- Modify ${after.name}.${col.name} -> ${formatColumnType(col)}`);
          }
        }
        for (const [colId, col] of beforeCols) {
          if (!afterCols.has(colId)) {
            details.push(`Removed column ${col.name}`);
            ddlLines.push(`ALTER TABLE ${after.name} DROP COLUMN ${col.name};`);
          }
        }

        if (before.indexes.length !== after.indexes.length || before.constraints.length !== after.constraints.length) {
          details.push("Updated indexes or constraints");
        }
        if (before.domainId !== after.domainId || before.note !== after.note) {
          details.push("Updated table metadata");
        }

        if (details.length > 0) {
          tableChanges.push({ id, name: after.name, change: "modified", details });
        }
      }
    }

    for (const [id, before] of fromTables) {
      if (!toTables.has(id)) {
        tableChanges.push({ id, name: before.name, change: "removed" });
        ddlLines.push(`DROP TABLE ${before.name};`);
      }
    }

    diffSimpleList(fromSchema.relationships, toSchema.relationships, relChanges, (r) => r.name || r.id);
    diffSimpleList(fromSchema.enums, toSchema.enums, enumChanges, (e) => e.name);
    diffSimpleList(fromSchema.domains, toSchema.domains, domainChanges, (d) => d.name);

    const all = [...tableChanges, ...relChanges, ...enumChanges, ...domainChanges];
    return {
      fromLabel,
      toLabel,
      tables: tableChanges,
      relationships: relChanges,
      enums: enumChanges,
      domains: domainChanges,
      summary: {
        added: all.filter((c) => c.change === "added").length,
        modified: all.filter((c) => c.change === "modified").length,
        removed: all.filter((c) => c.change === "removed").length,
      },
      ddlPreview: ddlLines.join("\n"),
    };
  }
}

function diffSimpleList<T extends { id: string }>(
  beforeList: T[],
  afterList: T[],
  out: SchemaDiffEntityChange[],
  getName: (item: T) => string,
): void {
  const beforeMap = new Map(beforeList.map((i) => [i.id, i]));
  const afterMap = new Map(afterList.map((i) => [i.id, i]));

  for (const [id, after] of afterMap) {
    const before = beforeMap.get(id);
    if (!before) {
      out.push({ id, name: getName(after), change: "added" });
    } else if (JSON.stringify(before) !== JSON.stringify(after)) {
      out.push({ id, name: getName(after), change: "modified" });
    }
  }
  for (const [id, before] of beforeMap) {
    if (!afterMap.has(id)) {
      out.push({ id, name: getName(before), change: "removed" });
    }
  }
}
