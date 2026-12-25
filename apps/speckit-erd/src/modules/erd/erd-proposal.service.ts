import { Inject, Injectable } from "@nestjs/common";
import { badRequest } from "../../common/errors.js";
import { ErdDiagramService } from "./erd-diagram.service.js";
import { SchemaImpactService } from "./erd-impact.service.js";
import { applySchemaOperationsInMemory, newErdEntityId } from "./erd-op-engine.js";
import { ErdRepositoryService } from "./erd-repository.service.js";
import { ErdSchemaService } from "./erd-schema.service.js";
import { ErdSnapshotService } from "./erd-snapshot.service.js";
import { SchemaValidatorService } from "./erd-validator.service.js";
import type {
  CanonicalSchemaDocument,
  ChangeProposalDocument,
  ErdDiagnostic,
  ProposalSource,
  ProposalStatus,
  SchemaMutationOp,
  SubDiagramSummary,
} from "./erd.types.js";

@Injectable()
export class ErdProposalService {
  constructor(
    @Inject(ErdRepositoryService) private readonly repo: ErdRepositoryService,
    @Inject(ErdDiagramService) private readonly diagrams: ErdDiagramService,
    @Inject(ErdSchemaService) private readonly schemas: ErdSchemaService,
    @Inject(ErdSnapshotService) private readonly snapshots: ErdSnapshotService,
    @Inject(SchemaValidatorService) private readonly validator: SchemaValidatorService,
    @Inject(SchemaImpactService) private readonly impact: SchemaImpactService,
  ) {}

  list(projectId: string, status?: ProposalStatus): ChangeProposalDocument[] {
    return this.repo.listProposals(projectId, status);
  }

  stage(
    projectId: string,
    input: {
      title: string;
      rationale?: string;
      conversationId?: string | null;
      sessionId?: string | null;
      source?: ProposalSource;
      operations: SchemaMutationOp[];
    },
  ): ChangeProposalDocument {
    const baseSchema = this.repo.loadCanonicalSchema(projectId);
    const allDiagrams = this.diagrams.list(projectId).map((d) => this.diagrams.get(projectId, d.id));
    const blastRadius = this.impact.computeBlastRadius(baseSchema, allDiagrams, input.operations);
    const dryRun = applySchemaOperationsInMemory(baseSchema, input.operations);
    const postDiagnostics = this.validator.validate(dryRun.nextSchema);
    const errors = [...dryRun.operationErrors, ...postDiagnostics.filter((d) => d.severity === "error")];
    const warnings = postDiagnostics.filter((d) => d.severity === "warning");

    const now = new Date().toISOString();
    const doc: ChangeProposalDocument = {
      id: newErdEntityId("prop"),
      projectId,
      conversationId: input.conversationId ?? null,
      sessionId: input.sessionId ?? null,
      source: input.source ?? "mcp_agent",
      title: input.title.trim(),
      rationale: input.rationale ?? "",
      status: "pending",
      baseRevision: baseSchema.revision,
      operations: input.operations,
      validation: { isValid: errors.length === 0, errors, warnings },
      blastRadius,
      appliedRevision: null,
      createdAt: now,
      updatedAt: now,
    };

    return this.repo.saveProposal(doc);
  }

  async apply(
    projectId: string,
    proposalId: string,
    input: { expectedRevision: number; selectedOperationIndexes?: number[]; confirm?: boolean },
  ): Promise<{
    proposal: ChangeProposalDocument;
    revision: number;
    schema: CanonicalSchemaDocument;
    diagrams: SubDiagramSummary[];
    diagnostics: ErdDiagnostic[];
    inverseOperations: SchemaMutationOp[];
  }> {
    const prop = this.repo.getProposal(projectId, proposalId);
    if (prop.status !== "pending") {
      throw badRequest("proposal_not_pending", `Proposal '${proposalId}' is already '${prop.status}'`);
    }

    const selectedOps =
      input.selectedOperationIndexes && input.selectedOperationIndexes.length > 0
        ? input.selectedOperationIndexes
            .filter((idx) => idx >= 0 && idx < prop.operations.length)
            .map((idx) => prop.operations[idx]!)
        : prop.operations;

    if (selectedOps.length === 0) {
      throw badRequest("empty_selection", "Select at least one operation to apply");
    }

    // Create pre-proposal safety snapshot
    this.snapshots.create(projectId, {
      name: `Pre-proposal: ${prop.title}`,
      source: "pre_proposal",
    });

    const result = await this.schemas.applyBatch(projectId, {
      expectedRevision: input.expectedRevision,
      operations: selectedOps,
      confirm: input.confirm,
    });

    const updated = this.repo.saveProposal({
      ...prop,
      status: "approved",
      appliedRevision: result.revision,
      updatedAt: new Date().toISOString(),
    });

    return {
      proposal: updated,
      ...result,
    };
  }

  reject(projectId: string, proposalId: string, reason?: string): ChangeProposalDocument {
    const prop = this.repo.getProposal(projectId, proposalId);
    if (prop.status !== "pending") {
      throw badRequest("proposal_not_pending", `Proposal '${proposalId}' is already '${prop.status}'`);
    }
    return this.repo.saveProposal({
      ...prop,
      status: "rejected",
      rationale: reason ? `${prop.rationale}\nRejected: ${reason}`.trim() : prop.rationale,
      updatedAt: new Date().toISOString(),
    });
  }
}
