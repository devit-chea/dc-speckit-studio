import type { ArchitectureRelationshipRecord, RuntimeFlowRecord } from "@speckit-studio/client/browser";
import { describe, expect, it, vi } from "vitest";
import { createSdCanvasStore } from "../canvas-store/sd-canvas-store";
import type { NodeBox } from "../sd-edge-routing";

function makeRel(
  id: string,
  sourceElementId: string,
  targetElementId: string,
): ArchitectureRelationshipRecord {
  return {
    id,
    key: id,
    sourceElementId,
    targetElementId,
    label: `Calls ${targetElementId}`,
    protocol: "HTTPS",
    communicationMode: "sync",
    authMechanism: "",
    encryptionNote: "",
    dataClassification: "internal",
    latencyBudgetMs: null,
    throughputNote: "",
    notes: "",
    createdAt: "",
    updatedAt: "",
  };
}

function makeFlow(id: string, steps: Array<{ src: string; tgt: string; label?: string }>): RuntimeFlowRecord {
  return {
    id,
    key: id,
    name: "Checkout Flow",
    description: "",
    boundedContextId: null,
    steps: steps.map((s, idx) => ({
      id: `st_${idx + 1}`,
      flowId: id,
      stepOrder: idx + 1,
      stepLabel: s.label ?? String(idx + 1),
      stepType: "sequential",
      sourceElementId: s.src,
      targetElementId: s.tgt,
      relationshipId: null,
      description: `Step ${idx + 1}`,
      conditionLabel: "",
      payloadSummary: "",
      failureModeNote: "",
      createdAt: "",
      updatedAt: "",
    })),
    createdAt: "",
    updatedAt: "",
  };
}

const BASE_ELEMENTS = new Set(["el_a", "el_b", "el_c", "el_d"]);
const BASE_RELS = [
  makeRel("rel_ab", "el_a", "el_b"),
  makeRel("rel_bc", "el_b", "el_c"),
  makeRel("rel_cd", "el_c", "el_d"),
];

