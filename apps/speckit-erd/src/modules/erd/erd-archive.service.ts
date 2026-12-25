import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { badRequest, conflict } from "../../common/errors.js";
import {
  erdColumns,
  erdConstraints,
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
import {
  buildErdArchiveFilename,
  buildErdProjectArchive,
  computeErdArchiveInventory,
  DEFAULT_ERD_ARCHIVE_EXCLUSIONS,
  mergeErdArchiveIntoSchema,
  parseAndValidateErdArchive,
  remapErdArchiveForProject,
} from "./codecs/erd-archive-codec.js";
import { ErdDiagramService } from "./erd-diagram.service.js";
import { newErdEntityId } from "./erd-op-engine.js";
import { ErdRepositoryService } from "./erd-repository.service.js";
import { ErdWorkspaceSyncService } from "./erd-workspace-sync.service.js";
import {
  slugifyErdId,
  type CanonicalSchemaDocument,
  type ErdArchiveImportCounts,
  type ErdArchiveInventory,
  type ErdArchivePreview,
  type ErdPortableProposal,
  type ErdProjectArchiveV1,
  type ErdProjectSummary,
  type SchemaSnapshotDocument,
  type SubDiagramDocument,
  type SubDiagramSummary,
} from "./erd.types.js";

const BATCH_SIZE = 200;

function chunked<T>(items: readonly T[], size = BATCH_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const EMPTY_INVENTORY: ErdArchiveInventory = {
  namespaces: 0,
  domains: 0,
  enums: 0,
  tables: 0,
  columns: 0,
  indexes: 0,
  constraints: 0,
  relationships: 0,
  diagrams: 0,
  diagramNodes: 0,
  domainFrames: 0,
  notes: 0,
  snapshots: 0,
  proposals: 0,
};

@Injectable()
export class ErdArchiveService {
  constructor(
    @Inject(ErdRepositoryService) private readonly repo: ErdRepositoryService,
    @Inject(ErdDiagramService) private readonly diagrams: ErdDiagramService,
    @Inject(ErdWorkspaceSyncService) private readonly workspaceSync: ErdWorkspaceSyncService,
  ) {}

  exportArchive(projectId: string): {
    filename: string;
    mimeType: string;
    archive: ErdProjectArchiveV1;
  } {
    const project = this.repo.getProjectSummary(projectId);
    const schema = this.repo.loadCanonicalSchema(projectId);
    const diagramSummaries = this.repo.listDiagramSummaries(projectId);
    const diagrams = diagramSummaries.map((d) => this.repo.getDiagram(projectId, d.id));
    const snapshotSummaries = this.repo.listSnapshots(projectId);
    const snapshots = snapshotSummaries.map((s) => this.repo.getSnapshot(projectId, s.id));
    const proposals = this.repo.listProposals(projectId);

    const exportedAt = new Date().toISOString();
    const archive = buildErdProjectArchive({
      project,
      schema,
      diagrams,
      snapshots,
      proposals,
      exportedAt,
    });

    return {
      filename: buildErdArchiveFilename(project.name || project.id, exportedAt),
      mimeType: "application/json",
      archive,
    };
  }

  private resolveUniqueProjectIdentity(desiredName: string, explicitId?: string): {
    projectId: string;
    displayName: string;
    hasCollision: boolean;
  } {
    const existingProjects = this.repo.listProjectSummaries();
    const existingIds = new Set(existingProjects.map((p) => p.id.toLowerCase()));
    const existingNames = new Set(existingProjects.map((p) => p.name.trim().toLowerCase()));

    const trimmedName = desiredName.trim() || "Imported ERD Project";
    const baseId = explicitId ? slugifyErdId(explicitId) : slugifyErdId(trimmedName);

    const idCollides = existingIds.has(baseId.toLowerCase());
    const nameCollides = existingNames.has(trimmedName.toLowerCase());
    const hasCollision = idCollides || nameCollides;

    let projectId = baseId;
    if (idCollides) {
      let suffix = 2;
      while (existingIds.has(`${baseId.slice(0, 58)}-${suffix}`.toLowerCase())) {
        suffix++;
      }
      projectId = `${baseId.slice(0, 58)}-${suffix}`;
    }

    let displayName = trimmedName;
    if (nameCollides) {
      let candidate = `${trimmedName} (Imported)`;
      let suffix = 2;
      while (existingNames.has(candidate.toLowerCase())) {
        candidate = `${trimmedName} (Imported ${suffix})`;
        suffix++;
      }
      displayName = candidate;
    }

    return { projectId, displayName, hasCollision };
  }

  previewStandaloneImport(input: { content: string; name?: string }): ErdArchivePreview {
    const parsed = parseAndValidateErdArchive(input.content);
    if (!parsed.valid || !parsed.archive) {
      return {
        valid: false,
        detectedFormat: parsed.detectedFormat,
        archiveVersion: parsed.archiveVersion,
        schemaVersion: parsed.schemaVersion,
        isLegacyFormat: parsed.isLegacyFormat,
        exportedAt: null,
        sourceProject: {
          sourceId: "",
          name: "",
          description: "",
          revision: 0,
        },
        suggestedProjectName: input.name?.trim() || "",
        suggestedProjectId: "",
        hasNameCollision: false,
        inventory: { ...EMPTY_INVENTORY },
        exclusions: DEFAULT_ERD_ARCHIVE_EXCLUSIONS.map((e) => ({ ...e })),
        conflicts: [],
        warnings: parsed.warnings,
        errors: parsed.errors,
      };
    }

    const desiredName = input.name?.trim() || parsed.archive.project.name;
    const identity = this.resolveUniqueProjectIdentity(desiredName);

    return {
      valid: true,
      detectedFormat: parsed.detectedFormat,
      archiveVersion: parsed.archiveVersion,
      schemaVersion: parsed.schemaVersion,
      isLegacyFormat: parsed.isLegacyFormat,
      exportedAt: parsed.archive.exportedAt,
      sourceProject: {
        sourceId: parsed.archive.project.sourceId,
        name: parsed.archive.project.name,
        description: parsed.archive.project.description,
        revision: parsed.archive.project.revision,
      },
      suggestedProjectName: identity.displayName,
      suggestedProjectId: identity.projectId,
      hasNameCollision: identity.hasCollision,
      inventory: parsed.archive.inventory,
      exclusions: parsed.archive.exclusions,
      conflicts: [],
      warnings: parsed.warnings,
      errors: [],
    };
  }

  private writeCanonicalSchemaRows(
    tx: Parameters<Parameters<ErdRepositoryService["transaction"]>[0]>[0],
    projectId: string,
    schema: CanonicalSchemaDocument,
    now: string,
  ): void {
    // Clear diagram frame domain references before deleting domains (FK ON DELETE NO ACTION)
    tx.update(erdDiagramFrames)
      .set({ domainId: null, updatedAt: now })
      .where(eq(erdDiagramFrames.projectId, projectId))
      .run();

    // Delete existing canonical schema rows in FK-safe order
    tx.delete(erdRelationships).where(eq(erdRelationships.projectId, projectId)).run();
    tx.delete(erdConstraints).where(eq(erdConstraints.projectId, projectId)).run();
    tx.delete(erdIndexes).where(eq(erdIndexes.projectId, projectId)).run();
    tx.delete(erdColumns).where(eq(erdColumns.projectId, projectId)).run();
    tx.delete(erdTables).where(eq(erdTables.projectId, projectId)).run();
    tx.delete(erdEnums).where(eq(erdEnums.projectId, projectId)).run();
    tx.delete(erdDomains).where(eq(erdDomains.projectId, projectId)).run();
    tx.delete(erdNamespaces).where(eq(erdNamespaces.projectId, projectId)).run();

    for (const batch of chunked(
      schema.namespaces.map((n) => ({
        id: n.id,
        projectId,
        name: n.name,
        description: n.description ?? "",
        createdAt: n.createdAt || now,
        updatedAt: n.updatedAt || now,
      })),
    )) {
      tx.insert(erdNamespaces).values(batch).run();
    }

    for (const batch of chunked(
      schema.domains.map((d) => ({
        id: d.id,
        projectId,
        name: d.name,
        description: d.description ?? "",
        colorToken: d.colorToken ?? "blue",
        createdAt: d.createdAt || now,
        updatedAt: d.updatedAt || now,
      })),
    )) {
      tx.insert(erdDomains).values(batch).run();
    }

    for (const batch of chunked(
      schema.enums.map((e) => ({
        id: e.id,
        projectId,
        namespaceId: e.namespaceId,
        name: e.name,
        valuesJson: JSON.stringify(e.values ?? []),
        note: e.note ?? "",
        createdAt: e.createdAt || now,
        updatedAt: e.updatedAt || now,
      })),
    )) {
      tx.insert(erdEnums).values(batch).run();
    }

    for (const batch of chunked(
      schema.tables.map((t) => ({
        id: t.id,
        projectId,
        namespaceId: t.namespaceId,
        domainId: t.domainId ?? null,
        name: t.name,
        note: t.note ?? "",
        tagsJson: JSON.stringify(t.tags ?? []),
        createdAt: t.createdAt || now,
        updatedAt: t.updatedAt || now,
      })),
    )) {
      tx.insert(erdTables).values(batch).run();
    }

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

    for (const batch of chunked(
      schema.relationships.map((r) => ({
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
      })),
    )) {
      tx.insert(erdRelationships).values(batch).run();
    }
  }

  private upsertMergedCanonicalSchemaRows(
    tx: Parameters<Parameters<ErdRepositoryService["transaction"]>[0]>[0],
    projectId: string,
    schema: CanonicalSchemaDocument,
    now: string,
  ): void {
    // Upsert namespaces, domains, and tables in-place so existing erd_diagram_nodes and
    // erd_diagram_frames referencing existing tables/domains are NEVER cascade-deleted during merge.
    for (const n of schema.namespaces) {
      tx.insert(erdNamespaces)
        .values({
          id: n.id,
          projectId,
          name: n.name,
          description: n.description ?? "",
          createdAt: n.createdAt || now,
          updatedAt: n.updatedAt || now,
        })
        .onConflictDoUpdate({
          target: [erdNamespaces.projectId, erdNamespaces.id],
          set: { name: n.name, description: n.description ?? "", updatedAt: now },
        })
        .run();
    }

    for (const d of schema.domains) {
      tx.insert(erdDomains)
        .values({
          id: d.id,
          projectId,
          name: d.name,
          description: d.description ?? "",
          colorToken: d.colorToken ?? "blue",
          createdAt: d.createdAt || now,
          updatedAt: d.updatedAt || now,
        })
        .onConflictDoUpdate({
          target: [erdDomains.projectId, erdDomains.id],
          set: {
            name: d.name,
            description: d.description ?? "",
            colorToken: d.colorToken ?? "blue",
            updatedAt: now,
          },
        })
        .run();
    }

    tx.delete(erdEnums).where(eq(erdEnums.projectId, projectId)).run();
    for (const batch of chunked(
      schema.enums.map((e) => ({
        id: e.id,
        projectId,
        namespaceId: e.namespaceId,
        name: e.name,
        valuesJson: JSON.stringify(e.values ?? []),
        note: e.note ?? "",
        createdAt: e.createdAt || now,
        updatedAt: e.updatedAt || now,
      })),
    )) {
      tx.insert(erdEnums).values(batch).run();
    }

    for (const t of schema.tables) {
      tx.insert(erdTables)
        .values({
          id: t.id,
          projectId,
          namespaceId: t.namespaceId,
          domainId: t.domainId ?? null,
          name: t.name,
          note: t.note ?? "",
          tagsJson: JSON.stringify(t.tags ?? []),
          createdAt: t.createdAt || now,
          updatedAt: t.updatedAt || now,
        })
        .onConflictDoUpdate({
          target: [erdTables.projectId, erdTables.id],
          set: {
            namespaceId: t.namespaceId,
            domainId: t.domainId ?? null,
            name: t.name,
            note: t.note ?? "",
            tagsJson: JSON.stringify(t.tags ?? []),
            updatedAt: now,
          },
        })
        .run();
    }

    tx.delete(erdRelationships).where(eq(erdRelationships.projectId, projectId)).run();
    tx.delete(erdConstraints).where(eq(erdConstraints.projectId, projectId)).run();
    tx.delete(erdIndexes).where(eq(erdIndexes.projectId, projectId)).run();
    tx.delete(erdColumns).where(eq(erdColumns.projectId, projectId)).run();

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

    for (const batch of chunked(
      schema.relationships.map((r) => ({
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
      })),
    )) {
      tx.insert(erdRelationships).values(batch).run();
    }
  }

  private insertDiagramsInTx(
    tx: Parameters<Parameters<ErdRepositoryService["transaction"]>[0]>[0],
    projectId: string,
    diagrams: readonly SubDiagramDocument[],
    validTableIds: Set<string>,
    validDomainIds: Set<string>,
    now: string,
  ): void {
    for (const d of diagrams) {
      tx.insert(erdDiagrams)
        .values({
          id: d.id,
          projectId,
          name: d.name,
          mode: d.mode,
          domainIdsJson: JSON.stringify(d.domainIds.filter((id) => validDomainIds.has(id))),
          density: d.density,
          isGridVisible: Boolean(d.isGridVisible),
          isSnapToGrid: Boolean(d.isSnapToGrid),
          viewportX: d.viewport.x,
          viewportY: d.viewport.y,
          viewportZoom: d.viewport.zoom,
          createdAt: d.createdAt || now,
          updatedAt: d.updatedAt || now,
        })
        .run();

      const dedupNodes = new Map<string, SubDiagramDocument["nodes"][number]>();
      for (const n of d.nodes) {
        if (validTableIds.has(n.tableId)) dedupNodes.set(n.tableId, n);
      }
      const nodeRows = [...dedupNodes.values()].map((n) => ({
        id: `${d.id}::${n.tableId}`,
        diagramId: d.id,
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

      const frameRows = d.domainFrames.map((f) => ({
        id: `${d.id}::${f.id}`,
        diagramId: d.id,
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

      const noteRows = d.notes.map((n) => ({
        id: `${d.id}::${n.id}`,
        diagramId: d.id,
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
    }
  }

  private insertSnapshotsInTx(
    tx: Parameters<Parameters<ErdRepositoryService["transaction"]>[0]>[0],
    projectId: string,
    snapshots: readonly SchemaSnapshotDocument[],
    existingDedupeKeys?: Set<string>,
  ): number {
    let inserted = 0;
    for (const s of snapshots) {
      const dedupeKey = `${s.name}|${s.baseRevision}|${s.createdAt}`;
      if (existingDedupeKeys?.has(dedupeKey)) continue;
      existingDedupeKeys?.add(dedupeKey);
      tx.insert(erdSnapshots)
        .values({
          id: s.id,
          projectId,
          revision: s.baseRevision,
          label: s.name,
          author: s.source,
          schemaJson: JSON.stringify({
            description: s.description,
            source: s.source,
            schema: s.schema,
          }),
          createdAt: s.createdAt,
          updatedAt: s.createdAt,
        })
        .run();
      inserted++;
    }
    return inserted;
  }

  private insertProposalsInTx(
    tx: Parameters<Parameters<ErdRepositoryService["transaction"]>[0]>[0],
    projectId: string,
    proposals: readonly ErdPortableProposal[],
    existingDedupeKeys?: Set<string>,
  ): number {
    let inserted = 0;
    for (const p of proposals) {
      const dedupeKey = `${p.title}|${p.baseRevision}|${p.createdAt}`;
      if (existingDedupeKeys?.has(dedupeKey)) continue;
      existingDedupeKeys?.add(dedupeKey);
      tx.insert(erdProposals)
        .values({
          id: p.id,
          projectId,
          conversationId: null,
          sessionId: null,
          title: p.title,
          rationale: p.rationale,
          baseRevision: p.baseRevision,
          status: p.status,
          operationsJson: JSON.stringify(p.operations),
          validationJson: JSON.stringify({ ...p.validation, source: p.source }),
          blastRadiusJson: JSON.stringify(p.blastRadius),
          appliedRevision: p.appliedRevision,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        })
        .run();
      inserted++;
    }
    return inserted;
  }

  async importAsNewProject(input: {
    content: string;
    name?: string;
    id?: string;
  }): Promise<{
    project: ErdProjectSummary;
    schema: CanonicalSchemaDocument;
    diagrams: SubDiagramSummary[];
    imported: ErdArchiveImportCounts;
    warnings: string[];
  }> {
    const parsed = parseAndValidateErdArchive(input.content);
    if (!parsed.valid || !parsed.archive) {
      const primary = parsed.errors[0];
      throw badRequest(primary?.code ?? "invalid_archive", primary?.message ?? "Invalid ERD project archive", {
        errors: parsed.errors,
      });
    }

    const desiredName = input.name?.trim() || parsed.archive.project.name;
    const identity = this.resolveUniqueProjectIdentity(desiredName, input.id);
    const targetId = identity.projectId;
    const finalName = input.name?.trim() ? input.name.trim() : identity.displayName;

    const remapped = remapErdArchiveForProject(parsed.archive, targetId);
    const now = new Date().toISOString();
    // Always provision a clean isolated local workspace; ignore any external path in uploaded payload
    const workspacePath = this.workspaceSync.resolveWorkspaceDir(targetId);
    const initialRevision = Math.max(1, parsed.archive.project.revision);

    const validTableIds = new Set(remapped.schema.tables.map((t) => t.id));
    const validDomainIds = new Set(remapped.schema.domains.map((d) => d.id));

    let insertedSnapshots = 0;
    let insertedProposals = 0;

    this.repo.transaction((tx) => {
      tx.insert(erdProjects)
        .values({
          id: targetId,
          name: finalName,
          description: parsed.archive!.project.description,
          revision: initialRevision,
          workspacePath,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      this.writeCanonicalSchemaRows(tx, targetId, remapped.schema, now);
      this.insertDiagramsInTx(tx, targetId, remapped.diagrams, validTableIds, validDomainIds, now);
      insertedSnapshots = this.insertSnapshotsInTx(tx, targetId, remapped.snapshots);
      insertedProposals = this.insertProposalsInTx(tx, targetId, remapped.proposals);
    });

    const project = this.repo.getProjectSummary(targetId);
    const schema = this.repo.loadCanonicalSchema(targetId);
    const diagrams = this.repo.listDiagramSummaries(targetId);
    await this.workspaceSync.syncWorkspace(project, schema);

    const inv = computeErdArchiveInventory(remapped.schema, remapped.diagrams, remapped.snapshots, remapped.proposals);
    return {
      project,
      schema,
      diagrams,
      imported: {
        namespaces: inv.namespaces,
        domains: inv.domains,
        enums: inv.enums,
        tables: inv.tables,
        columns: inv.columns,
        indexes: inv.indexes,
        constraints: inv.constraints,
        relationships: inv.relationships,
        diagrams: inv.diagrams,
        snapshots: insertedSnapshots,
        proposals: insertedProposals,
      },
      warnings: parsed.warnings,
    };
  }

  async importIntoExistingProject(
    projectId: string,
    input: {
      content: string;
      mode: "merge" | "replace";
      expectedRevision: number;
      confirmDestructive?: boolean;
    },
  ): Promise<{
    project: ErdProjectSummary;
    revision: number;
    schema: CanonicalSchemaDocument;
    diagrams: SubDiagramSummary[];
    imported: ErdArchiveImportCounts;
    checkpointSnapshotId: string;
    warnings: string[];
  }> {
    const existingRow = this.repo.requireProjectRow(projectId);
    if (existingRow.revision !== input.expectedRevision) {
      throw conflict(
        "revision_conflict",
        `Project '${projectId}' is at revision ${existingRow.revision}, expected ${input.expectedRevision}. Reload before retrying.`,
        { currentRevision: existingRow.revision, expectedRevision: input.expectedRevision },
      );
    }

    if (input.mode === "replace" && !input.confirmDestructive) {
      throw badRequest(
        "confirmation_required",
        "Replace Entire Project overwrites the current schema and sub-diagrams. Confirm with confirmDestructive: true.",
      );
    }

    const parsed = parseAndValidateErdArchive(input.content);
    if (!parsed.valid || !parsed.archive) {
      const primary = parsed.errors[0];
      throw badRequest(primary?.code ?? "invalid_archive", primary?.message ?? "Invalid ERD project archive", {
        errors: parsed.errors,
      });
    }

    const existingSchema = this.repo.loadCanonicalSchema(projectId);
    const existingDiagrams = this.repo
      .listDiagramSummaries(projectId)
      .map((d) => this.repo.getDiagram(projectId, d.id));
    const existingSnapshotKeys = new Set(
      this.repo.listSnapshots(projectId).map((s) => `${s.name}|${s.baseRevision}|${s.createdAt}`),
    );
    const existingProposalKeys = new Set(
      this.repo.listProposals(projectId).map((p) => `${p.title}|${p.baseRevision}|${p.createdAt}`),
    );

    const now = new Date().toISOString();
    const checkpointId = newErdEntityId("snap");
    const checkpointLabel =
      input.mode === "replace" ? "Pre-import safety checkpoint" : "Pre-import (Archive merge)";
    const checkpointSnapshot: SchemaSnapshotDocument = {
      id: checkpointId,
      projectId,
      name: checkpointLabel,
      description:
        input.mode === "replace"
          ? `Automatic safety checkpoint saved before replacing with '${parsed.archive.project.name}'`
          : `Automatic safety checkpoint saved before merging '${parsed.archive.project.name}'`,
      source: "pre_import",
      baseRevision: existingSchema.revision,
      tableCount: existingSchema.tables.length,
      relationshipCount: existingSchema.relationships.length,
      schema: structuredClone(existingSchema),
      createdAt: now,
    };

    const nextRevision = input.expectedRevision + 1;
    let importedSnapshots = 0;
    let importedProposals = 0;
    let finalWarnings = [...parsed.warnings];
    let addedTableIdsForOverview: string[] = [];
    let importedCounts: ErdArchiveImportCounts;

    if (input.mode === "replace") {
      const remapped = remapErdArchiveForProject(parsed.archive, projectId);
      const validTableIds = new Set(remapped.schema.tables.map((t) => t.id));
      const validDomainIds = new Set(remapped.schema.domains.map((d) => d.id));

      this.repo.transaction((tx) => {
        const cur = tx
          .select({ revision: erdProjects.revision })
          .from(erdProjects)
          .where(eq(erdProjects.id, projectId))
          .get();
        if (!cur || cur.revision !== input.expectedRevision) {
          throw conflict("revision_conflict", "Project revision changed during import.", {
            currentRevision: cur?.revision,
            expectedRevision: input.expectedRevision,
          });
        }

        // 1. Capture pre-replace safety checkpoint snapshot
        this.insertSnapshotsInTx(tx, projectId, [checkpointSnapshot]);
        existingSnapshotKeys.add(`${checkpointSnapshot.name}|${checkpointSnapshot.baseRevision}|${checkpointSnapshot.createdAt}`);

        // 2. Replace sub-diagrams & canonical schema atomically (delete diagrams before domains for FK safety)
        tx.delete(erdDiagrams).where(eq(erdDiagrams.projectId, projectId)).run();
        this.writeCanonicalSchemaRows(tx, projectId, remapped.schema, now);
        this.insertDiagramsInTx(tx, projectId, remapped.diagrams, validTableIds, validDomainIds, now);

        // 3. Append non-duplicate snapshots & sanitized proposals (retaining prior local snapshots & conversations)
        importedSnapshots = this.insertSnapshotsInTx(tx, projectId, remapped.snapshots, existingSnapshotKeys);
        importedProposals = this.insertProposalsInTx(tx, projectId, remapped.proposals, existingProposalKeys);

        // 4. Update project description & bump revision (keep project id & name intact)
        tx.update(erdProjects)
          .set({
            description: parsed.archive!.project.description,
            revision: nextRevision,
            updatedAt: now,
          })
          .where(eq(erdProjects.id, projectId))
          .run();
      });

      const inv = computeErdArchiveInventory(remapped.schema, remapped.diagrams, remapped.snapshots, remapped.proposals);
      importedCounts = {
        namespaces: inv.namespaces,
        domains: inv.domains,
        enums: inv.enums,
        tables: inv.tables,
        columns: inv.columns,
        indexes: inv.indexes,
        constraints: inv.constraints,
        relationships: inv.relationships,
        diagrams: inv.diagrams,
        snapshots: importedSnapshots,
        proposals: importedProposals,
      };
    } else {
      const merged = mergeErdArchiveIntoSchema({
        existingSchema,
        existingDiagrams,
        incomingArchive: parsed.archive,
        projectId,
        now,
      });
      finalWarnings = [...finalWarnings, ...merged.warnings];
      addedTableIdsForOverview = merged.addedTableIds;

      const validTableIds = new Set(merged.mergedSchema.tables.map((t) => t.id));
      const validDomainIds = new Set(merged.mergedSchema.domains.map((d) => d.id));

      this.repo.transaction((tx) => {
        const cur = tx
          .select({ revision: erdProjects.revision })
          .from(erdProjects)
          .where(eq(erdProjects.id, projectId))
          .get();
        if (!cur || cur.revision !== input.expectedRevision) {
          throw conflict("revision_conflict", "Project revision changed during import.", {
            currentRevision: cur?.revision,
            expectedRevision: input.expectedRevision,
          });
        }

        // 1. Capture pre-merge safety snapshot
        this.insertSnapshotsInTx(tx, projectId, [checkpointSnapshot]);
        existingSnapshotKeys.add(`${checkpointSnapshot.name}|${checkpointSnapshot.baseRevision}|${checkpointSnapshot.createdAt}`);

        // 2. Upsert merged canonical schema (preserving existing diagram nodes & frames) & insert non-colliding incoming sub-diagrams
        this.upsertMergedCanonicalSchemaRows(tx, projectId, merged.mergedSchema, now);
        this.insertDiagramsInTx(tx, projectId, merged.addedDiagrams, validTableIds, validDomainIds, now);

        // 3. Append non-duplicate historical snapshots & sanitized proposals
        importedSnapshots = this.insertSnapshotsInTx(tx, projectId, merged.remappedSnapshots, existingSnapshotKeys);
        importedProposals = this.insertProposalsInTx(tx, projectId, merged.remappedProposals, existingProposalKeys);

        // 4. Bump revision
        tx.update(erdProjects)
          .set({ revision: nextRevision, updatedAt: now })
          .where(eq(erdProjects.id, projectId))
          .run();
      });

      if (addedTableIdsForOverview.length > 0) {
        this.diagrams.placeNewTablesOnAllDiagrams(projectId, addedTableIdsForOverview);
      }

      const incomingInv = parsed.archive.inventory;
      importedCounts = {
        namespaces: incomingInv.namespaces,
        domains: incomingInv.domains,
        enums: incomingInv.enums,
        tables: merged.addedTableIds.length,
        columns: incomingInv.columns,
        indexes: incomingInv.indexes,
        constraints: incomingInv.constraints,
        relationships: incomingInv.relationships,
        diagrams: merged.addedDiagrams.length,
        snapshots: importedSnapshots,
        proposals: importedProposals,
      };
    }

    const project = this.repo.getProjectSummary(projectId);
    const schema = this.repo.loadCanonicalSchema(projectId);
    const diagrams = this.repo.listDiagramSummaries(projectId);
    await this.workspaceSync.syncWorkspace(project, schema);

    return {
      project,
      revision: schema.revision,
      schema,
      diagrams,
      imported: importedCounts,
      checkpointSnapshotId: checkpointId,
      warnings: finalWarnings,
    };
  }
}
