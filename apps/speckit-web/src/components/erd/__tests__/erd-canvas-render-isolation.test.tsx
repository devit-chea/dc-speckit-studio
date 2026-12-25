import { Theme } from "@astryxdesign/core/theme";
import type { ErdRelationship } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { ErdCanvasStoreProvider } from "../canvas-store/erd-canvas-provider";
import { createErdCanvasStore, type ErdCanvasStore } from "../canvas-store/erd-canvas-store";
import { ErdCanvasControls } from "../erd-canvas-controls";
import { ErdCanvasToolbar } from "../erd-canvas-toolbar";

const now = "2026-12-13T00:00:00.000Z";

function trackSelectorRenders<T>(
  store: ReturnType<typeof createErdCanvasStore>,
  selector: (s: ErdCanvasStore) => T,
): { getCount: () => number; getValue: () => T; unsubscribe: () => void } {
  let prev = selector(store.getState());
  let renders = 0;
  const unsubscribe = store.subscribe((state) => {
    const next = selector(state);
    if (!Object.is(prev, next)) {
      prev = next;
      renders += 1;
    }
  });
  return {
    getCount: () => renders,
    getValue: () => prev,
    unsubscribe,
  };
}

function makeRel(id: string, src: string, tgt: string): ErdRelationship {
  return {
    id,
    name: `fk_${src}_${tgt}`,
    sourceTableId: src,
    sourceColumnIds: [`${src}_fk`],
    targetTableId: tgt,
    targetColumnIds: [`${tgt}_pk`],
    cardinality: "1:N",
    isIdentifying: false,
    onDelete: "CASCADE",
    onUpdate: "NO ACTION",
    note: "",
    createdAt: now,
    updatedAt: now,
  };
}

