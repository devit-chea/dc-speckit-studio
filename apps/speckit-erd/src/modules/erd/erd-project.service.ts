import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { badRequest, conflict } from "../../common/errors.js";
import { erdDiagrams, erdNamespaces, erdProjects } from "../../db/schema.js";
import { newErdEntityId } from "./erd-op-engine.js";
import { ErdRepositoryService } from "./erd-repository.service.js";
import { ErdWorkspaceSyncService } from "./erd-workspace-sync.service.js";
import {
  slugifyErdId,
  type CanonicalSchemaDocument,
  type ErdProjectSummary,
  type SubDiagramDocument,
  type SubDiagramSummary,
} from "./erd.types.js";

@Injectable()
export class ErdProjectService {
  constructor(
    @Inject(ErdRepositoryService) private readonly repo: ErdRepositoryService,
    @Inject(ErdWorkspaceSyncService) private readonly workspaceSync: ErdWorkspaceSyncService,
  ) {}

  listProjects(): ErdProjectSummary[] {
    return this.repo.listProjectSummaries();
  }

  getProjectDetail(projectId: string): { project: ErdProjectSummary; diagrams: SubDiagramSummary[] } {
    const project = this.repo.getProjectSummary(projectId);
    const diagrams = this.repo.listDiagramSummaries(projectId);
    return { project, diagrams };
  }

