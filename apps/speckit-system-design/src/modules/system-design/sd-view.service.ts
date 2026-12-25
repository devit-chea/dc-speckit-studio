import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { conflict, notFound } from "../../common/errors.js";
import { SD_DATABASE } from "../../common/tokens.js";
import type { SdDatabase } from "../../db/database.js";
import { SdProjectRepository } from "./sd-project.repository.js";
import { SdViewRepository } from "./sd-view.repository.js";
import type {
  ArchitectureViewDocument,
  ArchitectureViewSummary,
  ViewDensity,
  ViewFrameLayout,
  ViewNodeLayout,
  ViewNoteLayout,
  ViewType,
} from "./sd.types.js";

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

/**
 * Only preserve a client-supplied child row ID if it is already owned by the view
 * being replaced and has not yet been claimed in this save payload. Prevents
 * cross-view/cross-project PRIMARY KEY collisions on sd_view_{nodes,frames,notes}.id.
 */
function resolveOwnedId(
  candidateId: string | undefined,
  ownedIds: ReadonlySet<string>,
  claimedIds: Set<string>,
  prefix: string,
): string {
  if (candidateId && ownedIds.has(candidateId) && !claimedIds.has(candidateId)) {
    claimedIds.add(candidateId);
    return candidateId;
  }
  return makeId(prefix);
}

function slugifyKey(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return s || `view-${crypto.randomBytes(3).toString("hex")}`;
}

@Injectable()
export class SdViewService {
  constructor(
    @Inject(SD_DATABASE) private readonly database: SdDatabase,
    @Inject(SdProjectRepository) private readonly projects: SdProjectRepository,
    @Inject(SdViewRepository) private readonly viewRepo: SdViewRepository,
  ) {}

  private ensureProject(projectId: string): void {
    if (!this.projects.findRowById(projectId)) {
      throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
    }
  }

  list(projectId: string): ArchitectureViewSummary[] {
    this.ensureProject(projectId);
    return this.viewRepo.loadViews(projectId).map((v) => this.viewRepo.toSummary(v));
  }

  get(projectId: string, viewId: string): ArchitectureViewDocument {
    this.ensureProject(projectId);
    const view = this.viewRepo.findView(projectId, viewId);
    if (!view) throw notFound("view_not_found", `View "${viewId}" not found.`);
    return view;
  }

