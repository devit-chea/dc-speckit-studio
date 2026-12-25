import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { AuditLogService } from "../../common/audit-log.service.js";
import { badRequest, conflict, notFound } from "../../common/errors.js";
import { SD_DATABASE } from "../../common/tokens.js";
import type { SdDatabase } from "../../db/database.js";
import { sdProposals } from "../../db/schema.js";
import { SdImpactService } from "./sd-impact.service.js";
import { SdModelService } from "./sd-model.service.js";
import { applySystemDesignOperations } from "./sd-op-engine.js";
import { SdProjectRepository } from "./sd-project.repository.js";
import { SdValidatorService } from "./sd-validator.service.js";
import type {
  CanonicalSystemDesignDocument,
  ProposalSource,
  ProposalStatus,
  SdBlastRadius,
  SdProposalDocument,
  SdProposalValidation,
  SystemDesignMutationOp,
} from "./sd.types.js";

@Injectable()
export class SdProposalService {
  constructor(
    @Inject(SD_DATABASE) private readonly database: SdDatabase,
    @Inject(SdProjectRepository) private readonly projects: SdProjectRepository,
    @Inject(SdModelService) private readonly modelService: SdModelService,
    @Inject(SdValidatorService) private readonly validator: SdValidatorService,
    @Inject(SdImpactService) private readonly impact: SdImpactService,
    @Inject(AuditLogService) private readonly audit: AuditLogService,
  ) {}

  private ensureProject(projectId: string): void {
    if (!this.projects.findRowById(projectId)) {
      throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
    }
  }

