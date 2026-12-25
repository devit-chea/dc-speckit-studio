import { Inject, Injectable } from "@nestjs/common";
import { AuditLogService } from "../../common/audit-log.service.js";
import { badRequest, conflict, notFound } from "../../common/errors.js";
import { SD_DATABASE } from "../../common/tokens.js";
import type { SdDatabase } from "../../db/database.js";
import { SdGovernanceRepository } from "./sd-governance.repository.js";
import { SdImpactService } from "./sd-impact.service.js";
import { SdModelRepository } from "./sd-model.repository.js";
import { applySystemDesignOperations } from "./sd-op-engine.js";
import { SdProjectRepository, parseProfilesJson } from "./sd-project.repository.js";
import { SdValidatorService } from "./sd-validator.service.js";
import { SdViewRepository } from "./sd-view.repository.js";
import { SdWorkspaceSyncService } from "./sd-workspace-sync.service.js";
import type {
  CanonicalSystemDesignDocument,
  SdBlastRadius,
  SdDiagnostic,
  SdDiagnosticsSummary,
  SdElementNeighborhood,
  SdSearchHit,
  SystemDesignMutationOp,
  WaivedSdDiagnostic,
} from "./sd.types.js";

@Injectable()
export class SdModelService {
  constructor(
    @Inject(SD_DATABASE) private readonly database: SdDatabase,
    @Inject(SdProjectRepository) private readonly projects: SdProjectRepository,
    @Inject(SdModelRepository) private readonly modelRepo: SdModelRepository,
    @Inject(SdViewRepository) private readonly viewRepo: SdViewRepository,
    @Inject(SdGovernanceRepository) private readonly govRepo: SdGovernanceRepository,
    @Inject(SdValidatorService) private readonly validator: SdValidatorService,
    @Inject(SdImpactService) private readonly impact: SdImpactService,
    @Inject(SdWorkspaceSyncService) private readonly workspaceSync: SdWorkspaceSyncService,
    @Inject(AuditLogService) private readonly audit: AuditLogService,
  ) {}

  loadDocument(projectId: string): CanonicalSystemDesignDocument {
    const project = this.projects.findRowById(projectId);
    if (!project) throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
    const core = this.modelRepo.loadCoreModel(projectId);
    const gov = this.govRepo.loadGovernance(projectId);
    const views = this.viewRepo.loadViews(projectId);
    return {
      projectId: project.id,
      name: project.name,
      description: project.description,
      profiles: parseProfilesJson(project.profilesJson),
      revision: project.revision,
      ...core,
      ...gov,
      views,
    };
  }

  saveDocumentTransactional(
    projectId: string,
    expectedRevision: number,
    nextDoc: CanonicalSystemDesignDocument,
    nowIso: string = new Date().toISOString(),
  ): { revision: number; model: CanonicalSystemDesignDocument } {
    const tx = this.database.sqlite.transaction(() => {
      const current = this.projects.findRowById(projectId);
      if (!current) throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
      if (current.revision !== expectedRevision) {
        throw conflict(
          "revision_conflict",
          `Stale revision: expected ${expectedRevision}, but project is at revision ${current.revision}.`,
          { expectedRevision, currentRevision: current.revision },
        );
      }
      const nextRevision = current.revision + 1;
      this.projects.updateMetadata(projectId, { profiles: nextDoc.profiles ?? [], updatedAt: nowIso });
      this.modelRepo.replaceCoreModel(projectId, nextDoc);
      this.govRepo.replaceGovernance(projectId, nextDoc, nowIso);
      this.viewRepo.replaceAllViews(projectId, nextDoc.views, nowIso);
      this.projects.bumpRevision(projectId, nextRevision, nowIso);
      return nextRevision;
    });

    const revision = tx.immediate();
    const saved = this.loadDocument(projectId);
    const summary = this.projects.toSummary(this.projects.findRowById(projectId)!);
    void this.workspaceSync.syncWorkspace(summary, saved);
    return { revision, model: saved };
  }

  applyBatch(
    projectId: string,
    input: { expectedRevision: number; operations: SystemDesignMutationOp[]; confirmDestructive?: boolean },
  ): { revision: number; model: CanonicalSystemDesignDocument; inverseOperations: SystemDesignMutationOp[] } {
    const currentDoc = this.loadDocument(projectId);
    if (currentDoc.revision !== input.expectedRevision) {
      throw conflict(
        "revision_conflict",
        `Stale revision: expected ${input.expectedRevision}, current is ${currentDoc.revision}.`,
        { expectedRevision: input.expectedRevision, currentRevision: currentDoc.revision },
      );
    }

    const blast = this.impact.computeBlastRadius(currentDoc, input.operations);
    if (blast.isDestructive && !input.confirmDestructive) {
      throw badRequest("confirmation_required", blast.summary, { blastRadius: blast });
    }

    const nowIso = new Date().toISOString();
    const res = applySystemDesignOperations(currentDoc, input.operations, nowIso);
    if (res.errors.length > 0) {
      throw badRequest("invalid_operations", "One or more operations failed validation.", { errors: res.errors });
    }

    const committed = this.saveDocumentTransactional(projectId, input.expectedRevision, res.nextDocument, nowIso);
    this.audit.record("model.batch_applied", {
      projectId,
      opCount: input.operations.length,
      revision: committed.revision,
    });
    return {
      revision: committed.revision,
      model: committed.model,
      inverseOperations: res.inverseOperations,
    };
  }

