import {
  resolveThemeTokens,
  type DrawFrameContext,
} from "@speckit-studio/canvas-graph";
import type { CanonicalSchemaDocument, ErdRelationship, ErdTable } from "@speckit-studio/client/browser";
import { describe, expect, it, vi } from "vitest";
import { createErdCanvasStore } from "../canvas-store/erd-canvas-store";
import { createErdCanvasPainter, drawCrowFootMarker } from "../erd-canvas-painter";
import { buildErdDiagramScene } from "../erd-canvas-scene";

const now = "2026-12-14T00:00:00.000Z";

function createMockCtx() {
  const texts: string[] = [];
  const arcs: Array<{ x: number; y: number; r: number }> = [];
  const ctx = {
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    globalAlpha: 1,
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetY: 0,
    textBaseline: "alphabetic",
    textAlign: "start",
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    roundRect: vi.fn(),
    rect: vi.fn(),
    arc: vi.fn((x: number, y: number, r: number) => arcs.push({ x, y, r })),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn((t: string) => texts.push(t)),
    measureText: vi.fn((t: string) => ({ width: t.length * 6.5 })),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, arcs };
}

function makeSampleSchema(): CanonicalSchemaDocument {
  const mkTable = (id: string, name: string): ErdTable => ({
    id,
    namespaceId: "ns_default",
    domainId: "dom_1",
    name,
    note: "",
    tags: [],
    columns: [
      {
        id: `${id}_id`,
        name: "id",
        dataType: "uuid",
        length: null,
        precision: null,
        scale: null,
        isPrimaryKey: true,
        pkOrder: 1,
        isNullable: false,
        isUnique: true,
        isAutoIncrement: false,
        defaultValue: null,
        note: "",
        order: 0,
      },
      {
        id: `${id}_fk`,
        name: "user_id",
        dataType: "uuid",
        length: null,
        precision: null,
        scale: null,
        isPrimaryKey: false,
        pkOrder: null,
        isNullable: true,
        isUnique: false,
        isAutoIncrement: false,
        defaultValue: null,
        note: "",
        order: 1,
      },
    ],
    indexes: [],
    constraints: [],
    createdAt: now,
    updatedAt: now,
  });

  const rel: ErdRelationship = {
    id: "rel_1",
    name: "fk_orders_user",
    sourceTableId: "t_orders",
    sourceColumnIds: ["t_orders_fk"],
    targetTableId: "t_users",
    targetColumnIds: ["t_users_id"],
    cardinality: "0..1:N",
    isIdentifying: false,
    onDelete: "CASCADE",
    onUpdate: "NO ACTION",
    note: "",
    createdAt: now,
    updatedAt: now,
  };

  return {
    schemaVersion: 1,
    projectId: "proj_1",
    revision: 1,
    namespaces: [{ id: "ns_default", name: "public", description: "", createdAt: now, updatedAt: now }],
    domains: [{ id: "dom_1", name: "Core", description: "", colorToken: "blue", createdAt: now, updatedAt: now }],
    enums: [],
    tables: [mkTable("t_users", "users"), mkTable("t_orders", "orders")],
    relationships: [rel],
    createdAt: now,
    updatedAt: now,
  };
}

