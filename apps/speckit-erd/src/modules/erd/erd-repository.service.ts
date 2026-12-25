import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, inArray, isNotNull, like, notInArray, or, sql } from "drizzle-orm";
import { conflict, notFound } from "../../common/errors.js";
import { ERD_DATABASE } from "../../common/tokens.js";
import type { ErdDatabase, ErdDb } from "../../db/database.js";
import {
  erdColumns,
  erdConstraints,
  erdConversations,
  erdDiagramFrames,
  erdDiagramNodes,
  erdDiagramNotes,
  erdDiagrams,
  erdDomains,
  erdEnums,
  erdIndexes,
  erdNamespaces,
  erdProjects,
  erdProposals,
  erdRelationships,
  erdSnapshots,
  erdTables,
} from "../../db/schema.js";
import type {
  BlastRadiusSummary,
  CanonicalSchemaDocument,
  ChangeProposalDocument,
  DiagramDensityMode,
  DomainColorToken,
  ErdColumn,
  ErdConstraint,
  ErdDomain,
  ErdEnum,
  ErdIndex,
  ErdNamespace,
  ErdProjectSummary,
  ErdRelationship,
  ErdSearchHit,
  ErdTable,
  ProposalSource,
  ProposalStatus,
  ProposalValidationResult,
  ReferentialAction,
  RelationshipCardinality,
  SchemaMutationOp,
  SchemaSnapshotDocument,
  SchemaSnapshotSummary,
  SnapshotSource,
  SubDiagramDocument,
  SubDiagramFrame,
  SubDiagramMode,
  SubDiagramNode,
  SubDiagramNote,
  SubDiagramSummary,
} from "./erd.types.js";