  create(
    projectId: string,
    input: {
      key?: string;
      name: string;
      viewType: ViewType;
      scopeElementId?: string | null;
      boundedContextId?: string | null;
      flowId?: string | null;
      includeElementIds?: string[];
      includeDeploymentNodeIds?: string[];
    },
  ): ArchitectureViewDocument {
    this.ensureProject(projectId);
    const existing = this.viewRepo.loadViews(projectId);
    let key = input.key?.trim() || slugifyKey(input.name);
    if (existing.some((v) => v.key === key)) {
      if (input.key) throw conflict("view_key_exists", `View key "${key}" already exists.`);
      key = `${key.slice(0, 52)}-${crypto.randomBytes(3).toString("hex")}`;
    }

    const nowIso = new Date().toISOString();
    const nodes: ViewNodeLayout[] = [];
    let idx = 0;
    for (const elementId of input.includeElementIds ?? []) {
      nodes.push({
        id: makeId("vnode"),
        targetKind: "element",
        elementId,
        deploymentNodeId: null,
        x: (idx % 4) * 384 + 64,
        y: Math.floor(idx / 4) * 320 + 64,
        width: null,
        height: null,
        isCollapsed: false,
      });
      idx++;
    }
    for (const deploymentNodeId of input.includeDeploymentNodeIds ?? []) {
      nodes.push({
        id: makeId("vnode"),
        targetKind: "deployment_node",
        elementId: null,
        deploymentNodeId,
        x: (idx % 4) * 384 + 64,
        y: Math.floor(idx / 4) * 320 + 64,
        width: null,
        height: null,
        isCollapsed: false,
      });
      idx++;
    }

    const view: ArchitectureViewDocument = {
      id: makeId("view"),
      key,
      name: input.name,
      viewType: input.viewType,
      scopeElementId: input.scopeElementId ?? null,
      boundedContextId: input.boundedContextId ?? null,
      flowId: input.flowId ?? null,
      density: "auto",
      activePerspective: "none",
      nodeCount: nodes.length,
      isGridVisible: true,
      isSnapToGrid: true,
      viewport: { x: 0, y: 0, zoom: 0.9 },
      nodes,
      frames: [],
      notes: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const tx = this.database.sqlite.transaction(() => {
      this.viewRepo.insertViewTree(projectId, view, nowIso);
    });
    tx.immediate();
    return this.get(projectId, view.id);
  }

  save(
    projectId: string,
    viewId: string,
    payload: {
      name?: string;
      scopeElementId?: string | null;
      boundedContextId?: string | null;
      flowId?: string | null;
      density?: ViewDensity;
      activePerspective?: string;
      isGridVisible?: boolean;
      isSnapToGrid?: boolean;
      viewport?: { x: number; y: number; zoom: number };
      nodes?: Array<{
        id?: string;
        targetKind: "element" | "deployment_node";
        elementId?: string | null;
        deploymentNodeId?: string | null;
        x: number;
        y: number;
        width?: number | null;
        height?: number | null;
        isCollapsed?: boolean;
      }>;
      frames?: Array<{
        id?: string;
        frameKind: "bounded_context" | "trust_boundary" | "custom";
        boundedContextId?: string | null;
        trustBoundaryId?: string | null;
        label: string;
        colorToken: string;
        x: number;
        y: number;
        width: number;
        height: number;
        isCollapsed?: boolean;
      }>;
      notes?: Array<Omit<ViewNoteLayout, "id"> & { id?: string }>;
    },
  ): ArchitectureViewDocument {
    const nowIso = new Date().toISOString();

    const tx = this.database.sqlite.transaction(() => {
      const current = this.get(projectId, viewId);
      const ownedNodeIds = new Set(current.nodes.map((n) => n.id));
      const ownedFrameIds = new Set(current.frames.map((f) => f.id));
      const ownedNoteIds = new Set(current.notes.map((nt) => nt.id));
      const claimedNodeIds = new Set<string>();
      const claimedFrameIds = new Set<string>();
      const claimedNoteIds = new Set<string>();

      const updated: ArchitectureViewDocument = {
        ...current,
        name: payload.name ?? current.name,
        scopeElementId: payload.scopeElementId !== undefined ? payload.scopeElementId : current.scopeElementId,
        boundedContextId: payload.boundedContextId !== undefined ? payload.boundedContextId : current.boundedContextId,
        flowId: payload.flowId !== undefined ? payload.flowId : current.flowId,
        density: payload.density ?? current.density,
        activePerspective: payload.activePerspective ?? current.activePerspective,
        isGridVisible: payload.isGridVisible ?? current.isGridVisible,
        isSnapToGrid: payload.isSnapToGrid ?? current.isSnapToGrid,
        viewport: payload.viewport ?? current.viewport,
        nodes: payload.nodes
          ? payload.nodes.map((n) => ({
              id: resolveOwnedId(n.id, ownedNodeIds, claimedNodeIds, "vnode"),
              targetKind: n.targetKind,
              elementId: n.elementId ?? null,
              deploymentNodeId: n.deploymentNodeId ?? null,
              x: n.x,
              y: n.y,
              width: n.width ?? null,
              height: n.height ?? null,
              isCollapsed: n.isCollapsed ?? false,
            }))
          : current.nodes,
        frames: payload.frames
          ? payload.frames.map((f) => ({
              id: resolveOwnedId(f.id, ownedFrameIds, claimedFrameIds, "vframe"),
              frameKind: f.frameKind,
              boundedContextId: f.boundedContextId ?? null,
              trustBoundaryId: f.trustBoundaryId ?? null,
              label: f.label,
              colorToken: f.colorToken,
              x: f.x,
              y: f.y,
              width: f.width,
              height: f.height,
              isCollapsed: f.isCollapsed ?? false,
            }))
          : current.frames,
        notes: payload.notes
          ? payload.notes.map((nt) => ({
              id: resolveOwnedId(nt.id, ownedNoteIds, claimedNoteIds, "vnote"),
              text: nt.text,
              colorToken: nt.colorToken,
              x: nt.x,
              y: nt.y,
              width: nt.width,
              height: nt.height,
            }))
          : current.notes,
        updatedAt: nowIso,
      };
      updated.nodeCount = updated.nodes.length;

      this.viewRepo.deleteView(projectId, current.id);
      this.viewRepo.insertViewTree(projectId, updated, nowIso);
      return current.id;
    });
    const savedViewId = tx.immediate();
    return this.get(projectId, savedViewId);
  }

  duplicate(projectId: string, viewId: string, name: string): ArchitectureViewDocument {
    const src = this.get(projectId, viewId);
    const nowIso = new Date().toISOString();
    const existing = this.viewRepo.loadViews(projectId);
    let key = slugifyKey(name);
    if (existing.some((v) => v.key === key)) {
      key = `${key.slice(0, 52)}-${crypto.randomBytes(3).toString("hex")}`;
    }

    const cloned: ArchitectureViewDocument = {
      ...src,
      id: makeId("view"),
      key,
      name,
      nodes: src.nodes.map((n) => ({ ...n, id: makeId("vnode") })),
      frames: src.frames.map((f) => ({ ...f, id: makeId("vframe") })),
      notes: src.notes.map((nt) => ({ ...nt, id: makeId("vnote") })),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const tx = this.database.sqlite.transaction(() => {
      this.viewRepo.insertViewTree(projectId, cloned, nowIso);
    });
    tx.immediate();
    return this.get(projectId, cloned.id);
  }

  delete(projectId: string, viewId: string): { viewId: string; deleted: true } {
    const existing = this.get(projectId, viewId);
    this.viewRepo.deleteView(projectId, existing.id);
    return { viewId: existing.id, deleted: true };
  }
}