describe("createSdCanvasStore (contract & state invariants)", () => {
  it("initializes with expected defaults across all 6 domains", () => {
    const store = createSdCanvasStore({ initialRenderer: "interactive", initialZoom: 0.9 });
    const s = store.getState();

    expect(s.zoomBand).toBe("high");
    expect(s.isViewportMoving).toBe(false);
    expect(s.lastFittedTargetKey).toBeNull();
    expect(s.hoveredElementId).toBeNull();
    expect(s.hoveredEdgeId).toBeNull();
    expect(s.isDragging).toBe(false);
    expect(s.draggedNodeIds.size).toBe(0);
    expect(s.isSpacePanning).toBe(false);
    expect(s.selectedElementId).toBeNull();
    expect(s.selectedEdgeId).toBeNull();
    expect(s.focusHops).toBe(0);
    expect(s.isIsolated).toBe(false);
    expect(s.directionFilter).toBe("all");
    expect(s.activeFlowStepIndex).toBeNull();
    expect(s.spotlight.isActive).toBe(false);
    expect(s.renderer).toBe("interactive");
    expect(s.toolMode).toBe("pan");
    expect(s.labelMode).toBe("none");
    expect(s.mermaidLabelMode).toBe("compact");
    expect(s.isFlowAnimated).toBe(false);
    expect(s.showMinimap).toBe(false);
    expect(s.isFullscreen).toBe(false);
    expect(s.geometryKey).toBe("");
    expect(s.latestSaveSeq).toBe(0);
    expect(s.committedSaveSeq).toBe(0);
    expect(s.inFlightSaveCount).toBe(0);
    expect(s.lastSaveError).toBeNull();
  });

  it("enforces Object.is no-op bailouts for zoom bands, hover, and geometry snapshots", () => {
    const store = createSdCanvasStore({ initialZoom: 0.9 });
    const { actions } = store.getState();
    actions.syncWorkspaceContext({
      projectId: "p1",
      viewId: "v1",
      viewZoom: 0.9,
      isReadonly: false,
      selectedElementId: null,
      visibleElementIds: BASE_ELEMENTS,
      visibleRelationships: BASE_RELS,
      activeFlow: null,
    });

    const listener = vi.fn();
    store.subscribe(listener);

    // Zooming within the "high" band (>= 0.72) notifies 0 subscribers
    actions.commitZoom(0.75);
    actions.commitZoom(1.2);
    actions.commitZoom(1.85);
    expect(listener).toHaveBeenCalledTimes(0);

    // Crossing into "mid" band (< 0.72) notifies exactly once
    actions.commitZoom(0.6);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getState().zoomBand).toBe("mid");

    // Identical hover calls notify only once
    actions.setHoveredElementId("el_b");
    actions.setHoveredElementId("el_b");
    expect(listener).toHaveBeenCalledTimes(2);

    // Identical geometry snapshot returns false and notifies 0 times
    const boxes = new Map<string, NodeBox>([["el_a", { id: "el_a", x: 0, y: 0, width: 268, height: 112 }]]);
    const obstacles = [...boxes.values()];
    expect(actions.commitGeometrySnapshot("el_a:0,0,268,112|", boxes, obstacles)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(3);
    expect(actions.commitGeometrySnapshot("el_a:0,0,268,112|", boxes, obstacles)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("maintains separate element and connector hover slots without clobbering each other", () => {
    const store = createSdCanvasStore();
    const { actions } = store.getState();
    actions.syncWorkspaceContext({
      projectId: "p1",
      viewId: "v1",
      viewZoom: 0.9,
      isReadonly: false,
      selectedElementId: null,
      visibleElementIds: BASE_ELEMENTS,
      visibleRelationships: BASE_RELS,
      activeFlow: null,
    });

    actions.setHoveredElementId("el_a");
    actions.setHoveredEdgeId("rel_ab");
    expect(store.getState().hoveredElementId).toBe("el_a");
    expect(store.getState().hoveredEdgeId).toBe("rel_ab");
    expect(store.getState().spotlight.isSingleEdge).toBe(true);
    expect(store.getState().spotlight.focusedEdgeId).toBe("rel_ab");

    // Clearing card A leaves edge hover intact
    actions.clearHoveredElementIdIfMatches("el_a");
    expect(store.getState().hoveredElementId).toBeNull();
    expect(store.getState().hoveredEdgeId).toBe("rel_ab");

    // Moving quickly from edge rel_ab to rel_bc then receiving a late leave for rel_ab keeps rel_bc active
    actions.setHoveredEdgeId("rel_bc");
    actions.clearHoveredEdgeIdIfMatches("rel_ab");
    expect(store.getState().hoveredEdgeId).toBe("rel_bc");
    expect(store.getState().spotlight.focusedEdgeId).toBe("rel_bc");

    // Matching leave clears rel_bc cleanly
    actions.clearHoveredEdgeIdIfMatches("rel_bc");
    expect(store.getState().hoveredEdgeId).toBeNull();
    expect(store.getState().spotlight.isActive).toBe(false);
  });

  it("suppresses new hovers during active drag or viewport motion and enforces readonly drag block", () => {
    const store = createSdCanvasStore();
    const { actions } = store.getState();
    actions.syncWorkspaceContext({
      projectId: "p1",
      viewId: "v1",
      viewZoom: 0.9,
      isReadonly: false,
      selectedElementId: null,
      visibleElementIds: BASE_ELEMENTS,
      visibleRelationships: BASE_RELS,
      activeFlow: null,
    });

    // Viewport moving clears any active card/edge hover spotlight immediately and suppresses new hovers
    actions.setHoveredElementId("el_a");
    expect(store.getState().hoveredElementId).toBe("el_a");
    expect(store.getState().spotlight.isActive).toBe(true);
    actions.setViewportMoving(true);
    expect(store.getState().hoveredElementId).toBeNull();
    expect(store.getState().hoveredEdgeId).toBeNull();
    expect(store.getState().spotlight.isActive).toBe(false);
    actions.setHoveredElementId("el_a");
    actions.setHoveredEdgeId("rel_ab");
    expect(store.getState().hoveredElementId).toBeNull();
    expect(store.getState().hoveredEdgeId).toBeNull();
    actions.setViewportMoving(false);

    // Drag start clears existing hovers and blocks new ones
    actions.setHoveredElementId("el_b");
    expect(store.getState().hoveredElementId).toBe("el_b");
    actions.startDrag(["el_b"]);
    expect(store.getState().isDragging).toBe(true);
    expect(store.getState().hoveredElementId).toBeNull();
    actions.setHoveredEdgeId("rel_bc");
    expect(store.getState().hoveredEdgeId).toBeNull();

    actions.recordDraggedNodes(["el_b", "el_c"]);
    const moved = actions.finishDrag();
    expect([...moved].sort()).toEqual(["el_b", "el_c"]);
    expect(store.getState().isDragging).toBe(false);
    expect(store.getState().draggedNodeIds.size).toBe(0);

    // Readonly mode blocks startDrag completely
    actions.syncWorkspaceContext({
      projectId: "p1",
      viewId: "v1",
      viewZoom: 0.9,
      isReadonly: true,
      selectedElementId: null,
      visibleElementIds: BASE_ELEMENTS,
      visibleRelationships: BASE_RELS,
      activeFlow: null,
    });
    actions.startDrag(["el_a"]);
    expect(store.getState().isDragging).toBe(false);
  });

  it("coordinates monotonic latest-wins layout saves and non-blocking error recovery", () => {
    const store = createSdCanvasStore();
    const { actions } = store.getState();

    // Two overlapping saves (Drag #1 + Drag #2)
    const seq1 = actions.beginLayoutSave();
    const seq2 = actions.beginLayoutSave();
    expect(seq1).toBe(1);
    expect(seq2).toBe(2);
    expect(store.getState().inFlightSaveCount).toBe(2);

    // Save #1 fails after Save #2 was already issued -> superseded error MUST NOT set lastSaveError
    actions.failLayoutSave(seq1, "Timeout on save 1");
    expect(store.getState().inFlightSaveCount).toBe(1);
    expect(store.getState().lastSaveError).toBeNull();

    // Save #2 completes cleanly
    actions.completeLayoutSave(seq2);
    expect(store.getState().inFlightSaveCount).toBe(0);
    expect(store.getState().committedSaveSeq).toBe(2);
    expect(store.getState().lastSaveError).toBeNull();

    // Latest save failing surfaces non-blocking error, dismissible and auto-cleared on next success
    const seq3 = actions.beginLayoutSave();
    actions.failLayoutSave(seq3, "Server 503");
    expect(store.getState().inFlightSaveCount).toBe(0);
    expect(store.getState().lastSaveError).toBe("Server 503");

    actions.dismissSaveError();
    expect(store.getState().lastSaveError).toBeNull();

    const seq4 = actions.beginLayoutSave();
    actions.failLayoutSave(seq4, "Temporary error");
    expect(store.getState().lastSaveError).toBe("Temporary error");
    const seq5 = actions.beginLayoutSave();
    actions.completeLayoutSave(seq5);
    expect(store.getState().lastSaveError).toBeNull();
  });

  it("performs clean view-switch hygiene, full project-switch reset, and live deletion pruning", () => {
    const store = createSdCanvasStore();
    const { actions } = store.getState();
    const flow = makeFlow("flow_1", [
      { src: "el_a", tgt: "el_b" },
      { src: "el_b", tgt: "el_c" },
    ]);

    actions.syncWorkspaceContext({
      projectId: "proj_a",
      viewId: "view_1",
      viewZoom: 0.9,
      isReadonly: false,
      selectedElementId: "el_b",
      visibleElementIds: BASE_ELEMENTS,
      visibleRelationships: BASE_RELS,
      activeFlow: flow,
    });

    // Enable filters, animation, fullscreen, toolMode, flow step, hover & edge selection
    actions.cycleFocusHops();
    actions.toggleIsolated();
    actions.setDirectionFilter("outbound");
    actions.toggleFlowAnimated();
    actions.setToolMode("select");
    actions.setLabelMode("protocol");
    actions.setFullscreen(true);
    actions.stepActiveFlow(1);
    actions.setHoveredElementId("el_c");
    actions.selectEdge("rel_bc");
    actions.markViewFitted("interactive:proj_a:view_1:4:iso:outbound");

    expect(store.getState().focusHops).toBe(1);
    expect(store.getState().activeFlowStepIndex).toBe(0);
    expect(store.getState().selectedEdgeId).toBe("rel_bc");

    // 1. Live deletion of rel_bc & el_c prunes dangling hover/edge refs while keeping fullscreen & toolMode
    actions.syncWorkspaceContext({
      projectId: "proj_a",
      viewId: "view_1",
      viewZoom: 0.9,
      isReadonly: false,
      selectedElementId: "el_b",
      visibleElementIds: new Set(["el_a", "el_b"]),
      visibleRelationships: [makeRel("rel_ab", "el_a", "el_b")],
      activeFlow: makeFlow("flow_1", [{ src: "el_a", tgt: "el_b" }]),
    });
    expect(store.getState().hoveredElementId).toBeNull();
    expect(store.getState().selectedEdgeId).toBeNull();
    expect(store.getState().isFullscreen).toBe(true);
    expect(store.getState().toolMode).toBe("select");
    expect(store.getState().activeFlowStepIndex).toBe(0);

    // 2. View switch within same project clears transient state while preserving display preferences
    actions.setHoveredElementId("el_a");
    actions.syncWorkspaceContext({
      projectId: "proj_a",
      viewId: "view_2",
      viewZoom: 0.35,
      isReadonly: false,
      selectedElementId: null,
      visibleElementIds: BASE_ELEMENTS,
      visibleRelationships: BASE_RELS,
      activeFlow: null,
    });
    expect(store.getState().hoveredElementId).toBeNull();
    expect(store.getState().selectedEdgeId).toBeNull();
    expect(store.getState().activeFlowStepIndex).toBeNull();
    expect(store.getState().zoomBand).toBe("low");
    expect(store.getState().isIsolated).toBe(false);
    expect(store.getState().directionFilter).toBe("all");
    // Display prefs preserved across view switch
    expect(store.getState().isFlowAnimated).toBe(true);
    expect(store.getState().toolMode).toBe("select");
    expect(store.getState().labelMode).toBe("protocol");
    expect(store.getState().isFullscreen).toBe(true);

    // 3. Project switch resets ALL session-scoped state completely
    actions.setMermaidSyntaxOverride("c4");
    actions.beginLayoutSave();
    actions.syncWorkspaceContext({
      projectId: "proj_b",
      viewId: "view_b1",
      viewZoom: 0.9,
      isReadonly: false,
      selectedElementId: null,
      visibleElementIds: new Set(["el_x"]),
      visibleRelationships: [],
      activeFlow: null,
    });
    expect(store.getState().projectId).toBe("proj_b");
    expect(store.getState().focusHops).toBe(0);
    expect(store.getState().isIsolated).toBe(false);
    expect(store.getState().directionFilter).toBe("all");
    expect(store.getState().mermaidSyntaxOverride).toBeNull();
    expect(store.getState().lastFittedTargetKey).toBeNull();
    expect(store.getState().inFlightSaveCount).toBe(0);
    expect(store.getState().latestSaveSeq).toBe(0);
    expect(store.getState().geometryKey).toBe("");
  });

  it("clamps active scenario beats on live edits, clears cleanly on flow deletion, and preserves presentation across Fullscreen", () => {
    const store = createSdCanvasStore();
    const { actions } = store.getState();
    const flow = makeFlow("flow_live", [
      { src: "el_a", tgt: "el_b" },
      { src: "el_b", tgt: "el_c" },
      { src: "el_c", tgt: "el_d" },
    ]);

    actions.syncWorkspaceContext({
      projectId: "proj_a",
      viewId: "view_1",
      viewZoom: 0.9,
      isReadonly: false,
      selectedElementId: null,
      visibleElementIds: BASE_ELEMENTS,
      visibleRelationships: BASE_RELS,
      activeFlow: null,
      runtimeFlows: [flow],
    });

    actions.presentScenario("flow_live", { autoPlay: true, startAtBeat: 2 });
    actions.setFullscreen(true);
    expect(store.getState().activeBeatIndex).toBe(2);
    expect(store.getState().isScenarioPlaying).toBe(true);

    // Live edit shrinks flow from 3 steps to 1 step -> beat index clamps to 0 while Fullscreen stays active
    actions.syncWorkspaceContext({
      projectId: "proj_a",
      viewId: "view_1",
      viewZoom: 0.9,
      isReadonly: false,
      selectedElementId: null,
      visibleElementIds: BASE_ELEMENTS,
      visibleRelationships: BASE_RELS,
      activeFlow: null,
      runtimeFlows: [makeFlow("flow_live", [{ src: "el_a", tgt: "el_b" }])],
    });
    expect(store.getState().activeBeatIndex).toBe(0);
    expect(store.getState().activeFlowStepIndex).toBe(0);
    expect(store.getState().isFullscreen).toBe(true);

    // Deleting the active scenario clears presentation state and stops playback
    actions.syncWorkspaceContext({
      projectId: "proj_a",
      viewId: "view_1",
      viewZoom: 0.9,
      isReadonly: false,
      selectedElementId: null,
      visibleElementIds: BASE_ELEMENTS,
      visibleRelationships: BASE_RELS,
      activeFlow: null,
      runtimeFlows: [],
    });
    expect(store.getState().presentedFlowId).toBeNull();
    expect(store.getState().isScenarioPlaying).toBe(false);
    expect(store.getState().activeBeatIndex).toBeNull();
  });
});
