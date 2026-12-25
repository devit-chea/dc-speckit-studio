import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq } from "drizzle-orm";
import { SD_DATABASE } from "../../common/tokens.js";
import type { SdDatabase } from "../../db/database.js";
import { sdViewFrames, sdViewNodes, sdViewNotes, sdViews } from "../../db/schema.js";
import type {
  ArchitectureViewDocument,
  ArchitectureViewSummary,
  ViewDensity,
  ViewFrameLayout,
  ViewNodeLayout,
  ViewNoteLayout,
  ViewType,
} from "./sd.types.js";

@Injectable()
export class SdViewRepository {
  constructor(@Inject(SD_DATABASE) private readonly database: SdDatabase) {}

  loadViews(projectId: string): ArchitectureViewDocument[] {
    const db = this.database.db;
    const views = db
      .select({
        id: sdViews.id,
        key: sdViews.key,
        name: sdViews.name,
        viewType: sdViews.viewType,
        scopeElementId: sdViews.scopeElementId,
        boundedContextId: sdViews.boundedContextId,
        flowId: sdViews.flowId,
        density: sdViews.density,
        activePerspective: sdViews.activePerspective,
        isGridVisible: sdViews.isGridVisible,
        isSnapToGrid: sdViews.isSnapToGrid,
        viewportX: sdViews.viewportX,
        viewportY: sdViews.viewportY,
        viewportZoom: sdViews.viewportZoom,
        createdAt: sdViews.createdAt,
        updatedAt: sdViews.updatedAt,
      })
      .from(sdViews)
      .where(eq(sdViews.projectId, projectId))
      .orderBy(asc(sdViews.createdAt))
      .all();

    const allNodes = db
      .select({
        id: sdViewNodes.id,
        viewId: sdViewNodes.viewId,
        targetKind: sdViewNodes.targetKind,
        elementId: sdViewNodes.elementId,
        deploymentNodeId: sdViewNodes.deploymentNodeId,
        x: sdViewNodes.x,
        y: sdViewNodes.y,
        width: sdViewNodes.width,
        height: sdViewNodes.height,
        isCollapsed: sdViewNodes.isCollapsed,
      })
      .from(sdViewNodes)
      .where(eq(sdViewNodes.projectId, projectId))
      .all();

    const allFrames = db
      .select({
        id: sdViewFrames.id,
        viewId: sdViewFrames.viewId,
        frameKind: sdViewFrames.frameKind,
        boundedContextId: sdViewFrames.boundedContextId,
        trustBoundaryId: sdViewFrames.trustBoundaryId,
        label: sdViewFrames.label,
        colorToken: sdViewFrames.colorToken,
        x: sdViewFrames.x,
        y: sdViewFrames.y,
        width: sdViewFrames.width,
        height: sdViewFrames.height,
        isCollapsed: sdViewFrames.isCollapsed,
      })
      .from(sdViewFrames)
      .where(eq(sdViewFrames.projectId, projectId))
      .all();

    const allNotes = db
      .select({
        id: sdViewNotes.id,
        viewId: sdViewNotes.viewId,
        text: sdViewNotes.text,
        colorToken: sdViewNotes.colorToken,
        x: sdViewNotes.x,
        y: sdViewNotes.y,
        width: sdViewNotes.width,
        height: sdViewNotes.height,
      })
      .from(sdViewNotes)
      .where(eq(sdViewNotes.projectId, projectId))
      .all();

    const nodesByView = new Map<string, ViewNodeLayout[]>();
    for (const n of allNodes) {
      const list = nodesByView.get(n.viewId) ?? [];
      list.push({
        id: n.id,
        targetKind: n.targetKind as ViewNodeLayout["targetKind"],
        elementId: n.elementId,
        deploymentNodeId: n.deploymentNodeId,
        x: n.x,
        y: n.y,
        width: n.width,
        height: n.height,
        isCollapsed: n.isCollapsed,
      });
      nodesByView.set(n.viewId, list);
    }

    const framesByView = new Map<string, ViewFrameLayout[]>();
    for (const f of allFrames) {
      const list = framesByView.get(f.viewId) ?? [];
      list.push({
        id: f.id,
        frameKind: f.frameKind as ViewFrameLayout["frameKind"],
        boundedContextId: f.boundedContextId,
        trustBoundaryId: f.trustBoundaryId,
        label: f.label,
        colorToken: f.colorToken,
        x: f.x,
        y: f.y,
        width: f.width,
        height: f.height,
        isCollapsed: f.isCollapsed,
      });
      framesByView.set(f.viewId, list);
    }

    const notesByView = new Map<string, ViewNoteLayout[]>();
    for (const nt of allNotes) {
      const list = notesByView.get(nt.viewId) ?? [];
      list.push({
        id: nt.id,
        text: nt.text,
        colorToken: nt.colorToken,
        x: nt.x,
        y: nt.y,
        width: nt.width,
        height: nt.height,
      });
      notesByView.set(nt.viewId, list);
    }

    return views.map((v) => {
      const nodes = nodesByView.get(v.id) ?? [];
      return {
        id: v.id,
        key: v.key,
        name: v.name,
        viewType: v.viewType as ViewType,
        scopeElementId: v.scopeElementId,
        boundedContextId: v.boundedContextId,
        flowId: v.flowId,
        density: v.density as ViewDensity,
        activePerspective: v.activePerspective,
        nodeCount: nodes.length,
        isGridVisible: v.isGridVisible,
        isSnapToGrid: v.isSnapToGrid,
        viewport: { x: v.viewportX, y: v.viewportY, zoom: v.viewportZoom },
        nodes,
        frames: framesByView.get(v.id) ?? [],
        notes: notesByView.get(v.id) ?? [],
        createdAt: v.createdAt,
        updatedAt: v.updatedAt,
      };
    });
  }