  async createProject(input: {
    id?: string;
    name: string;
    description?: string;
  }): Promise<{
    project: ErdProjectSummary;
    schema: CanonicalSchemaDocument;
    defaultDiagram: SubDiagramDocument;
  }> {
    const baseId = input.id ? slugifyErdId(input.id) : slugifyErdId(input.name);
    if (this.repo.getProjectRow(baseId)) {
      throw conflict("project_exists", `ERD project '${baseId}' already exists`);
    }

    const now = new Date().toISOString();
    const workspacePath = this.workspaceSync.resolveWorkspaceDir(baseId);
    const defaultNsId = newErdEntityId("ns");
    const defaultDiagramId = newErdEntityId("diag");

    this.repo.transaction((tx) => {
      tx.insert(erdProjects)
        .values({
          id: baseId,
          name: input.name.trim(),
          description: input.description ?? "",
          revision: 1,
          workspacePath,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      tx.insert(erdNamespaces)
        .values({
          id: defaultNsId,
          projectId: baseId,
          name: "public",
          description: "Default schema namespace",
          createdAt: now,
          updatedAt: now,
        })
        .run();

      tx.insert(erdDiagrams)
        .values({
          id: defaultDiagramId,
          projectId: baseId,
          name: "Overview",
          mode: "all",
          domainIdsJson: "[]",
          density: "auto",
          isGridVisible: true,
          isSnapToGrid: true,
          viewportX: 0,
          viewportY: 0,
          viewportZoom: 0.9,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    });

    const project = this.repo.getProjectSummary(baseId);
    const schema = this.repo.loadCanonicalSchema(baseId);
    const defaultDiagram = this.repo.getDiagram(baseId, defaultDiagramId);
    await this.workspaceSync.syncWorkspace(project, schema);
    return { project, schema, defaultDiagram };
  }

  async updateProject(
    projectId: string,
    patch: { name?: string; description?: string },
  ): Promise<ErdProjectSummary> {
    this.repo.requireProjectRow(projectId);
    const now = new Date().toISOString();
    this.repo.db
      .update(erdProjects)
      .set({
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        updatedAt: now,
      })
      .where(eq(erdProjects.id, projectId))
      .run();

    const project = this.repo.getProjectSummary(projectId);
    const schema = this.repo.loadCanonicalSchema(projectId);
    await this.workspaceSync.syncWorkspace(project, schema);
    return project;
  }

  async duplicateProject(
    sourceProjectId: string,
    input: { name: string; id?: string },
  ): Promise<{ project: ErdProjectSummary; schema: CanonicalSchemaDocument }> {
    const sourceSchema = this.repo.loadCanonicalSchema(sourceProjectId);
    const sourceDiagrams = this.repo
      .listDiagramSummaries(sourceProjectId)
      .map((d) => this.repo.getDiagram(sourceProjectId, d.id));

    const targetId = input.id ? slugifyErdId(input.id) : slugifyErdId(input.name);
    if (this.repo.getProjectRow(targetId)) {
      throw conflict("project_exists", `ERD project '${targetId}' already exists`);
    }

    const now = new Date().toISOString();
    const workspacePath = this.workspaceSync.resolveWorkspaceDir(targetId);

    // Remap entity IDs so duplicated rows never collide with source PKs in SQLite
    const idMap = new Map<string, string>();
    const mapId = (oldId: string, prefix: string) => {
      let next = idMap.get(oldId);
      if (!next) {
        next = newErdEntityId(prefix);
        idMap.set(oldId, next);
      }
      return next;
    };

    const clonedSchema: CanonicalSchemaDocument = {
      schemaVersion: 1,
      projectId: targetId,
      revision: 1,
      namespaces: sourceSchema.namespaces.map((n) => ({ ...n, id: mapId(n.id, "ns"), createdAt: now, updatedAt: now })),
      domains: sourceSchema.domains.map((d) => ({ ...d, id: mapId(d.id, "dom"), createdAt: now, updatedAt: now })),
      enums: sourceSchema.enums.map((e) => ({
        ...e,
        id: mapId(e.id, "enum"),
        namespaceId: mapId(e.namespaceId, "ns"),
        createdAt: now,
        updatedAt: now,
      })),
      tables: sourceSchema.tables.map((t) => {
        const newTableId = mapId(t.id, "tbl");
        return {
          ...t,
          id: newTableId,
          namespaceId: mapId(t.namespaceId, "ns"),
          domainId: t.domainId ? mapId(t.domainId, "dom") : null,
          columns: t.columns.map((c) => ({ ...c, id: mapId(c.id, "col") })),
          indexes: t.indexes.map((i) => ({
            ...i,
            id: mapId(i.id, "idx"),
            columnIds: i.columnIds.map((cid) => mapId(cid, "col")),
          })),
          constraints: t.constraints.map((c) => ({
            ...c,
            id: mapId(c.id, "chk"),
            columnIds: c.columnIds.map((cid) => mapId(cid, "col")),
          })),
          createdAt: now,
          updatedAt: now,
        };
      }),
      relationships: sourceSchema.relationships.map((r) => ({
        ...r,
        id: mapId(r.id, "rel"),
        sourceTableId: mapId(r.sourceTableId, "tbl"),
        sourceColumnIds: r.sourceColumnIds.map((cid) => mapId(cid, "col")),
        targetTableId: mapId(r.targetTableId, "tbl"),
        targetColumnIds: r.targetColumnIds.map((cid) => mapId(cid, "col")),
        createdAt: now,
        updatedAt: now,
      })),
      createdAt: now,
      updatedAt: now,
    };

    // Create root row at revision 0 so saveCanonicalSchema commits revision 1
    this.repo.db
      .insert(erdProjects)
      .values({
        id: targetId,
        name: input.name.trim(),
        description: this.repo.requireProjectRow(sourceProjectId).description,
        revision: 0,
        workspacePath,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const savedSchema = this.repo.saveCanonicalSchema(targetId, clonedSchema, 0);

    for (const d of sourceDiagrams) {
      const diagId = d.id === "diag_overview" ? newErdEntityId("diag") : newErdEntityId("diag");
      this.repo.saveDiagram(targetId, {
        ...d,
        id: diagId,
        projectId: targetId,
        domainIds: d.domainIds.map((domId) => idMap.get(domId) ?? domId),
        nodes: d.nodes
          .filter((n) => idMap.has(n.tableId))
          .map((n) => ({ ...n, tableId: idMap.get(n.tableId)! })),
        domainFrames: d.domainFrames.map((f) => ({
          ...f,
          id: newErdEntityId("frm"),
          domainId: f.domainId ? (idMap.get(f.domainId) ?? null) : null,
        })),
        notes: d.notes.map((n) => ({ ...n, id: newErdEntityId("note") })),
        createdAt: now,
        updatedAt: now,
      });
    }

    const project = this.repo.getProjectSummary(targetId);
    await this.workspaceSync.syncWorkspace(project, savedSchema);
    return { project, schema: savedSchema };
  }

  getDeletionPreview(projectId: string) {
    return this.repo.getDeletionCounts(projectId);
  }

  async deleteProject(projectId: string, confirm: boolean): Promise<{ projectId: string; deleted: true }> {
    this.repo.requireProjectRow(projectId);
    if (!confirm) {
      throw badRequest(
        "confirmation_required",
        `Deleting ERD project '${projectId}' is irreversible. Pass ?confirm=true to confirm.`,
        { preview: this.repo.getDeletionCounts(projectId) },
      );
    }
    this.repo.db.delete(erdProjects).where(eq(erdProjects.id, projectId)).run();
    await this.workspaceSync.removeWorkspace(projectId);
    return { projectId, deleted: true };
  }
}