  previewImpact(
    projectId: string,
    operations: SystemDesignMutationOp[],
  ): {
    blastRadius: SdBlastRadius;
    diagnostics: SdDiagnostic[];
    diagnosticsSummary: SdDiagnosticsSummary;
    operationErrors: Array<{ opIndex: number; message: string }>;
  } {
    const doc = this.loadDocument(projectId);
    const blastRadius = this.impact.computeBlastRadius(doc, operations);
    const dryRun = applySystemDesignOperations(doc, operations);
    const validated = this.validator.validateWithWaivers(dryRun.nextDocument);
    return {
      blastRadius,
      diagnostics: validated.diagnostics,
      diagnosticsSummary: validated.summary,
      operationErrors: dryRun.errors,
    };
  }

  getDiagnostics(projectId: string): {
    revision: number;
    summary: SdDiagnosticsSummary;
    diagnostics: SdDiagnostic[];
    waivedDiagnostics: WaivedSdDiagnostic[];
  } {
    const doc = this.loadDocument(projectId);
    const validated = this.validator.validateWithWaivers(doc);
    return {
      revision: doc.revision,
      summary: validated.summary,
      diagnostics: validated.diagnostics,
      waivedDiagnostics: validated.waivedDiagnostics,
    };
  }

  search(
    projectId: string,
    opts: { q: string; kind?: string; boundedContextId?: string; limit?: number },
  ): { revision: number; totalMatches: number; matches: SdSearchHit[] } {
    const doc = this.loadDocument(projectId);
    const q = opts.q.trim().toLowerCase();
    const limit = Math.min(100, Math.max(1, opts.limit ?? 30));
    const hits: SdSearchHit[] = [];

    for (const el of doc.elements) {
      if (opts.kind && el.kind !== opts.kind && el.subtype !== opts.kind) continue;
      if (opts.boundedContextId && el.boundedContextId !== opts.boundedContextId) continue;
      const haystack = `${el.key} ${el.name} ${el.subtype} ${el.customStereotype} ${el.technology} ${el.responsibility} ${el.owner} ${el.tags.join(" ")} ${el.notes}`.toLowerCase();
      if (haystack.includes(q)) {
        hits.push({
          entityType: "element",
          id: el.id,
          key: el.key,
          name: el.name,
          kind: el.customStereotype ? `${el.kind}:${el.customStereotype}` : el.subtype !== "default" ? `${el.kind}:${el.subtype}` : el.kind,
          snippet: el.responsibility || el.technology || el.kind,
        });
      }
    }

    if (!opts.kind) {
      for (const rel of doc.relationships) {
        const haystack = `${rel.key} ${rel.label} ${rel.protocol} ${rel.authMechanism} ${rel.notes}`.toLowerCase();
        if (haystack.includes(q)) {
          hits.push({
            entityType: "relationship",
            id: rel.id,
            key: rel.key,
            name: rel.label,
            kind: `${rel.communicationMode}${rel.protocol ? ` (${rel.protocol})` : ""}`,
            snippet: rel.notes || rel.protocol || rel.communicationMode,
          });
        }
      }
      for (const dn of doc.deploymentNodes) {
        const haystack = `${dn.key} ${dn.name} ${dn.environment} ${dn.technology} ${dn.notes}`.toLowerCase();
        if (haystack.includes(q)) {
          hits.push({
            entityType: "deployment_node",
            id: dn.id,
            key: dn.key,
            name: dn.name,
            kind: dn.nodeKind,
            snippet: `${dn.environment}${dn.technology ? ` · ${dn.technology}` : ""}`,
          });
        }
      }
      for (const fl of doc.runtimeFlows) {
        if (opts.boundedContextId && fl.boundedContextId !== opts.boundedContextId) continue;
        const haystack = `${fl.key} ${fl.name} ${fl.description} ${fl.steps.map((s) => s.description).join(" ")}`.toLowerCase();
        if (haystack.includes(q)) {
          hits.push({
            entityType: "flow",
            id: fl.id,
            key: fl.key,
            name: fl.name,
            kind: `flow (${fl.steps.length} steps)`,
            snippet: fl.description || `${fl.steps.length} steps`,
          });
        }
      }
      for (const nfr of doc.nfrs) {
        const haystack = `${nfr.key} ${nfr.category} ${nfr.title} ${nfr.targetMetric} ${nfr.rationale}`.toLowerCase();
        if (haystack.includes(q)) {
          hits.push({
            entityType: "nfr",
            id: nfr.id,
            key: nfr.key,
            name: nfr.title,
            kind: `nfr:${nfr.category}`,
            snippet: nfr.targetMetric,
          });
        }
      }
      for (const cap of doc.capacityEstimates) {
        const haystack = `${cap.key} ${cap.name} ${cap.notes}`.toLowerCase();
        if (haystack.includes(q)) {
          hits.push({
            entityType: "capacity",
            id: cap.id,
            key: cap.key,
            name: cap.name,
            kind: "capacity",
            snippet: `${cap.computedPeakRps} peak RPS · ${cap.computedTotalStorageGb} GB`,
          });
        }
      }
      for (const adr of doc.adrs) {
        const label = `ADR-${String(adr.adrNumber).padStart(3, "0")}`;
        const haystack = `${label} ${adr.title} ${adr.status} ${adr.context} ${adr.decision} ${adr.consequences}`.toLowerCase();
        if (haystack.includes(q)) {
          hits.push({
            entityType: "adr",
            id: adr.id,
            key: label,
            name: `${label}: ${adr.title}`,
            kind: `adr:${adr.status}`,
            snippet: adr.decision.slice(0, 120) || adr.status,
          });
        }
      }
    }

    return {
      revision: doc.revision,
      totalMatches: hits.length,
      matches: hits.slice(0, limit),
    };
  }

