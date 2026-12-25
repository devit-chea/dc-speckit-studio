import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { asc, eq, sql } from "drizzle-orm";
import { AuditLogService } from "../../common/audit-log.service.js";
import { badRequest, conflict, notFound } from "../../common/errors.js";
import { SD_DATABASE, SD_VERSION } from "../../common/tokens.js";
import type { SdDatabase } from "../../db/database.js";
import { sdConversations, sdProposals, sdSnapshots } from "../../db/schema.js";
import {
  buildArchiveFilename,
  buildProjectArchive,
  mergeArchiveIntoDocument,
  parseAndValidateArchive,
  remapArchiveForProject,
} from "./codecs/sd-archive-codec.js";
import { SdGovernanceRepository } from "./sd-governance.repository.js";
import { SdModelRepository } from "./sd-model.repository.js";
import { SdModelService } from "./sd-model.service.js";
import { SdProjectRepository } from "./sd-project.repository.js";
import { SdViewRepository } from "./sd-view.repository.js";
import { SdWorkspaceSyncService } from "./sd-workspace-sync.service.js";
import type {
  ArchitectureViewSummary,
  CanonicalSystemDesignDocument,
  ProposalSource,
  ProposalStatus,
  SdArchiveImportPreview,
  SdArchiveImportedCounts,
  SdBlastRadius,
  SdProjectArchiveV1,
  SdProjectSummary,
  SdProposalValidation,
  SdSnapshotSummary,
  SystemDesignMutationOp,
} from "./sd.types.js";

function slugifyProjectId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || `sd-${crypto.randomBytes(4).toString("hex")}`;
}

