import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { AuditLogService } from "../../common/audit-log.service.js";
import { badRequest, conflict, notFound } from "../../common/errors.js";
import { SD_DATABASE } from "../../common/tokens.js";
import type { SdDatabase } from "../../db/database.js";
import { SdGovernanceRepository } from "./sd-governance.repository.js";
import { SdModelRepository } from "./sd-model.repository.js";
import { SdModelService } from "./sd-model.service.js";
import { SdProjectRepository } from "./sd-project.repository.js";
import { SdValidatorService } from "./sd-validator.service.js";
import { SdViewRepository } from "./sd-view.repository.js";
import { SdWorkspaceSyncService } from "./sd-workspace-sync.service.js";
import type {
  ArchitectureViewDocument,
  ArchitectureViewSummary,
  CanonicalSystemDesignDocument,
  SdDeletionPreview,
  SdDiagnosticsSummary,
  SdProjectSummary,
  SystemProfile,
} from "./sd.types.js";

function slugifyId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || `sd-${crypto.randomBytes(4).toString("hex")}`;
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

@Injectable()
export class SdProjectService {
  constructor(
    @Inject(SD_DATABASE) private readonly database: SdDatabase,
    @Inject(SdProjectRepository) private readonly projects: SdProjectRepository,
    @Inject(SdModelRepository) private readonly modelRepo: SdModelRepository,
    @Inject(SdViewRepository) private readonly viewRepo: SdViewRepository,
    @Inject(SdGovernanceRepository) private readonly govRepo: SdGovernanceRepository,
    @Inject(SdModelService) private readonly modelService: SdModelService,
    @Inject(SdValidatorService) private readonly validator: SdValidatorService,
    @Inject(SdWorkspaceSyncService) private readonly workspaceSync: SdWorkspaceSyncService,
    @Inject(AuditLogService) private readonly audit: AuditLogService,
  ) {}

  list(): SdProjectSummary[] {
    return this.projects.listSummaries();
  }

  getDetail(projectId: string): {
    project: SdProjectSummary;
    views: ArchitectureViewSummary[];
    diagnosticsSummary: SdDiagnosticsSummary;
  } {
    const row = this.projects.findRowById(projectId);
    if (!row) throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
    const doc = this.modelService.loadDocument(projectId);
    const validated = this.validator.validateWithWaivers(doc);
    return {
      project: this.projects.toSummary(row),
      views: doc.views.map((v) => this.viewRepo.toSummary(v)),
      diagnosticsSummary: validated.summary,
    };
  }