const CHUNK_SIZE = 100;

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function chunked<T>(items: T[], size = CHUNK_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

@Injectable()
export class ErdRepositoryService {
  constructor(@Inject(ERD_DATABASE) private readonly database: ErdDatabase) {}

  get db(): ErdDb {
    return this.database.db;
  }

  transaction<T>(fn: (tx: ErdDb) => T): T {
    return this.database.sqlite.transaction(() => fn(this.database.db))();
  }

  getProjectRow(projectId: string) {
    return this.db
      .select({
        id: erdProjects.id,
        name: erdProjects.name,
        description: erdProjects.description,
        revision: erdProjects.revision,
        workspacePath: erdProjects.workspacePath,
        createdAt: erdProjects.createdAt,
        updatedAt: erdProjects.updatedAt,
      })
      .from(erdProjects)
      .where(eq(erdProjects.id, projectId))
      .get();
  }

  requireProjectRow(projectId: string) {
    const row = this.getProjectRow(projectId);
    if (!row) throw notFound("project_not_found", `ERD project '${projectId}' not found`);
    return row;
  }

  getProjectSummary(projectId: string): ErdProjectSummary {
    const row = this.requireProjectRow(projectId);
    const tableCount = Number(
      this.db.select({ c: sql<number>`count(*)` }).from(erdTables).where(eq(erdTables.projectId, projectId)).get()?.c ?? 0,
    );
    const relationshipCount = Number(
      this.db
        .select({ c: sql<number>`count(*)` })
        .from(erdRelationships)
        .where(eq(erdRelationships.projectId, projectId))
        .get()?.c ?? 0,
    );
    const domainCount = Number(
      this.db.select({ c: sql<number>`count(*)` }).from(erdDomains).where(eq(erdDomains.projectId, projectId)).get()?.c ?? 0,
    );
    const diagramCount = Number(
      this.db.select({ c: sql<number>`count(*)` }).from(erdDiagrams).where(eq(erdDiagrams.projectId, projectId)).get()?.c ?? 0,
    );
    const conversationCount = Number(
      this.db
        .select({ c: sql<number>`count(*)` })
        .from(erdConversations)
        .where(and(eq(erdConversations.projectId, projectId), eq(erdConversations.isArchived, false)))
        .get()?.c ?? 0,
    );

    return {
      id: row.id,
      name: row.name,
      description: row.description,
      revision: row.revision,
      tableCount,
      relationshipCount,
      domainCount,
      diagramCount,
      conversationCount,
      workspaceId: `erd:${row.id}`,
      workspacePath: row.workspacePath,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  listProjectSummaries(): ErdProjectSummary[] {
    const rows = this.db
      .select({
        id: erdProjects.id,
        name: erdProjects.name,
        description: erdProjects.description,
        revision: erdProjects.revision,
        workspacePath: erdProjects.workspacePath,
        createdAt: erdProjects.createdAt,
        updatedAt: erdProjects.updatedAt,
      })
      .from(erdProjects)
      .orderBy(desc(erdProjects.updatedAt))
      .all();

    if (rows.length === 0) return [];

    const countBy = (
      rowsCount: Array<{ projectId: string; c: number }>,
    ): Map<string, number> => new Map(rowsCount.map((r) => [r.projectId, Number(r.c)]));

    const tableCounts = countBy(
      this.db
        .select({ projectId: erdTables.projectId, c: sql<number>`count(*)` })
        .from(erdTables)
        .groupBy(erdTables.projectId)
        .all(),
    );
    const relCounts = countBy(
      this.db
        .select({ projectId: erdRelationships.projectId, c: sql<number>`count(*)` })
        .from(erdRelationships)
        .groupBy(erdRelationships.projectId)
        .all(),
    );
    const domainCounts = countBy(
      this.db
        .select({ projectId: erdDomains.projectId, c: sql<number>`count(*)` })
        .from(erdDomains)
        .groupBy(erdDomains.projectId)
        .all(),
    );
    const diagramCounts = countBy(
      this.db
        .select({ projectId: erdDiagrams.projectId, c: sql<number>`count(*)` })
        .from(erdDiagrams)
        .groupBy(erdDiagrams.projectId)
        .all(),
    );
    const convCounts = countBy(
      this.db
        .select({ projectId: erdConversations.projectId, c: sql<number>`count(*)` })
        .from(erdConversations)
        .where(eq(erdConversations.isArchived, false))
        .groupBy(erdConversations.projectId)
        .all(),
    );

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      revision: row.revision,
      tableCount: tableCounts.get(row.id) ?? 0,
      relationshipCount: relCounts.get(row.id) ?? 0,
      domainCount: domainCounts.get(row.id) ?? 0,
      diagramCount: diagramCounts.get(row.id) ?? 0,
      conversationCount: convCounts.get(row.id) ?? 0,
      workspaceId: `erd:${row.id}`,
      workspacePath: row.workspacePath,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  getDeletionCounts(projectId: string) {
    const project = this.getProjectSummary(projectId);
    const snapshotCount = Number(
      this.db.select({ c: sql<number>`count(*)` }).from(erdSnapshots).where(eq(erdSnapshots.projectId, projectId)).get()?.c ?? 0,
    );
    const proposalCount = Number(
      this.db.select({ c: sql<number>`count(*)` }).from(erdProposals).where(eq(erdProposals.projectId, projectId)).get()?.c ?? 0,
    );
    return {
      projectId: project.id,
      name: project.name,
      tableCount: project.tableCount,
      relationshipCount: project.relationshipCount,
      domainCount: project.domainCount,
      diagramCount: project.diagramCount,
      snapshotCount,
      proposalCount,
      conversationCount: project.conversationCount,
    };
  }

  loadCanonicalSchema(projectId: string): CanonicalSchemaDocument {
    const proj = this.requireProjectRow(projectId);

    const namespaces: ErdNamespace[] = this.db
      .select({
        id: erdNamespaces.id,
        name: erdNamespaces.name,
        description: erdNamespaces.description,
        createdAt: erdNamespaces.createdAt,
        updatedAt: erdNamespaces.updatedAt,
      })
      .from(erdNamespaces)
      .where(eq(erdNamespaces.projectId, projectId))
      .orderBy(asc(erdNamespaces.createdAt))
      .all();

    const domains: ErdDomain[] = this.db
      .select({
        id: erdDomains.id,
        name: erdDomains.name,
        description: erdDomains.description,
        colorToken: erdDomains.colorToken,
        createdAt: erdDomains.createdAt,
        updatedAt: erdDomains.updatedAt,
      })
      .from(erdDomains)
      .where(eq(erdDomains.projectId, projectId))
      .orderBy(asc(erdDomains.createdAt))
      .all()
      .map((d) => ({ ...d, colorToken: d.colorToken as DomainColorToken }));

    const enums: ErdEnum[] = this.db
      .select({
        id: erdEnums.id,
        namespaceId: erdEnums.namespaceId,
        name: erdEnums.name,
        valuesJson: erdEnums.valuesJson,
        note: erdEnums.note,
        createdAt: erdEnums.createdAt,
        updatedAt: erdEnums.updatedAt,
      })
      .from(erdEnums)
      .where(eq(erdEnums.projectId, projectId))
      .orderBy(asc(erdEnums.createdAt))
      .all()
      .map((e) => ({
        id: e.id,
        namespaceId: e.namespaceId,
        name: e.name,
        values: parseJson<string[]>(e.valuesJson, []),
        note: e.note,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
      }));

    const tableRows = this.db
      .select({
        id: erdTables.id,
        namespaceId: erdTables.namespaceId,
        domainId: erdTables.domainId,
        name: erdTables.name,
        note: erdTables.note,
        tagsJson: erdTables.tagsJson,
        createdAt: erdTables.createdAt,
        updatedAt: erdTables.updatedAt,
      })
      .from(erdTables)
      .where(eq(erdTables.projectId, projectId))
      .orderBy(asc(erdTables.createdAt), asc(erdTables.name))
      .all();

    const colRows = this.db
      .select({
        id: erdColumns.id,
        tableId: erdColumns.tableId,
        name: erdColumns.name,
        dataType: erdColumns.dataType,
        length: erdColumns.length,
        precision: erdColumns.precision,
        scale: erdColumns.scale,
        isPrimaryKey: erdColumns.isPrimaryKey,
        pkOrder: erdColumns.pkOrder,
        isNullable: erdColumns.isNullable,
        isUnique: erdColumns.isUnique,
        isAutoIncrement: erdColumns.isAutoIncrement,
        defaultValue: erdColumns.defaultValue,
        note: erdColumns.note,
        sortOrder: erdColumns.sortOrder,
      })
      .from(erdColumns)
      .where(eq(erdColumns.projectId, projectId))
      .orderBy(asc(erdColumns.sortOrder), asc(erdColumns.createdAt))
      .all();

    const idxRows = this.db
      .select({
        id: erdIndexes.id,
        tableId: erdIndexes.tableId,
        name: erdIndexes.name,
        columnIdsJson: erdIndexes.columnIdsJson,
        isUnique: erdIndexes.isUnique,
        whereClause: erdIndexes.whereClause,
      })
      .from(erdIndexes)
      .where(eq(erdIndexes.projectId, projectId))
      .orderBy(asc(erdIndexes.createdAt))
      .all();

    const constraintRows = this.db
      .select({
        id: erdConstraints.id,
        tableId: erdConstraints.tableId,
        name: erdConstraints.name,
        kind: erdConstraints.kind,
        expression: erdConstraints.expression,
        columnIdsJson: erdConstraints.columnIdsJson,
      })
      .from(erdConstraints)
      .where(eq(erdConstraints.projectId, projectId))
      .orderBy(asc(erdConstraints.createdAt))
      .all();

    const colsByTable = new Map<string, ErdColumn[]>();
    for (const c of colRows) {
      const list = colsByTable.get(c.tableId) ?? [];
      list.push({
        id: c.id,
        name: c.name,
        dataType: c.dataType,
        length: c.length,
        precision: c.precision,
        scale: c.scale,
        isPrimaryKey: c.isPrimaryKey,
        pkOrder: c.pkOrder,
        isNullable: c.isNullable,
        isUnique: c.isUnique,
        isAutoIncrement: c.isAutoIncrement,
        defaultValue: c.defaultValue,
        note: c.note,
        order: c.sortOrder,
      });
      colsByTable.set(c.tableId, list);
    }

    const idxByTable = new Map<string, ErdIndex[]>();
    for (const i of idxRows) {
      const list = idxByTable.get(i.tableId) ?? [];
      list.push({
        id: i.id,
        name: i.name,
        columnIds: parseJson<string[]>(i.columnIdsJson, []),
        isUnique: i.isUnique,
        filterNote: i.whereClause,
        note: "",
      });
      idxByTable.set(i.tableId, list);
    }

    const consByTable = new Map<string, ErdConstraint[]>();
    for (const c of constraintRows) {
      const list = consByTable.get(c.tableId) ?? [];
      list.push({
        id: c.id,
        name: c.name,
        kind: (c.kind === "unique" || c.kind === "check" || c.kind === "exclusion" ? c.kind : "check") as ErdConstraint["kind"],
        columnIds: parseJson<string[]>(c.columnIdsJson, []),
        expression: c.expression || null,
        note: "",
      });
      consByTable.set(c.tableId, list);
    }

    const tables: ErdTable[] = tableRows.map((t) => ({
      id: t.id,
      namespaceId: t.namespaceId,
      domainId: t.domainId,
      name: t.name,
      note: t.note,
      tags: parseJson<string[]>(t.tagsJson, []),
      columns: colsByTable.get(t.id) ?? [],
      indexes: idxByTable.get(t.id) ?? [],
      constraints: consByTable.get(t.id) ?? [],
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    }));

    const relationships: ErdRelationship[] = this.db
      .select({
        id: erdRelationships.id,
        name: erdRelationships.name,
        sourceTableId: erdRelationships.sourceTableId,
        sourceColumnIdsJson: erdRelationships.sourceColumnIdsJson,
        targetTableId: erdRelationships.targetTableId,
        targetColumnIdsJson: erdRelationships.targetColumnIdsJson,
        cardinality: erdRelationships.cardinality,
        isIdentifying: erdRelationships.isIdentifying,
        onDelete: erdRelationships.onDelete,
        onUpdate: erdRelationships.onUpdate,
        note: erdRelationships.note,
        createdAt: erdRelationships.createdAt,
        updatedAt: erdRelationships.updatedAt,
      })
      .from(erdRelationships)
      .where(eq(erdRelationships.projectId, projectId))
      .orderBy(asc(erdRelationships.createdAt))
      .all()
      .map((r) => ({
        id: r.id,
        name: r.name,
        sourceTableId: r.sourceTableId,
        sourceColumnIds: parseJson<string[]>(r.sourceColumnIdsJson, []),
        targetTableId: r.targetTableId,
        targetColumnIds: parseJson<string[]>(r.targetColumnIdsJson, []),
        cardinality: r.cardinality as RelationshipCardinality,
        isIdentifying: r.isIdentifying,
        onDelete: r.onDelete as ReferentialAction,
        onUpdate: r.onUpdate as ReferentialAction,
        note: r.note,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));

    return {
      schemaVersion: 1,
      projectId,
      revision: proj.revision,
      namespaces,
      domains,
      enums,
      tables,
      relationships,
      createdAt: proj.createdAt,
      updatedAt: proj.updatedAt,
    };
  }

  /**
   * Atomically persists a full CanonicalSchemaDocument into normalized SQLite tables
   * while verifying optimistic `expectedRevision` and preserving `erd_diagram_nodes`
   * for surviving tables.
   */
  saveCanonicalSchema(
    projectId: string,
    schema: CanonicalSchemaDocument,
    expectedRevision?: number,
  ): CanonicalSchemaDocument {
    const now = new Date().toISOString();

    return this.transaction((tx) => {
      const proj = tx
        .select({ id: erdProjects.id, revision: erdProjects.revision })
        .from(erdProjects)
        .where(eq(erdProjects.id, projectId))
        .get();
      if (!proj) throw notFound("project_not_found", `ERD project '${projectId}' not found`);

      if (expectedRevision !== undefined && proj.revision !== expectedRevision) {
        throw conflict(
          "version_conflict",
          `Schema revision conflict: expected ${expectedRevision}, current is ${proj.revision}`,
          { expectedRevision, currentRevision: proj.revision },
        );
      }

      const nextRevision = proj.revision + 1;

      // 0. Disambiguate names on about-to-be-removed namespaces & domains so UNIQUE(project_id, name)
      // never collides when restoring snapshots or replacing schemas with freshly generated entity IDs.
      const keepNsIds = schema.namespaces.map((n) => n.id);
      const keepDomainIds = schema.domains.map((d) => d.id);
      const staleNsRows =
        keepNsIds.length > 0
          ? tx
              .select({ id: erdNamespaces.id })
              .from(erdNamespaces)
              .where(and(eq(erdNamespaces.projectId, projectId), notInArray(erdNamespaces.id, keepNsIds)))
              .all()
          : tx.select({ id: erdNamespaces.id }).from(erdNamespaces).where(eq(erdNamespaces.projectId, projectId)).all();
      for (const stale of staleNsRows) {
        tx.update(erdNamespaces)
          .set({ name: `__stale_ns_${stale.id}` })
          .where(and(eq(erdNamespaces.projectId, projectId), eq(erdNamespaces.id, stale.id)))
          .run();
      }
      const staleDomRows =
        keepDomainIds.length > 0
          ? tx
              .select({ id: erdDomains.id })
              .from(erdDomains)
              .where(and(eq(erdDomains.projectId, projectId), notInArray(erdDomains.id, keepDomainIds)))
              .all()
          : tx.select({ id: erdDomains.id }).from(erdDomains).where(eq(erdDomains.projectId, projectId)).all();
      for (const stale of staleDomRows) {
        tx.update(erdDomains)
          .set({ name: `__stale_dom_${stale.id}` })
          .where(and(eq(erdDomains.projectId, projectId), eq(erdDomains.id, stale.id)))
          .run();
      }

      // 1. Namespaces: upsert surviving/new first, delete removed later after tables update
      for (const ns of schema.namespaces) {
        tx.insert(erdNamespaces)
          .values({
            id: ns.id,
            projectId,
            name: ns.name,
            description: ns.description ?? "",
            createdAt: ns.createdAt || now,
            updatedAt: ns.updatedAt || now,
          })
          .onConflictDoUpdate({
            target: [erdNamespaces.projectId, erdNamespaces.id],
            set: { name: ns.name, description: ns.description ?? "", updatedAt: now },
          })
          .run();
      }

      // 2. Domains: upsert surviving/new
      for (const dom of schema.domains) {
        tx.insert(erdDomains)
          .values({
            id: dom.id,
            projectId,
            name: dom.name,
            description: dom.description ?? "",
            colorToken: dom.colorToken,
            createdAt: dom.createdAt || now,
            updatedAt: dom.updatedAt || now,
          })
          .onConflictDoUpdate({
            target: [erdDomains.projectId, erdDomains.id],
            set: {
              name: dom.name,
              description: dom.description ?? "",
              colorToken: dom.colorToken,
              updatedAt: now,
            },
          })
          .run();
      }

      // 3. Enums: replace cleanly
      tx.delete(erdEnums).where(eq(erdEnums.projectId, projectId)).run();
      for (const batch of chunked(schema.enums)) {
        tx.insert(erdEnums)
          .values(
            batch.map((e) => ({
              id: e.id,
              projectId,
              namespaceId: e.namespaceId,
              name: e.name,
              valuesJson: JSON.stringify(e.values),
              note: e.note ?? "",
              createdAt: e.createdAt || now,
              updatedAt: e.updatedAt || now,
            })),
          )
          .run();
      }

      // 4. Tables: delete removed tables (cascades their diagram nodes), then upsert surviving/new
      const keepTableIds = schema.tables.map((t) => t.id);
      if (keepTableIds.length === 0) {
        tx.delete(erdTables).where(eq(erdTables.projectId, projectId)).run();
      } else {
        tx.delete(erdTables)
          .where(and(eq(erdTables.projectId, projectId), notInArray(erdTables.id, keepTableIds)))
          .run();
      }

      for (const tbl of schema.tables) {
        tx.insert(erdTables)
          .values({
            id: tbl.id,
            projectId,
            namespaceId: tbl.namespaceId,
            domainId: tbl.domainId ?? null,
            name: tbl.name,
            note: tbl.note ?? "",
            tagsJson: JSON.stringify(tbl.tags ?? []),
            createdAt: tbl.createdAt || now,
            updatedAt: tbl.updatedAt || now,
          })
          .onConflictDoUpdate({
            target: [erdTables.projectId, erdTables.id],
            set: {
              namespaceId: tbl.namespaceId,
              domainId: tbl.domainId ?? null,
              name: tbl.name,
              note: tbl.note ?? "",
              tagsJson: JSON.stringify(tbl.tags ?? []),
              updatedAt: tbl.updatedAt || now,
            },
          })
          .run();
      }

      // 5. Remove deleted domains & namespaces now that tables point to surviving IDs
      if (keepDomainIds.length === 0) {
        tx.update(erdDiagramFrames)
          .set({ domainId: null, updatedAt: now })
          .where(and(eq(erdDiagramFrames.projectId, projectId), isNotNull(erdDiagramFrames.domainId)))
          .run();
        tx.delete(erdDomains).where(eq(erdDomains.projectId, projectId)).run();
      } else {
        tx.update(erdDiagramFrames)
          .set({ domainId: null, updatedAt: now })
          .where(
            and(
              eq(erdDiagramFrames.projectId, projectId),
              isNotNull(erdDiagramFrames.domainId),
              notInArray(erdDiagramFrames.domainId, keepDomainIds),
            ),
          )
          .run();
        tx.delete(erdDomains)
          .where(and(eq(erdDomains.projectId, projectId), notInArray(erdDomains.id, keepDomainIds)))
          .run();
      }

      if (keepNsIds.length > 0) {
        tx.delete(erdNamespaces)
          .where(and(eq(erdNamespaces.projectId, projectId), notInArray(erdNamespaces.id, keepNsIds)))
          .run();
      }

      // 6. Columns, indexes, constraints, relationships: replace project-wide in bounded chunks
      tx.delete(erdColumns).where(eq(erdColumns.projectId, projectId)).run();
      tx.delete(erdIndexes).where(eq(erdIndexes.projectId, projectId)).run();
      tx.delete(erdConstraints).where(eq(erdConstraints.projectId, projectId)).run();
      tx.delete(erdRelationships).where(eq(erdRelationships.projectId, projectId)).run();

      const allCols = schema.tables.flatMap((t) =>
        t.columns.map((c, idx) => ({
          id: c.id,
          projectId,
          tableId: t.id,
          name: c.name,
          dataType: c.dataType,
          length: c.length ?? null,
          precision: c.precision ?? null,
          scale: c.scale ?? null,
          isPrimaryKey: Boolean(c.isPrimaryKey),
          pkOrder: c.pkOrder ?? null,
          isNullable: Boolean(c.isNullable),
          isUnique: Boolean(c.isUnique),
          isAutoIncrement: Boolean(c.isAutoIncrement),
          defaultValue: c.defaultValue ?? null,
          note: c.note ?? "",
          sortOrder: c.order ?? idx,
          createdAt: now,
          updatedAt: now,
        })),
      );
      for (const batch of chunked(allCols)) {
        tx.insert(erdColumns).values(batch).run();
      }

      const allIndexes = schema.tables.flatMap((t) =>
        t.indexes.map((i) => ({
          id: i.id,
          projectId,
          tableId: t.id,
          name: i.name,
          columnIdsJson: JSON.stringify(i.columnIds ?? []),
          isUnique: Boolean(i.isUnique),
          method: "btree",
          whereClause: i.filterNote ?? null,
          createdAt: now,
          updatedAt: now,
        })),
      );
      for (const batch of chunked(allIndexes)) {
        tx.insert(erdIndexes).values(batch).run();
      }

      const allConstraints = schema.tables.flatMap((t) =>
        t.constraints.map((c) => ({
          id: c.id,
          projectId,
          tableId: t.id,
          name: c.name,
          kind: c.kind,
          expression: c.expression ?? "",
          columnIdsJson: JSON.stringify(c.columnIds ?? []),
          createdAt: now,
          updatedAt: now,
        })),
      );
      for (const batch of chunked(allConstraints)) {
        tx.insert(erdConstraints).values(batch).run();
      }

      const allRels = schema.relationships.map((r) => ({
        id: r.id,
        projectId,
        name: r.name,
        sourceTableId: r.sourceTableId,
        sourceColumnIdsJson: JSON.stringify(r.sourceColumnIds),
        targetTableId: r.targetTableId,
        targetColumnIdsJson: JSON.stringify(r.targetColumnIds),
        cardinality: r.cardinality,
        isIdentifying: Boolean(r.isIdentifying),
        onDelete: r.onDelete,
        onUpdate: r.onUpdate,
        note: r.note ?? "",
        createdAt: r.createdAt || now,
        updatedAt: r.updatedAt || now,
      }));
      for (const batch of chunked(allRels)) {
        tx.insert(erdRelationships).values(batch).run();
      }

      // 7. Bump revision
      tx.update(erdProjects)
        .set({ revision: nextRevision, updatedAt: now })
        .where(eq(erdProjects.id, projectId))
        .run();

      return { ...schema, revision: nextRevision, updatedAt: now };
    });
  }

  /** Indexed SQL search safe for 1,000+ table projects (<50ms). */
  searchSchema(
    projectId: string,
    opts: { q?: string; domainId?: string; namespaceId?: string; tag?: string; limit?: number },
  ): ErdSearchHit[] {
    this.requireProjectRow(projectId);
    const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
    const rawQ = (opts.q ?? "").trim();
    const pattern = rawQ ? `%${rawQ}%` : "%";
    const hits: ErdSearchHit[] = [];

    // 1. Tables
    const tableFilters = [eq(erdTables.projectId, projectId)];
    if (opts.domainId) tableFilters.push(eq(erdTables.domainId, opts.domainId));
    if (opts.namespaceId) tableFilters.push(eq(erdTables.namespaceId, opts.namespaceId));
    if (rawQ) {
      tableFilters.push(or(like(erdTables.name, pattern), like(erdTables.note, pattern), like(erdTables.tagsJson, pattern))!);
    }

    const matchingTables = this.db
      .select({
        id: erdTables.id,
        name: erdTables.name,
        note: erdTables.note,
        domainId: erdTables.domainId,
        namespaceId: erdTables.namespaceId,
        tagsJson: erdTables.tagsJson,
      })
      .from(erdTables)
      .where(and(...tableFilters))
      .limit(limit)
      .all();

    for (const t of matchingTables) {
      if (opts.tag && !parseJson<string[]>(t.tagsJson, []).includes(opts.tag)) continue;
      const exact = rawQ && t.name.toLowerCase() === rawQ.toLowerCase();
      hits.push({
        kind: "table",
        id: t.id,
        label: t.name,
        subtitle: t.note || "Table",
        tableId: t.id,
        domainId: t.domainId,
        namespaceId: t.namespaceId,
        score: exact ? 100 : 80,
      });
    }

    // 2. Columns
    if (rawQ && hits.length < limit) {
      const colRows = this.db
        .select({
          id: erdColumns.id,
          tableId: erdColumns.tableId,
          name: erdColumns.name,
          dataType: erdColumns.dataType,
          tableName: erdTables.name,
          domainId: erdTables.domainId,
          namespaceId: erdTables.namespaceId,
        })
        .from(erdColumns)
        .innerJoin(erdTables, and(eq(erdColumns.projectId, erdTables.projectId), eq(erdColumns.tableId, erdTables.id)))
        .where(
          and(
            eq(erdColumns.projectId, projectId),
            or(like(erdColumns.name, pattern), like(erdColumns.dataType, pattern), like(erdColumns.note, pattern)),
            ...(opts.domainId ? [eq(erdTables.domainId, opts.domainId)] : []),
            ...(opts.namespaceId ? [eq(erdTables.namespaceId, opts.namespaceId)] : []),
          ),
        )
        .limit(limit)
        .all();

      for (const c of colRows) {
        hits.push({
          kind: "column",
          id: c.id,
          label: `${c.tableName}.${c.name}`,
          subtitle: `${c.dataType} on ${c.tableName}`,
          tableId: c.tableId,
          columnId: c.id,
          domainId: c.domainId,
          namespaceId: c.namespaceId,
          score: c.name.toLowerCase() === rawQ.toLowerCase() ? 95 : 70,
        });
      }
    }

    // 3. Domains & Enums
    if (rawQ && hits.length < limit) {
      const doms = this.db
        .select({ id: erdDomains.id, name: erdDomains.name, description: erdDomains.description })
        .from(erdDomains)
        .where(and(eq(erdDomains.projectId, projectId), or(like(erdDomains.name, pattern), like(erdDomains.description, pattern))))
        .limit(10)
        .all();
      for (const d of doms) {
        hits.push({
          kind: "domain",
          id: d.id,
          label: d.name,
          subtitle: d.description || "Domain",
          domainId: d.id,
          score: 65,
        });
      }

      const enums = this.db
        .select({ id: erdEnums.id, name: erdEnums.name, namespaceId: erdEnums.namespaceId })
        .from(erdEnums)
        .where(and(eq(erdEnums.projectId, projectId), like(erdEnums.name, pattern)))
        .limit(10)
        .all();
      for (const e of enums) {
        hits.push({
          kind: "enum",
          id: e.id,
          label: e.name,
          subtitle: "Enum",
          namespaceId: e.namespaceId,
          score: 60,
        });
      }
    }

    return hits.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label)).slice(0, limit);
  }

  // ---- Diagrams ----

  listDiagramSummaries(projectId: string): SubDiagramSummary[] {
    this.requireProjectRow(projectId);
    const rows = this.db
      .select({
        id: erdDiagrams.id,
        name: erdDiagrams.name,
        mode: erdDiagrams.mode,
        domainIdsJson: erdDiagrams.domainIdsJson,
        createdAt: erdDiagrams.createdAt,
        updatedAt: erdDiagrams.updatedAt,
      })
      .from(erdDiagrams)
      .where(eq(erdDiagrams.projectId, projectId))
      .orderBy(asc(erdDiagrams.createdAt))
      .all();

    const nodeCounts = new Map(
      this.db
        .select({ diagramId: erdDiagramNodes.diagramId, c: sql<number>`count(*)` })
        .from(erdDiagramNodes)
        .where(eq(erdDiagramNodes.projectId, projectId))
        .groupBy(erdDiagramNodes.diagramId)
        .all()
        .map((r) => [r.diagramId, Number(r.c)]),
    );

    return rows.map((d) => ({
      id: d.id,
      name: d.name,
      description: "",
      mode: d.mode as SubDiagramMode,
      domainIds: parseJson<string[]>(d.domainIdsJson, []),
      tableCount: nodeCounts.get(d.id) ?? 0,
      updatedAt: d.updatedAt,
    }));
  }

  getDiagram(projectId: string, diagramId: string): SubDiagramDocument {
    const row = this.db
      .select({
        id: erdDiagrams.id,
        projectId: erdDiagrams.projectId,
        name: erdDiagrams.name,
        mode: erdDiagrams.mode,
        domainIdsJson: erdDiagrams.domainIdsJson,
        density: erdDiagrams.density,
        isGridVisible: erdDiagrams.isGridVisible,
        isSnapToGrid: erdDiagrams.isSnapToGrid,
        viewportX: erdDiagrams.viewportX,
        viewportY: erdDiagrams.viewportY,
        viewportZoom: erdDiagrams.viewportZoom,
        createdAt: erdDiagrams.createdAt,
        updatedAt: erdDiagrams.updatedAt,
      })
      .from(erdDiagrams)
      .where(and(eq(erdDiagrams.projectId, projectId), eq(erdDiagrams.id, diagramId)))
      .get();
    if (!row) throw notFound("diagram_not_found", `Diagram '${diagramId}' not found`);

    const nodes: SubDiagramNode[] = this.db
      .select({ tableId: erdDiagramNodes.tableId, x: erdDiagramNodes.x, y: erdDiagramNodes.y, collapsed: erdDiagramNodes.collapsed })
      .from(erdDiagramNodes)
      .where(eq(erdDiagramNodes.diagramId, diagramId))
      .all();

    const domainFrames: SubDiagramFrame[] = this.db
      .select({
        id: erdDiagramFrames.id,
        domainId: erdDiagramFrames.domainId,
        label: erdDiagramFrames.label,
        colorToken: erdDiagramFrames.colorToken,
        x: erdDiagramFrames.x,
        y: erdDiagramFrames.y,
        width: erdDiagramFrames.width,
        height: erdDiagramFrames.height,
        collapsed: erdDiagramFrames.collapsed,
      })
      .from(erdDiagramFrames)
      .where(eq(erdDiagramFrames.diagramId, diagramId))
      .all()
      .map((f) => ({ ...f, colorToken: f.colorToken as DomainColorToken }));

    const notes: SubDiagramNote[] = this.db
      .select({
        id: erdDiagramNotes.id,
        text: erdDiagramNotes.text,
        colorToken: erdDiagramNotes.colorToken,
        x: erdDiagramNotes.x,
        y: erdDiagramNotes.y,
        width: erdDiagramNotes.width,
        height: erdDiagramNotes.height,
      })
      .from(erdDiagramNotes)
      .where(eq(erdDiagramNotes.diagramId, diagramId))
      .all()
      .map((n) => ({ ...n, colorToken: n.colorToken as DomainColorToken }));

    return {
      id: row.id,
      projectId: row.projectId,
      name: row.name,
      description: "",
      mode: row.mode as SubDiagramMode,
      domainIds: parseJson<string[]>(row.domainIdsJson, []),
      density: row.density as DiagramDensityMode,
      isGridVisible: row.isGridVisible,
      isSnapToGrid: row.isSnapToGrid,
      nodes,
      domainFrames,
      notes,
      edgeWaypoints: {},
      viewport: { x: row.viewportX, y: row.viewportY, zoom: row.viewportZoom },
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  saveDiagram(projectId: string, diagram: SubDiagramDocument): SubDiagramDocument {
    const now = new Date().toISOString();
    const updated: SubDiagramDocument = { ...diagram, projectId, updatedAt: now };

    this.transaction((tx) => {
      tx.insert(erdDiagrams)
        .values({
          id: updated.id,
          projectId,
          name: updated.name,
          mode: updated.mode,
          domainIdsJson: JSON.stringify(updated.domainIds),
          density: updated.density,
          isGridVisible: updated.isGridVisible,
          isSnapToGrid: updated.isSnapToGrid,
          viewportX: updated.viewport.x,
          viewportY: updated.viewport.y,
          viewportZoom: updated.viewport.zoom,
          createdAt: updated.createdAt || now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: erdDiagrams.id,
          set: {
            name: updated.name,
            mode: updated.mode,
            domainIdsJson: JSON.stringify(updated.domainIds),
            density: updated.density,
            isGridVisible: updated.isGridVisible,
            isSnapToGrid: updated.isSnapToGrid,
            viewportX: updated.viewport.x,
            viewportY: updated.viewport.y,
            viewportZoom: updated.viewport.zoom,
            updatedAt: now,
          },
        })
        .run();

      // Filter nodes to valid tables in this project so FK integrity always holds
      const validTableIds = new Set(
        tx.select({ id: erdTables.id }).from(erdTables).where(eq(erdTables.projectId, projectId)).all().map((t) => t.id),
      );
      const validDomainIds = new Set(
        tx.select({ id: erdDomains.id }).from(erdDomains).where(eq(erdDomains.projectId, projectId)).all().map((d) => d.id),
      );

      tx.delete(erdDiagramNodes).where(eq(erdDiagramNodes.diagramId, updated.id)).run();
      const dedupNodes = new Map<string, SubDiagramNode>();
      for (const n of updated.nodes) {
        if (validTableIds.has(n.tableId)) dedupNodes.set(n.tableId, n);
      }
      const nodeRows = [...dedupNodes.values()].map((n) => ({
        id: `${updated.id}::${n.tableId}`,
        diagramId: updated.id,
        projectId,
        tableId: n.tableId,
        x: n.x,
        y: n.y,
        collapsed: Boolean(n.collapsed),
        createdAt: now,
        updatedAt: now,
      }));
      for (const batch of chunked(nodeRows)) {
        tx.insert(erdDiagramNodes).values(batch).run();
      }

      tx.delete(erdDiagramFrames).where(eq(erdDiagramFrames.diagramId, updated.id)).run();
      const frameRows = updated.domainFrames.map((f) => ({
        id: `${updated.id}::${f.id}`,
        diagramId: updated.id,
        projectId,
        domainId: f.domainId && validDomainIds.has(f.domainId) ? f.domainId : null,
        label: f.label,
        colorToken: f.colorToken,
        x: f.x,
        y: f.y,
        width: f.width,
        height: f.height,
        collapsed: Boolean(f.collapsed),
        createdAt: now,
        updatedAt: now,
      }));
      for (const batch of chunked(frameRows)) {
        tx.insert(erdDiagramFrames).values(batch).run();
      }

      tx.delete(erdDiagramNotes).where(eq(erdDiagramNotes.diagramId, updated.id)).run();
      const noteRows = updated.notes.map((n) => ({
        id: `${updated.id}::${n.id}`,
        diagramId: updated.id,
        projectId,
        text: n.text,
        colorToken: n.colorToken,
        x: n.x,
        y: n.y,
        width: n.width,
        height: n.height,
        createdAt: now,
        updatedAt: now,
      }));
      for (const batch of chunked(noteRows)) {
        tx.insert(erdDiagramNotes).values(batch).run();
      }
    });

    return this.getDiagram(projectId, updated.id);
  }

  deleteDiagram(projectId: string, diagramId: string): void {
    const existing = this.db
      .select({ id: erdDiagrams.id })
      .from(erdDiagrams)
      .where(and(eq(erdDiagrams.projectId, projectId), eq(erdDiagrams.id, diagramId)))
      .get();
    if (!existing) throw notFound("diagram_not_found", `Diagram '${diagramId}' not found`);
    this.db.delete(erdDiagrams).where(and(eq(erdDiagrams.projectId, projectId), eq(erdDiagrams.id, diagramId))).run();
  }

  // ---- Snapshots ----

  listSnapshots(projectId: string): SchemaSnapshotSummary[] {
    this.requireProjectRow(projectId);
    const rows = this.db
      .select({
        id: erdSnapshots.id,
        revision: erdSnapshots.revision,
        label: erdSnapshots.label,
        author: erdSnapshots.author,
        schemaJson: erdSnapshots.schemaJson,
        createdAt: erdSnapshots.createdAt,
      })
      .from(erdSnapshots)
      .where(eq(erdSnapshots.projectId, projectId))
      .orderBy(desc(erdSnapshots.createdAt))
      .all();

    return rows.map((r) => {
      const parsed = parseJson<{ description?: string; source?: SnapshotSource; schema?: CanonicalSchemaDocument }>(
        r.schemaJson,
        {},
      );
      const schema = parsed.schema ?? parseJson<CanonicalSchemaDocument>(r.schemaJson, {
        schemaVersion: 1,
        projectId,
        revision: r.revision,
        namespaces: [],
        domains: [],
        enums: [],
        tables: [],
        relationships: [],
        createdAt: r.createdAt,
        updatedAt: r.createdAt,
      });
      return {
        id: r.id,
        projectId,
        name: r.label,
        description: parsed.description ?? "",
        source: (parsed.source ?? r.author ?? "manual") as SnapshotSource,
        baseRevision: r.revision,
        tableCount: schema.tables.length,
        relationshipCount: schema.relationships.length,
        createdAt: r.createdAt,
      };
    });
  }

  getSnapshot(projectId: string, snapshotId: string): SchemaSnapshotDocument {
    const row = this.db
      .select({
        id: erdSnapshots.id,
        projectId: erdSnapshots.projectId,
        revision: erdSnapshots.revision,
        label: erdSnapshots.label,
        author: erdSnapshots.author,
        schemaJson: erdSnapshots.schemaJson,
        createdAt: erdSnapshots.createdAt,
      })
      .from(erdSnapshots)
      .where(and(eq(erdSnapshots.projectId, projectId), eq(erdSnapshots.id, snapshotId)))
      .get();
    if (!row) throw notFound("snapshot_not_found", `Snapshot '${snapshotId}' not found`);

    const parsed = parseJson<{ description?: string; source?: SnapshotSource; schema?: CanonicalSchemaDocument }>(
      row.schemaJson,
      {},
    );
    const schema = parsed.schema ?? (parsed as unknown as CanonicalSchemaDocument);
    return {
      id: row.id,
      projectId: row.projectId,
      name: row.label,
      description: parsed.description ?? "",
      source: (parsed.source ?? row.author ?? "manual") as SnapshotSource,
      baseRevision: row.revision,
      tableCount: schema.tables.length,
      relationshipCount: schema.relationships.length,
      schema,
      createdAt: row.createdAt,
    };
  }

  insertSnapshot(projectId: string, doc: SchemaSnapshotDocument): SchemaSnapshotDocument {
    this.db
      .insert(erdSnapshots)
      .values({
        id: doc.id,
        projectId,
        revision: doc.baseRevision,
        label: doc.name,
        author: doc.source,
        schemaJson: JSON.stringify({
          description: doc.description,
          source: doc.source,
          schema: doc.schema,
        }),
        createdAt: doc.createdAt,
        updatedAt: doc.createdAt,
      })
      .run();
    return doc;
  }

  deleteSnapshot(projectId: string, snapshotId: string): void {
    const existing = this.db
      .select({ id: erdSnapshots.id })
      .from(erdSnapshots)
      .where(and(eq(erdSnapshots.projectId, projectId), eq(erdSnapshots.id, snapshotId)))
      .get();
    if (!existing) throw notFound("snapshot_not_found", `Snapshot '${snapshotId}' not found`);
    this.db.delete(erdSnapshots).where(and(eq(erdSnapshots.projectId, projectId), eq(erdSnapshots.id, snapshotId))).run();
  }

  // ---- Proposals ----

  private mapProposalRow(row: {
    id: string;
    projectId: string;
    conversationId: string | null;
    sessionId: string | null;
    title: string;
    rationale: string;
    baseRevision: number;
    status: string;
    operationsJson: string;
    validationJson: string;
    blastRadiusJson: string;
    appliedRevision: number | null;
    createdAt: string;
    updatedAt: string;
  }): ChangeProposalDocument {
    const validationMeta = parseJson<ProposalValidationResult & { source?: ProposalSource }>(row.validationJson, {
      isValid: true,
      errors: [],
      warnings: [],
    });
    return {
      id: row.id,
      projectId: row.projectId,
      conversationId: row.conversationId,
      sessionId: row.sessionId,
      source: validationMeta.source ?? "mcp_agent",
      title: row.title,
      rationale: row.rationale,
      status: row.status as ProposalStatus,
      baseRevision: row.baseRevision,
      operations: parseJson<SchemaMutationOp[]>(row.operationsJson, []),
      validation: {
        isValid: validationMeta.isValid,
        errors: validationMeta.errors ?? [],
        warnings: validationMeta.warnings ?? [],
      },
      blastRadius: parseJson<BlastRadiusSummary>(row.blastRadiusJson, {
        affectedTables: [],
        affectedRelationships: [],
        affectedIndexes: [],
        affectedSubDiagrams: [],
        destructiveCount: 0,
      }),
      appliedRevision: row.appliedRevision,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  listProposals(projectId: string, status?: ProposalStatus): ChangeProposalDocument[] {
    this.requireProjectRow(projectId);
    const cond = status
      ? and(eq(erdProposals.projectId, projectId), eq(erdProposals.status, status))
      : eq(erdProposals.projectId, projectId);
    const rows = this.db
      .select({
        id: erdProposals.id,
        projectId: erdProposals.projectId,
        conversationId: erdProposals.conversationId,
        sessionId: erdProposals.sessionId,
        title: erdProposals.title,
        rationale: erdProposals.rationale,
        baseRevision: erdProposals.baseRevision,
        status: erdProposals.status,
        operationsJson: erdProposals.operationsJson,
        validationJson: erdProposals.validationJson,
        blastRadiusJson: erdProposals.blastRadiusJson,
        appliedRevision: erdProposals.appliedRevision,
        createdAt: erdProposals.createdAt,
        updatedAt: erdProposals.updatedAt,
      })
      .from(erdProposals)
      .where(cond)
      .orderBy(desc(erdProposals.createdAt))
      .all();
    return rows.map((r) => this.mapProposalRow(r));
  }

  getProposal(projectId: string, proposalId: string): ChangeProposalDocument {
    const row = this.db
      .select({
        id: erdProposals.id,
        projectId: erdProposals.projectId,
        conversationId: erdProposals.conversationId,
        sessionId: erdProposals.sessionId,
        title: erdProposals.title,
        rationale: erdProposals.rationale,
        baseRevision: erdProposals.baseRevision,
        status: erdProposals.status,
        operationsJson: erdProposals.operationsJson,
        validationJson: erdProposals.validationJson,
        blastRadiusJson: erdProposals.blastRadiusJson,
        appliedRevision: erdProposals.appliedRevision,
        createdAt: erdProposals.createdAt,
        updatedAt: erdProposals.updatedAt,
      })
      .from(erdProposals)
      .where(and(eq(erdProposals.projectId, projectId), eq(erdProposals.id, proposalId)))
      .get();
    if (!row) throw notFound("proposal_not_found", `Proposal '${proposalId}' not found`);
    return this.mapProposalRow(row);
  }

  saveProposal(doc: ChangeProposalDocument): ChangeProposalDocument {
    // Only bind conversationId if it belongs to this project
    let validConvId: string | null = null;
    if (doc.conversationId) {
      const conv = this.db
        .select({ id: erdConversations.id })
        .from(erdConversations)
        .where(and(eq(erdConversations.id, doc.conversationId), eq(erdConversations.projectId, doc.projectId)))
        .get();
      if (conv) validConvId = conv.id;
    }

    this.db
      .insert(erdProposals)
      .values({
        id: doc.id,
        projectId: doc.projectId,
        conversationId: validConvId,
        sessionId: doc.sessionId,
        title: doc.title,
        rationale: doc.rationale,
        baseRevision: doc.baseRevision,
        status: doc.status,
        operationsJson: JSON.stringify(doc.operations),
        validationJson: JSON.stringify({ ...doc.validation, source: doc.source }),
        blastRadiusJson: JSON.stringify(doc.blastRadius),
        appliedRevision: doc.appliedRevision,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      })
      .onConflictDoUpdate({
        target: erdProposals.id,
        set: {
          status: doc.status,
          rationale: doc.rationale,
          appliedRevision: doc.appliedRevision,
          updatedAt: doc.updatedAt,
        },
      })
      .run();

    return { ...doc, conversationId: validConvId };
  }
}
