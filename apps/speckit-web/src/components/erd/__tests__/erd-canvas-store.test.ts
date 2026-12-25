import type { ErdRelationship } from "@speckit-studio/client/browser";
import { describe, expect, it } from "vitest";
import { createErdCanvasStore } from "../canvas-store/erd-canvas-store";
import {
  isErdCanvasShortcutEventAllowed,
  resolveErdSpotlightState,
  resolveErdZoomBand,
} from "../erd-canvas-state";

const now = "2026-12-13T00:00:00.000Z";

function makeRel(id: string, sourceTableId: string, targetTableId: string): ErdRelationship {
  return {
    id,
    name: `fk_${sourceTableId}_${targetTableId}`,
    sourceTableId,
    sourceColumnIds: [`${sourceTableId}_fk`],
    targetTableId,
    targetColumnIds: [`${targetTableId}_pk`],
    cardinality: "1:N",
    isIdentifying: false,
    onDelete: "CASCADE",
    onUpdate: "NO ACTION",
    note: "",
    createdAt: now,
    updatedAt: now,
  };
}

describe("ERD Canvas Store — 6-Domain State Management", () => {
  it("should quantize continuous zoom values into discrete zoom bands with zero redundant notifications", () => {
    expect(resolveErdZoomBand(0.25)).toBe("header");
    expect(resolveErdZoomBand(0.44)).toBe("header");
    expect(resolveErdZoomBand(0.45)).toBe("keys");
    expect(resolveErdZoomBand(0.74)).toBe("keys");
    expect(resolveErdZoomBand(0.75)).toBe("full");
    expect(resolveErdZoomBand(1.6)).toBe("full");

    const store = createErdCanvasStore({ initialZoom: 1 });
    let notifications = 0;
    const unsub = store.subscribe(() => {
      notifications += 1;
    });

    // Staying inside "full" band triggers 0 notifications
    store.getState().actions.commitZoom(1.2);
    store.getState().actions.commitZoom(0.8);
    store.getState().actions.commitZoom(0.75);
    expect(notifications).toBe(0);

    // Crossing into "keys" triggers exactly 1 notification
    store.getState().actions.commitZoom(0.6);
    expect(store.getState().zoomBand).toBe("keys");
    expect(notifications).toBe(1);

    // Crossing into "header" triggers 1 more notification
    store.getState().actions.commitZoom(0.3);
    expect(store.getState().zoomBand).toBe("header");
    expect(notifications).toBe(2);

    unsub();
  });

  it("should maintain separate table and edge hover slots with safe clearIfMatches semantics", () => {
    const rels = [makeRel("r1", "t2", "t1"), makeRel("r2", "t3", "t1")];
    const store = createErdCanvasStore();
    store.getState().actions.syncWorkspaceContext({
      projectId: "proj_a",
      diagramId: "diag_1",
      diagramZoom: 1,
      isReadonly: false,
      selectedTableId: null,
      focusHops: 0,
      visibleTableIds: new Set(["t1", "t2", "t3"]),
      visibleNoteIds: new Set(),
      visibleRelationships: rels,
    });

    const { actions } = store.getState();

    // Hover table t1 -> spotlight highlights t1 + connected neighbors & edges
    actions.setHoveredTableId("t1");
    expect(store.getState().hoveredTableId).toBe("t1");
    expect(store.getState().spotlight.isActive).toBe(true);
    expect(store.getState().spotlight.isSingleEdge).toBe(false);
    expect(store.getState().spotlight.relationshipIds.has("r1")).toBe(true);
    expect(store.getState().spotlight.relationshipIds.has("r2")).toBe(true);

    // Pointer sweeps directly from t1 onto edge r1 before t1's leave fires
    actions.setHoveredEdgeId("r1");
    expect(store.getState().hoveredEdgeId).toBe("r1");
    expect(store.getState().spotlight.isSingleEdge).toBe(true);
    expect(store.getState().spotlight.focusedEdgeId).toBe("r1");
    expect(store.getState().spotlight.tableIds).toEqual(new Set(["t1", "t2"]));

    // Stale leave from a different table or edge never clobbers the active slot
    actions.clearHoveredTableIdIfMatches("t999");
    expect(store.getState().hoveredTableId).toBe("t1");
    actions.clearHoveredEdgeIdIfMatches("r2");
    expect(store.getState().hoveredEdgeId).toBe("r1");

    // Matching leaves clear cleanly back to inactive spotlight
    actions.clearHoveredEdgeIdIfMatches("r1");
    expect(store.getState().hoveredEdgeId).toBeNull();
    expect(store.getState().spotlight.anchorTableId).toBe("t1");

    actions.clearHoveredTableIdIfMatches("t1");
    expect(store.getState().hoveredTableId).toBeNull();
    expect(store.getState().spotlight.isActive).toBe(false);
  });

  it("should enforce drag lifecycle, ignore hovers mid-drag, and terminate cleanly on cancelDrag", () => {
    const rels = [makeRel("r1", "t2", "t1")];
    const store = createErdCanvasStore();
    store.getState().actions.syncWorkspaceContext({
      projectId: "proj_a",
      diagramId: "diag_1",
      diagramZoom: 1,
      isReadonly: false,
      selectedTableId: null,
      focusHops: 0,
      visibleTableIds: new Set(["t1", "t2"]),
      visibleNoteIds: new Set(),
      visibleRelationships: rels,
    });

    const { actions } = store.getState();
    // Viewport motion clears active table/edge hover spotlight and blocks new hovers while zooming/panning
    actions.setHoveredTableId("t1");
    expect(store.getState().hoveredTableId).toBe("t1");
    expect(store.getState().spotlight.isActive).toBe(true);
    actions.setViewportMoving(true);
    expect(store.getState().hoveredTableId).toBeNull();
    expect(store.getState().hoveredEdgeId).toBeNull();
    expect(store.getState().spotlight.isActive).toBe(false);
    actions.setHoveredTableId("t2");
    actions.setHoveredEdgeId("r1");
    expect(store.getState().hoveredTableId).toBeNull();
    expect(store.getState().hoveredEdgeId).toBeNull();
    actions.setViewportMoving(false);

    // Drag start clears existing hovers and blocks new ones
    actions.setHoveredTableId("t1");
    actions.startDrag(["t1"]);

    expect(store.getState().isDragging).toBe(true);
    expect(store.getState().hoveredTableId).toBeNull();
    expect(store.getState().draggedNodeIds.has("t1")).toBe(true);

    // Hovers are ignored while dragging
    actions.setHoveredTableId("t2");
    actions.setHoveredEdgeId("r1");
    expect(store.getState().hoveredTableId).toBeNull();
    expect(store.getState().hoveredEdgeId).toBeNull();

    actions.recordDraggedNodes(["t2"]);
    expect(store.getState().draggedNodeIds).toEqual(new Set(["t1", "t2"]));

    const moved = actions.finishDrag();
    expect(moved).toEqual(new Set(["t1", "t2"]));
    expect(store.getState().isDragging).toBe(false);
    expect(store.getState().draggedNodeIds.size).toBe(0);

    // Interrupted drag cancel
    actions.startDrag(["t1"]);
    actions.cancelDrag();
    expect(store.getState().isDragging).toBe(false);
    expect(store.getState().draggedNodeIds.size).toBe(0);
  });

  it("should enforce monotonic latest-wins layout save sequencing under out-of-order responses", () => {
    const store = createErdCanvasStore();
    const { actions } = store.getState();

    const seq1 = actions.beginLayoutSave();
    const seq2 = actions.beginLayoutSave();
    expect(seq1).toBe(1);
    expect(seq2).toBe(2);
    expect(store.getState().inFlightSaveCount).toBe(2);

    // Older save 1 fails while newer save 2 is still in flight -> must NOT clobber latest status
    actions.failLayoutSave(seq1, "Stale network timeout");
    expect(store.getState().inFlightSaveCount).toBe(1);
    expect(store.getState().lastSaveError).toBeNull();

    // Newer save 2 fails -> surfaces error banner
    actions.failLayoutSave(seq2, "Disk full");
    expect(store.getState().inFlightSaveCount).toBe(0);
    expect(store.getState().lastSaveError).toBe("Disk full");

    actions.dismissSaveError();
    expect(store.getState().lastSaveError).toBeNull();

    const seq3 = actions.beginLayoutSave();
    actions.completeLayoutSave(seq3);
    expect(store.getState().committedSaveSeq).toBe(seq3);
    expect(store.getState().inFlightSaveCount).toBe(0);
  });

  it("should clear ephemeral state on sub-diagram switch while preserving preferences, and fully reset on project switch", () => {
    const rels1 = [makeRel("r1", "t2", "t1")];
    const rels2 = [makeRel("r2", "t4", "t3")];
    const store = createErdCanvasStore();
    const { actions } = store.getState();

    actions.syncWorkspaceContext({
      projectId: "proj_a",
      diagramId: "diag_1",
      diagramZoom: 1,
      isReadonly: false,
      selectedTableId: "t1",
      focusHops: 1,
      visibleTableIds: new Set(["t1", "t2"]),
      visibleNoteIds: new Set(["note_1"]),
      visibleRelationships: rels1,
    });
    actions.setRoutingStyle("bezier");
    actions.toggleMinimap();
    actions.setFullscreen(true);
    actions.selectEdge("r1");
    actions.selectNote("note_1");
    actions.setHoveredTableId("t2");
    actions.setLiveDomainSelection("__all__");
    actions.markDiagramFitted("proj_a:diag_1");

    // Sub-diagram switch within proj_a
    actions.syncWorkspaceContext({
      projectId: "proj_a",
      diagramId: "diag_2",
      diagramZoom: 0.6,
      isReadonly: false,
      selectedTableId: null,
      focusHops: 0,
      visibleTableIds: new Set(["t3", "t4"]),
      visibleNoteIds: new Set(),
      visibleRelationships: rels2,
    });

    expect(store.getState().hoveredTableId).toBeNull();
    expect(store.getState().selectedEdgeId).toBeNull();
    expect(store.getState().selectedNoteId).toBeNull();
    expect(store.getState().liveDomainSelection).toBeNull();
    expect(store.getState().lastFittedDiagramKey).toBeNull();
    expect(store.getState().zoomBand).toBe("keys");
    // User display preferences persist across sub-diagrams
    expect(store.getState().routingStyle).toBe("bezier");
    expect(store.getState().showMinimap).toBe(true);
    expect(store.getState().isFullscreen).toBe(true);

    // Switch to proj_b -> full session reset with zero leakage
    actions.syncWorkspaceContext({
      projectId: "proj_b",
      diagramId: "diag_b1",
      diagramZoom: 1,
      isReadonly: false,
      selectedTableId: null,
      focusHops: 0,
      visibleTableIds: new Set(["b1"]),
      visibleNoteIds: new Set(),
      visibleRelationships: [],
    });

    expect(store.getState().projectId).toBe("proj_b");
    expect(store.getState().routingStyle).toBe("step");
    expect(store.getState().showMinimap).toBe(false);
    expect(store.getState().isFullscreen).toBe(false);
    expect(store.getState().selectedEdgeId).toBeNull();
    expect(store.getState().spotlight.isActive).toBe(false);
  });

  it("should automatically prune deleted tables, notes, and relationships on live canonical schema refresh", () => {
    const rels = [makeRel("r1", "t2", "t1")];
    const store = createErdCanvasStore();
    const { actions } = store.getState();

    actions.syncWorkspaceContext({
      projectId: "proj_a",
      diagramId: "diag_1",
      diagramZoom: 1,
      isReadonly: false,
      selectedTableId: "t1",
      focusHops: 0,
      visibleTableIds: new Set(["t1", "t2"]),
      visibleNoteIds: new Set(["note_1"]),
      visibleRelationships: rels,
    });
    actions.selectEdge("r1");
    actions.selectNote("note_1");
    actions.setHoveredTableId("t2");

    // Delete r1, note_1, and t2 from canonical schema
    actions.syncWorkspaceContext({
      projectId: "proj_a",
      diagramId: "diag_1",
      diagramZoom: 1,
      isReadonly: false,
      selectedTableId: "t1",
      focusHops: 0,
      visibleTableIds: new Set(["t1"]),
      visibleNoteIds: new Set(),
      visibleRelationships: [],
    });

    expect(store.getState().selectedEdgeId).toBeNull();
    expect(store.getState().selectedNoteId).toBeNull();
    expect(store.getState().hoveredTableId).toBeNull();
    expect(store.getState().spotlight.anchorTableId).toBe("t1");
  });

  it("should guard keyboard shortcuts against editable inputs, textareas, contentEditable, and modifier combos", () => {
    expect(isErdCanvasShortcutEventAllowed({ target: { tagName: "DIV" } as unknown as EventTarget })).toBe(true);
    expect(isErdCanvasShortcutEventAllowed({ target: { tagName: "INPUT" } as unknown as EventTarget })).toBe(false);
    expect(isErdCanvasShortcutEventAllowed({ target: { tagName: "TEXTAREA" } as unknown as EventTarget })).toBe(false);
    expect(isErdCanvasShortcutEventAllowed({ target: { tagName: "SELECT" } as unknown as EventTarget })).toBe(false);
    expect(
      isErdCanvasShortcutEventAllowed({ target: { tagName: "DIV", isContentEditable: true } as unknown as EventTarget }),
    ).toBe(false);
    expect(isErdCanvasShortcutEventAllowed({ metaKey: true, target: { tagName: "DIV" } as unknown as EventTarget })).toBe(
      false,
    );
    expect(isErdCanvasShortcutEventAllowed({ ctrlKey: true, target: { tagName: "DIV" } as unknown as EventTarget })).toBe(
      false,
    );
  });

  it("should resolve spotlight priority deterministically (hoveredEdge > selectedEdge > hoveredTable > selectedTable)", () => {
    const rels = [makeRel("r1", "t2", "t1"), makeRel("r2", "t3", "t1")];
    const byHoveredEdge = resolveErdSpotlightState({
      hoveredEdgeId: "r2",
      selectedEdgeId: "r1",
      hoveredTableId: "t1",
      selectedTableId: "t2",
      visibleRelationships: rels,
    });
    expect(byHoveredEdge.focusedEdgeId).toBe("r2");
    expect(byHoveredEdge.isSingleEdge).toBe(true);

    const bySelectedEdge = resolveErdSpotlightState({
      hoveredEdgeId: null,
      selectedEdgeId: "r1",
      hoveredTableId: "t1",
      selectedTableId: "t2",
      visibleRelationships: rels,
    });
    expect(bySelectedEdge.focusedEdgeId).toBe("r1");

    const byHoveredTable = resolveErdSpotlightState({
      hoveredEdgeId: null,
      selectedEdgeId: null,
      hoveredTableId: "t1",
      selectedTableId: "t2",
      visibleRelationships: rels,
    });
    expect(byHoveredTable.anchorTableId).toBe("t1");
    expect(byHoveredTable.relationshipIds.size).toBe(2);
  });
});