function makeSnapshotId(): string {
  return `snap_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

@Injectable()
export class SdArchiveService {
  constructor(
    @Inject(SD_DATABASE) private readonly database: SdDatabase,
    @Inject(SdProjectRepository) private readonly projects: SdProjectRepository,
    @Inject(SdModelRepository) private readonly modelRepo: SdModelRepository,
    @Inject(SdViewRepository) private readonly viewRepo: SdViewRepository,
    @Inject(SdGovernanceRepository) private readonly govRepo: SdGovernanceRepository,
    @Inject(SdModelService) private readonly modelService: SdModelService,
    @Inject(SdWorkspaceSyncService) private readonly workspaceSync: SdWorkspaceSyncService,
    @Inject(AuditLogService) private readonly audit: AuditLogService,
  ) {}

  exportArchive(projectId: string): { filename: string; archive: SdProjectArchiveV1 } {
    const projectRow = this.projects.findRowById(projectId);
    if (!projectRow) {
      throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
    }

    const doc = this.modelService.loadDocument(projectId);
    const db = this.database.db;

    const snapshotRows = db
      .select({
        label: sdSnapshots.label,
        revision: sdSnapshots.revision,
        author: sdSnapshots.author,
        documentJson: sdSnapshots.documentJson,
        createdAt: sdSnapshots.createdAt,
        updatedAt: sdSnapshots.updatedAt,
      })
      .from(sdSnapshots)
      .where(eq(sdSnapshots.projectId, projectId))
      .orderBy(asc(sdSnapshots.createdAt))
      .all();

    const snapshots = snapshotRows
      .map((row) => {
        try {
          const parsedDoc = JSON.parse(row.documentJson) as CanonicalSystemDesignDocument;
          return {
            label: row.label,
            revision: row.revision,
            author: (row.author === "agent" ? "agent" : "user") as "user" | "agent",
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            document: parsedDoc,
          };
        } catch {
          return null;
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const proposalRows = db
      .select({
        title: sdProposals.title,
        rationale: sdProposals.rationale,
        source: sdProposals.source,
        baseRevision: sdProposals.baseRevision,
        status: sdProposals.status,
        operationsJson: sdProposals.operationsJson,
        validationJson: sdProposals.validationJson,
        blastRadiusJson: sdProposals.blastRadiusJson,
        appliedRevision: sdProposals.appliedRevision,
        createdAt: sdProposals.createdAt,
        updatedAt: sdProposals.updatedAt,
      })
      .from(sdProposals)
      .where(eq(sdProposals.projectId, projectId))
      .orderBy(asc(sdProposals.createdAt))
      .all();

    const proposals = proposalRows
      .map((row) => {
        try {
          return {
            title: row.title,
            rationale: row.rationale,
            source: row.source as ProposalSource,
            baseRevision: row.baseRevision,
            status: row.status as ProposalStatus,
            operations: JSON.parse(row.operationsJson) as SystemDesignMutationOp[],
            validation: JSON.parse(row.validationJson) as SdProposalValidation,
            blastRadius: JSON.parse(row.blastRadiusJson) as SdBlastRadius,
            appliedRevision: row.appliedRevision,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          };
        } catch {
          return null;
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const convCountRow = db
      .select({ count: sql<number>`count(*)` })
      .from(sdConversations)
      .where(eq(sdConversations.projectId, projectId))
      .get();
    const excludedConversationCount = Number(convCountRow?.count ?? 0);

    const nowIso = new Date().toISOString();
    const archive = buildProjectArchive({
      doc,
      createdAt: projectRow.createdAt,
      updatedAt: projectRow.updatedAt,
      snapshots,
      proposals,
      excludedConversationCount,
      studioServiceVersion: SD_VERSION,
      nowIso,
    });
    const filename = buildArchiveFilename(projectRow.name, projectRow.id, nowIso);

    this.audit.record("project.archive_exported", {
      projectId,
      elements: archive.inventory.elements,
      views: archive.inventory.views,
      snapshots: archive.inventory.snapshots,
      proposals: archive.inventory.proposals,
    });

    return { filename, archive };
  }

  private getExistingProjectNamesLower(): Set<string> {
    return new Set(this.projects.listSummaries().map((p) => p.name.trim().toLowerCase()));
  }

  previewStandaloneImport(input: { content: string; nameOverride?: string }): SdArchiveImportPreview {
    const existingNames = this.getExistingProjectNamesLower();
    const parsed = parseAndValidateArchive(input.content, {
      existingProjectNames: existingNames,
      nameOverride: input.nameOverride,
    });
    if (parsed.fatalErrorCode === "archive_too_large") {
      throw badRequest(
        "archive_too_large",
        parsed.preview.errors[0]?.message ?? "Archive exceeds maximum allowed size.",
        parsed.fatalErrorDetails,
      );
    }
    return parsed.preview;
  }

  async importAsNewProject(input: { content: string; name?: string; id?: string }): Promise<{
    project: SdProjectSummary;
    model: CanonicalSystemDesignDocument;
    views: ArchitectureViewSummary[];
    preview: SdArchiveImportPreview;
    importedCounts: SdArchiveImportedCounts;
  }> {
    const existingNames = this.getExistingProjectNamesLower();
    const parsed = parseAndValidateArchive(input.content, {
      existingProjectNames: existingNames,
      nameOverride: input.name,
    });

    if (parsed.fatalErrorCode === "archive_too_large") {
      throw badRequest(
        "archive_too_large",
        parsed.preview.errors[0]?.message ?? "Archive exceeds maximum allowed size.",
        parsed.fatalErrorDetails,
      );
    }
    if (parsed.fatalErrorCode === "unsupported_archive_version") {
      throw badRequest(
        "unsupported_archive_version",
        parsed.preview.errors[0]?.message ?? "Unsupported archive version.",
        parsed.fatalErrorDetails,
      );
    }
    if (!parsed.archive || !parsed.preview.valid) {
      throw badRequest(
        "invalid_archive",
        parsed.preview.errors[0]?.message ?? "Archive failed validation.",
        { errors: parsed.preview.errors, warnings: parsed.preview.warnings },
      );
    }

    const archive = parsed.archive;
    const targetName = input.name?.trim() || parsed.preview.project.suggestedName || archive.project.name;

    let projectId = input.id?.trim() || slugifyProjectId(targetName);
    if (this.projects.findRowById(projectId)) {
      if (input.id) {
        throw conflict("project_exists", `System Design project "${projectId}" already exists.`);
      }
      projectId = `${projectId.slice(0, 54)}-${crypto.randomBytes(3).toString("hex")}`;
    }

    const nowIso = new Date().toISOString();
    const workspacePath = this.workspaceSync.resolveWorkspaceDir(projectId);
    const remapped = remapArchiveForProject(archive, projectId, targetName, 1, nowIso);

    const tx = this.database.sqlite.transaction(() => {
      this.projects.insert({
        id: projectId,
        name: targetName,
        description: archive.project.description,
        profilesJson: JSON.stringify(remapped.document.profiles),
        revision: 1,
        workspacePath,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      this.modelRepo.replaceCoreModel(projectId, remapped.document);
      this.govRepo.replaceGovernance(projectId, remapped.document, nowIso);
      this.viewRepo.replaceAllViews(projectId, remapped.document.views, nowIso);

      if (remapped.snapshots.length > 0) {
        this.database.db
          .insert(sdSnapshots)
          .values(
            remapped.snapshots.map((s) => ({
              id: s.id,
              projectId,
              revision: s.revision,
              label: s.label,
              author: s.author,
              documentJson: JSON.stringify(s.document),
              createdAt: s.createdAt,
              updatedAt: s.updatedAt,
            })),
          )
          .run();
      }

      if (remapped.proposals.length > 0) {
        this.database.db
          .insert(sdProposals)
          .values(
            remapped.proposals.map((p) => ({
              id: p.id,
              projectId,
              conversationId: null,
              sessionId: null,
              title: p.title,
              rationale: p.rationale,
              source: p.source,
              baseRevision: p.baseRevision,
              status: p.status,
              operationsJson: JSON.stringify(p.operations),
              validationJson: JSON.stringify(p.validation),
              blastRadiusJson: JSON.stringify(p.blastRadius),
              appliedRevision: p.appliedRevision,
              createdAt: p.createdAt,
              updatedAt: p.updatedAt,
            })),
          )
          .run();
      }
    });
    tx.immediate();

    const model = this.modelService.loadDocument(projectId);
    const summary = this.projects.toSummary(this.projects.findRowById(projectId)!);
    await this.workspaceSync.syncWorkspace(summary, model);

    const importedCounts: SdArchiveImportedCounts = {
      elements: model.elements.length,
      relationships: model.relationships.length,
      views: model.views.length,
      snapshots: remapped.snapshots.length,
      proposals: remapped.proposals.length,
    };

    this.audit.record("project.imported", {
      projectId,
      name: targetName,
      detectedFormat: parsed.preview.detectedFormat,
      ...importedCounts,
    });

    return {
      project: summary,
      model,
      views: model.views.map((v) => this.viewRepo.toSummary(v)),
      preview: parsed.preview,
      importedCounts,
    };
  }

  async importIntoExistingProject(
    projectId: string,
    input: {
      content: string;
      mode: "merge" | "replace";
      expectedRevision: number;
      confirmDestructive?: boolean;
      scopedViewId?: string | null;
    },
  ): Promise<{
    revision: number;
    model: CanonicalSystemDesignDocument;
    preview: SdArchiveImportPreview;
    checkpointSnapshot: SdSnapshotSummary | null;
    importedCounts: SdArchiveImportedCounts;
  }> {
    const projectRow = this.projects.findRowById(projectId);
    if (!projectRow) {
      throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
    }

    if (input.mode === "replace" && input.scopedViewId) {
      throw badRequest(
        "partial_scope_replace_forbidden",
        "Full-project replace is blocked while scoped to a single view. Switch to Full Project scope or use non-destructive merge.",
      );
    }

    if (input.mode === "replace" && !input.confirmDestructive) {
      throw badRequest(
        "confirmation_required",
        "Replacing the entire project requires explicit confirmation (confirmDestructive=true).",
      );
    }

    const parsed = parseAndValidateArchive(input.content);
    if (parsed.fatalErrorCode === "archive_too_large") {
      throw badRequest(
        "archive_too_large",
        parsed.preview.errors[0]?.message ?? "Archive exceeds maximum allowed size.",
        parsed.fatalErrorDetails,
      );
    }
    if (parsed.fatalErrorCode === "unsupported_archive_version") {
      throw badRequest(
        "unsupported_archive_version",
        parsed.preview.errors[0]?.message ?? "Unsupported archive version.",
        parsed.fatalErrorDetails,
      );
    }
    if (!parsed.archive || !parsed.preview.valid) {
      throw badRequest(
        "invalid_archive",
        parsed.preview.errors[0]?.message ?? "Archive failed validation.",
        { errors: parsed.preview.errors, warnings: parsed.preview.warnings },
      );
    }

    const archive = parsed.archive;
    const nowIso = new Date().toISOString();

    if (input.mode === "replace") {
      const currentDocBefore = this.modelService.loadDocument(projectId);
      if (currentDocBefore.revision !== input.expectedRevision) {
        throw conflict(
          "revision_conflict",
          `Stale revision: expected ${input.expectedRevision}, but project is at revision ${currentDocBefore.revision}.`,
          { expectedRevision: input.expectedRevision, currentRevision: currentDocBefore.revision },
        );
      }

      const nextRevision = currentDocBefore.revision + 1;
      const remapped = remapArchiveForProject(archive, projectId, projectRow.name, nextRevision, nowIso);
      const checkpointId = makeSnapshotId();
      const checkpointLabel = `Pre-import safety checkpoint (rev ${currentDocBefore.revision})`;

      let appendedSnapshots = 0;
      let appendedProposals = 0;

      const tx = this.database.sqlite.transaction(() => {
        const freshRow = this.projects.findRowById(projectId);
        if (!freshRow) throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
        if (freshRow.revision !== input.expectedRevision) {
          throw conflict(
            "revision_conflict",
            `Stale revision: expected ${input.expectedRevision}, but project is at revision ${freshRow.revision}.`,
            { expectedRevision: input.expectedRevision, currentRevision: freshRow.revision },
          );
        }

        // 1. Auto-save pre-replace safety checkpoint snapshot
        this.database.db
          .insert(sdSnapshots)
          .values({
            id: checkpointId,
            projectId,
            revision: currentDocBefore.revision,
            label: checkpointLabel,
            author: "user",
            documentJson: JSON.stringify(currentDocBefore),
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .run();

        // 2. Replace canonical model, governance, views, profiles, and description
        this.projects.updateMetadata(projectId, {
          description: archive.project.description,
          profiles: remapped.document.profiles,
          updatedAt: nowIso,
        });
        this.modelRepo.replaceCoreModel(projectId, remapped.document);
        this.govRepo.replaceGovernance(projectId, remapped.document, nowIso);
        this.viewRepo.replaceAllViews(projectId, remapped.document.views, nowIso);
        this.projects.bumpRevision(projectId, nextRevision, nowIso);

        // 3. Append non-duplicate historical snapshots
        const existingSnaps = this.database.db
          .select({ label: sdSnapshots.label, revision: sdSnapshots.revision, createdAt: sdSnapshots.createdAt })
          .from(sdSnapshots)
          .where(eq(sdSnapshots.projectId, projectId))
          .all();
        const existingSnapKeys = new Set(existingSnaps.map((s) => `${s.label}::${s.revision}::${s.createdAt}`));
        const snapsToInsert = remapped.snapshots.filter(
          (s) => !existingSnapKeys.has(`${s.label}::${s.revision}::${s.createdAt}`),
        );
        if (snapsToInsert.length > 0) {
          this.database.db
            .insert(sdSnapshots)
            .values(
              snapsToInsert.map((s) => ({
                id: s.id,
                projectId,
                revision: s.revision,
                label: s.label,
                author: s.author,
                documentJson: JSON.stringify(s.document),
                createdAt: s.createdAt,
                updatedAt: s.updatedAt,
              })),
            )
            .run();
          appendedSnapshots = snapsToInsert.length;
        }

        // 4. Append non-duplicate historical proposals (strictly detached from local sessions)
        const existingProps = this.database.db
          .select({ title: sdProposals.title, createdAt: sdProposals.createdAt })
          .from(sdProposals)
          .where(eq(sdProposals.projectId, projectId))
          .all();
        const existingPropKeys = new Set(existingProps.map((p) => `${p.title}::${p.createdAt}`));
        const propsToInsert = remapped.proposals.filter(
          (p) => !existingPropKeys.has(`${p.title}::${p.createdAt}`),
        );
        if (propsToInsert.length > 0) {
          this.database.db
            .insert(sdProposals)
            .values(
              propsToInsert.map((p) => ({
                id: p.id,
                projectId,
                conversationId: null,
                sessionId: null,
                title: p.title,
                rationale: p.rationale,
                source: p.source,
                baseRevision: p.baseRevision,
                status: p.status,
                operationsJson: JSON.stringify(p.operations),
                validationJson: JSON.stringify(p.validation),
                blastRadiusJson: JSON.stringify(p.blastRadius),
                appliedRevision: p.appliedRevision,
                createdAt: p.createdAt,
                updatedAt: p.updatedAt,
              })),
            )
            .run();
          appendedProposals = propsToInsert.length;
        }
      });
      tx.immediate();

      const saved = this.modelService.loadDocument(projectId);
      const summary = this.projects.toSummary(this.projects.findRowById(projectId)!);
      await this.workspaceSync.syncWorkspace(summary, saved);

      const checkpointSnapshot: SdSnapshotSummary = {
        id: checkpointId,
        projectId,
        revision: currentDocBefore.revision,
        label: checkpointLabel,
        author: "user",
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const importedCounts: SdArchiveImportedCounts = {
        elements: saved.elements.length,
        relationships: saved.relationships.length,
        views: saved.views.length,
        snapshots: appendedSnapshots,
        proposals: appendedProposals,
      };

      this.audit.record("project.archive_replaced", {
        projectId,
        newRevision: nextRevision,
        checkpointId,
        ...importedCounts,
      });

      return {
        revision: nextRevision,
        model: saved,
        preview: parsed.preview,
        checkpointSnapshot,
        importedCounts,
      };
    }

    // Mode: "merge" — lossless key-based merge keeping existing unrelated items & views intact
    const currentDoc = this.modelService.loadDocument(projectId);
    if (currentDoc.revision !== input.expectedRevision) {
      throw conflict(
        "revision_conflict",
        `Stale revision: expected ${input.expectedRevision}, but project is at revision ${currentDoc.revision}.`,
        { expectedRevision: input.expectedRevision, currentRevision: currentDoc.revision },
      );
    }

    const { mergedDocument, addedViewsCount } = mergeArchiveIntoDocument(currentDoc, archive, nowIso);
    const committed = this.modelService.saveDocumentTransactional(projectId, input.expectedRevision, mergedDocument, nowIso);

    const importedCounts: SdArchiveImportedCounts = {
      elements: archive.model.elements.length,
      relationships: archive.model.relationships.length,
      views: addedViewsCount,
      snapshots: 0,
      proposals: 0,
    };

    this.audit.record("project.archive_merged", {
      projectId,
      newRevision: committed.revision,
      ...importedCounts,
    });

    return {
      revision: committed.revision,
      model: committed.model,
      preview: parsed.preview,
      checkpointSnapshot: null,
      importedCounts,
    };
  }
}
