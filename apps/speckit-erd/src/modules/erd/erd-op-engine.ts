import crypto from "node:crypto";
import type {
  CanonicalSchemaDocument,
  ErdColumn,
  ErdColumnInput,
  ErdDiagnostic,
  ErdDiagnosticCode,
  ErdRelationship,
  ErdTable,
  SchemaMutationOp,
} from "./erd.types.js";

export function newErdEntityId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}

function toColumn(input: ErdColumnInput, fallbackOrder: number): ErdColumn {
  const isPrimaryKey = Boolean(input.isPrimaryKey);
  return {
    id: input.id ?? newErdEntityId("col"),
    name: input.name.trim(),
    dataType: input.dataType.trim(),
    length: input.length ?? null,
    precision: input.precision ?? null,
    scale: input.scale ?? null,
    isPrimaryKey,
    pkOrder: isPrimaryKey ? (input.pkOrder ?? 1) : null,
    isNullable: isPrimaryKey ? false : (input.isNullable ?? true),
    isUnique: Boolean(input.isUnique),
    isAutoIncrement: Boolean(input.isAutoIncrement),
    defaultValue: input.defaultValue ?? null,
    note: input.note ?? "",
    order: input.order ?? fallbackOrder,
  };
}

export function applySchemaOperationsInMemory(
  baseSchema: CanonicalSchemaDocument,
  operations: SchemaMutationOp[],
): {
  nextSchema: CanonicalSchemaDocument;
  inverseOperations: SchemaMutationOp[];
  addedTableIds: string[];
  diagramOperations: Extract<SchemaMutationOp, { op: "create_sub_diagram" | "update_sub_diagram" }>[];
  operationErrors: ErdDiagnostic[];
} {
  const schema = structuredClone(baseSchema);
  const now = new Date().toISOString();
  const inverseOps: SchemaMutationOp[] = [];
  const addedTableIds: string[] = [];
  const diagramOperations: Extract<SchemaMutationOp, { op: "create_sub_diagram" | "update_sub_diagram" }>[] = [];
  const operationErrors: ErdDiagnostic[] = [];

  const err = (message: string, tableId?: string, code: ErdDiagnosticCode = "BROKEN_RELATIONSHIP_REF") => {
    operationErrors.push({
      id: `op_err_${operationErrors.length + 1}`,
      code,
      severity: "error",
      message,
      ...(tableId ? { tableId } : {}),
    });
  };

  const hasColumnIdInProject = (colId: string) =>
    schema.tables.some((t) => t.columns.some((c) => c.id === colId));

  for (const op of operations) {
    switch (op.op) {
      case "create_namespace": {
        const id = op.id ?? newErdEntityId("ns");
        if (schema.namespaces.some((n) => n.id === id || n.name.toLowerCase() === op.name.toLowerCase())) {
          err(`Namespace "${op.name}" already exists`);
          break;
        }
        schema.namespaces.push({ id, name: op.name.trim(), description: op.description ?? "", createdAt: now, updatedAt: now });
        inverseOps.push({ op: "delete_namespace", id });
        break;
      }
      case "update_namespace": {
        const ns = schema.namespaces.find((n) => n.id === op.id);
        if (!ns) {
          err(`Namespace "${op.id}" not found`);
          break;
        }
        inverseOps.push({ op: "update_namespace", id: ns.id, name: ns.name, description: ns.description });
        if (op.name !== undefined) ns.name = op.name.trim();
        if (op.description !== undefined) ns.description = op.description;
        ns.updatedAt = now;
        break;
      }
      case "delete_namespace": {
        if (schema.namespaces.length <= 1) {
          err("Cannot delete the last remaining namespace");
          break;
        }
        const idx = schema.namespaces.findIndex((n) => n.id === op.id);
        if (idx === -1) {
          err(`Namespace "${op.id}" not found`);
          break;
        }
        const removed = schema.namespaces.splice(idx, 1)[0]!;
        const fallbackNs = schema.namespaces[0]!.id;
        for (const t of schema.tables) if (t.namespaceId === removed.id) t.namespaceId = fallbackNs;
        for (const e of schema.enums) if (e.namespaceId === removed.id) e.namespaceId = fallbackNs;
        inverseOps.push({ op: "create_namespace", id: removed.id, name: removed.name, description: removed.description });
        break;
      }
      case "create_domain": {
        const id = op.id ?? newErdEntityId("dom");
        if (schema.domains.some((d) => d.id === id || d.name.toLowerCase() === op.name.toLowerCase())) {
          err(`Domain "${op.name}" already exists`);
          break;
        }
        schema.domains.push({
          id,
          name: op.name.trim(),
          description: op.description ?? "",
          colorToken: op.colorToken ?? "blue",
          createdAt: now,
          updatedAt: now,
        });
        inverseOps.push({ op: "delete_domain", id });
        break;
      }
      case "update_domain": {
        const dom = schema.domains.find((d) => d.id === op.id);
        if (!dom) {
          err(`Domain "${op.id}" not found`);
          break;
        }
        inverseOps.push({ op: "update_domain", id: dom.id, name: dom.name, description: dom.description, colorToken: dom.colorToken });
        if (op.name !== undefined) dom.name = op.name.trim();
        if (op.description !== undefined) dom.description = op.description;
        if (op.colorToken !== undefined) dom.colorToken = op.colorToken;
        dom.updatedAt = now;
        break;
      }
      case "delete_domain": {
        const idx = schema.domains.findIndex((d) => d.id === op.id);
        if (idx === -1) {
          err(`Domain "${op.id}" not found`);
          break;
        }
        const removed = schema.domains.splice(idx, 1)[0]!;
        for (const t of schema.tables) {
          if (t.domainId === removed.id) {
            inverseOps.push({ op: "update_table", id: t.id, domainId: removed.id });
            t.domainId = null;
          }
        }
        inverseOps.push({
          op: "create_domain",
          id: removed.id,
          name: removed.name,
          description: removed.description,
          colorToken: removed.colorToken,
        });
        break;
      }
      case "create_enum": {
        const id = op.id ?? newErdEntityId("enum");
        const namespaceId = op.namespaceId ?? schema.namespaces[0]!.id;
        const trimmedName = op.name.trim();
        if (!schema.namespaces.some((n) => n.id === namespaceId)) {
          err(`Namespace "${namespaceId}" not found for enum "${op.name}"`);
          break;
        }
        if (
          schema.enums.some(
            (e) =>
              e.id === id ||
              (e.namespaceId === namespaceId && e.name.toLowerCase() === trimmedName.toLowerCase()),
          )
        ) {
          err(`Enum "${trimmedName}" already exists`);
          break;
        }
        schema.enums.push({
          id,
          namespaceId,
          name: trimmedName,
          values: [...new Set(op.values.map((v) => v.trim()))],
          note: op.note ?? "",
          createdAt: now,
          updatedAt: now,
        });
        inverseOps.push({ op: "delete_enum", id });
        break;
      }
      case "update_enum": {
        const en = schema.enums.find((e) => e.id === op.id);
        if (!en) {
          err(`Enum "${op.id}" not found`);
          break;
        }
        inverseOps.push({ op: "update_enum", id: en.id, namespaceId: en.namespaceId, name: en.name, values: [...en.values], note: en.note });
        if (op.namespaceId !== undefined) en.namespaceId = op.namespaceId;
        if (op.name !== undefined) en.name = op.name.trim();
        if (op.values !== undefined) en.values = [...new Set(op.values.map((v) => v.trim()))];
        if (op.note !== undefined) en.note = op.note;
        en.updatedAt = now;
        break;
      }
      case "delete_enum": {
        const idx = schema.enums.findIndex((e) => e.id === op.id);
        if (idx === -1) {
          err(`Enum "${op.id}" not found`);
          break;
        }
        const removed = schema.enums.splice(idx, 1)[0]!;
        inverseOps.push({ op: "create_enum", id: removed.id, namespaceId: removed.namespaceId, name: removed.name, values: removed.values, note: removed.note });
        break;
      }
      case "create_table": {
        const id = op.id ?? newErdEntityId("tbl");
        const namespaceId = op.namespaceId ?? schema.namespaces[0]!.id;
        const trimmedName = op.name.trim();
        if (!schema.namespaces.some((n) => n.id === namespaceId)) {
          err(`Namespace "${namespaceId}" not found for table "${op.name}"`);
          break;
        }
        if (op.domainId && !schema.domains.some((d) => d.id === op.domainId)) {
          err(`Domain "${op.domainId}" not found for table "${op.name}"`);
          break;
        }
        if (
          schema.tables.some(
            (t) =>
              t.id === id ||
              (t.namespaceId === namespaceId && t.name.toLowerCase() === trimmedName.toLowerCase()),
          )
        ) {
          err(`Table "${trimmedName}" (id "${id}") already exists in project`, id, "DUPLICATE_TABLE_NAME");
          break;
        }
        const columns: ErdColumn[] = (op.columns ?? []).map((c, idx) => toColumn(c, idx));
        const seenColNames = new Set<string>();
        const seenColIds = new Set<string>();
        let colConflict = false;
        for (const col of columns) {
          const nameKey = col.name.toLowerCase();
          if (seenColNames.has(nameKey)) {
            err(`Duplicate column "${col.name}" in table "${trimmedName}"`, id, "DUPLICATE_COLUMN_NAME");
            colConflict = true;
            break;
          }
          if (seenColIds.has(col.id) || hasColumnIdInProject(col.id)) {
            err(`Duplicate column id "${col.id}" in table "${trimmedName}"`, id, "DUPLICATE_COLUMN_NAME");
            colConflict = true;
            break;
          }
          seenColNames.add(nameKey);
          seenColIds.add(col.id);
        }
        if (colConflict) break;
        const table: ErdTable = {
          id,
          namespaceId,
          domainId: op.domainId ?? null,
          name: trimmedName,
          note: op.note ?? "",
          tags: op.tags ?? [],
          columns,
          indexes: [],
          constraints: [],
          createdAt: now,
          updatedAt: now,
        };
        schema.tables.push(table);
        addedTableIds.push(id);
        inverseOps.push({ op: "delete_table", id });
        break;
      }
      case "update_table": {
        const table = schema.tables.find((t) => t.id === op.id);
        if (!table) {
          err(`Table "${op.id}" not found`);
          break;
        }
        const nextNs = op.namespaceId ?? table.namespaceId;
        const nextName = op.name !== undefined ? op.name.trim() : table.name;
        if (
          schema.tables.some(
            (t) =>
              t.id !== table.id &&
              t.namespaceId === nextNs &&
              t.name.toLowerCase() === nextName.toLowerCase(),
          )
        ) {
          err(`Table "${nextName}" already exists in namespace`, table.id, "DUPLICATE_TABLE_NAME");
          break;
        }
        inverseOps.push({ op: "update_table", id: table.id, namespaceId: table.namespaceId, domainId: table.domainId, name: table.name, note: table.note, tags: [...table.tags] });
        if (op.namespaceId !== undefined) table.namespaceId = op.namespaceId;
        if (op.domainId !== undefined) table.domainId = op.domainId;
        if (op.name !== undefined) table.name = nextName;
        if (op.note !== undefined) table.note = op.note;
        if (op.tags !== undefined) table.tags = [...op.tags];
        table.updatedAt = now;
        break;
      }
      case "delete_table": {
        const idx = schema.tables.findIndex((t) => t.id === op.id);
        if (idx === -1) {
          err(`Table "${op.id}" not found`);
          break;
        }
        const removed = schema.tables.splice(idx, 1)[0]!;
        const removedRels = schema.relationships.filter((r) => r.sourceTableId === removed.id || r.targetTableId === removed.id);
        schema.relationships = schema.relationships.filter((r) => r.sourceTableId !== removed.id && r.targetTableId !== removed.id);
        for (const rel of removedRels) {
          inverseOps.push({
            op: "create_relationship",
            id: rel.id,
            name: rel.name,
            sourceTableId: rel.sourceTableId,
            sourceColumnIds: [...rel.sourceColumnIds],
            targetTableId: rel.targetTableId,
            targetColumnIds: [...rel.targetColumnIds],
            cardinality: rel.cardinality,
            isIdentifying: rel.isIdentifying,
            onDelete: rel.onDelete,
            onUpdate: rel.onUpdate,
            note: rel.note,
          });
        }
        for (const c of removed.constraints) {
          inverseOps.push({ op: "create_constraint", tableId: removed.id, id: c.id, name: c.name, kind: c.kind, columnIds: [...c.columnIds], expression: c.expression, note: c.note });
        }
        for (const index of removed.indexes) {
          inverseOps.push({ op: "create_index", tableId: removed.id, id: index.id, name: index.name, columnIds: [...index.columnIds], isUnique: index.isUnique, filterNote: index.filterNote, note: index.note });
        }
        inverseOps.push({
          op: "create_table",
          id: removed.id,
          namespaceId: removed.namespaceId,
          domainId: removed.domainId,
          name: removed.name,
          note: removed.note,
          tags: [...removed.tags],
          columns: removed.columns.map((c) => ({ ...c })),
        });
        break;
      }
      case "add_column": {
        const table = schema.tables.find((t) => t.id === op.tableId);
        if (!table) {
          err(`Table "${op.tableId}" not found`);
          break;
        }
        const col = toColumn(op.column, table.columns.length);
        if (table.columns.some((c) => c.name.toLowerCase() === col.name.toLowerCase())) {
          err(`Duplicate column "${col.name}" in table "${table.name}"`, table.id, "DUPLICATE_COLUMN_NAME");
          break;
        }
        if (hasColumnIdInProject(col.id)) {
          err(`Duplicate column id "${col.id}" in project`, table.id, "DUPLICATE_COLUMN_NAME");
          break;
        }
        table.columns.push(col);
        table.updatedAt = now;
        inverseOps.push({ op: "delete_column", tableId: table.id, columnId: col.id });
        break;
      }
      case "update_column": {
        const table = schema.tables.find((t) => t.id === op.tableId);
        const col = table?.columns.find((c) => c.id === op.columnId);
        if (!table || !col) {
          err(`Column "${op.columnId}" on table "${op.tableId}" not found`, op.tableId);
          break;
        }
        if (op.patch.name !== undefined) {
          const nextName = op.patch.name.trim();
          if (table.columns.some((c) => c.id !== col.id && c.name.toLowerCase() === nextName.toLowerCase())) {
            err(`Duplicate column "${nextName}" in table "${table.name}"`, table.id, "DUPLICATE_COLUMN_NAME");
            break;
          }
        }
        inverseOps.push({ op: "update_column", tableId: table.id, columnId: col.id, patch: { ...col } });
        Object.assign(col, op.patch);
        if (op.patch.name !== undefined) col.name = op.patch.name.trim();
        if (col.isPrimaryKey) col.isNullable = false;
        table.updatedAt = now;
        break;
      }
      case "reorder_columns": {
        const table = schema.tables.find((t) => t.id === op.tableId);
        if (!table) {
          err(`Table "${op.tableId}" not found`);
          break;
        }
        inverseOps.push({ op: "reorder_columns", tableId: table.id, columnIds: table.columns.map((c) => c.id) });
        const map = new Map(table.columns.map((c) => [c.id, c]));
        const reordered: ErdColumn[] = [];
        for (const id of op.columnIds) {
          const c = map.get(id);
          if (c) {
            reordered.push(c);
            map.delete(id);
          }
        }
        for (const rest of map.values()) reordered.push(rest);
        reordered.forEach((c, i) => { c.order = i; });
        table.columns = reordered;
        table.updatedAt = now;
        break;
      }
      case "delete_column": {
        const table = schema.tables.find((t) => t.id === op.tableId);
        const idx = table?.columns.findIndex((c) => c.id === op.columnId) ?? -1;
        if (!table || idx === -1) {
          err(`Column "${op.columnId}" on table "${op.tableId}" not found`, op.tableId);
          break;
        }
        const removed = table.columns.splice(idx, 1)[0]!;
        table.indexes = table.indexes.filter((i) => !i.columnIds.includes(removed.id));
        table.constraints = table.constraints.filter((c) => !c.columnIds.includes(removed.id));
        const removedRels = schema.relationships.filter(
          (r) =>
            (r.sourceTableId === table.id && r.sourceColumnIds.includes(removed.id)) ||
            (r.targetTableId === table.id && r.targetColumnIds.includes(removed.id)),
        );
        schema.relationships = schema.relationships.filter((r) => !removedRels.includes(r));
        for (const rel of removedRels) {
          inverseOps.push({
            op: "create_relationship",
            id: rel.id,
            name: rel.name,
            sourceTableId: rel.sourceTableId,
            sourceColumnIds: [...rel.sourceColumnIds],
            targetTableId: rel.targetTableId,
            targetColumnIds: [...rel.targetColumnIds],
            cardinality: rel.cardinality,
            isIdentifying: rel.isIdentifying,
            onDelete: rel.onDelete,
            onUpdate: rel.onUpdate,
            note: rel.note,
          });
        }
        inverseOps.push({ op: "add_column", tableId: table.id, column: { ...removed } });
        table.updatedAt = now;
        break;
      }
      case "create_index": {
        const table = schema.tables.find((t) => t.id === op.tableId);
        if (!table) {
          err(`Table "${op.tableId}" not found`);
          break;
        }
        const missingCol = op.columnIds.find((cid) => !table.columns.some((c) => c.id === cid));
        if (missingCol) {
          err(`Index column "${missingCol}" not found on table "${table.name}"`, table.id);
          break;
        }
        const id = op.id ?? newErdEntityId("idx");
        if (schema.tables.some((t) => t.indexes.some((i) => i.id === id))) {
          err(`Duplicate index id "${id}" in project`, table.id, "DUPLICATE_INDEX_OR_CONSTRAINT_NAME");
          break;
        }
        table.indexes.push({ id, name: op.name.trim(), columnIds: [...op.columnIds], isUnique: Boolean(op.isUnique), filterNote: op.filterNote ?? null, note: op.note ?? "" });
        table.updatedAt = now;
        inverseOps.push({ op: "delete_index", tableId: table.id, indexId: id });
        break;
      }
      case "update_index": {
        const table = schema.tables.find((t) => t.id === op.tableId);
        const index = table?.indexes.find((i) => i.id === op.indexId);
        if (!table || !index) {
          err(`Index "${op.indexId}" not found on table "${op.tableId}"`, op.tableId);
          break;
        }
        inverseOps.push({ op: "update_index", tableId: table.id, indexId: index.id, name: index.name, columnIds: [...index.columnIds], isUnique: index.isUnique, filterNote: index.filterNote, note: index.note });
        if (op.name !== undefined) index.name = op.name.trim();
        if (op.columnIds !== undefined) index.columnIds = [...op.columnIds];
        if (op.isUnique !== undefined) index.isUnique = op.isUnique;
        if (op.filterNote !== undefined) index.filterNote = op.filterNote;
        if (op.note !== undefined) index.note = op.note;
        table.updatedAt = now;
        break;
      }
      case "delete_index": {
        const table = schema.tables.find((t) => t.id === op.tableId);
        const idx = table?.indexes.findIndex((i) => i.id === op.indexId) ?? -1;
        if (!table || idx === -1) {
          err(`Index "${op.indexId}" not found on table "${op.tableId}"`, op.tableId);
          break;
        }
        const removed = table.indexes.splice(idx, 1)[0]!;
        inverseOps.push({ op: "create_index", tableId: table.id, id: removed.id, name: removed.name, columnIds: [...removed.columnIds], isUnique: removed.isUnique, filterNote: removed.filterNote, note: removed.note });
        table.updatedAt = now;
        break;
      }
      case "create_constraint": {
        const table = schema.tables.find((t) => t.id === op.tableId);
        if (!table) {
          err(`Table "${op.tableId}" not found`);
          break;
        }
        if (op.kind === "unique" && (!op.columnIds || op.columnIds.length === 0)) {
          err(`Unique constraint "${op.name}" requires at least one column`, table.id);
          break;
        }
        if (op.kind === "check" && !op.expression?.trim()) {
          err(`Check constraint "${op.name}" requires an expression`, table.id);
          break;
        }
        const id = op.id ?? newErdEntityId("chk");
        if (schema.tables.some((t) => t.constraints.some((c) => c.id === id))) {
          err(`Duplicate constraint id "${id}" in project`, table.id, "DUPLICATE_INDEX_OR_CONSTRAINT_NAME");
          break;
        }
        table.constraints.push({ id, name: op.name.trim(), kind: op.kind, columnIds: op.columnIds ?? [], expression: op.expression ?? null, note: op.note ?? "" });
        table.updatedAt = now;
        inverseOps.push({ op: "delete_constraint", tableId: table.id, constraintId: id });
        break;
      }
      case "delete_constraint": {
        const table = schema.tables.find((t) => t.id === op.tableId);
        const idx = table?.constraints.findIndex((c) => c.id === op.constraintId) ?? -1;
        if (!table || idx === -1) {
          err(`Constraint "${op.constraintId}" not found on table "${op.tableId}"`, op.tableId);
          break;
        }
        const removed = table.constraints.splice(idx, 1)[0]!;
        inverseOps.push({ op: "create_constraint", tableId: table.id, id: removed.id, name: removed.name, kind: removed.kind, columnIds: [...removed.columnIds], expression: removed.expression, note: removed.note });
        table.updatedAt = now;
        break;
      }
      case "create_relationship": {
        const src = schema.tables.find((t) => t.id === op.sourceTableId);
        const tgt = schema.tables.find((t) => t.id === op.targetTableId);
        if (!src || !tgt) {
          err(`Relationship references missing table (${op.sourceTableId} -> ${op.targetTableId})`);
          break;
        }
        if (op.sourceColumnIds.length !== op.targetColumnIds.length) {
          err("Relationship source/target column counts must match", src.id);
          break;
        }
        const id = op.id ?? newErdEntityId("rel");
        if (schema.relationships.some((r) => r.id === id)) {
          err(`Duplicate relationship id "${id}" in project`, src.id);
          break;
        }
        const rel: ErdRelationship = {
          id,
          name: op.name?.trim() || `fk_${src.name}_${tgt.name}`,
          sourceTableId: src.id,
          sourceColumnIds: [...op.sourceColumnIds],
          targetTableId: tgt.id,
          targetColumnIds: [...op.targetColumnIds],
          cardinality: op.cardinality ?? "1:N",
          isIdentifying: Boolean(op.isIdentifying),
          onDelete: op.onDelete ?? "NO ACTION",
          onUpdate: op.onUpdate ?? "NO ACTION",
          note: op.note ?? "",
          createdAt: now,
          updatedAt: now,
        };
        schema.relationships.push(rel);
        inverseOps.push({ op: "delete_relationship", id });
        break;
      }
      case "update_relationship": {
        const rel = schema.relationships.find((r) => r.id === op.id);
        if (!rel) {
          err(`Relationship "${op.id}" not found`);
          break;
        }
        inverseOps.push({
          op: "update_relationship",
          id: rel.id,
          name: rel.name,
          sourceColumnIds: [...rel.sourceColumnIds],
          targetColumnIds: [...rel.targetColumnIds],
          cardinality: rel.cardinality,
          isIdentifying: rel.isIdentifying,
          onDelete: rel.onDelete,
          onUpdate: rel.onUpdate,
          note: rel.note,
        });
        if (op.name !== undefined) rel.name = op.name.trim();
        if (op.sourceColumnIds !== undefined) rel.sourceColumnIds = [...op.sourceColumnIds];
        if (op.targetColumnIds !== undefined) rel.targetColumnIds = [...op.targetColumnIds];
        if (op.cardinality !== undefined) rel.cardinality = op.cardinality;
        if (op.isIdentifying !== undefined) rel.isIdentifying = op.isIdentifying;
        if (op.onDelete !== undefined) rel.onDelete = op.onDelete;
        if (op.onUpdate !== undefined) rel.onUpdate = op.onUpdate;
        if (op.note !== undefined) rel.note = op.note;
        rel.updatedAt = now;
        break;
      }
      case "delete_relationship": {
        const idx = schema.relationships.findIndex((r) => r.id === op.id);
        if (idx === -1) {
          err(`Relationship "${op.id}" not found`);
          break;
        }
        const removed = schema.relationships.splice(idx, 1)[0]!;
        inverseOps.push({
          op: "create_relationship",
          id: removed.id,
          name: removed.name,
          sourceTableId: removed.sourceTableId,
          sourceColumnIds: [...removed.sourceColumnIds],
          targetTableId: removed.targetTableId,
          targetColumnIds: [...removed.targetColumnIds],
          cardinality: removed.cardinality,
          isIdentifying: removed.isIdentifying,
          onDelete: removed.onDelete,
          onUpdate: removed.onUpdate,
          note: removed.note,
        });
        break;
      }
      case "create_sub_diagram":
      case "update_sub_diagram": {
        diagramOperations.push(op);
        break;
      }
    }
  }

  schema.updatedAt = now;
  return {
    nextSchema: schema,
    inverseOperations: inverseOps.reverse(),
    addedTableIds,
    diagramOperations,
    operationErrors,
  };
}