  private mapRow(row: {
    id: string;
    projectId: string;
    conversationId: string | null;
    sessionId: string | null;
    title: string;
    rationale: string;
    source: string;
    baseRevision: number;
    status: string;
    operationsJson: string;
    validationJson: string;
    blastRadiusJson: string;
    appliedRevision: number | null;
    createdAt: string;
    updatedAt: string;
  }): SdProposalDocument {
    return {
      id: row.id,
      projectId: row.projectId,
      conversationId: row.conversationId,
      sessionId: row.sessionId,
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
  }

  list(projectId: string, status?: ProposalStatus): SdProposalDocument[] {
    this.ensureProject(projectId);
    const cond = status
      ? and(eq(sdProposals.projectId, projectId), eq(sdProposals.status, status))
      : eq(sdProposals.projectId, projectId);
    const rows = this.database.db
      .select({
        id: sdProposals.id,
        projectId: sdProposals.projectId,
        conversationId: sdProposals.conversationId,
        sessionId: sdProposals.sessionId,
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
      .where(cond)
      .orderBy(desc(sdProposals.createdAt))
      .all();
    return rows.map((r) => this.mapRow(r));
  }

  stage(
    projectId: string,
    input: {
      title: string;
      rationale?: string;
      conversationId?: string | null;
      sessionId?: string | null;
      source?: ProposalSource;
      operations: SystemDesignMutationOp[];
    },
  ): SdProposalDocument {
    const doc = this.modelService.loadDocument(projectId);
    const beforeDiag = this.validator.validateWithWaivers(doc).summary;
    const dryRun = applySystemDesignOperations(doc, input.operations);
    const afterDiag = this.validator.validateWithWaivers(dryRun.nextDocument).summary;
    const blastRadius = this.impact.computeBlastRadius(doc, input.operations);

    const validation: SdProposalValidation = {
      valid: dryRun.errors.length === 0,
      errors: dryRun.errors,
      warnings: dryRun.warnings,
      postApplyDiagnosticsSummary: afterDiag,
      diagnosticsDelta: {
        errorsDelta: afterDiag.errors - beforeDiag.errors,
        warningsDelta: afterDiag.warnings - beforeDiag.warnings,
      },
    };

    const nowIso = new Date().toISOString();
    const id = `prop_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

    this.database.db
      .insert(sdProposals)
      .values({
        id,
        projectId,
        conversationId: input.conversationId ?? null,
        sessionId: input.sessionId ?? null,
        title: input.title,
        rationale: input.rationale ?? "",
        source: input.source ?? "mcp_agent",
        baseRevision: doc.revision,
        status: "pending",
        operationsJson: JSON.stringify(input.operations),
        validationJson: JSON.stringify(validation),
        blastRadiusJson: JSON.stringify(blastRadius),
        appliedRevision: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();

    this.audit.record("proposal.staged", {
      projectId,
      proposalId: id,
      opCount: input.operations.length,
      valid: validation.valid,
    });

    return this.getById(projectId, id);
  }

  getById(projectId: string, proposalId: string): SdProposalDocument {
    const row = this.database.db
      .select({
        id: sdProposals.id,
        projectId: sdProposals.projectId,
        conversationId: sdProposals.conversationId,
        sessionId: sdProposals.sessionId,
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
      .where(and(eq(sdProposals.projectId, projectId), eq(sdProposals.id, proposalId)))
      .get();
    if (!row) throw notFound("proposal_not_found", `Proposal "${proposalId}" not found.`);
    return this.mapRow(row);
  }

  apply(
    projectId: string,
    proposalId: string,
    input: { expectedRevision?: number; selectedIndices?: number[]; confirmDestructive?: boolean } = {},
  ): {
    proposal: SdProposalDocument;
    revision: number;
    model: CanonicalSystemDesignDocument;
    inverseOperations: SystemDesignMutationOp[];
  } {
    const proposal = this.getById(projectId, proposalId);
    if (proposal.status !== "pending") {
      throw conflict("proposal_not_pending", `Proposal "${proposalId}" is already ${proposal.status}.`);
    }

    const currentDoc = this.modelService.loadDocument(projectId);
    const targetRevision = input.expectedRevision ?? proposal.baseRevision;
    if (currentDoc.revision !== targetRevision) {
      throw conflict(
        "revision_conflict",
        `Proposal targets revision ${targetRevision}, but project is at revision ${currentDoc.revision}.`,
        { expectedRevision: targetRevision, currentRevision: currentDoc.revision },
      );
    }

    const selectedOps = input.selectedIndices
      ? input.selectedIndices
          .filter((idx) => idx >= 0 && idx < proposal.operations.length)
          .map((idx) => proposal.operations[idx]!)
      : proposal.operations;

    if (selectedOps.length === 0) {
      throw badRequest("no_operations_selected", "At least one operation must be selected to apply.");
    }

    const applied = this.modelService.applyBatch(projectId, {
      expectedRevision: targetRevision,
      operations: selectedOps,
      confirmDestructive: input.confirmDestructive ?? true,
    });

    const nowIso = new Date().toISOString();
    this.database.db
      .update(sdProposals)
      .set({ status: "applied", appliedRevision: applied.revision, updatedAt: nowIso })
      .where(and(eq(sdProposals.projectId, projectId), eq(sdProposals.id, proposalId)))
      .run();

    this.audit.record("proposal.applied", {
      projectId,
      proposalId,
      appliedRevision: applied.revision,
      appliedOpCount: selectedOps.length,
    });

    return {
      proposal: this.getById(projectId, proposalId),
      revision: applied.revision,
      model: applied.model,
      inverseOperations: applied.inverseOperations,
    };
  }

  reject(projectId: string, proposalId: string): SdProposalDocument {
    const proposal = this.getById(projectId, proposalId);
    if (proposal.status !== "pending") {
      throw conflict("proposal_not_pending", `Proposal "${proposalId}" is already ${proposal.status}.`);
    }
    this.database.db
      .update(sdProposals)
      .set({ status: "rejected", updatedAt: new Date().toISOString() })
      .where(and(eq(sdProposals.projectId, projectId), eq(sdProposals.id, proposalId)))
      .run();
    this.audit.record("proposal.rejected", { projectId, proposalId });
    return this.getById(projectId, proposalId);
  }
}