describe("ERD Canvas 2D Painter & Crow's Foot Markers", () => {
  it("should draw all 4 analytical Crow's Foot markers (one, zero-one, many, zero-many) without errors", () => {
    for (const kind of ["one", "zero-one", "many", "zero-many"] as const) {
      const { ctx, arcs } = createMockCtx();
      drawCrowFootMarker(ctx, kind, { x: 100, y: 100 }, 0, "rgb(71, 85, 105)", "rgb(255, 255, 255)", 1.5);
      expect(ctx.stroke).toHaveBeenCalled();
      if (kind === "zero-one" || kind === "zero-many") {
        expect(arcs.length).toBeGreaterThanOrEqual(1);
      } else {
        expect(arcs.length).toBe(0);
      }
    }
  });

  it("should paint table cards, domain frames, notes, delete-note action rects, and Crow's Foot edges in light and dark themes", () => {
    const schema = makeSampleSchema();
    const storeApi = createErdCanvasStore({ initialZoom: 1 });
    storeApi.getState().actions.syncWorkspaceContext({
      projectId: "proj_1",
      diagramId: "diag_1",
      diagramZoom: 1,
      isReadonly: false,
      selectedTableId: "t_users",
      focusHops: 0,
      visibleTableIds: new Set(["t_users", "t_orders"]),
      visibleNoteIds: new Set(["note_1"]),
      visibleRelationships: schema.relationships,
    });

    const scene = buildErdDiagramScene({
      layout: {
        nodes: [
          { tableId: "t_users", x: 40, y: 60 },
          { tableId: "t_orders", x: 420, y: 60 },
        ],
        domainFrames: [
          {
            id: "frame_1",
            domainId: "dom_1",
            label: "Core Domain",
            colorToken: "blue",
            x: 10,
            y: 10,
            width: 720,
            height: 240,
            collapsed: false,
          },
        ],
        notes: [
          { id: "note_1", text: "Primary ownership rule", colorToken: "amber", x: 40, y: 280, width: 210, height: 100 },
        ],
      },
      schema,
      density: "full",
      zoomBand: "full",
      diagCounts: new Map([["t_users", { errors: 1, warnings: 1 }]]),
      fkColsByTable: new Map([["t_orders", ["t_orders_fk"]]]),
      routedById: new Map(),
      visibleRelationships: schema.relationships,
      isReadonly: false,
      showGrid: true,
      gridSize: 16,
    });

    const painter = createErdCanvasPainter({ storeApi, getScene: () => scene });

    for (const colorScheme of ["light", "dark"] as const) {
      const { ctx, texts } = createMockCtx();
      const theme = resolveThemeTokens(null, { colorScheme });
      const frame: DrawFrameContext = {
        ctx,
        camera: { x: 0, y: 0, zoom: 1 },
        viewport: { width: 1200, height: 800, dpr: 2 },
        theme,
        animationClockMs: 0,
        prefersReducedMotion: false,
        isExport: false,
        isViewportMoving: false,
        dragOffsets: new Map(),
        hoveredHandle: null,
        connectionPreview: null,
      };

      for (const n of scene.nodes) {
        if (n.isContainer) painter.drawContainer(frame, n);
        else painter.drawNode(frame, n);
        painter.drawMinimapNode(ctx, n, theme);
      }
      for (const e of scene.edges) {
        painter.drawEdge(frame, e);
        painter.drawEdgeLabel(frame, e);
      }

      expect(texts).toContain("Core Domain");
      expect(texts).toContain("users");
      expect(texts).toContain("PK");
      expect(texts).toContain("E:1");
      expect(texts).toContain("W:1");
      expect(texts).toContain("NOTE");
      expect(texts.some((t) => t.includes("user_id"))).toBe(true);
    }

    // Editable note exposes delete-note action rect; table does not
    const noteNode = scene.nodeById.get("note_1")!;
    const tableNode = scene.nodeById.get("t_users")!;
    expect(painter.getNodeActionRects?.(noteNode)).toHaveLength(1);
    expect(painter.getNodeActionRects?.(noteNode)?.[0]?.actionId).toBe("delete-note");
    expect(painter.getNodeActionRects?.(tableNode)).toEqual([]);

    // Hovering an edge makes its label visible and marks it focused
    storeApi.getState().actions.setHoveredEdgeId("rel_1");
    const edge = scene.edgeById.get("rel_1")!;
    expect(painter.isEdgeFocused(edge)).toBe(true);
    expect(painter.isEdgeLabelVisible(edge)).toBe(true);

    // Dragging domain frame produces live fast-drag edge override for member tables
    const dragOverride = painter.getDragEdgeOverride?.(edge, new Map([["frame_1", { x: 40, y: 20 }]]));
    expect(dragOverride).not.toBeNull();
    expect(dragOverride!.points.length).toBeGreaterThanOrEqual(2);
  });
});