  toSummary(view: ArchitectureViewDocument): ArchitectureViewSummary {
    return {
      id: view.id,
      key: view.key,
      name: view.name,
      viewType: view.viewType,
      scopeElementId: view.scopeElementId,
      boundedContextId: view.boundedContextId,
      flowId: view.flowId,
      density: view.density,
      activePerspective: view.activePerspective,
      nodeCount: view.nodes.length,
      createdAt: view.createdAt,
      updatedAt: view.updatedAt,
    };
  }

  findView(projectId: string, viewIdOrKey: string): ArchitectureViewDocument | null {
    return this.loadViews(projectId).find((v) => v.id === viewIdOrKey || v.key === viewIdOrKey) ?? null;
  }

  /** Replace all views and layouts for a project (MUST run inside an active transaction). */
  replaceAllViews(projectId: string, views: ArchitectureViewDocument[], nowIso: string): void {
    const db = this.database.db;
    db.delete(sdViewNotes).where(eq(sdViewNotes.projectId, projectId)).run();
    db.delete(sdViewFrames).where(eq(sdViewFrames.projectId, projectId)).run();
    db.delete(sdViewNodes).where(eq(sdViewNodes.projectId, projectId)).run();
    db.delete(sdViews).where(eq(sdViews.projectId, projectId)).run();

    for (const v of views) {
      this.insertViewTree(projectId, v, nowIso);
    }
  }

  insertViewTree(projectId: string, v: ArchitectureViewDocument, nowIso: string): void {
    const db = this.database.db;
    db.insert(sdViews)
      .values({
        id: v.id,
        projectId,
        key: v.key,
        name: v.name,
        viewType: v.viewType,
        scopeElementId: v.scopeElementId,
        boundedContextId: v.boundedContextId,
        flowId: v.flowId,
        density: v.density,
        activePerspective: v.activePerspective,
        isGridVisible: v.isGridVisible,
        isSnapToGrid: v.isSnapToGrid,
        viewportX: v.viewport.x,
        viewportY: v.viewport.y,
        viewportZoom: v.viewport.zoom,
        createdAt: v.createdAt || nowIso,
        updatedAt: v.updatedAt || nowIso,
      })
      .run();

    if (v.nodes.length > 0) {
      db.insert(sdViewNodes)
        .values(
          v.nodes.map((n) => ({
            id: n.id,
            projectId,
            viewId: v.id,
            targetKind: n.targetKind,
            elementId: n.elementId,
            deploymentNodeId: n.deploymentNodeId,
            x: n.x,
            y: n.y,
            width: n.width,
            height: n.height,
            isCollapsed: n.isCollapsed,
            createdAt: nowIso,
            updatedAt: nowIso,
          })),
        )
        .run();
    }
    if (v.frames.length > 0) {
      db.insert(sdViewFrames)
        .values(
          v.frames.map((f) => ({
            id: f.id,
            projectId,
            viewId: v.id,
            frameKind: f.frameKind,
            boundedContextId: f.boundedContextId,
            trustBoundaryId: f.trustBoundaryId,
            label: f.label,
            colorToken: f.colorToken,
            x: f.x,
            y: f.y,
            width: f.width,
            height: f.height,
            isCollapsed: f.isCollapsed,
            createdAt: nowIso,
            updatedAt: nowIso,
          })),
        )
        .run();
    }
    if (v.notes.length > 0) {
      db.insert(sdViewNotes)
        .values(
          v.notes.map((nt) => ({
            id: nt.id,
            projectId,
            viewId: v.id,
            text: nt.text,
            colorToken: nt.colorToken,
            x: nt.x,
            y: nt.y,
            width: nt.width,
            height: nt.height,
            createdAt: nowIso,
            updatedAt: nowIso,
          })),
        )
        .run();
    }
  }

  deleteView(projectId: string, viewId: string): void {
    this.database.db
      .delete(sdViews)
      .where(and(eq(sdViews.projectId, projectId), eq(sdViews.id, viewId)))
      .run();
  }
}