  getElementNeighborhood(projectId: string, elementIdOrKey: string, hops: 1 | 2 = 1): SdElementNeighborhood {
    const doc = this.loadDocument(projectId);
    const center = doc.elements.find((e) => e.id === elementIdOrKey || e.key === elementIdOrKey);
    if (!center) {
      throw notFound("element_not_found", `Element "${elementIdOrKey}" not found in project "${projectId}".`);
    }

    const visitedIds = new Set<string>([center.id]);
    let frontier = new Set<string>([center.id]);
    const collectedRelIds = new Set<string>();

    for (let depth = 0; depth < hops; depth++) {
      const nextFrontier = new Set<string>();
      for (const rel of doc.relationships) {
        if (frontier.has(rel.sourceElementId)) {
          collectedRelIds.add(rel.id);
          if (!visitedIds.has(rel.targetElementId)) {
            visitedIds.add(rel.targetElementId);
            nextFrontier.add(rel.targetElementId);
          }
        }
        if (frontier.has(rel.targetElementId)) {
          collectedRelIds.add(rel.id);
          if (!visitedIds.has(rel.sourceElementId)) {
            visitedIds.add(rel.sourceElementId);
            nextFrontier.add(rel.sourceElementId);
          }
        }
      }
      frontier = nextFrontier;
      if (frontier.size === 0) break;
    }

    const dnById = new Map(doc.deploymentNodes.map((n) => [n.id, n]));
    const allDiagnostics = this.validator.validateWithWaivers(doc).diagnostics;
    const elDiagnostics = allDiagnostics.filter(
      (d) =>
        d.entityId === center.id ||
        (d.entityType === "relationship" && collectedRelIds.has(d.entityId)),
    );

    return {
      revision: doc.revision,
      centerElement: center,
      parent: center.parentElementId ? (doc.elements.find((e) => e.id === center.parentElementId) ?? null) : null,
      children: doc.elements.filter((e) => e.parentElementId === center.id),
      neighbors: doc.elements.filter((e) => visitedIds.has(e.id) && e.id !== center.id),
      relationships: doc.relationships.filter((r) => collectedRelIds.has(r.id)),
      placements: doc.deploymentPlacements
        .filter((p) => p.elementId === center.id)
        .map((p) => ({
          ...p,
          deploymentNodeName: dnById.get(p.deploymentNodeId)?.name ?? p.deploymentNodeId,
          environment: dnById.get(p.deploymentNodeId)?.environment ?? "production",
        })),
      flows: doc.runtimeFlows
        .map((f) => ({
          id: f.id,
          key: f.key,
          name: f.name,
          stepNumbers: f.steps
            .filter((s) => s.sourceElementId === center.id || s.targetElementId === center.id)
            .map((s) => s.stepOrder),
        }))
        .filter((f) => f.stepNumbers.length > 0),
      nfrs: doc.nfrs.filter((n) => n.linkedElementIds.includes(center.id)),
      adrs: doc.adrs.filter((a) => a.linkedElementIds.includes(center.id)),
      diagnostics: elDiagnostics,
    };
  }
}
