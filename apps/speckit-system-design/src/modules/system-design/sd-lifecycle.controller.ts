import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from "@nestjs/common";
import { badRequest } from "../../common/errors.js";
import { exportDrawioXml } from "./codecs/drawio-codec.js";
import { exportDsl, parseDslImport } from "./codecs/dsl-codec.js";
import { exportJsonDocument, parseJsonImport, projectDocumentForView } from "./codecs/json-codec.js";
import { exportMarkdownRfc } from "./codecs/markdown-rfc-codec.js";
import { exportMermaid, parseMermaidImport } from "./codecs/mermaid-codec.js";
import { SdArchiveService } from "./sd-archive.service.js";
import { SdModelService } from "./sd-model.service.js";
import { SdProposalService } from "./sd-proposal.service.js";
import { SdSnapshotService } from "./sd-snapshot.service.js";
import { SdValidatorService } from "./sd-validator.service.js";
import {
  applyProposalSchema,
  archiveInPlaceImportSchema,
  createSnapshotSchema,
  exportFormatSchema,
  importApplySchema,
  importPreviewSchema,
  parseOrThrow,
  projectIdSchema,
  rejectProposalSchema,
  restoreSnapshotSchema,
  stageProposalSchema,
} from "./sd.schemas.js";
import type { ProposalStatus, SdExportFormat, SdExportResult, SdImportFormat, SdImportPreview } from "./sd.types.js";

function parseImportContent(format: SdImportFormat, content: string): SdImportPreview {
  if (format === "sdsl") return parseDslImport(content);
  if (format === "mermaid") return parseMermaidImport(content);
  return parseJsonImport(content);
}

function formatExtension(format: SdExportFormat): string {
  switch (format) {
    case "sdsl":
      return "sdsl";
    case "mermaid":
      return "mmd";
    case "markdown":
      return "md";
    case "json":
      return "json";
    case "drawio":
      return "drawio";
  }
}

@Controller("v1/system-design/projects/:projectId")
export class SdLifecycleController {
  constructor(
    @Inject(SdModelService) private readonly modelService: SdModelService,
    @Inject(SdValidatorService) private readonly validator: SdValidatorService,
    @Inject(SdSnapshotService) private readonly snapshots: SdSnapshotService,
    @Inject(SdProposalService) private readonly proposals: SdProposalService,
    @Inject(SdArchiveService) private readonly archives: SdArchiveService,
  ) {}

