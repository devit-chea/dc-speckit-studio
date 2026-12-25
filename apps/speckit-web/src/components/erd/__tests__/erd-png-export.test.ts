import { resolveThemeTokens } from "@speckit-studio/canvas-graph";
import type { CanonicalSchemaDocument } from "@speckit-studio/client/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createErdCanvasStore } from "../canvas-store/erd-canvas-store";
import { createErdCanvasPainter } from "../erd-canvas-painter";
import { buildErdDiagramScene } from "../erd-canvas-scene";
import {
  computeErdAdaptiveExportScale,
  computeErdCanvasExportBounds,
  exportErdMermaidSvgToPng,
  exportErdSceneToPng,
  type ErdExportNodeBoundsInput,
} from "../erd-png-export";

const now = "2026-12-14T00:00:00.000Z";

describe("ERD Native Canvas 2D PNG Export", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("should return null bounds when there are no ERD nodes", () => {
    expect(computeErdCanvasExportBounds([])).toBeNull();
  });

  it("should compute tight bounds across tables, domains, notes, and extra edge/badge boxes", () => {
    const nodes: ErdExportNodeBoundsInput[] = [
      { id: "frame_auth", type: "erdDomain", x: -40, y: 20, width: 380, height: 280 },
      { id: "t1", type: "erdTable", x: 10, y: 80, width: 272, height: 190 },
      { id: "note_1", type: "erdNote", x: 420, y: 240, width: 200, height: 110 },
    ];

    const bounds = computeErdCanvasExportBounds(
      nodes,
      [
        { minX: -65, minY: 10, maxX: 660, maxY: 390 },
        { minX: Number.NaN, minY: 0, maxX: 10, maxY: 10 },
      ],
      64,
    );

    expect(bounds).not.toBeNull();
    expect(bounds!.minX).toBe(-65);
    expect(bounds!.minY).toBe(10);
    expect(bounds!.maxX).toBe(660);
    expect(bounds!.maxY).toBe(390);
    expect(bounds!.width).toBe(Math.ceil(660 - -65 + 128));
    expect(bounds!.height).toBe(Math.ceil(390 - 10 + 128));
    expect(bounds!.offsetX).toBe(Math.round(65 + 64));
    expect(bounds!.offsetY).toBe(Math.round(-10 + 64));
  });

  it("should pick 3x scale for normal diagrams and clamp large schemas within safe canvas limits", () => {
    expect(computeErdAdaptiveExportScale(1400, 900, 3)).toBe(3);

    const largeScale = computeErdAdaptiveExportScale(8000, 6000, 3);
    expect(largeScale).toBeGreaterThanOrEqual(1);
    expect(largeScale).toBeLessThan(3);
    expect(8000 * largeScale).toBeLessThanOrEqual(12_000);
    expect(6000 * largeScale).toBeLessThanOrEqual(12_000);
    expect(8000 * largeScale * (6000 * largeScale)).toBeLessThanOrEqual(64_000_000);

    const ultraWideScale = computeErdAdaptiveExportScale(18000, 2000, 3);
    expect(ultraWideScale).toBeGreaterThanOrEqual(0.5);
    expect(18000 * ultraWideScale).toBeLessThanOrEqual(12_000);
  });

  it("should render the entire ERD DiagramScene onto an offscreen 3x canvas and download PNG", async () => {
    const schema: CanonicalSchemaDocument = {
      schemaVersion: 1,
      projectId: "proj_1",
      revision: 1,
      namespaces: [{ id: "ns_default", name: "public", description: "", createdAt: now, updatedAt: now }],
      domains: [],
      enums: [],
      tables: [
        {
          id: "t_users",
          namespaceId: "ns_default",
          domainId: null,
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
              isNullable: false,
              isUnique: true,
              isAutoIncrement: false,
              defaultValue: null,
              note: "",
              order: 0,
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

    const scene = buildErdDiagramScene({
      layout: { nodes: [{ tableId: "t_users", x: 100, y: 100 }], domainFrames: [], notes: [] },
      schema,
      density: "full",
      zoomBand: "full",
      diagCounts: new Map(),
      fkColsByTable: new Map(),
      routedById: new Map(),
      visibleRelationships: [],
      isReadonly: false,
      showGrid: true,
      gridSize: 16,
    });
    const storeApi = createErdCanvasStore({ initialZoom: 1 });
    const delegate = createErdCanvasPainter({ storeApi, getScene: () => scene });
    const theme = resolveThemeTokens(null, { colorScheme: "dark" });

    // Empty scene returns null immediately
    const emptyRes = await exportErdSceneToPng({
      scene: { ...scene, nodes: [], edges: [] },
      delegate,
      theme,
      filename: "empty.png",
    });
    expect(emptyRes).toBeNull();

    const fakeBlob = new Blob(["png-bytes"], { type: "image/png" });
    const fillRectCalls: unknown[][] = [];
    const fakeCtx = {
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
      setTransform: vi.fn(),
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
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillRect: vi.fn((...args: unknown[]) => fillRectCalls.push(args)),
      strokeRect: vi.fn(),
      setLineDash: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn((t: string) => ({ width: t.length * 6.5 })),
    };

    const clickedAnchors: Array<{ download: string; href: string }> = [];
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: () => fakeCtx,
      toBlob: (cb: (b: Blob | null) => void) => cb(fakeBlob),
    };
    const fakeBody = {
      appendChild: vi.fn(),
      removeChild: vi.fn(),
    };

    vi.stubGlobal("document", {
      body: fakeBody,
      documentElement: {},
      fonts: { ready: Promise.resolve() },
      createElement: (tag: string) => {
        if (tag === "canvas") return fakeCanvas;
        const anchor = {
          href: "",
          download: "",
          click: () => clickedAnchors.push({ download: anchor.download, href: anchor.href }),
        };
        return anchor;
      },
    });
    vi.stubGlobal("window", {
      setTimeout: (fn: () => void) => {
        fn();
        return 1;
      },
    });
    vi.stubGlobal("URL", {
      createObjectURL: () => "blob:erd-png",
      revokeObjectURL: vi.fn(),
    });

    const blob = await exportErdSceneToPng({
      scene,
      delegate,
      theme,
      filename: "schema-overview.png",
    });

    expect(blob).toBe(fakeBlob);
    expect(fakeCanvas.width).toBeGreaterThanOrEqual(320 * 3);
    expect(fillRectCalls.length).toBeGreaterThan(0);
    expect(clickedAnchors).toEqual([{ download: "schema-overview.png", href: "blob:erd-png" }]);
  });

  it("should return false from exportErdMermaidSvgToPng when SVG markup has no <svg> element", async () => {
    vi.stubGlobal(
      "DOMParser",
      class {
        parseFromString() {
          return { querySelector: () => null };
        }
      },
    );
    const ok = await exportErdMermaidSvgToPng("<div>invalid</div>", null, "mermaid.png");
    expect(ok).toBe(false);
  });
});
