import { Theme } from "@astryxdesign/core/theme";
import type { ArchitectureRelationshipRecord } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { SdCanvasStoreProvider } from "../canvas-store/sd-canvas-provider";
import { createSdCanvasStore, type SdCanvasStore } from "../canvas-store/sd-canvas-store";
import { SdCanvasControls } from "../sd-canvas-controls";

function subscribeSelector<T>(
  store: ReturnType<typeof createSdCanvasStore>,
  selector: (s: SdCanvasStore) => T,
): { getCount: () => number; getValue: () => T; unsubscribe: () => void } {
  let prev = selector(store.getState());
  let count = 0;
  const unsubscribe = store.subscribe((state) => {
    const next = selector(state);
    if (!Object.is(prev, next)) {
      prev = next;
      count += 1;
    }
  });
  return {
    getCount: () => count,
    getValue: () => prev,
    unsubscribe,
  };
}

function makeRel(id: string, sourceElementId: string, targetElementId: string): ArchitectureRelationshipRecord {
  return {
    id,
    key: id,
    sourceElementId,
    targetElementId,
    label: `Call ${id}`,
    communicationMode: "sync",
    protocol: "HTTPS",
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

describe("System Design Canvas Render Isolation & Store Boundaries (Canvas 2D)", () => {
  it("triggers 0 toolbar, controls, or viewport notifications during hover sweeps, zoom within band, and animation toggles", () => {
    const store = createSdCanvasStore({ initialZoom: 0.9 });
    const relationships = [makeRel("r_ab", "a", "b"), makeRel("r_bc", "b", "c"), makeRel("r_cd", "c", "d")];
    store.getState().actions.syncWorkspaceContext({
      projectId: "proj_1",
      viewId: "view_1",
      viewZoom: 0.9,
      isReadonly: false,
      selectedElementId: null,
      visibleElementIds: new Set(["a", "b", "c", "d", "z"]),
      visibleRelationships: relationships,
      activeFlow: null,
    });

    // Exact slices subscribed by Toolbar, Controls, and Canvas 2D Viewport
    const toolbarTool = subscribeSelector(store, (s) => s.toolMode);
    const toolbarFocus = subscribeSelector(store, (s) => s.focusHops);
    const controlsPan = subscribeSelector(store, (s) => s.isSpacePanning || s.toolMode === "pan");
    const viewportBand = subscribeSelector(store, (s) => s.zoomBand);
    const viewportLabelMode = subscribeSelector(store, (s) => s.labelMode);
    const viewportMinimap = subscribeSelector(store, (s) => s.showMinimap);

    // Dense hover sweeps across elements and connectors
    for (let i = 0; i < 30; i++) {
      store.getState().actions.setHoveredElementId(i % 2 === 0 ? "a" : "c");
      store.getState().actions.setHoveredEdgeId(i % 2 === 0 ? "r_ab" : "r_bc");
    }
    store.getState().actions.setHoveredElementId(null);
    store.getState().actions.setHoveredEdgeId(null);

    // Zoom commits within the high band (0.72 .. 4.0)
    store.getState().actions.commitZoom(1.2);
    store.getState().actions.commitZoom(2.5);
    store.getState().actions.commitZoom(4.0);

    // Flow animation toggle
    store.getState().actions.toggleFlowAnimated();
    store.getState().actions.toggleFlowAnimated();

    expect(toolbarTool.getCount()).toBe(0);
    expect(toolbarFocus.getCount()).toBe(0);
    expect(controlsPan.getCount()).toBe(0);
    expect(viewportBand.getCount()).toBe(0);
    expect(viewportLabelMode.getCount()).toBe(0);
    expect(viewportMinimap.getCount()).toBe(0);

    toolbarTool.unsubscribe();
    toolbarFocus.unsubscribe();
    controlsPan.unsubscribe();
    viewportBand.unsubscribe();
    viewportLabelMode.unsubscribe();
    viewportMinimap.unsubscribe();
  });

  it("renders pure Astryx SdCanvasControls with Hand, Select, Zoom, Fit, and live zoom readout without @xyflow/react", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <SdCanvasStoreProvider initialRenderer="interactive" initialZoom={0.9}>
          <SdCanvasControls />
        </SdCanvasStoreProvider>
      </Theme>,
    );
    expect(html).toContain('data-sd-canvas-controls="true"');
    expect(html).toContain('aria-label="Zoom in"');
    expect(html).toContain('aria-label="Zoom out"');
    expect(html).toContain('aria-label="Fit view"');
    expect(html).toContain('aria-label="Hand tool (H)"');
    expect(html).toContain('aria-label="Selection tool (V)"');
    expect(html).not.toContain("react-flow__controls");
  });

  it("clears hover immediately on viewport motion so rapid zoom never leaves stuck highlights", () => {
    const store = createSdCanvasStore({ initialRenderer: "interactive", initialZoom: 0.9 });
    const relationships = [makeRel("r_ab", "a", "b")];
    store.getState().actions.syncWorkspaceContext({
      projectId: "proj_1",
      viewId: "view_1",
      viewZoom: 0.9,
      isReadonly: false,
      selectedElementId: null,
      visibleElementIds: new Set(["a", "b"]),
      visibleRelationships: relationships,
      activeFlow: null,
    });

    store.getState().actions.setHoveredEdgeId("r_ab");
    expect(store.getState().hoveredEdgeId).toBe("r_ab");
    expect(store.getState().spotlight.isActive).toBe(true);

    store.getState().actions.setViewportMoving(true);
    expect(store.getState().hoveredEdgeId).toBeNull();
    expect(store.getState().hoveredElementId).toBeNull();
    expect(store.getState().spotlight.isActive).toBe(false);

    // New hovers ignored while moving
    store.getState().actions.setHoveredElementId("a");
    expect(store.getState().hoveredElementId).toBeNull();

    // Restores cleanly once motion finishes
    store.getState().actions.setViewportMoving(false);
    store.getState().actions.setHoveredElementId("a");
    expect(store.getState().hoveredElementId).toBe("a");
  });
});