describe("ERD Canvas Render Isolation & O(1) Selector Contracts", () => {
  it("should trigger 0 toolbar, controls, geometry, or routing re-renders during rapid hover sweeps across a 60-table / 120-relationship ERD", () => {
    const store = createErdCanvasStore({ initialZoom: 1 });
    const { actions } = store.getState();

    const tableIds = new Set<string>();
    const relationships: ErdRelationship[] = [];
    for (let i = 0; i < 60; i++) tableIds.add(`t_${i}`);
    for (let i = 0; i < 120; i++) {
      const src = `t_${i % 60}`;
      const tgt = `t_${(i * 7 + 3) % 60}`;
      if (src !== tgt) relationships.push(makeRel(`rel_${i}`, src, tgt));
    }

    actions.syncWorkspaceContext({
      projectId: "enterprise_erd",
      diagramId: "diag_main",
      diagramZoom: 1,
      isReadonly: false,
      selectedTableId: null,
      focusHops: 0,
      visibleTableIds: tableIds,
      visibleNoteIds: new Set(),
      visibleRelationships: relationships,
    });

    const toolbarRenderer = trackSelectorRenders(store, (s) => s.renderer);
    const toolbarToolMode = trackSelectorRenders(store, (s) => s.toolMode);
    const toolbarRouting = trackSelectorRenders(store, (s) => s.routingStyle);
    const toolbarLayoutMode = trackSelectorRenders(store, (s) => s.layoutMode);
    const controlsMinimap = trackSelectorRenders(store, (s) => s.showMinimap);
    const geometryKey = trackSelectorRenders(store, (s) => s.geometryKey);
    const fullRoutes = trackSelectorRenders(store, (s) => s.fullRoutedById);
    const zoomBand = trackSelectorRenders(store, (s) => s.zoomBand);

    for (let i = 0; i < 20; i++) {
      actions.setHoveredTableId(`t_${i}`);
      actions.setHoveredEdgeId(relationships[i]!.id);
      actions.clearHoveredTableIdIfMatches(`t_${i}`);
      actions.clearHoveredEdgeIdIfMatches(relationships[i]!.id);
    }

    for (let z = 0.8; z <= 1.8; z += 0.1) {
      actions.commitZoom(z);
    }

    expect(toolbarRenderer.getCount()).toBe(0);
    expect(toolbarToolMode.getCount()).toBe(0);
    expect(toolbarRouting.getCount()).toBe(0);
    expect(toolbarLayoutMode.getCount()).toBe(0);
    expect(controlsMinimap.getCount()).toBe(0);
    expect(geometryKey.getCount()).toBe(0);
    expect(fullRoutes.getCount()).toBe(0);
    expect(zoomBand.getCount()).toBe(0);

    actions.setRoutingStyle("bezier");
    actions.setRoutingStyle("step");
    actions.toggleMinimap();
    actions.toggleFullscreen();
    actions.setToolMode("select");
    actions.setExportingPng(true);
    actions.setExportingPng(false);

    expect(geometryKey.getCount()).toBe(0);
    expect(fullRoutes.getCount()).toBe(0);
    expect(controlsMinimap.getCount()).toBe(1);
    expect(toolbarRouting.getCount()).toBe(2);
    expect(toolbarToolMode.getCount()).toBe(1);
  });

  it("should notify only incident edge and endpoint tables on single-connector hover", () => {
    const store = createErdCanvasStore({ initialZoom: 1 });
    const { actions } = store.getState();
    const rels = [
      makeRel("r_0", "t_0", "t_1"),
      makeRel("r_1", "t_2", "t_3"),
      makeRel("r_2", "t_4", "t_5"),
    ];

    actions.syncWorkspaceContext({
      projectId: "proj",
      diagramId: "diag",
      diagramZoom: 1,
      isReadonly: false,
      selectedTableId: null,
      focusHops: 0,
      visibleTableIds: new Set(["t_0", "t_1", "t_2", "t_3", "t_4", "t_5"]),
      visibleNoteIds: new Set(),
      visibleRelationships: rels,
    });

    const r0Highlighted = trackSelectorRenders(
      store,
      (s) => s.spotlight.isActive && s.spotlight.relationshipIds.has("r_0"),
    );
    const r2Highlighted = trackSelectorRenders(
      store,
      (s) => s.spotlight.isActive && s.spotlight.relationshipIds.has("r_2"),
    );
    const t0Highlighted = trackSelectorRenders(
      store,
      (s) => s.spotlight.isActive && s.spotlight.isSingleEdge && s.spotlight.tableIds.has("t_0"),
    );
    const t4Highlighted = trackSelectorRenders(
      store,
      (s) => s.spotlight.isActive && s.spotlight.isSingleEdge && s.spotlight.tableIds.has("t_4"),
    );

    actions.setHoveredEdgeId("r_0");
    expect(r0Highlighted.getValue()).toBe(true);
    expect(r0Highlighted.getCount()).toBe(1);
    expect(t0Highlighted.getValue()).toBe(true);
    expect(t0Highlighted.getCount()).toBe(1);
    expect(r2Highlighted.getCount()).toBe(0);
    expect(t4Highlighted.getCount()).toBe(0);
  });

  it("should render pure Astryx ErdCanvasToolbar and ErdCanvasControls without legacy React Flow DOM", () => {
    const store = createErdCanvasStore({ initialZoom: 0.35 });
    const noop = () => {};

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <ErdCanvasStoreProvider store={store}>
          <ErdCanvasToolbar
            isReadonly={false}
            isSnapToGrid={true}
            density="auto"
            focusHops={0}
            hasSelectedTable={false}
            canvasTableCount={2}
            totalTableCount={2}
            onAddTable={noop}
            onAddNote={noop}
            onAutoLayout={noop}
            onToggleSnapToGrid={noop}
            onChangeDensity={noop}
            onChangeFocusHops={noop}
            onFitView={noop}
          />
          <ErdCanvasControls />
        </ErdCanvasStoreProvider>
      </Theme>,
    );

    expect(html).toContain('data-erd-canvas-controls="true"');
    expect(html).not.toContain("react-flow__controls");
    expect(html).toContain('aria-label="Zoom in"');
    expect(html).toContain('aria-label="Zoom out"');
    expect(html).toContain('aria-label="Fit view"');
    expect(html).toContain('aria-label="Hand tool (H)"');
    expect(html).toContain('aria-label="Selection tool (V)"');
    expect(html).toContain('aria-label="Pan tool (H)"');
    expect(html).toContain('aria-label="Select tool (V)"');
    expect(html).toContain("Display");
    expect(html).toContain('aria-label="Fullscreen canvas"');
    expect(html).toContain("Arrange");
  });
});