  async create(input: { id?: string; name: string; description?: string; profiles?: SystemProfile[] }): Promise<{
    project: SdProjectSummary;
    model: CanonicalSystemDesignDocument;
    views: ArchitectureViewSummary[];
  }> {
    let projectId = input.id?.trim() || slugifyId(input.name);
    if (this.projects.findRowById(projectId)) {
      if (input.id) {
        throw conflict("project_exists", `System Design project "${projectId}" already exists.`);
      }
      projectId = `${projectId.slice(0, 54)}-${crypto.randomBytes(3).toString("hex")}`;
    }

    const nowIso = new Date().toISOString();
    const workspacePath = this.workspaceSync.resolveWorkspaceDir(projectId);

    const contextView: ArchitectureViewDocument = {
      id: makeId("view"),
      key: "system-context",
      name: "System Context (L1)",
      viewType: "context",
      scopeElementId: null,
      boundedContextId: null,
      flowId: null,
      density: "auto",
      activePerspective: "none",
      nodeCount: 0,
      isGridVisible: true,
      isSnapToGrid: true,
      viewport: { x: 0, y: 0, zoom: 0.9 },
      nodes: [],
      frames: [],
      notes: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const containerView: ArchitectureViewDocument = {
      id: makeId("view"),
      key: "containers",
      name: "Container Architecture (L2)",
      viewType: "container",
      scopeElementId: null,
      boundedContextId: null,
      flowId: null,
      density: "auto",
      activePerspective: "none",
      nodeCount: 0,
      isGridVisible: true,
      isSnapToGrid: true,
      viewport: { x: 0, y: 0, zoom: 0.9 },
      nodes: [],
      frames: [],
      notes: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const profiles = [...new Set(input.profiles ?? [])];
    const starterViews: ArchitectureViewDocument[] = [contextView, containerView];
    const needsDeploymentView = profiles.some((p) =>
      ["web_saas", "mobile_desktop_offline", "data_streaming", "ai_ml_agentic", "iot_embedded_edge", "enterprise_on_prem", "realtime_gaming_p2p"].includes(p),
    );
    const needsComponentView = profiles.some((p) => ["modular_monolith", "library_sdk_cli"].includes(p));
    if (needsDeploymentView) {
      starterViews.push({
        id: makeId("view"),
        key: "deployment",
        name: "Deployment Topology",
        viewType: "deployment",
        scopeElementId: null,
        boundedContextId: null,
        flowId: null,
        density: "auto",
        activePerspective: "none",
        nodeCount: 0,
        isGridVisible: true,
        isSnapToGrid: true,
        viewport: { x: 0, y: 0, zoom: 0.9 },
        nodes: [],
        frames: [],
        notes: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    if (needsComponentView) {
      starterViews.push({
        id: makeId("view"),
        key: "components",
        name: "Internal Components (L3)",
        viewType: "component",
        scopeElementId: null,
        boundedContextId: null,
        flowId: null,
        density: "auto",
        activePerspective: "none",
        nodeCount: 0,
        isGridVisible: true,
        isSnapToGrid: true,
        viewport: { x: 0, y: 0, zoom: 0.9 },
        nodes: [],
        frames: [],
        notes: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    const tx = this.database.sqlite.transaction(() => {
      this.projects.insert({
        id: projectId,
        name: input.name,
        description: input.description ?? "",
        profilesJson: JSON.stringify(profiles),
        revision: 1,
        workspacePath,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      for (const vw of starterViews) {
        this.viewRepo.insertViewTree(projectId, vw, nowIso);
      }
    });
    tx.immediate();

    const model = this.modelService.loadDocument(projectId);
    const summary = this.projects.toSummary(this.projects.findRowById(projectId)!);
    await this.workspaceSync.syncWorkspace(summary, model);
    this.audit.record("project.created", { projectId, name: input.name });

    return {
      project: summary,
      model,
      views: model.views.map((v) => this.viewRepo.toSummary(v)),
    };
  }

  update(projectId: string, patch: { name?: string; description?: string; profiles?: SystemProfile[] }): SdProjectSummary {
    const existing = this.projects.findRowById(projectId);
    if (!existing) throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
    this.projects.updateMetadata(projectId, { ...patch, updatedAt: new Date().toISOString() });
    this.audit.record("project.updated", { projectId });
    return this.projects.toSummary(this.projects.findRowById(projectId)!);
  }

  /** Clones canonical model, views, flows, NFRs, capacity estimates, and ADRs with fresh globally unique IDs (excludes conversations). */
  async duplicate(
    sourceProjectId: string,
    input: { name: string; id?: string },
  ): Promise<{ project: SdProjectSummary; model: CanonicalSystemDesignDocument }> {
    const sourceDoc = this.modelService.loadDocument(sourceProjectId);
    let newProjectId = input.id?.trim() || slugifyId(input.name);
    if (this.projects.findRowById(newProjectId)) {
      if (input.id) throw conflict("project_exists", `System Design project "${newProjectId}" already exists.`);
      newProjectId = `${newProjectId.slice(0, 54)}-${crypto.randomBytes(3).toString("hex")}`;
    }

    const nowIso = new Date().toISOString();
    const workspacePath = this.workspaceSync.resolveWorkspaceDir(newProjectId);

    const idMap = new Map<string, string>();
    const mapId = (oldId: string | null, prefix: string): string | null => {
      if (!oldId) return null;
      let mapped = idMap.get(oldId);
      if (!mapped) {
        mapped = makeId(prefix);
        idMap.set(oldId, mapped);
      }
      return mapped;
    };

    // Pre-register every ID so cross-references remap cleanly
    for (const bc of sourceDoc.boundedContexts) mapId(bc.id, "bc");
    for (const tb of sourceDoc.trustBoundaries) mapId(tb.id, "tb");
    for (const el of sourceDoc.elements) mapId(el.id, "el");
    for (const rel of sourceDoc.relationships) mapId(rel.id, "rel");
    for (const dn of sourceDoc.deploymentNodes) mapId(dn.id, "dn");
    for (const fl of sourceDoc.runtimeFlows) mapId(fl.id, "flow");
    for (const vw of sourceDoc.views) mapId(vw.id, "view");
    for (const nfr of sourceDoc.nfrs) mapId(nfr.id, "nfr");
    for (const adr of sourceDoc.adrs) mapId(adr.id, "adr");

    const clonedDoc: CanonicalSystemDesignDocument = {
      projectId: newProjectId,
      name: input.name,
      description: sourceDoc.description,
      profiles: [...(sourceDoc.profiles ?? [])],
      revision: 1,
      boundedContexts: sourceDoc.boundedContexts.map((b) => ({
        ...b,
        id: mapId(b.id, "bc")!,
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      trustBoundaries: sourceDoc.trustBoundaries.map((t) => ({
        ...t,
        id: mapId(t.id, "tb")!,
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      elements: sourceDoc.elements.map((e) => ({
        ...e,
        id: mapId(e.id, "el")!,
        parentElementId: mapId(e.parentElementId, "el"),
        boundedContextId: mapId(e.boundedContextId, "bc"),
        trustBoundaryId: mapId(e.trustBoundaryId, "tb"),
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      relationships: sourceDoc.relationships.map((r) => ({
        ...r,
        id: mapId(r.id, "rel")!,
        sourceElementId: mapId(r.sourceElementId, "el")!,
        targetElementId: mapId(r.targetElementId, "el")!,
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      deploymentNodes: sourceDoc.deploymentNodes.map((n) => ({
        ...n,
        id: mapId(n.id, "dn")!,
        parentNodeId: mapId(n.parentNodeId, "dn"),
        trustBoundaryId: mapId(n.trustBoundaryId, "tb"),
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      deploymentPlacements: sourceDoc.deploymentPlacements.map((p) => ({
        ...p,
        id: makeId("dp"),
        deploymentNodeId: mapId(p.deploymentNodeId, "dn")!,
        elementId: mapId(p.elementId, "el")!,
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      runtimeFlows: sourceDoc.runtimeFlows.map((f) => ({
        ...f,
        id: mapId(f.id, "flow")!,
        boundedContextId: mapId(f.boundedContextId, "bc"),
        steps: f.steps.map((s) => ({
          ...s,
          id: makeId("fstep"),
          flowId: mapId(f.id, "flow")!,
          sourceElementId: mapId(s.sourceElementId, "el")!,
          targetElementId: mapId(s.targetElementId, "el")!,
          relationshipId: mapId(s.relationshipId, "rel"),
          createdAt: nowIso,
          updatedAt: nowIso,
        })),
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      nfrs: sourceDoc.nfrs.map((n) => ({
        ...n,
        id: mapId(n.id, "nfr")!,
        linkedElementIds: n.linkedElementIds.map((id) => mapId(id, "el")!),
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      capacityEstimates: sourceDoc.capacityEstimates.map((c) => ({
        ...c,
        id: makeId("cap"),
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      adrs: sourceDoc.adrs.map((a) => ({
        ...a,
        id: mapId(a.id, "adr")!,
        supersededByAdrId: mapId(a.supersededByAdrId, "adr"),
        linkedElementIds: a.linkedElementIds.map((id) => mapId(id, "el")!),
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
      diagnosticWaivers: (sourceDoc.diagnosticWaivers ?? []).map((w) => {
        const prefix =
          w.entityType === "element"
            ? "el"
            : w.entityType === "relationship"
              ? "rel"
              : w.entityType === "flow"
                ? "flow"
                : w.entityType === "deployment_node"
                  ? "dn"
                  : "adr";
        return {
          ...w,
          id: makeId("waiv"),
          entityId: mapId(w.entityId, prefix)!,
          adrId: mapId(w.adrId, "adr"),
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }),
      views: sourceDoc.views.map((v) => ({
        ...v,
        id: mapId(v.id, "view")!,
        scopeElementId: mapId(v.scopeElementId, "el"),
        boundedContextId: mapId(v.boundedContextId, "bc"),
        flowId: mapId(v.flowId, "flow"),
        nodes: v.nodes.map((n) => ({
          ...n,
          id: makeId("vnode"),
          elementId: mapId(n.elementId, "el"),
          deploymentNodeId: mapId(n.deploymentNodeId, "dn"),
        })),
        frames: v.frames.map((f) => ({
          ...f,
          id: makeId("vframe"),
          boundedContextId: mapId(f.boundedContextId, "bc"),
          trustBoundaryId: mapId(f.trustBoundaryId, "tb"),
        })),
        notes: v.notes.map((nt) => ({ ...nt, id: makeId("vnote") })),
        createdAt: nowIso,
        updatedAt: nowIso,
      })),
    };

    const tx = this.database.sqlite.transaction(() => {
      this.projects.insert({
        id: newProjectId,
        name: input.name,
        description: sourceDoc.description,
        profilesJson: JSON.stringify(clonedDoc.profiles),
        revision: 1,
        workspacePath,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      this.modelRepo.replaceCoreModel(newProjectId, clonedDoc);
      this.govRepo.replaceGovernance(newProjectId, clonedDoc, nowIso);
      this.viewRepo.replaceAllViews(newProjectId, clonedDoc.views, nowIso);
    });
    tx.immediate();

    const model = this.modelService.loadDocument(newProjectId);
    const summary = this.projects.toSummary(this.projects.findRowById(newProjectId)!);
    await this.workspaceSync.syncWorkspace(summary, model);
    this.audit.record("project.duplicated", { sourceProjectId, newProjectId });
    return { project: summary, model };
  }

  getDeletionPreview(projectId: string): SdDeletionPreview {
    const row = this.projects.findRowById(projectId);
    if (!row) throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
    return this.projects.getDeletionPreview(row);
  }

  async delete(projectId: string, confirm: boolean): Promise<{ projectId: string; deleted: true }> {
    const row = this.projects.findRowById(projectId);
    if (!row) throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
    if (!confirm) {
      throw badRequest(
        "confirmation_required",
        `Deleting System Design project "${row.name}" permanently removes all architecture data. Pass confirm=true to proceed.`,
        { preview: this.projects.getDeletionPreview(row) },
      );
    }
    this.projects.delete(projectId);
    await this.workspaceSync.removeWorkspace(projectId);
    this.audit.record("project.deleted", { projectId, name: row.name });
    return { projectId, deleted: true };
  }
}
