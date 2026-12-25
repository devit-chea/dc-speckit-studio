import { Theme } from "@astryxdesign/core/theme";
import { AnchorPosition, computeFitBoundsCamera } from "@speckit-studio/canvas-graph";
import type { CanonicalSchemaDocument, SubDiagramFrame, SubDiagramNode, SubDiagramNote } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import {
  applyErdCanvasPositionChanges,
  computeFocusNeighborhood,
  ERD_FIT_VIEW_OPTIONS,
  ErdCanvas,
  ErdCanvasToolbar,
  pickFacingHandles,
  shouldAutoFitErdCanvas,
} from "../erd-canvas";
import { ErdCatalogTable } from "../erd-catalog-table";
import { ErdMermaidCanvas } from "../erd-mermaid-canvas";
import {
  buildCrowFootBezierPath,
  computeCrowFootLabelPosition,
  resolveCrowFootBadgeText,
  resolveCrowFootMarkers,
  resolveEffectiveDensity,
} from "../erd-visual-tokens";

const now = "2026-12-06T00:00:00.000Z";

describe("ERD Canvas semantic zoom, Crow's Foot markers & Focus Mode — canvas-graph", () => {
  it("should switch table detail density based on zoom thresholds when in auto mode", () => {
    expect(resolveEffectiveDensity("auto", 0.3)).toBe("header");
    expect(resolveEffectiveDensity("auto", 0.6)).toBe("keys");
    expect(resolveEffectiveDensity("auto", 1.0)).toBe("full");
    expect(resolveEffectiveDensity("header", 1.5)).toBe("header");
  });

  it("should map Crow's Foot cardinalities to explicit Parent -> Child analytical marker kinds", () => {
    expect(resolveCrowFootMarkers("1:1")).toEqual({ source: "one", target: "one" });
    expect(resolveCrowFootMarkers("1:N")).toEqual({ source: "one", target: "many" });
    expect(resolveCrowFootMarkers("0..1:N")).toEqual({ source: "zero-one", target: "zero-many" });
    expect(resolveCrowFootMarkers("M:N")).toEqual({ source: "many", target: "many" });
  });

  it("should build pure Bezier paths with perpendicular landing stubs for Crow's Foot markers", () => {
    const { path } = buildCrowFootBezierPath({
      sourceX: 100,
      sourceY: 40,
      sourceSide: AnchorPosition.Right,
      targetX: 300,
      targetY: 200,
      targetSide: AnchorPosition.Left,
    });
    expect(path).toMatch(/^M 100,40 L 122,40 C .+ 278,200 L 300,200$/);

    const { path: shortPath } = buildCrowFootBezierPath({
      sourceX: 100,
      sourceY: 40,
      sourceSide: AnchorPosition.Right,
      targetX: 112,
      targetY: 45,
      targetSide: AnchorPosition.Left,
    });
    expect(shortPath).toMatch(/^M 100,40 C /);
  });

  it("should format compact column-focused edge labels and separate parallel badge positions", () => {
    const compact = resolveCrowFootBadgeText({
      label: "fk_exec_flow",
      columnPairLabel: "authentication_executions.flow_id → authentication_flows.id",
      sourceColumnName: "flow_id",
      targetColumnName: "id",
      cardinality: "1:N",
      onDelete: "CASCADE",
    });
    expect(compact.primary).toBe("flow_id");
    expect(compact.target).toBe("id");
    expect(compact.tooltip).toContain("authentication_executions.flow_id → authentication_flows.id");
    expect(compact.tooltip).toContain("ON DELETE CASCADE");

    const sameName = resolveCrowFootBadgeText({
      label: "fk_same",
      columnPairLabel: "a.tenant_id → b.tenant_id",
      sourceColumnName: "tenant_id",
      targetColumnName: "tenant_id",
      cardinality: "1:1",
      onDelete: "NO ACTION",
    });
    expect(sameName.primary).toBe("tenant_id");
    expect(sameName.target).toBeNull();

    const p0 = computeCrowFootLabelPosition({
      labelX: 300,
      labelY: 191,
      sourceSide: AnchorPosition.Right,
      parallelOffset: -9,
      parallelIndex: 0,
      parallelCount: 2,
    });
    const p1 = computeCrowFootLabelPosition({
      labelX: 300,
      labelY: 209,
      sourceSide: AnchorPosition.Right,
      parallelOffset: 9,
      parallelIndex: 1,
      parallelCount: 2,
    });
    expect(p1.y - p0.y).toBe(32);
  });

  it("should pick closest facing handles between parent and child tables to avoid wrap-around loops", () => {
    expect(pickFacingHandles({ x: 100, y: 100 }, { x: 500, y: 120 })).toEqual({
      sourceHandle: "out-right",
      targetHandle: "in-left",
    });
    expect(pickFacingHandles({ x: 500, y: 100 }, { x: 100, y: 120 })).toEqual({
      sourceHandle: "out-left",
      targetHandle: "in-right",
    });
    expect(pickFacingHandles({ x: 200, y: 100 }, { x: 220, y: 500 })).toEqual({
      sourceHandle: "out-bottom",
      targetHandle: "in-top",
    });
    expect(pickFacingHandles({ x: 200, y: 500 }, { x: 220, y: 100 })).toEqual({
      sourceHandle: "out-top",
      targetHandle: "in-bottom",
    });
  });

  it("should isolate exact 1-hop and 2-hop neighborhoods in Focus Mode", () => {
    const schema: CanonicalSchemaDocument = {
      schemaVersion: 1,
      projectId: "p",
      revision: 1,
      namespaces: [{ id: "ns_default", name: "public", description: "", createdAt: now, updatedAt: now }],
      domains: [],
      enums: [],
      tables: ["t1", "t2", "t3", "t4"].map((id) => ({
        id,
        namespaceId: "ns_default",
        domainId: null,
        name: id,
        note: "",
        tags: [],
        columns: [],
        indexes: [],
        constraints: [],
        createdAt: now,
        updatedAt: now,
      })),
      relationships: [
        {
          id: "r1",
          name: "r1",
          sourceTableId: "t2",
          sourceColumnIds: ["a"],
          targetTableId: "t1",
          targetColumnIds: ["b"],
          cardinality: "1:N",
          isIdentifying: false,
          onDelete: "NO ACTION",
          onUpdate: "NO ACTION",
          note: "",
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "r2",
          name: "r2",
          sourceTableId: "t3",
          sourceColumnIds: ["a"],
          targetTableId: "t2",
          targetColumnIds: ["b"],
          cardinality: "1:N",
          isIdentifying: false,
          onDelete: "NO ACTION",
          onUpdate: "NO ACTION",
          note: "",
          createdAt: now,
          updatedAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    const hop1 = computeFocusNeighborhood(schema, "t1", 1)!;
    expect([...hop1].sort()).toEqual(["t1", "t2"]);

    const hop2 = computeFocusNeighborhood(schema, "t1", 2)!;
    expect([...hop2].sort()).toEqual(["t1", "t2", "t3"]);
    expect(hop2.has("t4")).toBe(false);
  });

  it("should move domain frame along with its member tables and update sticky note positions", () => {
    const nodes: SubDiagramNode[] = [
      { tableId: "t1", x: 100, y: 120 },
      { tableId: "t2", x: 500, y: 120 },
    ];
    const frames: SubDiagramFrame[] = [
      {
        id: "frame_auth",
        domainId: "dom_auth",
        label: "Authentication",
        colorToken: "blue",
        x: 40,
        y: 40,
        width: 320,
        height: 300,
        collapsed: false,
      },
    ];
    const notes: SubDiagramNote[] = [
      { id: "note_1", text: "Annotation", colorToken: "amber", x: 60, y: 60, width: 200, height: 100 },
    ];
    const tableDomainById = new Map<string, string | null>([
      ["t1", "dom_auth"],
      ["t2", "dom_other"],
    ]);

    const next = applyErdCanvasPositionChanges(
      { nodes, domainFrames: frames, notes },
      new Map([
        ["frame_auth", { x: 140, y: 90 }],
        ["note_1", { x: 260, y: 160 }],
      ]),
      tableDomainById,
    );

    expect(next.domainFrames[0]).toMatchObject({ x: 140, y: 90 });
    expect(next.nodes.find((n) => n.tableId === "t1")).toMatchObject({ x: 200, y: 170 });
    expect(next.nodes.find((n) => n.tableId === "t2")).toMatchObject({ x: 500, y: 120 });
    expect(next.notes[0]).toMatchObject({ x: 260, y: 160 });
  });

  it("should render single-row Astryx Toolbar controls in ErdCanvasToolbar and hide mutation actions when readonly", () => {
    const noop = () => {};
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <ErdCanvasToolbar
          isReadonly={false}
          isSnapToGrid={true}
          routingStyle="bezier"
          density="full"
          focusHops={0}
          hasSelectedTable={true}
          canvasTableCount={15}
          totalTableCount={15}
          onAddTable={noop}
          onAddNote={noop}
          onAutoLayout={noop}
          onToggleSnapToGrid={noop}
          onChangeRoutingStyle={noop}
          onChangeDensity={noop}
          onChangeFocusHops={noop}
          onFitView={noop}
        />
      </Theme>,
    );

    expect(html).toContain('role="toolbar"');
    expect(html).toContain("Add Table");
    expect(html).toContain('aria-label="Add sticky note"');
    expect(html).toContain('aria-label="Canvas interaction tool"');
    expect(html).toContain('aria-label="Pan tool (H)"');
    expect(html).toContain('aria-label="Select tool (V)"');
    expect(html).toContain("Arrange");
    expect(html).toContain("Display");
    expect(html).toContain('aria-label="Fit view"');
    expect(html).toContain('aria-label="Export high-res PNG"');
    expect(html).toContain('aria-label="Fullscreen canvas"');
    expect(html).toContain("15 / 15");
    expect(html).not.toContain('data-size="md"');

    const readonlyHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdCanvasToolbar
          isReadonly={true}
          isSnapToGrid={false}
          routingStyle="step"
          density="keys"
          focusHops={1}
          hasSelectedTable={true}
          canvasTableCount={4}
          totalTableCount={15}
          onAddTable={noop}
          onAddNote={noop}
          onAutoLayout={noop}
          onToggleSnapToGrid={noop}
          onChangeRoutingStyle={noop}
          onChangeDensity={noop}
          onChangeFocusHops={noop}
          onFitView={noop}
        />
      </Theme>,
    );

    expect(readonlyHtml).not.toContain("Add Table");
    expect(readonlyHtml).not.toContain('aria-label="Add sticky note"');
    expect(readonlyHtml).toContain("Arrange");
    expect(readonlyHtml).toContain("Display");
    expect(readonlyHtml).toContain("1-Hop");
    expect(readonlyHtml).toContain("4 / 15");
  });

  it("should render empty state, source view, and interactive Mermaid viewport in ErdMermaidCanvas", () => {
    const noop = () => {};

    const emptyHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <ErdMermaidCanvas
          code=""
          structureKey="empty"
          entityIdToTableId={{}}
          tableCount={0}
          isSourceVisible={false}
          isReadonly={false}
          fitRequestVersion={0}
          onSelectTable={noop}
          onAddTable={noop}
        />
      </Theme>,
    );
    expect(emptyHtml).toContain("No tables to render in Mermaid view");
    expect(emptyHtml).toContain("Add Table");

    const canvasHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdMermaidCanvas
          code={"erDiagram\n  direction LR\n  users {\n    uuid id PK\n  }\n"}
          structureKey="canvas"
          entityIdToTableId={{ users: "t_users" }}
          tableCount={1}
          isSourceVisible={false}
          isReadonly={true}
          fitRequestVersion={0}
          onSelectTable={noop}
        />
      </Theme>,
    );
    expect(canvasHtml).toContain("sk-mermaid-viewport--fill");
    expect(canvasHtml).toContain('aria-label="Mermaid diagram zoom controls"');
    expect(canvasHtml).not.toContain("--ax-");
    expect(canvasHtml).not.toContain("#ffffff");
  });

  it("should gate default viewport auto-fit until diagram nodes and viewport size are ready", () => {
    const ready = {
      renderer: "interactive" as const,
      diagramKey: "proj_1:diag_main",
      syncedDiagramKey: "proj_1:diag_main",
      lastFittedDiagramKey: null,
      nodeCount: 12,
      hasViewportSize: true,
    };

    expect(shouldAutoFitErdCanvas(ready)).toBe(true);
    expect(shouldAutoFitErdCanvas({ ...ready, lastFittedDiagramKey: "proj_1:diag_main" })).toBe(false);
    expect(shouldAutoFitErdCanvas({ ...ready, lastFittedDiagramKey: "proj_1:diag_other" })).toBe(true);
    expect(shouldAutoFitErdCanvas({ ...ready, syncedDiagramKey: "proj_1:diag_other" })).toBe(false);
    expect(shouldAutoFitErdCanvas({ ...ready, renderer: "mermaid" })).toBe(false);
    expect(shouldAutoFitErdCanvas({ ...ready, nodeCount: 0 })).toBe(false);
    expect(shouldAutoFitErdCanvas({ ...ready, hasViewportSize: false })).toBe(false);
    expect(ERD_FIT_VIEW_OPTIONS).toEqual({ padding: 0.1, maxZoom: 1 });

    const cam = computeFitBoundsCamera(
      { x: 0, y: 0, width: 2000, height: 4000 },
      { width: 1200, height: 800 },
      { padding: ERD_FIT_VIEW_OPTIONS.padding, maxZoom: ERD_FIT_VIEW_OPTIONS.maxZoom },
    );
    expect(cam.zoom).toBeCloseTo((800 - 160) / 4000, 4);
    expect(cam.y).toBeCloseTo(80, 1);
  });

  it("should render ErdCanvas on @speckit-studio/canvas-graph with zero React Flow DOM and Astryx CatalogTable", () => {
    const schema: CanonicalSchemaDocument = {
      schemaVersion: 1,
      projectId: "proj_1",
      revision: 1,
      namespaces: [{ id: "ns_default", name: "public", description: "", createdAt: now, updatedAt: now }],
      domains: [{ id: "dom_auth", name: "Authentication", description: "", colorToken: "blue", createdAt: now, updatedAt: now }],
      enums: [],
      tables: [
        {
          id: "t_users",
          namespaceId: "ns_default",
          domainId: "dom_auth",
          name: "users",
          note: "",
          tags: [],
          columns: [
            {
              id: "c_id",
              name: "id",
              dataType: "uuid",
              length: null,
              precision: null,
              scale: null,
              isPrimaryKey: true,
              pkOrder: 1,
              order: 0,
              isNullable: false,
              isUnique: true,
              isAutoIncrement: false,
              defaultValue: null,
              note: "",
            },
          ],
          indexes: [],
          constraints: [],
          createdAt: now,
          updatedAt: now,
        },
      ],
      relationships: [],
      createdAt: now,
      updatedAt: now,
    };

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdCanvas
          schema={schema}
          diagram={{
            id: "diag_main",
            projectId: "proj_1",
            name: "Overview",
            description: "",
            mode: "all",
            domainIds: [],
            density: "full",
            isGridVisible: true,
            isSnapToGrid: true,
            nodes: [{ tableId: "t_users", x: 40, y: 40 }],
            domainFrames: [],
            notes: [],
            edgeWaypoints: {},
            viewport: { x: 0, y: 0, zoom: 0.9 },
            createdAt: now,
            updatedAt: now,
          }}
          diagnostics={[]}
          selectedTableId={null}
          focusHops={0}
          isReadonly={false}
          colorMode="dark"
          onSelectTable={() => {}}
          onChangeFocusHops={() => {}}
          onSaveDiagram={async () => {}}
          onApplySchemaOps={async () => true}
        />
        <ErdCatalogTable
          schema={schema}
          diagnostics={[]}
          selectedTableId="t_users"
          onSelectTable={() => {}}
          onFocusOnCanvas={() => {}}
        />
      </Theme>,
    );

    expect(html).toContain('data-canvas-graph="true"');
    expect(html).toContain('data-diagram-engine="canvas-2d"');
    expect(html).toContain('data-erd-canvas-controls="true"');
    expect(html).not.toContain("react-flow");
    expect(html).not.toContain("--ax-");
  });
});