  @Get("diagnostics")
  diagnostics(@Param("projectId") rawId: string) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    return { ok: true as const, ...this.modelService.getDiagnostics(projectId) };
  }

  @Get("snapshots")
  listSnapshots(@Param("projectId") rawId: string) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    return { ok: true as const, snapshots: this.snapshots.list(projectId) };
  }

  @Post("snapshots")
  @HttpCode(201)
  createSnapshot(@Param("projectId") rawId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const input = parseOrThrow(createSnapshotSchema, body);
    return { ok: true as const, snapshot: this.snapshots.create(projectId, input) };
  }

  @Get("snapshots/diff")
  diffSnapshots(
    @Param("projectId") rawId: string,
    @Query("from") fromId?: string,
    @Query("to") toId = "current",
  ) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    if (!fromId) throw badRequest("validation_error", "Query parameter 'from' is required.");
    return { ok: true as const, diff: this.snapshots.diff(projectId, fromId, toId) };
  }

  @Post("snapshots/:snapshotId/restore")
  @HttpCode(200)
  restoreSnapshot(@Param("projectId") rawId: string, @Param("snapshotId") snapshotId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const { confirm } = parseOrThrow(restoreSnapshotSchema, body);
    return { ok: true as const, ...this.snapshots.restore(projectId, snapshotId, confirm) };
  }

  @Get("proposals")
  listProposals(@Param("projectId") rawId: string, @Query("status") status?: string) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const validStatus =
      status === "pending" || status === "applied" || status === "rejected" || status === "superseded"
        ? (status as ProposalStatus)
        : undefined;
    return { ok: true as const, proposals: this.proposals.list(projectId, validStatus) };
  }

  @Post("proposals")
  @HttpCode(201)
  stageProposal(@Param("projectId") rawId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const input = parseOrThrow(stageProposalSchema, body);
    return { ok: true as const, proposal: this.proposals.stage(projectId, input) };
  }

  @Post("proposals/:proposalId/apply")
  @HttpCode(200)
  applyProposal(@Param("projectId") rawId: string, @Param("proposalId") proposalId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const input = parseOrThrow(applyProposalSchema, body ?? {});
    return { ok: true as const, ...this.proposals.apply(projectId, proposalId, input) };
  }

  @Post("proposals/:proposalId/reject")
  @HttpCode(200)
  rejectProposal(@Param("projectId") rawId: string, @Param("proposalId") proposalId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    parseOrThrow(rejectProposalSchema, body ?? {});
    return { ok: true as const, proposal: this.proposals.reject(projectId, proposalId) };
  }

  @Get("export")
  exportProject(
    @Param("projectId") rawId: string,
    @Query("format") rawFormat?: string,
    @Query("viewId") viewId?: string,
  ): { ok: true; export: SdExportResult } {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const format = parseOrThrow(exportFormatSchema, rawFormat);
    const fullDoc = this.modelService.loadDocument(projectId);
    const projected = projectDocumentForView(fullDoc, viewId);
    const scopedDoc = projected.document;
    const diagnostics = this.validator.validate(scopedDoc);

    let content = "";
    switch (format) {
      case "sdsl":
        content = exportDsl(scopedDoc);
        break;
      case "mermaid":
        content = exportMermaid(scopedDoc);
        break;
      case "markdown":
        content = exportMarkdownRfc(scopedDoc, diagnostics);
        break;
      case "json":
        content = exportJsonDocument(scopedDoc);
        break;
      case "drawio":
        content = exportDrawioXml(scopedDoc);
        break;
    }

    const suffix = projected.scope.mode === "view" && projected.scope.viewKey ? `-${projected.scope.viewKey}` : "";
    const filename = `${projectId}${suffix}.${formatExtension(format)}`;

    return {
      ok: true,
      export: {
        format,
        content,
        filename,
        scope: {
          mode: projected.scope.mode,
          ...(projected.scope.viewId ? { viewId: projected.scope.viewId } : {}),
          ...(projected.scope.viewName ? { viewName: projected.scope.viewName } : {}),
          elementCount: projected.scope.elementCount,
          omittedCrossBoundaryRelationships: projected.scope.omittedCrossBoundaryRelationships,
        },
      },
    };
  }

  @Post("import/preview")
  @HttpCode(200)
  previewImport(@Param("projectId") rawId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    this.modelService.loadDocument(projectId);
    const input = parseOrThrow(importPreviewSchema, body);
    return { ok: true as const, preview: parseImportContent(input.format, input.content) };
  }

  @Post("archive/import")
  @HttpCode(200)
  async importArchive(@Param("projectId") rawId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const input = parseOrThrow(archiveInPlaceImportSchema, body);
    const result = await this.archives.importIntoExistingProject(projectId, input);
    return { ok: true as const, ...result };
  }

  @Post("import/apply")
  @HttpCode(200)
  async applyImport(@Param("projectId") rawId: string, @Body() body: unknown) {
    const projectId = parseOrThrow(projectIdSchema, rawId);
    const input = parseOrThrow(importApplySchema, body);

    if (input.mode === "replace" && input.scopedViewId) {
      throw badRequest(
        "partial_scope_replace_forbidden",
        "Full-project replace is blocked while scoped to a single view. Switch to Full Project scope or use non-destructive merge.",
      );
    }

    if (input.format === "json") {
      const archiveResult = await this.archives.importIntoExistingProject(projectId, {
        content: input.content,
        mode: input.mode,
        expectedRevision: input.expectedRevision,
        confirmDestructive: input.confirmDestructive,
        scopedViewId: input.scopedViewId,
      });
      const legacyPreview = parseImportContent("json", input.content);
      return {
        ok: true as const,
        revision: archiveResult.revision,
        model: archiveResult.model,
        preview: legacyPreview,
      };
    }

    const preview = parseImportContent(input.format, input.content);
    if (preview.operations.length === 0) {
      throw badRequest("empty_import", "No importable operations were parsed from the provided content.", {
        skippedStatements: preview.skippedStatements,
      });
    }

    const currentDoc = this.modelService.loadDocument(projectId);
    if (input.mode === "replace") {
      if (!input.confirmDestructive) {
        throw badRequest("confirmation_required", "Full-project replace requires confirmDestructive=true.");
      }
      const emptyDoc = {
        ...currentDoc,
        boundedContexts: [],
        trustBoundaries: [],
        elements: [],
        relationships: [],
        deploymentNodes: [],
        deploymentPlacements: [],
        runtimeFlows: [],
        nfrs: [],
        capacityEstimates: [],
        adrs: [],
      };
      const savedEmpty = this.modelService.saveDocumentTransactional(projectId, input.expectedRevision, emptyDoc);
      const applied = this.modelService.applyBatch(projectId, {
        expectedRevision: savedEmpty.revision,
        operations: preview.operations,
        confirmDestructive: true,
      });
      return { ok: true as const, revision: applied.revision, model: applied.model, preview };
    }

    // Non-destructive merge: convert creates for already-existing keys into updates where applicable
    const existingElKeys = new Set(currentDoc.elements.map((e) => e.key));
    const existingRelKeys = new Set(currentDoc.relationships.map((r) => r.key));
    const existingBcKeys = new Set(currentDoc.boundedContexts.map((b) => b.key));
    const existingTbKeys = new Set(currentDoc.trustBoundaries.map((t) => t.key));
    const existingNfrKeys = new Set(currentDoc.nfrs.map((n) => n.key));
    const existingFlowKeys = new Set(currentDoc.runtimeFlows.map((f) => f.key));
    const existingAdrNums = new Set(currentDoc.adrs.map((a) => a.adrNumber));

    const mergedOps = preview.operations.flatMap((op) => {
      if (op.op === "create_bounded_context" && existingBcKeys.has(op.key)) {
        return [{ op: "update_bounded_context" as const, keyOrId: op.key, name: op.name, description: op.description, owner: op.owner, colorToken: op.colorToken }];
      }
      if (op.op === "create_trust_boundary" && existingTbKeys.has(op.key)) {
        return [{ op: "update_trust_boundary" as const, keyOrId: op.key, name: op.name, securityTier: op.securityTier, description: op.description, colorToken: op.colorToken }];
      }
      if (op.op === "create_element" && existingElKeys.has(op.key)) {
        return [{
          op: "update_element" as const,
          keyOrId: op.key,
          name: op.name,
          kind: op.kind,
          subtype: op.subtype,
          technology: op.technology,
          responsibility: op.responsibility,
          owner: op.owner,
          criticality: op.criticality,
        }];
      }
      if (op.op === "create_relationship" && existingRelKeys.has(op.key)) {
        return [{ op: "update_relationship" as const, keyOrId: op.key, label: op.label, protocol: op.protocol, communicationMode: op.communicationMode }];
      }
      if (op.op === "create_nfr" && existingNfrKeys.has(op.key)) {
        return [{ op: "update_nfr" as const, keyOrId: op.key, title: op.title, targetMetric: op.targetMetric, category: op.category, priority: op.priority }];
      }
      if (op.op === "create_flow" && existingFlowKeys.has(op.key)) {
        return [{ op: "replace_flow_steps" as const, flowKeyOrId: op.key, steps: op.steps ?? [] }];
      }
      if (op.op === "create_adr" && op.adrNumber && existingAdrNums.has(op.adrNumber)) {
        return [{ op: "update_adr" as const, idOrNumber: op.adrNumber, title: op.title, status: op.status, context: op.context, decision: op.decision, consequences: op.consequences }];
      }
      return [op];
    });

    const applied = this.modelService.applyBatch(projectId, {
      expectedRevision: input.expectedRevision,
      operations: mergedOps,
      confirmDestructive: input.confirmDestructive,
    });
    return { ok: true as const, revision: applied.revision, model: applied.model, preview };
  }
}
