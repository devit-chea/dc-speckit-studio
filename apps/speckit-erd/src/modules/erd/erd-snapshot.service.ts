import { Inject, Injectable } from "@nestjs/common";
import { badRequest } from "../../common/errors.js";
import { SchemaImpactService } from "./erd-impact.service.js";
import { newErdEntityId } from "./erd-op-engine.js";
import { ErdRepositoryService } from "./erd-repository.service.js";
import { ErdWorkspaceSyncService } from "./erd-workspace-sync.service.js";
import type {
  CanonicalSchemaDocument,
  SchemaDiff,
  SchemaSnapshotDocument,
  SchemaSnapshotSummary,
  SnapshotSource,
} from "./erd.types.js";

@Injectable()
export class ErdSnapshotService {
  constructor(
    @Inject(ErdRepositoryService) private readonly repo: ErdRepositoryService,
    @Inject(SchemaImpactService) private readonly impact: SchemaImpactService,
    @Inject(ErdWorkspaceSyncService) private readonly workspaceSync: ErdWorkspaceSyncService,
  ) {}

  list(projectId: string): SchemaSnapshotSummary[] {
    return this.repo.listSnapshots(projectId);
  }

  create(
    projectId: string,
    input: { name: string; description?: string; source?: SnapshotSource },
  ): SchemaSnapshotSummary {
    const schema = this.repo.loadCanonicalSchema(projectId);
    const now = new Date().toISOString();
    const doc: SchemaSnapshotDocument = {
      id: newErdEntityId("snap"),
      projectId,
      name: input.name.trim(),
      description: input.description ?? "",
      source: input.source ?? "manual",
      baseRevision: schema.revision,
      tableCount: schema.tables.length,
      relationshipCount: schema.relationships.length,
      schema,
      createdAt: now,
    };
    this.repo.insertSnapshot(projectId, doc);
    return {
      id: doc.id,
      projectId,
      name: doc.name,
      description: doc.description,
      source: doc.source,
      baseRevision: doc.baseRevision,
      tableCount: doc.tableCount,
      relationshipCount: doc.relationshipCount,
      createdAt: doc.createdAt,
    };
  }

  diff(projectId: string, fromId: string, toId = "current"): SchemaDiff {
    const fromSchema =
      fromId === "current"
        ? { label: "Current", schema: this.repo.loadCanonicalSchema(projectId) }
        : (() => {
            const s = this.repo.getSnapshot(projectId, fromId);
            return { label: `${s.name} (rev ${s.baseRevision})`, schema: s.schema };
          })();

    const toSchema =
      toId === "current"
        ? { label: "Current", schema: this.repo.loadCanonicalSchema(projectId) }
        : (() => {
            const s = this.repo.getSnapshot(projectId, toId);
            return { label: `${s.name} (rev ${s.baseRevision})`, schema: s.schema };
          })();

    return this.impact.diffSchemas(fromSchema.schema, toSchema.schema, fromSchema.label, toSchema.label);
  }

  async restore(
    projectId: string,
    snapshotId: string,
    input: { expectedRevision: number; confirm?: boolean },
  ): Promise<{ revision: number; schema: CanonicalSchemaDocument; preRestoreSnapshotId: string }> {
    if (!input.confirm) {
      throw badRequest("confirmation_required", "Restoring a snapshot overwrites the current schema. Pass confirm: true.");
    }
    const target = this.repo.getSnapshot(projectId, snapshotId);
    const backup = this.create(projectId, {
      name: `Pre-restore before "${target.name}"`,
      source: "pre_restore",
    });

    const restored = this.repo.saveCanonicalSchema(projectId, target.schema, input.expectedRevision);
    const project = this.repo.getProjectSummary(projectId);
    await this.workspaceSync.syncWorkspace(project, restored);

    return {
      revision: restored.revision,
      schema: restored,
      preRestoreSnapshotId: backup.id,
    };
  }

  delete(projectId: string, snapshotId: string, confirm: boolean): { deleted: true } {
    if (!confirm) {
      throw badRequest("confirmation_required", "Deleting a snapshot is irreversible. Pass ?confirm=true.");
    }
    this.repo.deleteSnapshot(projectId, snapshotId);
    return { deleted: true };
  }
}
