import { Inject, Injectable } from "@nestjs/common";
import { badRequest } from "../../common/errors.js";
import { newErdEntityId } from "./erd-op-engine.js";
import { ErdRepositoryService } from "./erd-repository.service.js";
import type {
  CanonicalSchemaDocument,
  DiagramDensityMode,
  SubDiagramDocument,
  SubDiagramMode,
  SubDiagramSummary,
} from "./erd.types.js";

@Injectable()
export class ErdDiagramService {
  constructor(@Inject(ErdRepositoryService) private readonly repo: ErdRepositoryService) {}

  list(projectId: string): SubDiagramSummary[] {
    return this.repo.listDiagramSummaries(projectId);
  }

  get(projectId: string, diagramId: string): SubDiagramDocument {
    return this.repo.getDiagram(projectId, diagramId);
  }

  create(
    projectId: string,
    input: {
      name: string;
      mode?: SubDiagramMode;
      domainIds?: string[];
      tableIds?: string[];
      density?: DiagramDensityMode;
    },
  ): SubDiagramDocument {
    const schema = this.repo.loadCanonicalSchema(projectId);
    const mode = input.mode ?? "custom";
    const domainIds = input.domainIds ?? [];
    const tableIds = this.resolveInitialTableIds(schema, mode, domainIds, input.tableIds);
    const now = new Date().toISOString();

    const doc: SubDiagramDocument = {
      id: newErdEntityId("diag"),
      projectId,
      name: input.name.trim(),
      description: "",
      mode,
      domainIds,
      density: input.density ?? "auto",
      isGridVisible: true,
      isSnapToGrid: true,
      nodes: tableIds.map((tableId, idx) => ({
        tableId,
        x: (idx % 4) * 320 + 60,
        y: Math.floor(idx / 4) * 260 + 60,
      })),
      domainFrames: [],
      notes: [],
      edgeWaypoints: {},
      viewport: { x: 0, y: 0, zoom: 0.9 },
      createdAt: now,
      updatedAt: now,
    };

    return this.repo.saveDiagram(projectId, doc);
  }

  save(projectId: string, diagramId: string, patch: Partial<SubDiagramDocument>): SubDiagramDocument {
    const existing = this.repo.getDiagram(projectId, diagramId);
    const merged: SubDiagramDocument = {
      ...existing,
      ...patch,
      id: diagramId,
      projectId,
      updatedAt: new Date().toISOString(),
    };
    return this.repo.saveDiagram(projectId, merged);
  }

  duplicate(projectId: string, diagramId: string, name: string): SubDiagramDocument {
    const src = this.repo.getDiagram(projectId, diagramId);
    const now = new Date().toISOString();
    return this.repo.saveDiagram(projectId, {
      ...src,
      id: newErdEntityId("diag"),
      name: name.trim(),
      domainFrames: src.domainFrames.map((f) => ({ ...f, id: newErdEntityId("frm") })),
      notes: src.notes.map((n) => ({ ...n, id: newErdEntityId("note") })),
      createdAt: now,
      updatedAt: now,
    });
  }

  delete(projectId: string, diagramId: string): { deleted: true } {
    const all = this.repo.listDiagramSummaries(projectId);
    if (all.length <= 1) {
      throw badRequest("cannot_delete_last_diagram", "At least one diagram must remain in the project");
    }
    this.repo.deleteDiagram(projectId, diagramId);
    return { deleted: true };
  }

  /** Automatically places newly added tables onto the primary Overview / `all`-mode diagrams. */
  placeNewTablesOnAllDiagrams(projectId: string, addedTableIds: string[]): void {
    if (addedTableIds.length === 0) return;
    const summaries = this.repo.listDiagramSummaries(projectId);
    const targets = summaries.filter((d) => d.mode === "all");
    const list = targets.length > 0 ? targets : summaries.slice(0, 1);

    for (const s of list) {
      const diag = this.repo.getDiagram(projectId, s.id);
      const existingIds = new Set(diag.nodes.map((n) => n.tableId));
      let added = false;
      for (const tid of addedTableIds) {
        if (existingIds.has(tid)) continue;
        const idx = diag.nodes.length;
        diag.nodes.push({
          tableId: tid,
          x: (idx % 4) * 320 + 60,
          y: Math.floor(idx / 4) * 260 + 60,
        });
        existingIds.add(tid);
        added = true;
      }
      if (added) {
        this.repo.saveDiagram(projectId, diag);
      }
    }
  }

  private resolveInitialTableIds(
    schema: CanonicalSchemaDocument,
    mode: SubDiagramMode,
    domainIds: string[],
    explicit?: string[],
  ): string[] {
    if (explicit && explicit.length > 0) return explicit;
    if (mode === "all") return schema.tables.map((t) => t.id);
    if (mode === "domain" && domainIds.length > 0) {
      const set = new Set(domainIds);
      return schema.tables.filter((t) => t.domainId && set.has(t.domainId)).map((t) => t.id);
    }
    return [];
  }
}
